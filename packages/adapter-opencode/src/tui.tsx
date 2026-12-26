// OpenCode CLI/TUI plugin part (`./tui` export).
// Thin SolidJS/OpenTUI controller over shared core modules and modular TUI theme/actions/views.
// Every host API is feature-detected and wrapped in try/catch so this module can never throw into the host TUI.

import { Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { useKeyboard } from "@opentui/solid"
import zh from "../gui/locales/zh.json" with { type: "json" }
import en from "../gui/locales/en.json" with { type: "json" }
import { translateFromTable } from "../../core/i18n.js"
import { detectLocale } from "../../core/locale-env.js"
import { normalizeDirectoryPath } from "../../core/storage-fs.js"
import {
  appendPickQuery,
  backspacePickQuery,
  buildMainRows,
  buildPolicyRows,
  buildPreviewRows,
  buildRedteamConfigRows,
  buildRedteamRows,
  ensureSelection,
  layoutForWidth,
  selectionAfterKey,
} from "../../core/tui-engine.js"
import {
  buildViewModel,
  redteamEnablePatch,
  resolveToast,
} from "../../core/viewmodel.js"
import { PurgeRpc } from "./rpc.js"
import { dataDir } from "./state.js"
import { createTuiPolicyController } from "./tui/policy-actions.ts"
import { createTuiRedteamController, initialRedteamConfig, initialRedteamData } from "./tui/redteam-actions.ts"
import { createTuiTheme } from "./tui/theme.ts"
import { createTuiViews } from "./tui/views.tsx"

const COPY = { zh, en }
const TUI_PLUGIN_ID = "opencode-purge-tui"
const SETTINGS_PANEL = "opencode-purge-settings"

function keyPrintableText(key: any): string {
  if (!key || key.ctrl || key.meta || key.super || key.hyper || key.option) return ""
  const name = typeof key.name === "string" ? key.name : ""
  if (!name || name === "space") return ""
  const seq = typeof key.sequence === "string" ? key.sequence : ""
  let text = ""
  if (seq && !/[\u0000-\u001f\u007f-\u009f]/.test(seq)) text = seq
  else if (Array.from(name).length === 1 && !/[\u0000-\u001f\u007f-\u009f]/.test(name)) text = name
  if (!text) return ""
  if (key.shift === true && /^[a-z]$/.test(text)) text = text.toUpperCase()
  return text
}

function dispatchInlineTextKey(
  key: any,
  prevent: () => void,
  handlers: {
    onEscape?: () => void
    onEnter?: () => void
    onClear: () => void
    onBackspace: () => void
    onAppend: (text: string) => void
  },
) {
  if (key.name === "escape" && handlers.onEscape) {
    prevent()
    handlers.onEscape()
    return true
  }
  if ((key.name === "return" || key.name === "enter") && handlers.onEnter) {
    prevent()
    handlers.onEnter()
    return true
  }
  if (key.ctrl === true && key.name?.toLowerCase() === "u") {
    prevent()
    handlers.onClear()
    return true
  }
  if (key.name === "backspace" || key.sequence === "\x7f" || key.sequence === "\b") {
    prevent()
    handlers.onBackspace()
    return true
  }
  if (key.name === "space" || key.sequence === " ") {
    prevent()
    handlers.onAppend(" ")
    return true
  }
  const text = keyPrintableText(key)
  if (text) {
    prevent()
    handlers.onAppend(text)
    return true
  }
  return false
}

function initialState() {
  return { loaded: false, live: true, error: false, status: null, probe: null }
}

const KEY_SPECS = [
  { bind: "escape", action: "escape", title: "Esc" },
  { bind: "up", action: "up", title: "↑" },
  { bind: "down", action: "down", title: "↓" },
  { bind: "left", action: "left", title: "←" },
  { bind: "right", action: "right", title: "→" },
  { bind: "pageup", action: "pageup", title: "PageUp" },
  { bind: "pagedown", action: "pagedown", title: "PageDown" },
  { bind: "return", action: "return", title: "Enter" },
  { bind: "space", action: "space", title: "Space" },
]

export default {
  id: TUI_PLUGIN_ID,
  setup(context: any) {
    const locale = detectLocale({
      home: dataDir(),
      preference: context?.i18n?.locale ?? context?.locale ?? "",
    })
    const [state, setState] = createSignal<any>(initialState())
    const [busy, setBusy] = createSignal("")
    const [screen, setScreen] = createSignal("main")
    const [draft, setDraft] = createSignal<any>(null)
    const [selectedId, setSelectedId] = createSignal("default-enabled")
    const [ruleErrorKey, setRuleErrorKey] = createSignal("")
    const [catalog, setCatalog] = createSignal<any>({ dir: "", state: "idle", models: [] })
    const [promptActive, setPromptActive] = createSignal(false)
    const [previewExpanded, setPreviewExpanded] = createSignal("")
    const [redteamConfig, setRedteamConfig] = createSignal<any>(initialRedteamConfig())
    const [redteamConfigReturnTo, setRedteamConfigReturnTo] = createSignal<"main" | "redteam">("main")
    const [redteamData, setRedteamData] = createSignal<any>(initialRedteamData())

    let rpc: any = null
    let disposed = false
    let inflight = 0
    let promptBusy = false
    let activePanel: any = null
    let activeClose: any = null
    let badgeSessionID = ""
    let keyLayerRegistered = false

    function setPromptGuard(active: boolean) {
      promptBusy = active
      setPromptActive(active)
    }

    function trackSession(sessionID: unknown) {
      if (typeof sessionID !== "string" || !sessionID.trim()) return
      badgeSessionID = sessionID.trim()
    }

    const t = (key: string, vars?: Record<string, unknown>) => {
      try {
        return translateFromTable(COPY, locale, key, vars ?? {})
      } catch {
        return key
      }
    }

    const currentModel = createMemo(() => {
      const s = state()
      return buildViewModel({
        status: s.status ?? {},
        probe: s.probe,
        error: s.error || !s.live,
      })
    })

    function rpcOptions() {
      const directory = context?.location?.directory
      return directory ? { location: { directory } } : undefined
    }

    function currentDir() {
      try {
        const dir = context?.location?.directory
        return typeof dir === "string" ? dir : ""
      } catch {
        return ""
      }
    }

    function reconcileAfterStatus(status: any) {
      if (status?.redteam?.enabled !== true) {
        const rd = redteamData()
        if (rd.filterEditing) setRedteamData({ ...rd, filterEditing: false })
        const rc = redteamConfig()
        if (rc.searchEditing) setRedteamConfig({ ...rc, searchEditing: false })
        if (screen() === "redteam-config") {
          setRedteamConfigReturnTo("main")
          setRedteamConfig(initialRedteamConfig())
          setScreen("main")
          setSelectedId("redteam-mode")
        }
      }
      policyCtrl.reconcilePolicy(status?.modelPolicy)
    }

    async function refresh() {
      if (!rpc || disposed) return
      const request = ++inflight
      try {
        const status = await rpc.status({}, rpcOptions())
        if (disposed || request !== inflight) return
        let probe = null
        try {
          probe = await rpc.probe(badgeSessionID ? { sessionID: badgeSessionID } : {}, rpcOptions())
        } catch {
          probe = null
        }
        if (disposed || request !== inflight) return
        setState({ loaded: true, live: true, error: false, status, probe })
        reconcileAfterStatus(status)
      } catch {
        if (disposed || request !== inflight) return
        setState({ ...state(), live: false, error: true })
      }
    }

    function showToast(descriptor: any) {
      try {
        const spec = resolveToast(t, descriptor)
        const show = context?.ui?.toast?.show
        if (typeof show === "function") show(spec)
      } catch {
        // Toast failures must never break the TUI.
      }
    }

    async function runRpc(method: string, input: any, toastDescriptor?: any) {
      if (!rpc || busy() || disposed) return null
      setBusy(method)
      const request = ++inflight
      try {
        const status = await rpc[method](input ?? {}, rpcOptions())
        if (disposed || request !== inflight) return null
        let probe = null
        try {
          probe = await rpc.probe(badgeSessionID ? { sessionID: badgeSessionID } : {}, rpcOptions())
        } catch {
          probe = null
        }
        if (disposed || request !== inflight) return null
        setState({ loaded: true, live: true, error: false, status, probe })
        reconcileAfterStatus(status)
        if (toastDescriptor) showToast(toastDescriptor)
        return status
      } catch (error: any) {
        if (!disposed && request === inflight) {
          showToast({
            key: "purge.toast.error",
            vars: { message: String(error?.message ?? error) },
            variant: "error",
          })
        }
        return null
      } finally {
        if (!disposed) setBusy("")
      }
    }

    const redteamCtrl = createTuiRedteamController({
      context,
      t,
      getRpc: () => rpc,
      isDisposed: () => disposed,
      isPromptBusy: () => promptBusy,
      setPromptBusy: setPromptGuard,
      busy,
      screen,
      setScreen,
      setSelectedId,
      currentModel,
      redteamConfig,
      setRedteamConfig,
      redteamConfigReturnTo,
      setRedteamConfigReturnTo,
      redteamData,
      setRedteamData,
      rpcOptions,
      refresh,
      runRpc,
      showToast,
    })

    const policyCtrl = createTuiPolicyController({
      context,
      t,
      isDisposed: () => disposed,
      isPromptBusy: () => promptBusy,
      setPromptBusy: setPromptGuard,
      busy,
      screen,
      setScreen,
      setSelectedId,
      currentDir,
      currentModel,
      currentRows: () => currentRows(),
      draft,
      setDraft,
      setRuleErrorKey,
      catalog,
      setCatalog,
      setPreviewExpanded,
      refresh,
      runRpc,
      showToast,
    })

    function returnRouteOf(route: any) {
      try {
        if (route?.type === "session") return { type: "session", sessionID: route.sessionID }
        if (route?.type === "home") return { type: "home" }
        if (route?.type === "plugin" && route?.name !== SETTINGS_PANEL) {
          return {
            type: "plugin",
            id: route.id,
            name: route.name,
            ...(route.data ? { data: { ...route.data } } : {}),
          }
        }
      } catch {
        // fall through to home
      }
      return { type: "home" }
    }

    async function runSlashCommand(rawArgs: unknown) {
      if (disposed) return
      const words = String(rawArgs ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
      const action = (words[0] ?? "").toLowerCase()

      if (words.length === 0) {
        setScreen("main")
        openSettings()
        return
      }
      if (words.length === 1 && action === "redteam") {
        setRedteamData({ ...initialRedteamData(), loading: true })
        setSelectedId(currentModel().card.redteam?.enabled === false ? "redteam:enable-now" : "redteam:back")
        setScreen("redteam")
        openSettings()
        void redteamCtrl.loadRedteam({ includeEnv: true })
        return
      }
      if (words.length === 1 && (action === "on" || action === "off")) {
        await runRpc(
          "setEnabled",
          { enabled: action === "on" },
          { key: action === "on" ? "purge.toast.enabled" : "purge.toast.disabled", vars: {}, variant: "success" },
        )
        return
      }
      if (words.length === 1 && action === "reset") {
        await runRpc("resetProjectEnabled", {}, { key: "purge.toast.reset", vars: {}, variant: "success" })
        return
      }
      if (words.length === 1 && action === "preview") {
        setPreviewExpanded("")
        setSelectedId("preview:back")
        setScreen("preview")
        openSettings()
        return
      }
      showToast({ key: "purge.cmd.usage", vars: {}, variant: "error" })
    }

    function openSettings() {
      void refresh()
      try {
        const panel = context?.ui?.panel
        const route = context?.ui?.router?.current?.()
        if (route?.type === "plugin" && route?.name === SETTINGS_PANEL) return
        if (route?.type === "session" && panel && typeof panel.open === "function") {
          try {
            const currentPanel = typeof panel.current === "function" ? panel.current() : null
            if (currentPanel && currentPanel.name === SETTINGS_PANEL) return
          } catch {
            // panel.current is optional
          }
          if (panel.open(SETTINGS_PANEL, { presentation: "fullscreen" })) return
          if (panel.open(SETTINGS_PANEL, { presentation: "panel" })) return
        }
        context?.ui?.router?.navigate?.({
          type: "plugin",
          name: SETTINGS_PANEL,
          data: { returnRoute: returnRouteOf(route) },
        })
      } catch {
        // Navigation failures are non-fatal; /purge commands stay available.
      }
    }

    const mainRows = createMemo(() => buildMainRows(currentModel(), t))
    const previewRows = createMemo(() => buildPreviewRows(currentModel(), previewExpanded(), t))
    const policyRows = createMemo(() => {
      const currentDraft = draft()
      if (!currentDraft) return []
      return buildPolicyRows(currentDraft, policyCtrl.mergedPickModels(currentDraft), t)
    })
    const redteamConfigRows = createMemo(() =>
      buildRedteamConfigRows(
        currentModel().card.redteam,
        {
          ...redteamConfig(),
          backLabelKey: redteamConfigReturnTo() === "redteam" ? "purge.redteam.backToData" : "purge.redteam.back",
        },
        t,
      ),
    )
    const redteamRows = createMemo(() => {
      const data = redteamData()
      const overview = data.overview
      return buildRedteamRows(
        {
          loaded: data.loaded,
          loading: data.loading,
          error: data.error,
          kind: data.kind,
          query: data.query,
          filterEditing: data.filterEditing,
          detailId: data.detailId,
          engagement: overview?.engagement ?? "default",
          engagements: overview?.engagements ?? [],
          counts: overview?.counts ?? {},
          list: data.list ?? { items: [], total: 0, limit: data.limit, offset: data.offset },
          env: data.env,
          redteam: currentModel().card.redteam,
          toolsExpanded: data.toolsExpanded === true,
          toolsShowAll: data.toolsShowAll === true,
          totalUnfiltered: data.unfilteredTotal,
        },
        t,
      )
    })

    function currentRows() {
      if (screen() === "preview") return previewRows()
      if (screen() === "policy") return policyRows()
      if (screen() === "redteam-config") return redteamConfigRows()
      if (screen() === "redteam") return redteamRows()
      return mainRows()
    }

    function selected() {
      return ensureSelection(currentRows(), selectedId())
    }

    function closeSettings() {
      redteamCtrl.dispose()
      setScreen("main")
      setDraft(null)
      setRuleErrorKey("")
      setPreviewExpanded("")
      setSelectedId("status-preview")
      setRedteamConfigReturnTo("main")
      setRedteamConfig(initialRedteamConfig())
      setRedteamData(initialRedteamData())
    }

    function closeAndDismiss() {
      closeSettings()
      try {
        if (typeof activeClose === "function") activeClose()
      } catch {
        // Closing host panel/route is best-effort.
      }
    }

    async function resetDefaults() {
      const wasRedteamOn = currentModel().card.redteam?.enabled === true
      const status = await runRpc(
        "resetSettings",
        {},
        wasRedteamOn
          ? { key: "purge.toast.redteamDisabled", vars: {}, variant: "info" }
          : { key: "purge.toast.saved", vars: {}, variant: "success" },
      )
      if (status && !disposed) setSelectedId("default-enabled")
    }

    function activateMainRow(row: any) {
      if (row.kind === "close") {
        closeAndDismiss()
        return
      }
      if (row.kind === "preview") {
        policyCtrl.openPreview()
        return
      }
      if (row.kind === "redteamData") {
        redteamCtrl.openRedteam()
        return
      }
      if (busy()) return
      if (row.kind === "resetProject") {
        void runRpc("resetProjectEnabled", {}, { key: "purge.toast.reset", vars: {}, variant: "success" })
        return
      }
      const model = currentModel()
      const defaults = model.card.defaults
      if (row.kind === "defaultEnabled") {
        void runRpc("setSettings", { defaultEnabled: defaults.enabled !== true }, { key: "purge.toast.saved", vars: {}, variant: "success" })
        return
      }
      if (row.kind === "layer") {
        if (row.locked) return
        void runRpc(
          "setSettings",
          { layers: { [row.layerId]: defaults.layers[row.layerId] !== true } },
          { key: "purge.toast.saved", vars: {}, variant: "success" },
        )
        return
      }
      if (row.kind === "reset") {
        void resetDefaults()
        return
      }
      if (row.kind === "policy") {
        policyCtrl.openPolicyEditor()
        return
      }
      if (row.kind === "redteamMode") {
        const next = model.card.redteam?.enabled !== true
        void runRpc(
          "setSettings",
          { redteam: redteamEnablePatch(next, model.card.redteam) },
          {
            key: next ? "purge.toast.redteamEnabled" : "purge.toast.redteamDisabled",
            vars: {},
            variant: next ? "success" : "info",
          },
        )
        return
      }
      if (row.kind === "redteamConfig") {
        redteamCtrl.openRedteamConfig()
      }
    }

    function activateRow(row: any) {
      if (!row) return
      if (screen() === "preview") policyCtrl.activatePreviewRow(row)
      else if (screen() === "policy") policyCtrl.activatePolicyRow(row)
      else if (screen() === "redteam-config") redteamCtrl.activateRedteamConfigRow(row)
      else if (screen() === "redteam") redteamCtrl.activateRedteamRow(row)
      else activateMainRow(row)
    }

    function focusSelf() {
      try {
        const panel = activePanel
        if (panel && panel.focused === false && typeof panel.focus === "function") panel.focus()
      } catch {
        // Host focus is best-effort.
      }
    }

    function clickRow(row: any) {
      focusSelf()
      try {
        setSelectedId(row.id)
      } catch {}
      activateRow(row)
    }

    function handleKey(action: string) {
      if (disposed || promptBusy) return
      if (screen() === "redteam" && redteamData().filterEditing) return
      if (screen() === "redteam-config" && redteamConfig().searchEditing) return
      if (action === "escape") {
        if (screen() === "preview") policyCtrl.closePreview()
        else if (screen() === "policy") {
          const cur = draft()
          if (cur && cur.mode === "pick" && String(cur.query ?? "").length > 0) {
            const next = { ...cur, query: "" }
            setDraft(next)
            policyCtrl.syncPickSelection(next)
            return
          }
          policyCtrl.closePolicyEditor()
        } else if (screen() === "redteam-config") {
          if (redteamCtrl.clearRedteamSkillSearch()) return
          redteamCtrl.closeRedteamConfig()
        } else if (screen() === "redteam") {
          if (redteamCtrl.clearRedteamFilter()) return
          redteamCtrl.closeRedteam()
        } else closeAndDismiss()
        return
      }
      const rows = currentRows()
      if (rows.length === 0) return
      if (action === "up" || action === "down" || action === "left" || action === "right" || action === "pageup" || action === "pagedown") {
        const next = selectionAfterKey(rows, selected(), action, { page: 8 })
        if (next) setSelectedId(next)
        return
      }
      if (action === "return" || action === "space") {
        if (action === "space" && screen() === "policy" && draft()?.mode === "pick") {
          const cur = draft()
          const next = appendPickQuery(cur, " ")
          if (next !== cur) {
            setDraft(next)
            policyCtrl.syncPickSelection(next)
          }
          return
        }
        const current = selected()
        const row = rows.find((item: any) => item.id === current) ?? rows[0]
        if (!row) return
        if (row.disabled === true && screen() === "redteam") return
        setSelectedId(row.id)
        activateRow(row)
      }
    }

    function currentWidth() {
      try {
        const numeric = Number(activePanel?.width)
        if (Number.isFinite(numeric) && numeric >= 1) return numeric
      } catch {}
      try {
        const columns = Number(process?.stdout?.columns)
        if (Number.isFinite(columns) && columns >= 1) return columns
      } catch {}
      return 80
    }

    const theme = createTuiTheme(context)
    const views = createTuiViews({
      t,
      theme,
      currentWidth,
      currentDir,
      currentModel,
      currentRows,
      mainRows,
      previewRows,
      previewExpanded,
      redteamConfigRows,
      redteamRows,
      draft,
      catalog,
      ruleErrorKey,
      redteamConfig,
      redteamData,
      selected,
      clickRow,
    })

    function KeyLayer() {
      let disposeLayer: any = null
      let releaseMode: any = null
      let pushedMode = false
      try {
        const keymap = context?.keymap
        if (!keymap || typeof keymap.layer !== "function") return null
        try {
          if (keymap.mode && typeof keymap.mode.push === "function") {
            const released = keymap.mode.push("modal")
            pushedMode = true
            if (typeof released === "function") releaseMode = released
            else if (typeof keymap.mode.pop === "function") {
              releaseMode = () => {
                try {
                  keymap.mode.pop()
                } catch {}
              }
            }
          }
        } catch {
          pushedMode = false
          releaseMode = null
        }
        const commands = KEY_SPECS.map((spec) => ({
          bind: spec.bind,
          title: spec.action === "escape" ? t("purge.host.tui.close") : spec.title,
          group: t("purge.app.label"),
          run() {
            try {
              handleKey(spec.action)
            } catch {}
          },
        }))
        const spec = () => ({
          ...(pushedMode ? { mode: "modal" } : {}),
          enabled:
            !promptActive() &&
            !(screen() === "redteam" && currentModel().card.redteam?.enabled !== false && redteamData().filterEditing) &&
            !(screen() === "redteam-config" && redteamConfig().searchEditing),
          commands,
        })
        disposeLayer = keymap.layer(spec)
        keyLayerRegistered = Boolean(disposeLayer)
      } catch {
        disposeLayer = null
        keyLayerRegistered = false
      }
      onCleanup(() => {
        keyLayerRegistered = false
        try {
          if (typeof disposeLayer === "function") disposeLayer()
          else if (typeof disposeLayer?.dispose === "function") disposeLayer.dispose()
        } catch {}
        try {
          if (typeof releaseMode === "function") releaseMode()
        } catch {}
      })
      return null
    }

    function SettingsBody(props: any) {
      activePanel = props?.panel ?? null
      activeClose = typeof props?.close === "function" ? props.close : null
      onMount(() => {
        try {
          if (activePanel && activePanel.focused === false && typeof activePanel.focus === "function") {
            activePanel.focus()
          }
        } catch {}
      })
      onCleanup(() => {
        try {
          if (activePanel === (props?.panel ?? null)) {
            activePanel = null
            activeClose = null
          }
          closeSettings()
        } catch {}
      })
      try {
        useKeyboard((key: any) => {
          try {
            if (!key || typeof key.name !== "string" || promptBusy) return
            const prevent = () => {
              if (typeof key.preventDefault === "function") key.preventDefault()
              if (typeof key.stopPropagation === "function") key.stopPropagation()
            }
            if (screen() === "redteam-config") {
              if (redteamConfig().searchEditing) {
                dispatchInlineTextKey(key, prevent, {
                  onEscape: redteamCtrl.cancelRedteamSkillSearch,
                  onEnter: redteamCtrl.commitRedteamSkillSearch,
                  onClear: () => redteamCtrl.editRedteamSkillSearch("clear"),
                  onBackspace: () => redteamCtrl.editRedteamSkillSearch("backspace"),
                  onAppend: (text) => redteamCtrl.editRedteamSkillSearch("append", text),
                })
                return
              }
              const text = keyPrintableText(key)
              if (text.toLowerCase() === "f" || text === "/") {
                prevent()
                redteamCtrl.startRedteamSkillSearch()
              }
              return
            }
            if (screen() === "redteam") {
              if (currentModel().card.redteam?.enabled === false) return
              const data = redteamData()
              if (data.filterEditing) {
                dispatchInlineTextKey(key, prevent, {
                  onEscape: redteamCtrl.cancelRedteamFilter,
                  onEnter: redteamCtrl.commitRedteamFilter,
                  onClear: () => redteamCtrl.editRedteamQuery("clear"),
                  onBackspace: () => redteamCtrl.editRedteamQuery("backspace"),
                  onAppend: (text) => redteamCtrl.editRedteamQuery("append", text),
                })
                return
              }
              const text = keyPrintableText(key)
              if (text.toLowerCase() === "f" || text === "/") {
                prevent()
                redteamCtrl.startRedteamFilter()
              } else if (text.toLowerCase() === "a") {
                prevent()
                setRedteamData({ ...data, toolsShowAll: !data.toolsShowAll })
              }
              return
            }
            if (screen() !== "policy") return
            const current = draft()
            if (key.name === "escape" && !keyLayerRegistered) {
              prevent()
              if (current && current.mode === "pick" && String(current.query ?? "").length > 0) {
                const next = { ...current, query: "" }
                setDraft(next)
                policyCtrl.syncPickSelection(next)
                return
              }
              policyCtrl.closePolicyEditor()
              return
            }
            if (!current || current.mode !== "pick") return
            const updatePickDraft = (next: any) => {
              if (next !== current) {
                setDraft(next)
                policyCtrl.syncPickSelection(next)
              }
            }
            dispatchInlineTextKey(key, prevent, {
              onClear: () => {
                if (String(current.query ?? "").length > 0) updatePickDraft({ ...current, query: "" })
              },
              onBackspace: () => updatePickDraft(backspacePickQuery(current)),
              onAppend: (text) => updatePickDraft(appendPickQuery(current, text)),
            })
          } catch {}
        })
      } catch {}

      const rootWidth = () => layoutForWidth(currentWidth()).width
      return (
        <box
          id="opencode-purge-settings"
          flexDirection="column"
          flexGrow={1}
          width="100%"
          onMouseUp={() => focusSelf()}
        >
          <KeyLayer />
          <scrollbox
            flexGrow={1}
            flexShrink={1}
            minHeight={0}
            width="100%"
            horizontalScrollbarOptions={{ visible: false }}
            verticalScrollbarOptions={{ visible: false }}
            contentOptions={{ alignItems: "center" }}
          >
            <box width={rootWidth()} maxWidth="100%" flexDirection="column" gap={0} flexShrink={0}>
              <box height={1} flexShrink={0} />
              {screen() === "preview"
                ? views.renderPreviewView()
                : screen() === "policy"
                  ? views.renderPolicyView()
                  : screen() === "redteam-config"
                    ? views.renderRedteamConfigView()
                    : screen() === "redteam"
                      ? views.renderRedteamView()
                      : views.renderMainView()}
            </box>
          </scrollbox>
        </box>
      )
    }

    function SettingsScreen(props: any) {
      trackSession(props?.panel?.sessionID)
      const open = () => {
        try {
          return props?.panel ? props.panel.name === SETTINGS_PANEL : true
        } catch {
          return false
        }
      }
      return (
        <Show when={open()}>
          <SettingsBody panel={props?.panel ?? null} close={props?.close} />
        </Show>
      )
    }

    function renderFooter(props: any) {
      trackSession(props?.sessionID)
      const status = () => currentModel().card.status
      const stateText = () => t(`purge.state.${status().state}`)
      const suffixText = () => {
        const suffix = status().suffix
        return suffix ? t(`purge.suffix.${suffix}`) : ""
      }
      const label = () => `${t("purge.app.label")} · ${suffixText() || stateText()}`
      return (
        <box id="opencode-purge-tui-entry" flexDirection="row" gap={1} flexShrink={0} onMouseUp={() => openSettings()}>
          <text fg={theme.statusDotColor(status().dot)}>{label()}</text>
        </box>
      )
    }

    try {
      rpc = context?.client?.rpc?.(PurgeRpc) ?? null
    } catch {
      rpc = null
    }
    let offEvents: any = null
    try {
      if (rpc?.events && typeof rpc.events.on === "function") {
        offEvents = rpc.events.on("status", (event: any) => {
          if (disposed) return
          try {
            const data =
              event?.data && typeof event.data === "object"
                ? event.data
                : event && typeof event === "object"
                  ? event
                  : {}
            const eventDir = typeof data.directory === "string" ? data.directory.trim() : ""
            const localDir = currentDir().trim()
            if (eventDir && localDir && normalizeDirectoryPath(eventDir) !== normalizeDirectoryPath(localDir)) {
              return
            }
            const requested = typeof data.sessionID === "string" ? data.sessionID.trim() : ""
            const fromThisSession = !requested || (badgeSessionID !== "" && requested === badgeSessionID)
            const topics = Array.isArray(data.topics) ? data.topics : []
            if (data.action === "open-settings") {
              if (fromThisSession) openSettings()
              else void refresh()
            } else {
              void refresh()
              const onlyAttempt = topics.length > 0 && topics.every((topic: any) => topic === "attempt")
              if (!onlyAttempt) {
                redteamCtrl.scheduleEventReload({ includeEnv: topics.includes("redteam-env") })
              }
            }
            if (data.toast && fromThisSession) showToast(data.toast)
          } catch {}
        })
      }
    } catch {}
    let offConnected: any = null
    try {
      if (typeof context?.data?.on === "function") {
        offConnected = context.data.on("server.connected", () => {
          if (disposed) return
          void refresh()
          if (screen() === "redteam") void redteamCtrl.loadRedteam({ includeEnv: true })
        })
      }
    } catch {}
    let disposeGlobalCommands: any = null
    try {
      if (typeof context?.keymap?.layer === "function") {
        disposeGlobalCommands = context.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: "opencode-purge.command",
              title: t("purge.app.label"),
              description: t("purge.host.commandDesc"),
              group: t("purge.app.label"),
              palette: true,
              slash: { name: "purge", arguments: true },
              async run(rawArgs: unknown) {
                try {
                  await runSlashCommand(rawArgs)
                } catch {}
              },
            },
          ],
        }))
      }
    } catch {}
    let disposeSlot: any = null
    let disposePanelSlot: any = null
    let disposeRoute: any = null
    try {
      if (typeof context?.ui?.slot === "function") {
        disposeSlot = context.ui.slot({ append: "sidebar.footer", render: renderFooter })
        disposePanelSlot = context.ui.slot({
          append: "session.panel",
          render: (panel: any) => (
            <SettingsScreen
              panel={panel}
              close={() => {
                try {
                  panel?.close?.()
                } catch {}
              }}
            />
          ),
        })
      }
    } catch {}
    try {
      if (typeof context?.ui?.router?.register === "function") {
        disposeRoute = context.ui.router.register({
          name: SETTINGS_PANEL,
          render: (routeProps: any) => (
            <box id="opencode-purge-settings-route" flexGrow={1} width="100%" flexDirection="column">
              <SettingsScreen
                panel={null}
                close={() => {
                  try {
                    const back = routeProps?.data?.returnRoute
                    context?.ui?.router?.navigate?.(back ?? { type: "home" })
                  } catch {}
                }}
              />
            </box>
          ),
        })
      }
    } catch {}
    void refresh()

    return () => {
      disposed = true
      redteamCtrl.dispose()
      for (const dispose of [
        disposeRoute,
        disposePanelSlot,
        disposeSlot,
        disposeGlobalCommands,
        offEvents,
        offConnected,
      ]) {
        try {
          if (typeof dispose === "function") dispose()
          else if (typeof dispose?.dispose === "function") dispose.dispose()
        } catch {}
      }
    }
  },
}
