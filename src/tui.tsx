// OpenCode CLI/TUI plugin part (`./tui` export).
// Host transforms this TSX with its built-in Solid/OpenTUI runtime.
// Provides:
//   - persistent sidebar.footer Purge entry (gear + live status), click -> settings
//   - right-side settings panel (session.panel) or plugin route fallback
//   - actions for enable/disable, session exclude, model presets, prompt layers
//   - native TUI toast for RPC status events

import { createSignal } from "solid-js"
import { PurgeRpc } from "./rpc.js"
import {
  TUI_PLUGIN_ID,
  SETTINGS_PANEL,
  actionRequest,
  badgeForState,
  buildSettingsView,
  resolveLocale,
  sameLocation,
  settingsToastAction,
  toastSpecForEvent,
  translateTui,
} from "./tui.js"

const SUPPRESS_MS = 2500

function initialStatus() {
  return {
    loaded: false,
    live: true,
    enabled: false,
    source: "default",
    excluded: false,
    matched: false,
    ready: false,
    model: "",
    policy: "all",
    layers: { main: true, boost: true, capability: true },
    prompt: { chars: 0, approxTokens: 0, sha256: "", capabilityVersion: "1" },
    diagnostics: { lastError: null, lastAttempt: null, native: null },
    version: "",
    upstreamVersion: "",
  }
}

export default {
  id: TUI_PLUGIN_ID,
  setup(context) {
    const locale = resolveLocale("auto")
    const [state, setState] = createSignal(initialStatus())
    const [busyAction, setBusyAction] = createSignal("")
    let rpc = null
    let disposed = false
    let inflight = 0
    let suppressToastUntil = 0
    let currentProps = {}
    let offEvents = null
    let offConnected = null
    let disposeSlot = null
    let disposePanelSlot = null
    let disposeRoute = null
    let disposeAppSlot = null

    function apply(json) {
      if (!json || typeof json !== "object") return
      setState({
        loaded: true,
        live: true,
        enabled: json.enabled === true,
        source: String(json.source ?? "default"),
        excluded: json.excluded === true,
        matched: json.matched === true,
        ready: json.ready === true,
        model: String(json.model ?? ""),
        policy: String(json.policy ?? "all"),
        layers: {
          main: json.layers?.main !== false,
          boost: json.layers?.boost !== false,
          capability: json.layers?.capability !== false,
        },
        prompt: {
          chars: Number(json.prompt?.chars ?? 0),
          approxTokens: Number(json.prompt?.approxTokens ?? 0),
          sha256: String(json.prompt?.sha256 ?? ""),
          capabilityVersion: String(json.prompt?.capabilityVersion ?? "1"),
        },
        diagnostics: {
          lastError: json.diagnostics?.lastError ?? null,
          lastAttempt: json.diagnostics?.lastAttempt ?? null,
          native: json.diagnostics?.native ?? null,
        },
        version: String(json.pluginVersion ?? ""),
        upstreamVersion: String(json.upstreamVersion ?? ""),
      })
    }

    function currentDirectory() {
      return context?.location?.directory
    }

    function rpcOptions() {
      const directory = currentDirectory()
      return directory ? { location: { directory } } : undefined
    }

    function rememberProps(props) {
      if (!props || typeof props !== "object") return
      currentProps = { ...currentProps, ...props }
    }

    function sessionInput(props) {
      const sessionID = props?.sessionID ?? currentProps?.sessionID
      return sessionID ? { sessionID } : {}
    }

    async function refresh(props) {
      if (!rpc || disposed) return
      const request = ++inflight
      try {
        const out = await rpc.status(sessionInput(props ?? currentProps), rpcOptions())
        if (disposed || request !== inflight) return
        apply(out)
      } catch {
        if (disposed || request !== inflight) return
        setState({ ...state(), live: false })
      }
    }

    function showToast(data) {
      try {
        const show = context?.ui?.toast?.show
        if (typeof show === "function") show(toastSpecForEvent(locale, data))
      } catch {
        // Toast failures must never break the TUI.
      }
    }

    function toastError(error) {
      let code = typeof error?.code === "string" ? error.code : "E_INTERNAL"
      if (typeof error?.type === "string" && error.type === "rpc.unavailable") code = "E_RPC_UNAVAILABLE"
      showToast({ action: "error", enabled: false, code })
    }

    async function runSettingsAction(actionId) {
      if (!rpc || busyAction() || disposed) return
      const request = actionRequest(actionId, state(), currentProps?.sessionID)
      if (!request) return
      setBusyAction(actionId)
      suppressToastUntil = Date.now() + SUPPRESS_MS
      try {
        const out = await rpc[request.method](request.input, rpcOptions())
        if (disposed) return
        suppressToastUntil = Date.now() + SUPPRESS_MS
        apply(out)
        showToast({ ...out, action: settingsToastAction(actionId, out) })
      } catch (error) {
        if (disposed) return
        suppressToastUntil = 0
        toastError(error)
      } finally {
        if (!disposed) setBusyAction("")
      }
    }

    function openSettings() {
      try {
        const route = context?.ui?.router?.current?.()
        const panel = context?.ui?.panel
        if (route?.type === "session" && panel && typeof panel.open === "function") {
          const current = typeof panel.current === "function" ? panel.current() : null
          if (current && current.name === SETTINGS_PANEL) {
            panel.close?.()
            return
          }
          const sessionID = route.sessionID ?? currentProps?.sessionID
          if (sessionID) void refresh({ sessionID })
          if (panel.open(SETTINGS_PANEL, { presentation: "panel" })) return
        }
        const sessionID = route?.type === "session" ? route.sessionID : currentProps?.sessionID
        if (sessionID) void refresh({ sessionID })
        const returnRoute =
          route?.type === "home"
            ? { type: "home" }
            : route?.type === "session"
              ? { type: "session", sessionID: route.sessionID }
              : undefined
        context?.ui?.router?.navigate?.({
          type: "plugin",
          name: SETTINGS_PANEL,
          data: { sessionID, ...(returnRoute ? { returnRoute } : {}) },
        })
      } catch {
        // Navigation failures are non-fatal; the /purge commands remain available.
      }
    }

    function KeymapLayer(props) {
      try {
        return props.context.keymap.layer(
          () => ({
            mode: "global",
            commands: [
              {
                id: "opencode-purge.settings",
                title: translateTui(locale, "settings.title"),
                slash: { name: "purge-settings" },
                group: "Purge",
                palette: true,
                run() {
                  openSettings()
                },
              },
            ],
          }),
          null,
        )
      } catch {
        return null
      }
    }

    function toneColor(tone) {
      try {
        const text = context?.theme?.text
        if (tone === "on") return text?.feedback?.success?.base ?? text?.base
        if (tone === "warn") return text?.feedback?.warning?.base ?? text?.base
        if (tone === "error") return text?.feedback?.error?.base ?? text?.base
        return text?.muted ?? text?.base
      } catch {
        return undefined
      }
    }

    function baseColor() {
      try {
        return context?.theme?.text?.base
      } catch {
        return undefined
      }
    }

    function mutedColor() {
      try {
        return context?.theme?.text?.muted
      } catch {
        return undefined
      }
    }

    function renderFooter(props) {
      rememberProps({ sessionID: props?.sessionID })
      if (!state().loaded && state().live) void refresh(currentProps)
      const badge = () => badgeForState(locale, state())
      return (
        <box
          id="opencode-purge-tui-entry"
          flexDirection="row"
          gap={1}
          flexShrink={0}
          onMouseUp={() => openSettings()}
        >
          <text fg={toneColor(badge().tone)}>{`⚙ ${badge().label}`}</text>
        </box>
      )
    }

    function settingsPanel(props, onClose, fallbackBack) {
      rememberProps({ sessionID: props?.sessionID })
      if (!state().loaded && state().live) void refresh(currentProps)
      const model = () => buildSettingsView(state(), { t: (key, vars) => translateTui(locale, key, vars), sessionID: props?.sessionID ?? currentProps?.sessionID })
      return (
        <box id="opencode-purge-settings" flexDirection="column" gap={0} paddingLeft={1} paddingRight={1} flexGrow={1}>
          <box flexDirection="row" gap={2}>
            <text fg={baseColor()}>{model().title}</text>
            <text onMouseUp={() => (onClose ? onClose() : fallbackBack?.())}>{`[${translateTui(locale, "settings.close")}]`}</text>
          </box>
          {model().sections.map((section) => (
            <box flexDirection="column" flexShrink={0}>
              <text fg={baseColor()}>{`— ${section.title}`}</text>
              {section.rows.map((row) => (
                <box flexDirection="row" gap={1} flexShrink={0}>
                  <text fg={mutedColor()}>{`${row.label}:`}</text>
                  <text fg={toneColor(row.tone)}>{row.value}</text>
                </box>
              ))}
              {section.actions.map((action) => {
                const disabled = () => action.disabled === true || busyAction() !== ""
                return (
                  <box flexShrink={0} onMouseUp={() => void runSettingsAction(action.id)}>
                    <text fg={disabled() ? mutedColor() : baseColor()}>
                      {`[ ${action.label}${busyAction() === action.id ? " …" : ""} ]`}
                    </text>
                  </box>
                )
              })}
            </box>
          ))}
        </box>
      )
    }

    function renderPanelSlot(props) {
      if (props?.name !== SETTINGS_PANEL) return null
      return settingsPanel({ sessionID: props?.sessionID }, () => props?.close?.())
    }

    function renderRoute(routeProps) {
      const data = routeProps?.data ?? {}
      const returnRoute = data.returnRoute
      return (
        <box id="opencode-purge-settings-route" flexGrow={1}>
          {settingsPanel(
            { sessionID: data.sessionID },
            null,
            () => {
              if (returnRoute) context?.ui?.router?.navigate?.(returnRoute)
              else context?.ui?.router?.navigate?.({ type: "home" })
            },
          )}
        </box>
      )
    }

    try {
      rpc = context?.client?.rpc?.(PurgeRpc) ?? null
      if (rpc?.events && typeof rpc.events.on === "function") {
        offEvents = rpc.events.on("status", (event) => {
          if (disposed) return
          try {
            const data = event?.data && typeof event.data === "object" ? event.data : (event ?? {})
            if (!sameLocation(event, currentDirectory())) return
            void refresh(currentProps)
            if (Date.now() < suppressToastUntil) return
            showToast(data)
          } catch {
            // Event delivery is best-effort.
          }
        })
      }
      if (typeof context?.data?.on === "function") {
        offConnected = context.data.on("server.connected", () => {
          if (!disposed) void refresh(currentProps)
        })
      }
      if (typeof context?.ui?.slot === "function") {
        disposeSlot = context.ui.slot({ append: "sidebar.footer", render: renderFooter })
        disposePanelSlot = context.ui.slot({ append: "session.panel", render: renderPanelSlot })
      }
      if (typeof context?.ui?.router?.register === "function") {
        disposeRoute = context.ui.router.register({ name: SETTINGS_PANEL, render: renderRoute })
      }
      if (typeof context?.keymap?.layer === "function") {
        disposeAppSlot = context.ui.slot({ append: "app", render: () => <KeymapLayer context={context} /> })
      }
      void refresh(currentProps)
    } catch {
      // Missing host APIs must not break the TUI or server plugin.
    }

    return () => {
      disposed = true
      for (const dispose of [disposeAppSlot, disposeRoute, disposePanelSlot, disposeSlot, offEvents, offConnected]) {
        try {
          if (typeof dispose === "function") dispose()
        } catch {}
      }
    }
  },
}
