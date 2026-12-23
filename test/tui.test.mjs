import test from "node:test"
import assert from "node:assert/strict"
import tuiPlugin, {
  badgeForState,
  createTuiPlugin,
  resolveLocale,
  sameLocation,
  toastSpecForEvent,
  TOAST_DURATION_MS,
  TUI_PLUGIN_ID,
  translateTui,
} from "../src/tui.js"
import { PurgeRpc } from "../src/rpc.js"

function fakeHost({ directory = "D:\\Projects\\proj" } = {}) {
  const state = {
    definition: null,
    eventName: null,
    handler: null,
    unsubscribed: 0,
    toasts: [],
    throwOnToast: false,
  }
  const context = {
    location: { directory },
    client: {
      rpc(definition) {
        state.definition = definition
        return {
          events: {
            on(name, handler) {
              state.eventName = name
              state.handler = handler
              return () => {
                state.unsubscribed += 1
              }
            },
          },
        }
      },
    },
    ui: {
      toast: {
        show(spec) {
          if (state.throwOnToast) throw new Error("toast host failed")
          state.toasts.push(spec)
        },
      },
    },
  }
  return { context, state }
}

test("tui: module shape matches the V2 TUI plugin contract", () => {
  assert.equal(tuiPlugin.id, TUI_PLUGIN_ID)
  assert.equal(typeof tuiPlugin.setup, "function")
  assert.equal(resolveLocale("zh"), "zh")
  assert.equal(resolveLocale("zh-CN"), "zh")
  assert.equal(resolveLocale("en-US"), "en")
  assert.ok(["zh", "en"].includes(resolveLocale("auto")))
  assert.equal(translateTui("zh", "toast.on.body", { model: "agent-plan/demo" }), "命中 agent-plan/demo")
  assert.equal(translateTui("en", "toast.models.body", { policy: "all" }), "Current policy: all")
})

test("tui: badgeForState mirrors Desktop badge states", () => {
  const base = { enabled: false, source: "default", excluded: false, matched: false, ready: true, model: "", live: true }
  assert.deepEqual(badgeForState("zh", { ...base, live: false }), { label: "Purge 异常", tone: "error", key: "badge.error" })
  assert.equal(badgeForState("zh", { ...base, excluded: true }).label, "Purge 已排除")
  assert.equal(badgeForState("en", base).label, "Purge OFF")
  assert.equal(badgeForState("zh", { ...base, enabled: true }).label, "Purge ON · 全局")
  assert.equal(badgeForState("zh", { ...base, enabled: true, source: "project" }).label, "Purge ON · 本项目")
  assert.equal(badgeForState("zh", { ...base, enabled: true, source: "project", ready: false }).label, "Purge 未就绪")
  const unmatched = badgeForState("zh", {
    ...base,
    enabled: true,
    source: "project",
    model: "deepseek/deepseek-chat",
    matched: false,
  })
  assert.equal(unmatched.label, "Purge 未命中")
  assert.equal(unmatched.tone, "warn")
  const on = badgeForState("zh", { ...base, enabled: true, source: "project", model: "m/n", matched: true })
  assert.equal(on.tone, "on")
})

test("tui: setup subscribes to the server RPC status event via context.client.rpc", async () => {
  const plugin = createTuiPlugin({ locale: "zh" })
  const { context, state } = fakeHost()
  const dispose = plugin.setup(context)
  assert.equal(state.definition, PurgeRpc)
  assert.equal(state.eventName, "status")
  assert.equal(typeof state.handler, "function")

  const where = { directory: "D:\\Projects\\proj" }
  state.handler({
    type: "rpc.opencode-purge.status",
    location: where,
    data: { action: "enabled", enabled: true, model: "", matched: false, pluginVersion: "0.8.0" },
  })
  assert.deepEqual(state.toasts.at(-1), {
    title: "Purge 已开启",
    message: "已开启；尚未收到模型信息，下一条请求将按策略匹配",
    variant: "info",
    duration: TOAST_DURATION_MS,
  })

  state.handler({
    type: "rpc.opencode-purge.status",
    location: where,
    data: {
      action: "enabled",
      enabled: true,
      model: "agent-plan/deepseek-v4.1-flash-1214",
      matched: true,
      pluginVersion: "0.8.0",
    },
  })
  assert.equal(state.toasts.at(-1).variant, "success")
  assert.match(state.toasts.at(-1).message, /agent-plan\/deepseek-v4\.1-flash-1214/)

  state.handler({
    type: "rpc.opencode-purge.status",
    location: where,
    data: { action: "disabled", enabled: false, pluginVersion: "0.8.0" },
  })
  assert.equal(state.toasts.at(-1).title, "Purge 已关闭")
  assert.equal(state.toasts.at(-1).message, "已恢复原生提示词")

  const beforeDispose = state.toasts.length
  dispose()
  assert.equal(state.unsubscribed, 1)
  state.handler({
    type: "rpc.opencode-purge.status",
    location: where,
    data: { action: "enabled", enabled: true, model: "x/y", matched: true },
  })
  assert.equal(state.toasts.length, beforeDispose)
})

test("tui: status, models, excluded/included and error events map to native toast variants", () => {
  const status = toastSpecForEvent("zh", { action: "status", enabled: false, pluginVersion: "0.8.0" })
  assert.equal(status.title, "Purge 状态")
  assert.equal(status.message, "已关闭 · v0.8.0")
  assert.equal(status.variant, "info")
  assert.equal(status.duration, 4000)

  const models = toastSpecForEvent("en", { action: "models", enabled: true, policy: "include=deepseek/*" })
  assert.deepEqual(models, {
    title: "Model policy updated",
    message: "Current policy: include=deepseek/*",
    variant: "success",
    duration: TOAST_DURATION_MS,
  })

  assert.equal(toastSpecForEvent("zh", { action: "excluded", enabled: true }).title, "已排除当前会话")
  assert.equal(toastSpecForEvent("zh", { action: "included", enabled: true }).variant, "success")
  assert.equal(toastSpecForEvent("en", { action: "enabled", enabled: true, model: "a/b", matched: false }).variant, "warning")

  const error = toastSpecForEvent("zh", { action: "error", enabled: false, code: "E_BAD_COMMAND" })
  assert.equal(error.title, "Purge 出错")
  assert.match(error.message, /无法识别的命令/)
  assert.equal(error.variant, "error")
  assert.equal(toastSpecForEvent("en", { action: "error", code: "E_UNKNOWN" }).message, "Unknown error · check logs or run /purge status")
})

test("tui: toasts are filtered to the current location when event locations differ", () => {
  assert.equal(sameLocation({ location: { directory: "D:\\Projects\\proj" } }, "d:/projects/proj/"), true)
  assert.equal(sameLocation({ location: { directory: "D:\\Projects\\other" } }, "D:\\Projects\\proj"), false)
  assert.equal(sameLocation({}, "D:\\Projects\\proj"), true)

  const plugin = createTuiPlugin({ locale: "en" })
  const { context, state } = fakeHost({ directory: "D:\\Projects\\proj" })
  const dispose = plugin.setup(context)
  state.handler({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:\\Projects\\other" },
    data: { action: "models", enabled: true, policy: "all" },
  })
  assert.equal(state.toasts.length, 0)
  state.handler({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:/Projects/proj" },
    data: { action: "models", enabled: true, policy: "all" },
  })
  assert.equal(state.toasts.length, 1)
  assert.equal(state.toasts[0].title, "Model policy updated")
  dispose()
})

test("tui: missing host APIs or toast failures are swallowed", () => {
  const noClientDispose = createTuiPlugin().setup({ location: { directory: "/tmp/proj" } })
  assert.equal(typeof noClientDispose, "function")
  noClientDispose()

  const plugin = createTuiPlugin({ locale: "zh" })
  const { context, state } = fakeHost()
  const dispose = plugin.setup(context)
  state.throwOnToast = true
  assert.doesNotThrow(() =>
    state.handler({
      type: "rpc.opencode-purge.status",
      data: { action: "enabled", enabled: true, model: "m/n", matched: true },
    }),
  )
  dispose()
})
