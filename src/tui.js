// OpenCode CLI/TUI plugin part (`./tui` export).
// The server plugin emits semantic RPC status events; this part only renders
// them as native TUI toasts with context.ui.toast.show. It never registers
// commands or touches the server state.
//
// Runtime dependencies: only the local RPC contract module. The host supplies
// `context.client.rpc(...)` and `context.ui.toast.show(...)`.

import { PurgeRpc } from "./rpc.js"

export const TUI_PLUGIN_ID = "opencode-purge-tui"
export const TOAST_DURATION_MS = 4000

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

const COPY = {
  zh: {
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
  },
  en: {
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
  },
}

export function resolveLocale(preference = "auto") {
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

export function translateTui(locale, key, vars = {}) {
  const table = COPY[locale] ?? COPY.en
  let text = table[key] ?? COPY.en[key] ?? key
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{{${name}}}`, String(value))
  }
  return text
}

export function badgeForState(locale, state) {
  let key
  let tone
  if (!state?.live) [key, tone] = ["badge.error", "error"]
  else if (state.excluded) [key, tone] = ["badge.excluded", "off"]
  else if (!state.enabled) [key, tone] = ["badge.off", "off"]
  else if (!state.ready) [key, tone] = ["badge.unready", "warn"]
  else if (state.model && !state.matched) [key, tone] = ["badge.unmatched", "warn"]
  else if (state.source === "project") [key, tone] = ["badge.on", "on"]
  else [key, tone] = ["badge.onGlobal", "on"]
  return { label: translateTui(locale, key), tone, key }
}

export function toastSpecForEvent(locale, data) {
  const action = String(data?.action ?? "status")
  const vars = {
    model: data?.model ? String(data.model) : "—",
    policy: data?.policy ? String(data.policy) : "all",
    version: data?.pluginVersion ? String(data.pluginVersion) : "—",
    upstream: data?.upstreamVersion ? String(data.upstreamVersion) : "—",
  }
  const spec = (titleKey, messageKey, variant) => ({
    title: translateTui(locale, titleKey, vars),
    message: translateTui(locale, messageKey, vars),
    variant,
    duration: TOAST_DURATION_MS,
  })

  if (action === "error") {
    const code = String(data?.code ?? "E_INTERNAL")
    return {
      title: translateTui(locale, "toast.error.title", vars),
      message: translateTui(locale, ERROR_KEYS[code] ?? "toast.error.unknown", vars),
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
  return spec("toast.status.title", data?.enabled ? "toast.status.on" : "toast.status.off", "info")
}

export function sameLocation(event, currentDirectory) {
  const eventDirectory = event?.location?.directory ?? event?.data?.directory
  if (!eventDirectory || !currentDirectory) return true
  const normalize = (value) =>
    String(value)
      .replace(/\\/g, "/")
      .replace(/\/+$/, "")
      .toLowerCase()
  return normalize(eventDirectory) === normalize(currentDirectory)
}

export function createTuiPlugin({ definition = PurgeRpc, locale = "auto" } = {}) {
  return {
    id: TUI_PLUGIN_ID,
    setup(context) {
      let unsubscribe = null
      let disposed = false
      try {
        const rpc = context?.client?.rpc?.(definition)
        const events = rpc?.events
        if (!events || typeof events.on !== "function") return () => {}
        const chosenLocale = resolveLocale(locale)
        const currentDirectory = context?.location?.directory
        const off = events.on("status", (event) => {
          if (disposed) return
          try {
            if (!sameLocation(event, currentDirectory)) return
            const data = event?.data && typeof event.data === "object" ? event.data : (event ?? {})
            const toast = context?.ui?.toast
            if (toast && typeof toast.show === "function") toast.show(toastSpecForEvent(chosenLocale, data))
          } catch {
            // A toast failure must never break the TUI or the plugin.
          }
        })
        if (typeof off === "function") unsubscribe = off
      } catch {
        return () => {}
      }
      return () => {
        disposed = true
        try {
          unsubscribe?.()
        } catch {
          // best-effort cleanup
        }
      }
    },
  }
}

export default createTuiPlugin()
