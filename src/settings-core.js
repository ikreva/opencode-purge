// Shared, UI-agnostic core for the TUI and Desktop settings surfaces.
// Canonical ESM source. TUI and Node tests import this file directly; the
// Desktop sandbox only supports CommonJS requires inside gui/, so
// `npm run build:settings-core` generates gui/settings-core.js from this file.

import zh from "../gui/locales/zh.json" with { type: "json" }
import en from "../gui/locales/en.json" with { type: "json" }

const COPY = { zh, en }
const TUI_PLUGIN_ID = "opencode-purge-tui"
const SETTINGS_PAGE_ID = "opencode-purge"
const SETTINGS_PANEL = "opencode-purge-settings"
const TOAST_DURATION_MS = 4000
const LAYER_IDS = ["main", "boost", "capability"]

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

function resolveLocale(preference = "auto") {
  const value = String(preference ?? "auto").trim().toLowerCase()
  if (value.startsWith("zh")) return "zh"
  if (value.startsWith("en")) return "en"
  try {
    const system = Intl.DateTimeFormat().resolvedOptions().locale || ""
    if (/^zh/i.test(system)) return "zh"
    if (/^en/i.test(system)) return "en"
  } catch {
    // fall through to the default locale
  }
  return "en"
}

function translate(locale, key, vars = {}) {
  const table = COPY[locale] ?? COPY.en
  let text = table[key] ?? COPY.en[key] ?? key
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{{${name}}}`, String(value))
  }
  return text
}

function badgeKeyAndTone(state) {
  if (!state?.live) return ["badge.error", "error"]
  if (state.excluded) return ["badge.excluded", "off"]
  if (!state.enabled) return ["badge.off", "off"]
  if (!state.ready) return ["badge.unready", "warn"]
  if (state.model && !state.matched) return ["badge.unmatched", "warn"]
  if (state.source === "project") return ["badge.on", "on"]
  return ["badge.onGlobal", "on"]
}

function badgeForState(locale, state) {
  const [key, tone] = badgeKeyAndTone(state)
  return { label: translate(locale, key), tone, key }
}

function formatEnabledLayers(layers) {
  const enabled = LAYER_IDS.filter((id) => layers && layers[id] === true)
  return enabled.length > 0 ? enabled.join(", ") : "—"
}

function toastSpecForEvent(locale, data) {
  const action = String(data?.action ?? "status")
  const vars = {
    model: data?.model ? String(data.model) : "—",
    policy: data?.policy ? String(data.policy) : "all",
    version: data?.pluginVersion ? String(data.pluginVersion) : "—",
    upstream: data?.upstreamVersion ? String(data.upstreamVersion) : "—",
    layers: formatEnabledLayers(data?.layers),
  }
  const spec = (titleKey, messageKey, variant) => ({
    title: translate(locale, titleKey, vars),
    message: translate(locale, messageKey, vars),
    variant,
    duration: TOAST_DURATION_MS,
  })

  if (action === "error") {
    const code = String(data?.code ?? "E_INTERNAL")
    return {
      title: translate(locale, "toast.error.title", vars),
      message: translate(locale, ERROR_KEYS[code] ?? "toast.error.unknown", vars),
      variant: "error",
      duration: TOAST_DURATION_MS,
    }
  }
  if (action === "enabled") {
    if (!data?.model) return spec("toast.on.title", "toast.onPending.body", "info")
    if (data?.matched === false) return spec("toast.on.title", "toast.onUnmatched.body", "warning")
    return spec("toast.on.title", "toast.on.body", "success")
  }
  if (action === "disabled") return spec("toast.off.title", "toast.off.body", "info")
  if (action === "excluded") return spec("toast.exclude.title", "toast.exclude.body", "info")
  if (action === "included") return spec("toast.include.title", "toast.include.body", "success")
  if (action === "models") return spec("toast.models.title", "toast.models.body", "success")
  if (action === "layers") return spec("toast.layers.title", "toast.layers.body", "success")
  return spec("toast.status.title", data?.enabled ? "toast.status.on" : "toast.status.off", "info")
}

function sameLocation(event, currentDirectory) {
  const eventDirectory = event?.location?.directory ?? event?.data?.directory
  if (!eventDirectory || !currentDirectory) return true
  const normalize = (value) =>
    String(value)
      .replace(/\\/g, "/")
      .replace(/\/+$/, "")
      .toLowerCase()
  return normalize(eventDirectory) === normalize(currentDirectory)
}

function sourceLabel(t, source) {
  if (source === "project") return t("settings.value.sourceProject")
  if (source === "global-default") return t("settings.value.sourceGlobal")
  return t("settings.value.sourceDefault")
}

function layerValueKey(enabled) {
  return enabled ? "settings.value.layerOn" : "settings.value.layerOff"
}

function buildSettingsView(status, { t, sessionID } = {}) {
  const tr = typeof t === "function" ? t : (key, vars) => translate("zh", key, vars)
  const s = status ?? {}
  const layers = { main: true, boost: true, capability: true, ...(s.layers ?? {}) }
  const diagnostics = s.diagnostics ?? {}
  const lastAttempt = diagnostics.lastAttempt ?? null
  const lastError = diagnostics.lastError ?? null
  const native = diagnostics.native ?? null
  const [badgeKey, badgeTone] = badgeKeyAndTone({ ...s, live: true })
  const hasSession = typeof sessionID === "string" && sessionID.length > 0
  const model = s.model || ""
  const prompt = s.prompt ?? {}
  const upstream = [
    s.upstreamVersion || "—",
    prompt.chars !== undefined ? `· ${prompt.chars} chars` : "",
    s.pluginVersion ? `· v${s.pluginVersion}` : "",
  ]
    .filter(Boolean)
    .join(" ")

  const layerRows = LAYER_IDS.map((layer) => ({
    id: `layer-row-${layer}`,
    label: layer,
    value: tr(layerValueKey(layers[layer] === true)),
    tone: layers[layer] === true ? "on" : "off",
  }))

  const layerActions = LAYER_IDS.map((layer) => ({
    id: `layer-${layer}`,
    label: tr(layers[layer] === true ? "settings.action.layerOff" : "settings.action.layerOn", { layer }),
    variant: "neutral",
    disabled: false,
  }))
  layerActions.push({
    id: "layers-reset",
    label: tr("settings.action.layersReset"),
    variant: "neutral",
    disabled: false,
  })

  const nativeValue = native
    ? `${(native.keptKeys ?? []).join(", ") || tr("settings.value.none")} · -${(native.droppedKeys ?? []).length} · ${native.partCountBefore ?? "—"}→${native.partCountAfter ?? "—"}`
    : tr("settings.value.none")
  const errorValue = lastError
    ? `${lastError.where ?? "unknown"}: ${String(lastError.message ?? "").slice(0, 160)}`
    : tr("settings.value.none")

  return {
    id: SETTINGS_PAGE_ID,
    title: tr("settings.title"),
    description: tr("settings.description"),
    badge: { label: tr(badgeKey), tone: badgeTone },
    sections: [
      {
        id: "overview",
        title: tr("settings.section.overview"),
        rows: [
          { id: "state", label: tr("settings.row.state"), value: tr(badgeKey), tone: badgeTone },
          { id: "source", label: tr("settings.row.source"), value: sourceLabel(tr, s.source), tone: "off" },
          { id: "model", label: tr("settings.row.model"), value: model || tr("settings.value.none"), tone: "off" },
          {
            id: "matched",
            label: tr("settings.row.matched"),
            value: model
              ? s.matched
                ? tr("settings.value.matched")
                : tr("settings.value.unmatched")
              : tr("settings.value.unknown"),
            tone: model ? (s.matched ? "on" : "warn") : "off",
          },
        ],
        actions: [],
      },
      {
        id: "general",
        title: tr("settings.section.general"),
        rows: [],
        actions: [
          {
            id: "toggle-enabled",
            label: tr(s.enabled ? "settings.action.disable" : "settings.action.enable"),
            variant: s.enabled ? "neutral" : "primary",
            disabled: false,
          },
        ],
      },
      {
        id: "session",
        title: tr("settings.section.session"),
        rows: [
          {
            id: "session-state",
            label: tr("settings.row.session"),
            value: !hasSession
              ? tr("settings.value.noSession")
              : s.excluded
                ? tr("settings.value.excluded")
                : tr("settings.value.included"),
            tone: !hasSession ? "off" : s.excluded ? "warn" : "on",
          },
        ],
        actions: [
          {
            id: "session-toggle",
            label: tr(s.excluded ? "settings.action.include" : "settings.action.exclude"),
            variant: "neutral",
            disabled: !hasSession,
          },
        ],
      },
      {
        id: "models",
        title: tr("settings.section.models"),
        rows: [{ id: "policy", label: tr("settings.row.policy"), value: s.policy || "all", tone: "off" }],
        actions: [
          { id: "model-all", label: tr("settings.action.modelsAll"), variant: "neutral", disabled: false },
          { id: "model-none", label: tr("settings.action.modelsNone"), variant: "neutral", disabled: false },
          { id: "model-reset", label: tr("settings.action.modelsReset"), variant: "neutral", disabled: false },
        ],
      },
      {
        id: "layers",
        title: tr("settings.section.layers"),
        rows: layerRows,
        actions: layerActions,
      },
      {
        id: "diagnostics",
        title: tr("settings.section.diagnostics"),
        rows: [
          {
            id: "reason",
            label: tr("settings.row.reason"),
            value: lastAttempt?.reason || tr("settings.value.none"),
            tone: lastAttempt?.reason === "injected" ? "on" : "off",
          },
          { id: "native", label: tr("settings.row.native"), value: nativeValue, tone: "off" },
          { id: "last-error", label: tr("settings.row.lastError"), value: errorValue, tone: lastError ? "error" : "off" },
          { id: "upstream", label: tr("settings.row.upstream"), value: upstream, tone: "off" },
        ],
        actions: [],
      },
    ],
  }
}

function actionRequest(actionId, status, sessionID) {
  const s = status ?? {}
  const session = typeof sessionID === "string" && sessionID.length > 0 ? { sessionID } : {}
  const layers = { main: true, boost: true, capability: true, ...(s.layers ?? {}) }
  switch (actionId) {
    case "toggle-enabled":
      return { method: "setEnabled", input: { enabled: !s.enabled, ...session } }
    case "session-toggle":
      if (!sessionID) return null
      return { method: s.excluded ? "include" : "exclude", input: { sessionID } }
    case "model-all":
      return { method: "setModelPolicy", input: { include: ["*"], exclude: [], ...session } }
    case "model-none":
      return { method: "setModelPolicy", input: { include: [], exclude: [], ...session } }
    case "model-reset":
      return { method: "resetModelPolicy", input: session }
    case "layer-main":
    case "layer-boost":
    case "layer-capability": {
      const layer = actionId.slice("layer-".length)
      return { method: "setLayers", input: { [layer]: !(layers[layer] === true), ...session } }
    }
    case "layers-reset":
      return { method: "resetLayers", input: session }
    default:
      return null
  }
}

function settingsToastAction(actionId, payload) {
  if (actionId === "toggle-enabled") return payload?.enabled ? "enabled" : "disabled"
  if (actionId === "session-toggle") return payload?.excluded ? "excluded" : "included"
  if (String(actionId).startsWith("model-")) return "models"
  if (String(actionId).startsWith("layer")) return "layers"
  return "status"
}

const core = {
  TUI_PLUGIN_ID,
  SETTINGS_PAGE_ID,
  SETTINGS_PANEL,
  TOAST_DURATION_MS,
  LAYER_IDS,
  ERROR_KEYS,
  COPY,
  resolveLocale,
  translate,
  badgeKeyAndTone,
  badgeForState,
  formatEnabledLayers,
  toastSpecForEvent,
  sameLocation,
  buildSettingsView,
  actionRequest,
  settingsToastAction,
}

export {
  TUI_PLUGIN_ID,
  SETTINGS_PAGE_ID,
  SETTINGS_PANEL,
  TOAST_DURATION_MS,
  LAYER_IDS,
  ERROR_KEYS,
  COPY,
  resolveLocale,
  translate,
  badgeKeyAndTone,
  badgeForState,
  formatEnabledLayers,
  toastSpecForEvent,
  sameLocation,
  buildSettingsView,
  actionRequest,
  settingsToastAction,
}

export default core
