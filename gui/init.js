// Desktop GUI part of opencode-purge (OpenCode Desktop plugin contract 1.22+).
// CommonJS: the desktop host loads this folder directly and resolves
// @opencode/plugin and @opencode/ui at runtime.
//
// The GUI is a thin view over the server RPC contract: it never keeps its own
// source of truth. Server commands and RPC calls emit `rpc.opencode-purge.status`
// events; the badge refreshes on every event and toasts are shown from the
// semantic event payload, localized here.

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const core = require("./settings-core.js")

const RPC_ID = "opencode-purge"
const EVENT_PREFIX = "rpc.opencode-purge."
const SUPPRESS_MS = 2500
const SETTING_VALUE_STYLE = Object.freeze({ size: 13, weight: "regular", lineHeight: 18, color: "text-muted", wrap: true })

// Static map keeps error copy localizable and testable.
const ERROR_KEYS = {
  E_CONFIG_INVALID: "error.E_CONFIG_INVALID",
  E_STATE_CORRUPT: "error.E_STATE_CORRUPT",
  E_STATE_UNWRITABLE: "error.E_STATE_UNWRITABLE",
  E_HOOK_UNAVAILABLE: "error.E_HOOK_UNAVAILABLE",
  E_MODEL_UNMATCHED: "error.E_MODEL_UNMATCHED",
  E_SESSION_LOCATION: "error.E_SESSION_LOCATION",
  E_RPC_UNAVAILABLE: "error.E_RPC_UNAVAILABLE",
  E_PROMPT_UNBUILT: "error.E_PROMPT_UNBUILT",
  E_BAD_COMMAND: "error.E_BAD_COMMAND",
  E_BAD_ARGUMENT: "error.E_BAD_ARGUMENT",
  E_INTERNAL: "error.E_INTERNAL",
}

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Toast = ctx.GetService("Toast")
  const I18n = ctx.GetService("I18n")
  let Layout = null
  try {
    Layout = ctx.GetService("Layout")
  } catch {
    Layout = null
  }
  const changed = ctx.CreateSignal()

  const state = {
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

  let lastProps = {}
  let lastSessionID = null
  let directorySet = false
  let lastDirectory
  let inflight = 0
  let suppressToastUntil = 0
  let settingsBusy = false

  const T = (key, vars) => {
    try {
      return I18n.T(key, vars)
    } catch {
      return key
    }
  }

  function apply(json) {
    if (!json || typeof json !== "object") return
    state.loaded = true
    state.live = true
    state.enabled = json.enabled === true
    state.source = String(json.source ?? "default")
    state.excluded = json.excluded === true
    state.matched = json.matched === true
    state.ready = json.ready === true
    state.model = String(json.model ?? "")
    state.policy = String(json.policy ?? "all")
    state.layers = {
      main: json.layers?.main !== false,
      boost: json.layers?.boost !== false,
      capability: json.layers?.capability !== false,
    }
    state.prompt = {
      chars: Number(json.prompt?.chars ?? 0),
      approxTokens: Number(json.prompt?.approxTokens ?? 0),
      sha256: String(json.prompt?.sha256 ?? ""),
      capabilityVersion: String(json.prompt?.capabilityVersion ?? "1"),
    }
    state.diagnostics = {
      lastError: json.diagnostics?.lastError ?? null,
      lastAttempt: json.diagnostics?.lastAttempt ?? null,
      native: json.diagnostics?.native ?? null,
    }
    state.version = String(json.pluginVersion ?? "")
    state.upstreamVersion = String(json.upstreamVersion ?? "")
    changed.Fire()
  }

  // Server.RpcAsync resolves with the raw HTTP JSON body, which wraps the RPC
  // output as { output: ... }. Accept already-unwrapped payloads too.
  function rpcPayload(res) {
    if (!res || res.ok !== true) return null
    let data = res.json ?? res.output ?? res.data ?? res.body
    if (typeof data === "string") {
      try {
        data = JSON.parse(data)
      } catch {
        return null
      }
    }
    if (!data || typeof data !== "object") return null
    if (data.output && typeof data.output === "object") data = data.output
    return data
  }

  async function refresh(props) {
    const request = ++inflight
    try {
      const input = lastSessionID ? { sessionID: lastSessionID } : {}
      const res = await Server.RpcAsync(RPC_ID, "status", input, { directory: props?.directory, server: props?.server })
      if (request !== inflight) return
      const payload = rpcPayload(res)
      if (payload) apply(payload)
      else {
        state.live = false
        changed.Fire()
      }
    } catch {
      if (request !== inflight) return
      state.live = false
      changed.Fire()
    }
  }

  function badgeState() {
    if (!state.live) return ["badge.error", "default"]
    if (state.excluded) return ["badge.excluded", "default"]
    if (!state.enabled) return ["badge.off", "default"]
    if (!state.ready) return ["badge.unready", "default"]
    if (state.model && !state.matched) return ["badge.unmatched", "default"]
    return [state.source === "project" ? "badge.on" : "badge.onGlobal", "accent"]
  }

  function toastFor(data) {
    const action = String(data?.action ?? "status")
    const vars = {
      model: data?.model || "—",
      policy: data?.policy || "all",
      version: data?.pluginVersion || state.version || "—",
      upstream: data?.upstreamVersion || state.upstreamVersion || "—",
      layers: core.formatEnabledLayers(data?.layers ?? state.layers),
    }

    if (action === "error") {
      const code = String(data?.code ?? "E_INTERNAL")
      Toast.Error(T("toast.error.title"), T(ERROR_KEYS[code] ?? "toast.error.unknown", vars))
      return
    }
    if (action === "enabled") {
      if (!data?.model) {
        Toast.Show({ title: T("toast.on.title"), description: T("toast.onPending.body", vars), variant: "default", duration: 5 })
      } else if (data?.matched === false) {
        Toast.Show({ title: T("toast.on.title"), description: T("toast.onUnmatched.body", vars), variant: "default", duration: 5 })
      } else {
        Toast.Success(T("toast.on.title"), T("toast.on.body", vars))
      }
      return
    }
    if (action === "disabled") {
      Toast.Show({ title: T("toast.off.title"), description: T("toast.off.body", vars), variant: "default", duration: 5 })
      return
    }
    if (action === "excluded") {
      Toast.Show({ title: T("toast.exclude.title"), description: T("toast.exclude.body", vars), variant: "default", duration: 5 })
      return
    }
    if (action === "included") {
      Toast.Success(T("toast.include.title"), T("toast.include.body", vars))
      return
    }
    if (action === "models") {
      Toast.Success(T("toast.models.title"), T("toast.models.body", vars))
      return
    }
    if (action === "layers") {
      Toast.Success(T("toast.layers.title"), T("toast.layers.body", vars))
      return
    }
    Toast.Show({
      title: T("toast.status.title"),
      description: T(state.enabled ? "toast.status.on" : "toast.status.off", vars),
      variant: "default",
      duration: 5,
    })
  }

  function eventDirectory(event) {
    return event?.location?.directory ?? event?.data?.directory
  }

  Server.OnEvent(EVENT_PREFIX, { allServers: true }).Connect((event) => {
    const directory = eventDirectory(event)
    if (directory && lastProps.directory && directory !== lastProps.directory) {
      // Another project's event: refresh only if it matches the window's location.
      return
    }
    void refresh(lastProps)
    if (Date.now() < suppressToastUntil) return
    toastFor(event?.data ?? {})
  })

  Server.Connected.Connect(() => {
    void refresh(lastProps)
  })

  function openSettings() {
    try {
      if (Layout && typeof Layout.OpenSettings === "function") {
        Layout.OpenSettings(core.SETTINGS_PAGE_ID)
        return
      }
    } catch {
      // fall through to a non-blocking hint
    }
    try {
      Toast.Show({ title: T("settings.title"), description: T("settings.description"), variant: "default", duration: 5 })
    } catch {
      // ignore
    }
  }

  async function runSettingsAction(actionId) {
    if (settingsBusy) return
    const request = core.actionRequest(actionId, state, lastSessionID)
    if (!request) return
    settingsBusy = true
    suppressToastUntil = Date.now() + SUPPRESS_MS
    try {
      const res = await Server.RpcAsync(RPC_ID, request.method, request.input, {
        directory: lastProps?.directory,
        server: lastProps?.server,
      })
      const payload = rpcPayload(res)
      if (payload) {
        suppressToastUntil = Date.now() + SUPPRESS_MS
        apply(payload)
        toastFor({ ...payload, action: core.settingsToastAction(actionId, payload) })
      } else {
        suppressToastUntil = 0
        Toast.Error(T("toast.error.title"), res?.error || T("toast.error.unknown"))
      }
    } catch (error) {
      suppressToastUntil = 0
      Toast.Error(T("toast.error.title"), String(error?.message ?? T("toast.error.unknown")))
    } finally {
      settingsBusy = false
    }
  }

  function renderSettingsPage(view) {
    const model = core.buildSettingsView(state, { t: T, sessionID: lastSessionID })
    const sections = model.sections.map((section) => {
      const rows = []
      for (const row of section.rows ?? []) {
        rows.push(
          ui.settingsRow(
            { id: `opencode-purge-${section.id}-${row.id}`, title: row.label },
            ui.text(String(row.value ?? ""), SETTING_VALUE_STYLE),
          ),
        )
      }
      for (const action of section.actions ?? []) {
        rows.push(
          ui.settingsRow(
            { id: `opencode-purge-action-${action.id}`, title: action.label },
            ui.button({
              key: `opencode-purge-action-${action.id}`,
              text: T("settings.action.run"),
              size: "small",
              variant: "neutral",
              disabled: action.disabled === true || settingsBusy,
              onPress: view.Handler(async () => {
                await runSettingsAction(action.id)
              }),
            }),
          ),
        )
      }
      return ui.settingsList({ key: `opencode-purge-section-${section.id}`, title: section.title }, rows)
    })
    return ui.col(
      { key: "opencode-purge-settings-page", w: "full", gap: 16 },
      sections,
    )
  }

  if (typeof ctx.AddSettingsPage === "function") {
    ctx.AddSettingsPage({
      id: core.SETTINGS_PAGE_ID,
      icon: "shield",
      title: T("settings.title"),
      description: T("settings.description"),
      entries: [
        {
          id: "opencode-purge-settings-entry",
          title: T("settings.title"),
          description: T("settings.description"),
          keywords: "purge prompt injection model policy layers settings",
        },
      ],
      render: (view) =>
        view.Memo("opencode-purge-settings-page", JSON.stringify({ state, lastSessionID }), () => renderSettingsPage(view)),
    })
  }

  // Main left sidebar, directly below the built-in 搜索会话 / 自动化 nav items.
  // `sidebar.section` is a documented Desktop window slot; rendering a full-width
  // ghost button with the shield glyph (like dsh-purge) makes it read as another
  // navigation row.
  ctx.AddSlot({
    id: "navigation",
    at: "sidebar.section",
    order: 100,
    render: (view) =>
      ui.button({
        key: "opencode-purge-sidebar-entry",
        text: T("settings.entry"),
        icon: "shield",
        variant: "ghost",
        w: "full",
        justify: "start",
        px: 12,
        onPress: view.Handler(async () => {
          openSettings()
        }),
      }),
  })

  ctx.AddSlot({
    id: "status",
    at: "sidebar.footer",
    render: (view, props) => {
      lastProps = { directory: props?.directory, server: props?.server }
      if (typeof props?.sessionID === "string" && props.sessionID.length > 0) lastSessionID = props.sessionID
      if (!state.loaded || !directorySet || lastDirectory !== props?.directory) {
        directorySet = true
        lastDirectory = props?.directory
        void refresh(lastProps)
      }

      const [key, variant] = badgeState()
      const text = T(key, { version: state.version ? ` v${state.version}` : "" })
      const memoKey = [
        state.loaded,
        state.live,
        state.enabled,
        state.source,
        state.excluded,
        state.matched,
        state.ready,
        state.model,
        state.policy,
        state.version,
        state.upstreamVersion,
        props?.directory ?? "",
        props?.server ?? "",
      ].join(":")

      return view.Memo("opencode-purge", memoKey, () =>
        ui.frame({ direction: "row", h: 26, px: 12, align: "center", gap: 8, fill: "surface-1" }, [
          ui.badge({ text, variant }),
          ui.button({
            key: "opencode-purge-toggle",
            text: T("action.toggle"),
            size: "small",
            variant: "neutral",
            onPress: view.Handler(async () => {
              // Suppress the server event toast for this click before sending the
              // RPC: the event can arrive before RpcAsync resolves, and onPress
              // renders the single toast from the RPC result.
              suppressToastUntil = Date.now() + SUPPRESS_MS
              const res = await Server.RpcAsync(RPC_ID, "toggle", {}, { directory: props?.directory, server: props?.server })
              const payload = rpcPayload(res)
              if (payload) {
                suppressToastUntil = Date.now() + SUPPRESS_MS
                apply(payload)
                toastFor({
                  action: payload.enabled ? "enabled" : "disabled",
                  matched: payload.matched,
                  model: payload.model,
                  policy: payload.policy,
                  pluginVersion: payload.pluginVersion,
                  upstreamVersion: payload.upstreamVersion,
                })
              } else {
                suppressToastUntil = 0
                Toast.Error(T("toast.error.title"), res?.error || T("toast.error.unknown"))
              }
            }),
          }),
        ]),
      )
    },
  })
})
