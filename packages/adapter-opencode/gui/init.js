// Desktop GUI adapter for OpenCode V2 (contract 1.22+).
// Thin window lifecycle controller over the server RPC contract, shared
// purge-core.js bundle, and modular page/controller modules.

"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const core = require("./purge-core.js")
const {
  DOT_FILL,
  probeMemoSignature,
  rpcPayload,
  statusMemoSignature,
  themeLook,
  withdrawHandle,
  withTimeout,
} = require("./ui-helpers.js")
const { createPolicyController } = require("./policy-controller.js")
const { renderPolicyEditorPage } = require("./policy-page.js")
const { renderPreviewPage } = require("./preview-page.js")
const { renderMainSettingsPage } = require("./settings-cards.js")
const {
  renderRedteamConfigPage,
  renderRedteamPanel,
} = require("./redteam-views.js")
const {
  createRedteamController,
  initialRedteamState,
} = require("./redteam-controller.js")

const RPC_ID = "opencode-purge"
const SETTINGS_PAGE_ID = "opencode-purge"
const REDTEAM_PANEL_ID = "redteam-data"
const REDTEAM_DIALOG_ID = "redteam-fullscreen"
const EVENT_PREFIX = "rpc.opencode-purge."

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Toast = ctx.GetService("Toast")
  const I18n = ctx.GetService("I18n")
  const optionalService = (name) => {
    try {
      return ctx.GetService(name) || null
    } catch {
      return null
    }
  }
  const Layout = optionalService("Layout")
  const Models = optionalService("Models")
  const System = optionalService("System")
  const Dialog = optionalService("Dialog")
  const changed = ctx.CreateSignal()

  const state = {
    loaded: false,
    live: true,
    error: false,
    status: null,
    probe: null,
    expanded: "",
    previewOpen: false,
    policyOpen: false,
    policyDraft: null,
    redteamConfigOpen: false,
    redteamExpanded: {},
    redteam: initialRedteamState(0),
  }
  let lastProps = {}
  let lastSession = ""
  let lastDirKey = null
  let inflight = 0
  let refreshInFlight = false
  let settingsBusy = false
  let firstRunShown = false
  let editors = null
  let lastPageRefresh = 0
  let localeVersion = 0
  let hasRedteamDialog = false

  const T = (key, vars) => {
    try {
      return I18n.T(key, vars)
    } catch {
      return key
    }
  }

  function toastKey(key, vars, variant) {
    try {
      const spec = core.resolveToast((name, values) => T(name, values), { key, vars, variant })
      if (spec.variant === "success") Toast.Success(spec.title, spec.message)
      else if (spec.variant === "error") Toast.Error(spec.title, spec.message)
      else Toast.Show({ title: spec.title, description: spec.message, variant: "default", duration: 5 })
    } catch {
      // Toast failures must never break the window.
    }
  }

  function toastEventDescriptor(descriptor) {
    if (!descriptor || typeof descriptor !== "object" || typeof descriptor.key !== "string") return false
    toastKey(descriptor.key, descriptor.vars ?? {}, descriptor.variant)
    return true
  }

  function currentModel() {
    return core.buildViewModel({
      status: state.status ?? {},
      probe: state.probe,
      error: state.error || !state.live,
    })
  }

  function normalizeDirKey(value) {
    if (typeof value !== "string") return ""
    const trimmed = value.trim()
    if (!trimmed) return ""
    const slash = trimmed.replace(/\\/g, "/")
    if (/^[A-Za-z]:\/+$/.test(slash)) return `${slash[0].toLowerCase()}:/`
    if (slash === "/") return "/"
    const stripped = slash.replace(/\/+$/, "")
    if (/^[A-Za-z]:(?:\/|$)/.test(stripped) || stripped.startsWith("//")) return stripped.toLowerCase()
    return stripped
  }

  function formatRpcError(message) {
    const text = String(message ?? "").trim()
    if (text === "RPC timeout") return T("purge.error.rpcTimeout")
    return text
  }

  function mergeLocationProps(props) {
    if (!props || (typeof props.directory !== "string" && typeof props.server !== "string")) return
    lastProps = {
      ...lastProps,
      ...(typeof props.directory === "string" ? { directory: props.directory } : {}),
      ...(typeof props.server === "string" && props.server ? { server: props.server } : {}),
    }
  }

  function invalidate() {
    inflight += 1
    redteamCtrl.invalidate()
    state.loaded = false
    state.error = false
    state.status = null
    state.probe = null
    state.expanded = ""
    state.previewOpen = false
    state.policyOpen = false
    state.policyDraft = null
    state.redteamConfigOpen = false
    state.redteamExpanded = {}
    state.redteam = initialRedteamState((state.redteam?.revision ?? 0) + 1, (state.redteam?.envRevision ?? 0) + 1)
    for (const key of ["redteamQuery", "redteamQueryDialog", "redteamSkillSearch", "redteamTargetName", "redteamTargetScope", "redteamEnvValue"]) {
      if (editors?.[key]) {
        editors[key].text = ""
        try {
          editors[key].editor?.SetText?.("")
        } catch {}
      }
    }
  }

  function rpcOptions() {
    return { directory: lastProps?.directory, server: lastProps?.server }
  }

  async function fetchProbe() {
    try {
      const input = lastSession ? { sessionID: lastSession } : {}
      const res = await withTimeout(Server.RpcAsync(RPC_ID, "probe", input, rpcOptions()))
      return rpcPayload(res)
    } catch {
      return null
    }
  }

  async function refresh() {
    const request = ++inflight
    refreshInFlight = true
    try {
      const res = await withTimeout(Server.RpcAsync(RPC_ID, "status", {}, rpcOptions()))
      if (request !== inflight) return
      const status = rpcPayload(res)
      if (!status) {
        state.live = false
        state.error = true
        changed.Fire()
        return
      }
      const probe = await fetchProbe()
      if (request !== inflight) return
      state.status = status
      state.probe = probe
      state.error = false
      state.live = true
      state.loaded = true
      if (status.redteam?.enabled !== true && state.redteamConfigOpen) {
        state.redteamConfigOpen = false
        state.redteamExpanded = {}
      }
      policyCtrl.reconcilePolicy(status.modelPolicy)
      if (!firstRunShown) {
        firstRunShown = true
        if (status.enabled === true) toastKey("purge.toast.firstRun", {}, "info")
      }
      changed.Fire()
    } catch {
      if (request !== inflight) return
      state.live = false
      state.error = true
      changed.Fire()
    } finally {
      if (request === inflight) refreshInFlight = false
    }
  }

  async function runRpc(method, input, toastName, variant) {
    if (settingsBusy) return null
    settingsBusy = true
    const request = ++inflight
    changed.Fire()
    try {
      const res = await withTimeout(Server.RpcAsync(RPC_ID, method, input, rpcOptions()))
      if (request !== inflight) return null
      const payload = rpcPayload(res)
      if (!payload) {
        toastKey("purge.toast.error", { message: formatRpcError(res?.error) }, "error")
        return null
      }
      const probe = await fetchProbe()
      if (request !== inflight) return null
      state.status = payload
      state.error = false
      state.live = true
      state.loaded = true
      state.probe = probe
      if (payload.redteam?.enabled !== true && state.redteamConfigOpen) {
        state.redteamConfigOpen = false
        state.redteamExpanded = {}
      }
      policyCtrl.reconcilePolicy(payload.modelPolicy)
      if (toastName) toastKey(toastName, {}, variant ?? "success")
      return payload
    } catch (error) {
      if (request === inflight) {
        toastKey("purge.toast.error", { message: formatRpcError(error?.message ?? error) }, "error")
      }
      return null
    } finally {
      settingsBusy = false
      changed.Fire()
    }
  }

  function openSettings() {
    try {
      if (Layout && typeof Layout.OpenSettings === "function") Layout.OpenSettings(SETTINGS_PAGE_ID)
    } catch {}
  }

  function canCopyText() {
    return Boolean(System && typeof System.CopyText === "function")
  }

  function copyLayerText(layer) {
    if (!canCopyText() || !layer) return
    try {
      System.CopyText(layer.text)
      Toast.Success(T("purge.card.preview.copy"), T(core.layerTitleKey(layer.id)))
    } catch {}
  }

  function copyPlainText(text, toastKeyName, vars = {}) {
    if (!canCopyText() || !text) return
    try {
      System.CopyText(String(text))
      toastKey(toastKeyName, vars, "success")
    } catch {}
  }

  const redteamCtrl = createRedteamController({
    core,
    T,
    state,
    changed,
    Server,
    Dialog,
    Layout,
    RPC_ID,
    REDTEAM_PANEL_ID,
    REDTEAM_DIALOG_ID,
    rpcOptions,
    withTimeout,
    rpcPayload,
    ensureEditors,
    toastKey,
    copyPlainText,
    runRpc,
    openSettings,
    currentModel,
    isSettingsBusy: () => settingsBusy,
    getLastSession: () => lastSession,
  })
  const redteamActions = redteamCtrl.actions

  const policyCtrl = createPolicyController({
    core,
    state,
    changed,
    Models,
    ensureEditors,
    fetchProbe,
    refresh,
    getInflight: () => inflight,
    runRpc,
    toastKey,
    copyLayerText,
    currentModel,
    isSettingsBusy: () => settingsBusy,
  })

  function createHostEditor(initial = "") {
    if (typeof ctx.CreateEditor !== "function") return null
    try {
      const ed = ctx.CreateEditor(String(initial ?? ""))
      if (ed && typeof ed === "object" && typeof ed.Text === "function") return ed
    } catch {}
    return null
  }

  function readEditorText(entry, signalArg) {
    if (typeof signalArg === "string") return signalArg
    try {
      if (entry?.editor && typeof entry.editor.Text === "function") {
        return String(entry.editor.Text() ?? "")
      }
    } catch {}
    return ""
  }

  function clearEditorEntry(entry) {
    if (!entry) return
    entry.text = ""
    try {
      entry.editor?.SetText?.("")
    } catch {}
  }

  function connectEditorKey(entry, onKey) {
    try {
      if (entry?.editor?.KeyPressed && typeof entry.editor.KeyPressed.Connect === "function") {
        entry.editor.KeyPressed.Connect((key) => {
          try {
            onKey(String(key ?? ""))
          } catch {}
        })
      }
    } catch {}
  }

  function ensureEditors() {
    if (editors) return editors
    const make = (initial, { notifyRender = true, connectChanged = true } = {}) => {
      const entry = { editor: createHostEditor(initial), text: "" }
      entry.text = readEditorText(entry)
      if (connectChanged) {
        try {
          if (entry.editor?.Changed && typeof entry.editor.Changed.Connect === "function") {
            entry.editor.Changed.Connect((arg) => {
              entry.text = readEditorText(entry, arg)
              if (notifyRender) changed.Fire()
            })
          }
        } catch {}
      }
      return entry
    }
    editors = {
      search: make(""),
      include: make(""),
      exclude: make(""),
      redteamQuery: make("", { connectChanged: false }),
      redteamSkillSearch: make(""),
      redteamTargetName: make(""),
      redteamQueryDialog: make("", { connectChanged: false }),
      redteamEnvValue: make(""),
      redteamTargetScope: make(""),
    }
    for (const key of ["redteamQuery", "redteamQueryDialog"]) {
      const entry = editors[key]
      const siblingKey = key === "redteamQuery" ? "redteamQueryDialog" : "redteamQuery"
      try {
        if (entry.editor?.Changed && typeof entry.editor.Changed.Connect === "function") {
          entry.editor.Changed.Connect((arg) => {
            const next = readEditorText(entry, arg)
            entry.text = next
            const sibling = editors[siblingKey]
            if (sibling && sibling.text !== next) {
              sibling.text = next
              try {
                sibling.editor?.SetText?.(next)
              } catch {}
            }
            if (next === state.redteam.query) return
            state.redteam.query = next
            state.redteam.offset = 0
            state.redteam.detailId = null
            redteamCtrl.scheduleRedteamReload()
          })
        }
      } catch {}
      connectEditorKey(entry, (k) => {
        if (k === "Escape") redteamCtrl.clearRedteamFilter()
      })
    }
    connectEditorKey(editors.redteamTargetName, (k) => {
      if (k === "Escape") redteamCtrl.closeTargetMode()
    })
    connectEditorKey(editors.redteamTargetScope, (k) => {
      if (k === "Escape") redteamCtrl.closeTargetMode()
    })
    connectEditorKey(editors.redteamEnvValue, (k) => {
      if (k === "Escape") redteamCtrl.closeEnvEdit()
    })
    for (const key of ["search", "include", "exclude", "redteamSkillSearch"]) {
      const entry = editors[key]
      connectEditorKey(entry, (k) => {
        if (k === "Escape" && entry.text.length > 0) {
          clearEditorEntry(entry)
          changed.Fire()
        }
      })
    }
    return editors
  }
  // Create editors eagerly during defineWindow(ctx) setup so hosts that restrict
  // CreateEditor to setup time initialize them cleanly before the first render.
  ensureEditors()

  function isWideRedteamLayout(fullscreen, props) {
    if (fullscreen) return true
    const width = Number(props?.width ?? 0)
    return !Number.isFinite(width) || width === 0 || width >= 600
  }

  function renderRedteamSurface(view, props, { fullscreen = false } = {}) {
    mergeLocationProps(props)
    redteamCtrl.ensureRedteamLoaded()
    return renderRedteamPanel({
      ui,
      core,
      T,
      view,
      props,
      localeVersion,
      fullscreen,
      wide: isWideRedteamLayout(fullscreen, props),
      state,
      model: currentModel(),
      settingsBusy,
      hasRedteamDialog,
      canCopyText,
      ensureEditors,
      actions: redteamActions,
    })
  }

  let redteamPanelHandle = null
  let redteamDialogHandle = null
  let redteamCommandHandle = null
  function registerRedteamPanel() {
    if (typeof ctx.AddPanel === "function") {
      withdrawHandle(redteamPanelHandle)
      try {
        redteamPanelHandle = ctx.AddPanel({
          id: REDTEAM_PANEL_ID,
          title: T("purge.redteam.data.title"),
          description: "",
          icon: "shield",
          width: 420,
          render: (view, props) => renderRedteamSurface(view, props, { fullscreen: false }),
        })
      } catch {
        redteamPanelHandle = null
      }
    }
    hasRedteamDialog = false
    if (typeof ctx.AddDialog === "function") {
      withdrawHandle(redteamDialogHandle)
      try {
        redteamDialogHandle = ctx.AddDialog({
          id: REDTEAM_DIALOG_ID,
          title: T("purge.redteam.data.title"),
          size: "fullscreen",
          render: (view, props) => renderRedteamSurface(view, props, { fullscreen: true }),
        })
        hasRedteamDialog = Boolean(Dialog && typeof Dialog.Open === "function")
      } catch {
        redteamDialogHandle = null
        hasRedteamDialog = false
      }
    }
    if (typeof ctx.AddCommand === "function") {
      withdrawHandle(redteamCommandHandle)
      try {
        redteamCommandHandle = ctx.AddCommand({
          id: REDTEAM_PANEL_ID,
          title: `${T("purge.app.label")}: ${T("purge.redteam.data.title")}`,
          run: () => redteamCtrl.openRedteamData(),
        })
      } catch {
        redteamCommandHandle = null
      }
    }
  }
  registerRedteamPanel()

  let settingsPageHandle = null
  function registerSettingsPage() {
    if (typeof ctx.AddSettingsPage !== "function") return
    withdrawHandle(settingsPageHandle)
    settingsPageHandle = ctx.AddSettingsPage({
      id: SETTINGS_PAGE_ID,
      icon: "shield",
      title: T("purge.app.label"),
      entries: [
        {
          id: "opencode-purge-settings-entry",
          title: T("purge.app.label"),
          keywords: T("purge.host.settingsKeywords"),
        },
      ],
      render: (view, props) => {
        mergeLocationProps(props)
        if (!state.loaded && !state.error && !refreshInFlight) {
          const now = Date.now()
          if (now - lastPageRefresh > 800) {
            lastPageRefresh = now
            void refresh()
          }
        }
        const look = themeLook(view, localeVersion)
        if (state.policyOpen) {
          return renderPolicyEditorPage({
            ui,
            core,
            T,
            view,
            localeVersion,
            model: currentModel(),
            draft: policyCtrl.currentDraft(),
            settingsBusy,
            modelCatalog: policyCtrl.modelCatalog,
            ensureEditors,
            actions: policyCtrl.policyActions,
          })
        }
        if (state.redteamConfigOpen) {
          return renderRedteamConfigPage({
            ui,
            core,
            T,
            view,
            localeVersion,
            model: currentModel(),
            redteamExpanded: state.redteamExpanded,
            settingsBusy,
            ensureEditors,
            actions: redteamActions,
          })
        }
        if (state.previewOpen) {
          return view.Memo(
            "opencode-purge-preview-page",
            JSON.stringify({
              look,
              loaded: state.loaded,
              live: state.live,
              error: state.error,
              probe: probeMemoSignature(state.probe),
              expanded: state.expanded,
            }),
            () =>
              renderPreviewPage({
                ui,
                core,
                T,
                view,
                model: currentModel(),
                expanded: state.expanded,
                canCopyText,
                actions: policyCtrl.previewActions,
              }),
          )
        }
        return view.Memo(
          "opencode-purge-settings-page",
          JSON.stringify({
            look,
            loaded: state.loaded,
            live: state.live,
            error: state.error,
            busy: settingsBusy,
            status: statusMemoSignature(state.status),
            probe: probeMemoSignature(state.probe),
            directory: lastProps?.directory ?? "",
          }),
          () =>
            renderMainSettingsPage({
              ui,
              core,
              T,
              view,
              model: currentModel(),
              directory: lastProps?.directory ?? "",
              settingsBusy,
              refresh,
              runRpc,
              openPreviewPage: policyCtrl.openPreviewPage,
              openPolicyEditor: policyCtrl.openPolicyEditor,
              redteamActions,
            }),
        )
      },
    })
  }
  registerSettingsPage()

  try {
    if (I18n?.Changed && typeof I18n.Changed.Connect === "function") {
      I18n.Changed.Connect(() => {
        localeVersion += 1
        registerSettingsPage()
        registerRedteamPanel()
        changed.Fire()
      })
    }
  } catch {}

  function sameProject(event) {
    const eventServer = typeof event?.server === "string" ? event.server.trim() : ""
    const myServer = typeof lastProps?.server === "string" ? lastProps.server.trim() : ""
    if (eventServer && myServer && eventServer !== myServer) return false
    const directory = event?.location?.directory || event?.data?.directory
    if (!directory || !lastProps?.directory) return true
    return normalizeDirKey(directory) === normalizeDirKey(lastProps.directory)
  }

  function sameSession(event) {
    const data = event?.data && typeof event.data === "object" ? event.data : {}
    const requested = typeof data.sessionID === "string" ? data.sessionID.trim() : ""
    if (!requested) return true
    return lastSession !== "" && requested === lastSession
  }

  Server.OnEvent(EVENT_PREFIX, { allServers: true }).Connect((event) => {
    if (!sameProject(event)) return
    const data = event?.data && typeof event.data === "object" ? event.data : {}
    const topics = Array.isArray(data.topics) ? data.topics : []
    const mine = sameSession(event)
    if (data.action === "open-settings") {
      if (mine) openSettings()
      else void refresh()
    } else {
      void refresh()
      const onlyAttempt = topics.length > 0 && topics.every((topic) => topic === "attempt")
      if (!onlyAttempt) {
        redteamCtrl.scheduleEventReload({ includeEnv: topics.includes("redteam-env") })
      }
    }
    if (data.toast && mine) toastEventDescriptor(data.toast)
  })

  Server.Connected.Connect(() => {
    void refresh()
    if (state.redteam.loaded || state.redteam.loading || state.redteam.error) {
      void redteamCtrl.loadRedteamData({ silent: true, includeEnv: true })
    }
  })

  try {
    if (typeof ctx.AddSlot === "function") {
      ctx.AddSlot({
        id: "redteam-sidebar",
        at: "sidebar.section",
        render: (view, props) => {
          mergeLocationProps(props)
          if (!state.loaded && !state.error && !refreshInFlight) void refresh()
          const enabled = state.status?.redteam?.enabled === true
          return view.Memo(
            "opencode-purge-redteam-sidebar",
            `${themeLook(view, localeVersion)}:${enabled}`,
            () => {
              if (!enabled) return ui.col({ key: "opencode-purge-redteam-sidebar-hidden" }, [])
              return ui.row(
                {
                  key: "opencode-purge-redteam-sidebar-entry",
                  role: "button",
                  label: T("purge.redteam.data.title"),
                  w: "full",
                  h: 28,
                  px: 8,
                  gap: 8,
                  radius: 6,
                  align: "center",
                  hover: "surface-hover",
                  hoverTransition: "instant",
                  onPress: view.Handler(async () => redteamCtrl.openRedteamData()),
                },
                [
                  ui.icon("shield", { size: 15, color: "text-muted" }),
                  ui.text(T("purge.redteam.data.title"), {
                    size: 13,
                    weight: "regular",
                    lineHeight: 18,
                    color: "text-chrome",
                    noWrap: true,
                    truncate: true,
                    shrink: true,
                    minW: 0,
                    w: "full",
                  }),
                ],
              )
            },
          )
        },
      })
    }
  } catch {}

  ctx.AddSlot({
    id: "status",
    at: "composer.toolbar",
    render: (view, props) => {
      lastProps = {
        directory: props?.directory,
        server: props?.server ?? lastProps?.server,
      }
      const sessionID = props?.sessionId ?? props?.sessionID
      const nextSession = typeof sessionID === "string" && sessionID.length > 0 ? sessionID : ""
      const nextDirKey = normalizeDirKey(props?.directory)
      const directoryChanged = lastDirKey !== nextDirKey
      if (directoryChanged) {
        lastDirKey = nextDirKey
        lastSession = nextSession
        invalidate()
        void refresh()
      } else if (nextSession !== lastSession) {
        lastSession = nextSession
        void refresh()
      } else if (!state.loaded && !state.error && !refreshInFlight) {
        void refresh()
      }

      const model = currentModel()
      const status = model.card.status
      const hasProject = typeof lastProps?.directory === "string" && lastProps.directory.trim().length > 0
      const switchEnabled = hasProject ? status.enabled === true : model.card.defaults.enabled === true
      const composerState = hasProject
        ? status.state
        : state.error || !state.live
          ? "error"
          : switchEnabled
            ? status.state === "off"
              ? "standby"
              : status.state
            : "off"
      const composerDot = hasProject ? status.dot : core.statusDot(composerState)
      const tipInput = hasProject
        ? model
        : { ...status, enabled: switchEnabled, scope: "draft", state: composerState, dot: composerDot }
      const lines = core.tooltipText((key, vars) => T(key, vars), tipInput)
      const label = core.ariaLabel((key, vars) => T(key, vars), tipInput)
      const memoKey = [
        themeLook(view, localeVersion),
        state.loaded,
        state.live,
        state.error,
        hasProject,
        switchEnabled,
        composerState,
        composerDot,
        status.suffix,
        status.scope,
        status.reason,
        status.model,
        status.layerCount,
        lines.join("|"),
      ].join(":")

      return view.Memo("opencode-purge-composer", memoKey, () =>
        ui.row({ key: "opencode-purge-composer-status", gap: 6, align: "center" }, [
          ui.row(
            {
              key: "opencode-purge-label",
              role: "button",
              label,
              help: lines.join("\n"),
              helpSide: "top",
              h: 24,
              px: 4,
              gap: 6,
              radius: 4,
              align: "center",
              hover: "surface-hover",
              hoverTransition: "instant",
              onPress: view.Handler(async () => openSettings()),
            },
            [
              ui.text(T("purge.app.label"), {
                size: 13,
                weight: "regular",
                lineHeight: 18,
                color: switchEnabled ? "text-chrome" : "text-muted",
                noWrap: true,
              }),
              ui.col(
                {
                  key: "opencode-purge-dot",
                  w: 8,
                  h: 8,
                  radius: 4,
                  fill: DOT_FILL[composerDot] ?? DOT_FILL.gray,
                  label: T(`purge.state.${composerState}`),
                },
                [],
              ),
            ],
          ),
          ui.switch({
            key: "opencode-purge-toggle",
            label,
            help: lines.join("\n"),
            helpSide: "top",
            checked: switchEnabled,
            disabled: !state.live,
            onChange: view.Handler(async (event) => {
              const desired = event?.checked === true
              if (settingsBusy || desired === switchEnabled) return
              if (hasProject) {
                await runRpc(
                  "setEnabled",
                  { enabled: desired },
                  desired ? "purge.toast.enabled" : "purge.toast.disabled",
                  "success",
                )
              } else {
                await runRpc(
                  "setSettings",
                  { defaultEnabled: desired },
                  desired ? "purge.toast.globalEnabled" : "purge.toast.globalDisabled",
                  "success",
                )
              }
            }),
          }),
        ]),
      )
    },
  })
})
