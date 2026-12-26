// Shared, zero-dependency 3-card view model, status/dot/tooltip derivations,
// and toast descriptors. Pure data only: every user-visible string is an i18n
// descriptor { key, vars }; shells translate them using the merged locale table.
// Red-team domain models live in ./redteam-model.js and are re-exported here
// for backwards compatibility.

import { policyParts, policySummary } from "./policy-editor.js"
import { approxTokens, estimateTokens } from "./tokens.js"
import { normalizeRedteamCard } from "./redteam-model.js"

export * from "./redteam-model.js"

export const LAYER_IDS = Object.freeze(["main", "highRisk", "boost", "capability"])
export const DEFAULT_LAYER_FLAGS = Object.freeze({ main: true, highRisk: false, boost: true, capability: true })
export const REASON_KEYS = Object.freeze(["prompt_unbuilt", "disabled", "not_selected", "injected"])
export const SUFFIX_STATES = Object.freeze(["standby", "unmatched", "unready", "error"])
export const DOT_COLORS = Object.freeze({
  on: "green",
  off: "gray",
  standby: "gray",
  unmatched: "gray",
  unready: "amber",
  error: "red",
})
export const TOOLTIP_MAX_LINES = 3
export const TOOLTIP_MAX_CHARS = 60
export const TOAST_DURATION_MS = 4000

// Deterministic ASCII thousands grouping ("26,625"), immune to host locale quirks.
export function formatCount(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return "0"
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

export function truncateLine(text, max = TOOLTIP_MAX_CHARS) {
  const value = String(text ?? "")
  const limit = Math.max(1, Math.floor(Number.isFinite(Number(max)) ? Number(max) : TOOLTIP_MAX_CHARS))
  if (value.length <= limit) return value
  return `${value.slice(0, limit - 1)}…`
}

export function layerTitleKey(id) {
  return `purge.layer.${id}.title`
}

export function layerDescKey(id) {
  return `purge.layer.${id}.desc`
}

export function reasonKey(reason) {
  return `purge.reason.${reason}`
}

export function alertKey(code) {
  return `purge.alert.${code}`
}

export function statusStateOf(reason, { error = false, modelKnown = true } = {}) {
  if (error === true || error === "error") return "error"
  if (reason === "prompt_unbuilt") return "unready"
  if (reason === "disabled") return "off"
  if (reason === "not_selected") return modelKnown === false ? "standby" : "unmatched"
  if (reason === "injected") return "on"
  return "error"
}

export function statusDot(state) {
  return DOT_COLORS[state] ?? "gray"
}

export function suffixOf(state) {
  return SUFFIX_STATES.includes(state) ? state : ""
}

export function resettableLayerOf(layers) {
  const on = LAYER_IDS.filter((id) => layers?.[id] === true)
  return on.length === 1 ? on[0] : null
}

function statusTitleKey({ enabled }) {
  return enabled ? "purge.card.status.on" : "purge.card.status.off"
}

// Fixed priority order: terminal states (error / unready / disabled) take
// precedence over !modelKnown so "Failed to read status", "Prompts not ready"
// and "Disabled" are never shadowed by "Model not determined".
export function statusSubtitleSpec({ state, reason, model = "", modelKnown = false }) {
  if (state === "error") return { key: "purge.card.status.subError", vars: {} }
  if (reason === "prompt_unbuilt" || state === "unready") return { key: "purge.card.status.subUnready", vars: {} }
  if (reason === "disabled") return { key: "purge.reason.disabled", vars: {} }
  if (!modelKnown) return { key: "purge.card.status.subModelUnknown", vars: {} }
  if (reason === "injected") {
    return {
      key: "purge.card.status.subInjected",
      vars: { model },
    }
  }
  if (reason === "not_selected") return { key: "purge.card.status.subNotSelected", vars: { model } }
  return { key: "purge.reason.disabled", vars: {} }
}

export function statusPreviewSummarySpec({ state, reason, layers = [], chars = 0, approxTokens = 0 }) {
  const list = Array.isArray(layers) ? layers : []
  const total = list.length || LAYER_IDS.length
  if (state === "on" || reason === "injected") {
    const applied = list.filter((layer) => layer?.applied === true).length
    return {
      key: "purge.card.status.previewActive",
      vars: { applied, total, chars: formatCount(chars), tokens: formatCount(approxTokens) },
    }
  }
  if (state === "unready" || reason === "prompt_unbuilt") {
    return { key: "purge.card.status.previewUnready", vars: {} }
  }
  const enabled = list.filter((layer) => layer?.enabled === true).length
  return {
    key: "purge.card.status.previewIdle",
    vars: { enabled, total },
  }
}

export function previewConclusionSpec({ reason, modelKnown = false, layerCount = 0, approxTokens = 0 }) {
  if (reason === "injected") {
    return { key: "purge.card.preview.conclusionInjected", vars: { count: layerCount, tokens: formatCount(approxTokens) } }
  }
  if (reason === "disabled") return { key: "purge.card.preview.conclusionDisabled", vars: {} }
  if (reason === "prompt_unbuilt") return { key: "purge.card.preview.conclusionUnready", vars: {} }
  if (reason === "not_selected") {
    return {
      key: modelKnown ? "purge.card.preview.conclusionNotSelected" : "purge.card.preview.conclusionModelUnknown",
      vars: {},
    }
  }
  return { key: "purge.card.preview.conclusionUnready", vars: {} }
}

function normalizeProbeLayer(layer) {
  const text = typeof layer?.text === "string" ? layer.text : ""
  const chars = Number.isFinite(layer?.chars) ? layer.chars : text.length
  return {
    id: typeof layer?.id === "string" ? layer.id : "",
    enabled: layer?.enabled === true,
    applied: layer?.applied === true,
    chars,
    approxTokens: Number.isFinite(layer?.approxTokens) ? layer.approxTokens : text ? estimateTokens(text) : approxTokens(chars),
    text,
  }
}

export function normalizeLastAttempt(raw) {
  if (!raw || typeof raw !== "object") return null
  return {
    reason: REASON_KEYS.includes(raw.reason) ? raw.reason : "disabled",
    model: String(raw.model ?? ""),
    layers: Number.isFinite(Number(raw.layers)) ? Number(raw.layers) : 0,
    chars: Number.isFinite(Number(raw.chars)) ? Number(raw.chars) : 0,
    at: String(raw.at ?? ""),
  }
}

export function alertsOf({ snapshot, configFile = "", home = "" } = {}) {
  const alerts = []
  if (snapshot?.configOk === false) {
    alerts.push({
      code: "config_invalid",
      message: alertKey("config_invalid"),
      ...(configFile ? { path: configFile } : {}),
    })
  }
  if (snapshot?.degraded === true) {
    alerts.push({
      code: "state_unwritable",
      message: alertKey("state_unwritable"),
      ...(home ? { path: home } : {}),
    })
  }
  const sections = snapshot?.sections && typeof snapshot.sections === "object" ? snapshot.sections : {}
  if (LAYER_IDS.every((id) => typeof sections[id] !== "string" || sections[id].length === 0)) {
    alerts.push({ code: "prompt_unbuilt", message: alertKey("prompt_unbuilt") })
  }
  return alerts
}

// Unified 3-card view model builder. Accepts either:
//   (a) OpenCode RPC shape: { status, probe, error }
//   (b) Direct core shape:  { snapshot, resolution, model, lastAttempt, alerts, version, upstreamVersion, error }
export function buildViewModel(input = {}) {
  const failed = input?.error === true || input?.error === "error"
  const hasSnapshot = input?.snapshot && typeof input.snapshot === "object" && input?.resolution && typeof input.resolution === "object"

  let enabled
  let scope
  let reason
  let model
  let modelKnown
  let layerCount
  let chars
  let approxTokens
  let defaultsEnabled
  let defaultsLayers
  let defaultsPolicy
  let defaultsSource
  let configPresent = false
  let previewLayers
  let redteam
  let lastAttempt
  let alerts
  let version
  let upstreamVersion

  if (hasSnapshot) {
    const snap = input.snapshot
    const res = input.resolution
    const sections = snap.sections && typeof snap.sections === "object" ? snap.sections : {}
    const applied = new Set(Array.isArray(res.layers) ? res.layers : [])
    const defs = snap.defaults ?? {
      enabled: snap.enabled === true,
      layers: snap.layers ?? DEFAULT_LAYER_FLAGS,
      modelPolicy: snap.modelPolicy ?? { include: ["*"], exclude: [] },
      source: "builtin",
    }

    enabled = snap.enabled === true
    scope = snap.scope === "project" ? "project" : "default"
    reason = REASON_KEYS.includes(res.reason) ? res.reason : "disabled"
    model = String(input.model ?? "")
    modelKnown = model !== ""
    layerCount = Array.isArray(res.layers) ? res.layers.length : 0
    chars = Number.isFinite(res.chars) ? res.chars : 0
    approxTokens = Number.isFinite(res.approxTokens) ? res.approxTokens : 0

    defaultsEnabled = defs.enabled === true
    defaultsLayers = { ...DEFAULT_LAYER_FLAGS }
    for (const id of LAYER_IDS) {
      if (typeof defs.layers?.[id] === "boolean") defaultsLayers[id] = defs.layers[id]
    }
    defaultsPolicy = policyParts(defs.modelPolicy)
    defaultsSource = ["settings", "config", "builtin"].includes(defs.source) ? defs.source : "builtin"

    previewLayers = LAYER_IDS.map((id) => {
      const text = typeof sections[id] === "string" ? sections[id] : ""
      return {
        id,
        enabled: snap.layers?.[id] === true,
        applied: applied.has(id),
        chars: text.length,
        approxTokens: estimateTokens(text),
        text,
      }
    })
    redteam = normalizeRedteamCard(snap.redteam, [])
    lastAttempt = normalizeLastAttempt(input.lastAttempt)
    alerts = Array.isArray(input.alerts) ? input.alerts : []
    version = String(input.version ?? "")
    upstreamVersion = String(input.upstreamVersion ?? snap.upstreamVersion ?? "")
  } else {
    const status = input?.status && typeof input.status === "object" ? input.status : {}
    const probe = input?.probe && typeof input.probe === "object" ? input.probe : null

    enabled = status.enabled === true
    scope = status.source === "project" ? "project" : "default"
    reason = REASON_KEYS.includes(probe?.reason) ? probe.reason : enabled ? "not_selected" : "disabled"
    model = typeof probe?.model === "string" ? probe.model : ""
    modelKnown = probe?.modelKnown === true || model !== ""
    const probeLayers = Array.isArray(probe?.layers) ? probe.layers.map(normalizeProbeLayer) : []
    layerCount = probeLayers.filter((layer) => layer.applied === true).length
    const totals = probe?.totals && typeof probe.totals === "object" ? probe.totals : {}
    chars = Number.isFinite(totals.chars) ? totals.chars : 0
    approxTokens = Number.isFinite(totals.approxTokens) ? totals.approxTokens : 0

    defaultsEnabled = status.defaultEnabled === true
    defaultsLayers = { ...DEFAULT_LAYER_FLAGS }
    for (const id of LAYER_IDS) {
      if (typeof status.layers?.[id] === "boolean") defaultsLayers[id] = status.layers[id]
    }
    defaultsPolicy = policyParts(status.modelPolicy)
    defaultsSource = ["settings", "config", "builtin"].includes(status.defaultsSource) ? status.defaultsSource : "builtin"
    configPresent = status.configPresent === true

    previewLayers = LAYER_IDS.map((id) => {
      const found = probeLayers.find((layer) => layer.id === id)
      return found ?? normalizeProbeLayer({ id })
    })
    redteam = normalizeRedteamCard(status.redteam, status.redteamSkills)
    lastAttempt = normalizeLastAttempt(probe?.lastAttempt ?? status.lastAttempt)
    alerts = (Array.isArray(status.alerts) ? status.alerts : [])
      .filter((alert) => alert && typeof alert === "object" && typeof alert.code === "string")
      .map((alert) => ({
        code: alert.code,
        message: String(alert.message ?? alertKey(alert.code)),
        ...(typeof alert.path === "string" && alert.path.length > 0 ? { path: alert.path } : {}),
      }))
    version = String(status.version ?? "")
    upstreamVersion = String(status.upstreamVersion ?? "")
  }

  const hasProjectOverride = scope === "project"
  const state = statusStateOf(reason, { error: failed, modelKnown })
  const dot = statusDot(state)
  const suffix = suffixOf(state)
  const canReset = defaultsSource === "settings"

  return {
    card: {
      status: {
        state,
        dot,
        suffix,
        enabled,
        scope,
        hasProjectOverride,
        reason,
        model,
        modelKnown,
        layerCount,
        chars,
        approxTokens,
        title: { key: statusTitleKey({ enabled }), vars: {} },
        subtitle: statusSubtitleSpec({ state, reason, model, modelKnown }),
        previewSummary: statusPreviewSummarySpec({ state, reason, layers: previewLayers, chars, approxTokens }),
        actions: [],
      },
      defaults: {
        enabled: defaultsEnabled,
        layers: defaultsLayers,
        modelPolicy: defaultsPolicy,
        source: defaultsSource,
        sourceKey: `purge.card.defaults.source.${defaultsSource}`,
        shadowingConfig: defaultsSource === "settings" && configPresent,
        canReset,
        resettableLayer: resettableLayerOf(defaultsLayers),
        policySummary: policySummary(defaultsPolicy),
        actions: canReset ? ["edit_policy", "reset_defaults"] : ["edit_policy"],
      },
      preview: {
        conclusion: previewConclusionSpec({ reason, modelKnown, layerCount, approxTokens }),
        layers: previewLayers,
        totals: { chars, approxTokens },
        lastAttempt,
      },
      redteam,
    },
    alerts,
    footer: { version, upstreamVersion },
  }
}

// Tooltip line descriptors (at most 3, in render order). Accepts either a flat
// status object (including scope:"draft") or a viewModel.
export function tipLineSpecs(input = {}) {
  const status = input?.card?.status ? input.card.status : input
  const scope = status?.scope
  const state = status?.state
  const enabled = status?.enabled === true
  const model = typeof status?.model === "string" ? status.model : ""
  const modelKnown = status?.modelKnown === true || model !== ""
  const count = Number.isFinite(Number(status?.layerCount))
    ? Number(status.layerCount)
    : Number.isFinite(Number(status?.layers))
      ? Number(status.layers)
      : 0
  const tokens = Number.isFinite(Number(status?.approxTokens)) ? Number(status.approxTokens) : 0

  if (scope === "draft") {
    return [
      { key: enabled ? "purge.host.draftTipOn" : "purge.host.draftTipOff", vars: {} },
      { key: "purge.host.draftHint", vars: {} },
    ]
  }
  if (state === "error") {
    return [
      { key: "purge.tip.error", vars: {} },
      { key: "purge.tip.openSettings", vars: {} },
    ]
  }
  if (state === "unready") {
    return [
      { key: "purge.tip.unready", vars: {} },
      { key: "purge.tip.unreadyHint", vars: {} },
    ]
  }
  if (state === "standby" || state === "unmatched") {
    return [
      modelKnown && state === "unmatched"
        ? { key: "purge.tip.unmatched", vars: { model } }
        : { key: "purge.tip.unmatchedUnknown", vars: {} },
      { key: "purge.tip.openSettings", vars: {} },
    ]
  }
  if (state === "off" || !enabled) {
    return [
      { key: "purge.tip.off", vars: {} },
      { key: "purge.tip.openSettings", vars: {} },
    ]
  }
  return [
    { key: "purge.tip.on", vars: {} },
    { key: "purge.tip.injectSummary", vars: { count, tokens: formatCount(tokens) } },
    { key: "purge.tip.openSettings", vars: {} },
  ]
}

export function tooltipText(t, input) {
  const tr = typeof t === "function" ? t : (key) => key
  return tipLineSpecs(input)
    .map((line) => truncateLine(tr(line.key, line.vars ?? {})))
    .filter((line) => line.length > 0)
    .slice(0, TOOLTIP_MAX_LINES)
}

export function ariaLabel(t, input) {
  return tooltipText(t, input).join(" · ")
}

export function resolveToast(t, descriptor) {
  const tr = typeof t === "function" ? t : (key) => key
  const key = typeof descriptor?.key === "string" ? descriptor.key : ""
  const variant = descriptor?.variant === "error" ? "error" : descriptor?.variant === "success" ? "success" : "info"
  return {
    title: tr("purge.app.label"),
    message: key ? tr(key, descriptor?.vars ?? {}) : "",
    variant,
    duration: TOAST_DURATION_MS,
  }
}
