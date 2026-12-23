// OpenCode CLI/TUI plugin part (`./tui` export).
// Host transforms this TSX with its built-in Solid/OpenTUI runtime.
// Responsibilities:
//   - persistent sidebar.footer badge (reactive state from server RPC)
//   - mouse click on the badge toggles the current project via RPC
//   - native TUI toast for RPC status events (same copy as Desktop)
//   - no command registration and no direct server state access

import { createSignal } from "solid-js"
import { PurgeRpc } from "./rpc.js"
import {
  TUI_PLUGIN_ID,
  badgeForState,
  resolveLocale,
  sameLocation,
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
    version: "",
    upstreamVersion: "",
  }
}

export default {
  id: TUI_PLUGIN_ID,
  setup(context) {
    const locale = resolveLocale("auto")
    const [state, setState] = createSignal(initialStatus())
    let rpc = null
    let disposed = false
    let busy = false
    let inflight = 0
    let suppressToastUntil = 0
    let currentProps = {}
    let offEvents = null
    let offConnected = null
    let disposeSlot = null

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

    function sessionInput(props) {
      return props?.sessionID ? { sessionID: props.sessionID } : {}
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
      const code = typeof error?.code === "string" ? error.code : "E_INTERNAL"
      showToast({ action: "error", enabled: false, code })
    }

    async function toggle() {
      if (!rpc || busy) return
      busy = true
      suppressToastUntil = Date.now() + SUPPRESS_MS
      try {
        const out = await rpc.toggle(sessionInput(currentProps), rpcOptions())
        if (disposed) return
        suppressToastUntil = Date.now() + SUPPRESS_MS
        apply(out)
        showToast({
          action: out?.enabled ? "enabled" : "disabled",
          enabled: out?.enabled,
          matched: out?.matched,
          model: out?.model,
          policy: out?.policy,
          pluginVersion: out?.pluginVersion,
          upstreamVersion: out?.upstreamVersion,
        })
      } catch (error) {
        if (disposed) return
        suppressToastUntil = 0
        toastError(error)
      } finally {
        busy = false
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

    function mutedColor() {
      try {
        return context?.theme?.text?.muted
      } catch {
        return undefined
      }
    }

    function renderSlot(props) {
      currentProps = props ?? {}
      if (!state().loaded && state().live) void refresh(currentProps)
      const badge = () => badgeForState(locale, state())
      return (
        <box
          id="opencode-purge-tui-status"
          flexDirection="row"
          gap={1}
          flexShrink={0}
          onMouseUp={() => void toggle()}
        >
          <text fg={toneColor(badge().tone)}>{badge().label}</text>
          <text fg={mutedColor()}>{translateTui(locale, "action.toggle")}</text>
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
        disposeSlot = context.ui.slot({ append: "sidebar.footer", render: renderSlot })
      }
      void refresh(currentProps)
    } catch {
      // Missing host APIs must not break the TUI or server plugin.
    }

    return () => {
      disposed = true
      try {
        if (typeof disposeSlot === "function") disposeSlot()
      } catch {}
      try {
        if (typeof offEvents === "function") offEvents()
      } catch {}
      try {
        if (typeof offConnected === "function") offConnected()
      } catch {}
    }
  },
}
