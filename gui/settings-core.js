// AUTO-GENERATED from src/settings-core.js by scripts/build-settings-core.mjs.
// Do not edit directly: run `npm run build:settings-core` after changing the ESM source.
"use strict"

// Locale JSON is embedded because the Desktop plugin sandbox exposes only
// the script's own JS modules to require(), not JSON files.
const zh = {
  "badge.on": "Purge ON · 本项目",
  "badge.onGlobal": "Purge ON · 全局",
  "badge.off": "Purge OFF",
  "badge.excluded": "Purge 已排除",
  "badge.unmatched": "Purge 未命中",
  "badge.unready": "Purge 未就绪",
  "badge.error": "Purge 异常",
  "action.toggle": "切换",
  "toast.on.title": "Purge 已开启",
  "toast.on.body": "命中 {{model}}",
  "toast.onPending.body": "已开启；尚未收到模型信息，下一条请求将按策略匹配",
  "toast.onUnmatched.body": "已开启，但当前模型未命中策略，不会注入 · /purge models",
  "toast.off.title": "Purge 已关闭",
  "toast.off.body": "已恢复原生提示词",
  "toast.exclude.title": "已排除当前会话",
  "toast.exclude.body": "输入 /purge include 可恢复",
  "toast.include.title": "已恢复当前会话",
  "toast.include.body": "继续按策略注入",
  "toast.models.title": "模型策略已更新",
  "toast.models.body": "当前策略：{{policy}}",
  "toast.layers.title": "提示词层已更新",
  "toast.layers.body": "当前启用：{{layers}}",
  "toast.status.title": "Purge 状态",
  "toast.status.on": "已开启 · {{model}} · v{{version}}",
  "toast.status.off": "已关闭 · v{{version}}",
  "toast.error.title": "Purge 出错",
  "toast.error.unknown": "未知错误 · 查看日志或运行 /purge status",
  "error.E_CONFIG_INVALID": "配置无效，已回退默认",
  "error.E_STATE_CORRUPT": "状态已重置",
  "error.E_STATE_UNWRITABLE": "状态目录不可写，已退化为内存态",
  "error.E_HOOK_UNAVAILABLE": "当前 OpenCode 版本不支持所需钩子",
  "error.E_MODEL_UNMATCHED": "当前模型未命中策略，不会注入",
  "error.E_SESSION_LOCATION": "该会话不属于当前项目",
  "error.E_RPC_UNAVAILABLE": "服务端 RPC 不可用",
  "error.E_PROMPT_UNBUILT": "提示词尚未构建",
  "error.E_BAD_COMMAND": "无法识别的命令 · 可用：on off status exclude include models help",
  "error.E_BAD_ARGUMENT": "参数无效 · 查看 /purge help",
  "error.E_INTERNAL": "内部错误",
  "settings.title": "Purge 设置",
  "settings.description": "管理当前项目的提示词注入、模型策略、提示词层与会话排除",
  "settings.entry": "Purge 设置",
  "settings.open": "设置",
  "settings.close": "关闭",
  "settings.section.overview": "总览",
  "settings.section.general": "通用",
  "settings.section.session": "当前会话",
  "settings.section.models": "模型策略",
  "settings.section.layers": "提示词层",
  "settings.section.diagnostics": "诊断",
  "settings.row.state": "当前状态",
  "settings.row.source": "作用域来源",
  "settings.row.model": "当前模型",
  "settings.row.matched": "策略匹配",
  "settings.row.session": "会话状态",
  "settings.row.policy": "生效策略",
  "settings.row.reason": "最近判定",
  "settings.row.lastError": "最近错误",
  "settings.row.promptChars": "提示词字符数",
  "settings.row.upstream": "上游提示词",
  "settings.row.native": "原生提示词过滤",
  "settings.value.enabled": "已开启",
  "settings.value.disabled": "已关闭",
  "settings.value.matched": "已命中",
  "settings.value.unmatched": "未命中",
  "settings.value.unknown": "尚未收到模型信息",
  "settings.value.none": "无",
  "settings.value.noSession": "未绑定会话",
  "settings.value.included": "正常注入",
  "settings.value.excluded": "已排除",
  "settings.value.sourceProject": "项目设置",
  "settings.value.sourceGlobal": "全局默认",
  "settings.value.sourceDefault": "内置默认",
  "settings.value.layerOn": "已启用",
  "settings.value.layerOff": "已关闭",
  "settings.action.enable": "开启当前项目",
  "settings.action.run": "执行",
  "settings.action.disable": "关闭当前项目",
  "settings.action.exclude": "排除当前会话",
  "settings.action.include": "恢复当前会话",
  "settings.action.modelsAll": "允许全部模型",
  "settings.action.modelsNone": "不匹配任何模型",
  "settings.action.modelsReset": "恢复配置默认策略",
  "settings.action.layerOn": "启用 {{layer}}",
  "settings.action.layerOff": "关闭 {{layer}}",
  "settings.action.layersReset": "恢复配置默认层"
}

const en = {
  "badge.on": "Purge ON · project",
  "badge.onGlobal": "Purge ON · global",
  "badge.off": "Purge OFF",
  "badge.excluded": "Purge excluded",
  "badge.unmatched": "Purge unmatched",
  "badge.unready": "Purge not ready",
  "badge.error": "Purge error",
  "action.toggle": "Toggle",
  "toast.on.title": "Purge enabled",
  "toast.on.body": "Matched {{model}}",
  "toast.onPending.body": "Enabled; no model seen yet. The next request will be matched against policy",
  "toast.onUnmatched.body": "Enabled, but the current model is not matched by policy; nothing is injected · /purge models",
  "toast.off.title": "Purge disabled",
  "toast.off.body": "Native prompt restored",
  "toast.exclude.title": "Session excluded",
  "toast.exclude.body": "Run /purge include to restore",
  "toast.include.title": "Session restored",
  "toast.include.body": "Injection resumes per policy",
  "toast.models.title": "Model policy updated",
  "toast.models.body": "Current policy: {{policy}}",
  "toast.layers.title": "Prompt layers updated",
  "toast.layers.body": "Enabled: {{layers}}",
  "toast.status.title": "Purge status",
  "toast.status.on": "Enabled · {{model}} · v{{version}}",
  "toast.status.off": "Disabled · v{{version}}",
  "toast.error.title": "Purge error",
  "toast.error.unknown": "Unknown error · check logs or run /purge status",
  "error.E_CONFIG_INVALID": "Configuration is invalid; defaults were used",
  "error.E_STATE_CORRUPT": "State was reset",
  "error.E_STATE_UNWRITABLE": "State directory is not writable; running in memory only",
  "error.E_HOOK_UNAVAILABLE": "This OpenCode version does not support the required hook",
  "error.E_MODEL_UNMATCHED": "The current model is not matched by policy; nothing is injected",
  "error.E_SESSION_LOCATION": "The session belongs to another project",
  "error.E_RPC_UNAVAILABLE": "Server RPC is unavailable",
  "error.E_PROMPT_UNBUILT": "The prompt has not been built yet",
  "error.E_BAD_COMMAND": "Unknown command · available: on off status exclude include models help",
  "error.E_BAD_ARGUMENT": "Invalid arguments · see /purge help",
  "error.E_INTERNAL": "Internal error",
  "settings.title": "Purge settings",
  "settings.description": "Manage prompt injection, model policy, prompt layers and session exclusion for this project",
  "settings.entry": "Purge settings",
  "settings.open": "Settings",
  "settings.close": "Close",
  "settings.section.overview": "Overview",
  "settings.section.general": "General",
  "settings.section.session": "Current session",
  "settings.section.models": "Model policy",
  "settings.section.layers": "Prompt layers",
  "settings.section.diagnostics": "Diagnostics",
  "settings.row.state": "Current state",
  "settings.row.source": "Scope source",
  "settings.row.model": "Current model",
  "settings.row.matched": "Policy match",
  "settings.row.session": "Session state",
  "settings.row.policy": "Effective policy",
  "settings.row.reason": "Last decision",
  "settings.row.lastError": "Last error",
  "settings.row.promptChars": "Prompt characters",
  "settings.row.upstream": "Upstream prompt",
  "settings.row.native": "Native prompt filtering",
  "settings.value.enabled": "Enabled",
  "settings.value.disabled": "Disabled",
  "settings.value.matched": "Matched",
  "settings.value.unmatched": "Unmatched",
  "settings.value.unknown": "No model observed yet",
  "settings.value.none": "None",
  "settings.value.noSession": "No session bound",
  "settings.value.included": "Injecting",
  "settings.value.excluded": "Excluded",
  "settings.value.sourceProject": "Project setting",
  "settings.value.sourceGlobal": "Global default",
  "settings.value.sourceDefault": "Built-in default",
  "settings.value.layerOn": "On",
  "settings.value.layerOff": "Off",
  "settings.action.enable": "Enable this project",
  "settings.action.run": "Apply",
  "settings.action.disable": "Disable this project",
  "settings.action.exclude": "Exclude this session",
  "settings.action.include": "Restore this session",
  "settings.action.modelsAll": "Allow all models",
  "settings.action.modelsNone": "Match no models",
  "settings.action.modelsReset": "Reset to configured policy",
  "settings.action.layerOn": "Enable {{layer}}",
  "settings.action.layerOff": "Disable {{layer}}",
  "settings.action.layersReset": "Reset layers to configured defaults"
}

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

module.exports = core
