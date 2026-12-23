import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import test from "node:test"
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { ERRORS } from "../src/copy.js"
import settingsCore from "../src/settings-core.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const readText = (rel) => fs.readFileSync(path.join(root, rel), "utf8")
const readJson = (rel) => JSON.parse(readText(rel))

function loadGui(locale, { wrapped = true, emitOnToggle = false, startTime } = {}) {
  const code = readText("gui/init.js")
  const strings = readJson(`gui/locales/${locale}.json`)
  const toasts = []
  const rpcCalls = []
  const slots = []
  const pages = []
  const openedSettings = []
  const events = { on: [], connected: [] }

  let snapshot = {
    pluginVersion: "0.8.0",
    upstreamVersion: "1.8.22",
    enabled: false,
    scope: "project",
    source: "default",
    layers: { main: true, boost: true, capability: true },
    model: "deepseek/deepseek-chat",
    matched: true,
    excluded: false,
    ready: true,
    policy: "all",
    prompt: { chars: 10, approxTokens: 4, sha256: "x", capabilityVersion: "1" },
    config: { valid: true, warnings: [] },
    state: { backend: "storage", degraded: false, warnings: [] },
    hooks: { context: "ok", "http.request": "disabled" },
    diagnostics: { lastError: null, lastAttempt: null, native: null },
  }

  const Server = {
    async RpcAsync(id, method, input, options) {
      rpcCalls.push({ id, method, input, options })
      const envelope = (value) => (wrapped ? { output: { ...value } } : { ...value })
      if (method === "status") return { ok: true, status: 200, json: envelope(snapshot) }
      if (method === "toggle") {
        snapshot = { ...snapshot, enabled: !snapshot.enabled, source: "project" }
        if (emitOnToggle) {
          events.on[0]?.cb({
            type: "rpc.opencode-purge.status",
            location: { directory: options.directory },
            data: { action: snapshot.enabled ? "enabled" : "disabled", ...snapshot },
          })
        }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "setEnabled") {
        snapshot = { ...snapshot, enabled: input?.enabled === true, source: "project" }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "exclude") {
        snapshot = { ...snapshot, excluded: true }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "include") {
        snapshot = { ...snapshot, excluded: false }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "setModelPolicy") {
        const include = input?.include ?? []
        const exclude = input?.exclude ?? []
        const policy =
          include.length === 0
            ? "none"
            : include.length === 1 && include[0] === "*" && exclude.length === 0
              ? "all"
              : `include=${include.join(",")}${exclude.length ? ` exclude=${exclude.join(",")}` : ""}`
        snapshot = { ...snapshot, policy }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "resetModelPolicy") {
        snapshot = { ...snapshot, policy: "all" }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "setLayers") {
        const { sessionID: _sessionID, ...patch } = input ?? {}
        snapshot = { ...snapshot, layers: { ...snapshot.layers, ...patch } }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      if (method === "resetLayers") {
        snapshot = { ...snapshot, layers: { main: true, boost: true, capability: true } }
        return { ok: true, status: 200, json: envelope(snapshot) }
      }
      return { ok: false, status: 404, error: "unknown method" }
    },
    OnEvent(prefix, options) {
      return {
        Connect(cb) {
          events.on.push({ prefix, options, cb })
          return () => {}
        },
      }
    },
    Connected: {
      Connect(cb) {
        events.connected.push(cb)
        return () => {}
      },
    },
  }

  const Toast = {
    Success: (title, description) => toasts.push({ kind: "success", title, description }),
    Error: (title, description) => toasts.push({ kind: "error", title, description }),
    Info: (title, description) => toasts.push({ kind: "info", title, description }),
    Show: (spec) => toasts.push({ kind: "show", ...spec }),
  }

  const I18n = {
    T(key, vars) {
      let text = strings[key]
      if (text === undefined) return key
      for (const [name, value] of Object.entries(vars ?? {})) text = text.replaceAll(`{{${name}}}`, String(value))
      return text
    },
  }

  const ctx = {
    GetService(name) {
      return { Server, Toast, I18n, Layout: { OpenSettings: (id) => openedSettings.push(id) } }[name]
    },
    CreateSignal() {
      return { Fire() {}, Version() { return 0 } }
    },
    AddSlot(spec) {
      slots.push(spec)
      return { dispose() {} }
    },
    AddSettingsPage(spec) {
      pages.push(spec)
      return { dispose() {} }
    },
  }

  const ui = {
    frame: (props, children) => ({ type: "frame", props, children }),
    badge: (props) => ({ type: "badge", props }),
    button: (props) => ({ type: "button", props }),
    text: (value, style) => ({ type: "text", props: { value, style } }),
    col: (props, children) => ({ type: "col", props, children }),
    settingsList: (props, children) => ({ type: "settingsList", props, children }),
    settingsRow: (props, control) => ({ type: "settingsRow", props, control }),
  }

  const module = { exports: {} }
  const clock = startTime === undefined ? null : { value: startTime }
  const SandboxDate = clock ? class extends Date { static now() { return clock.value } } : Date
  const sandbox = {
    module,
    exports: module.exports,
    require(id) {
      if (id === "@opencode/plugin") return { defineWindow: (fn) => fn }
      if (id === "@opencode/ui") return ui
      if (id === "./settings-core.js") return settingsCore
      throw new Error(`unexpected require: ${id}`)
    },
    Date: SandboxDate,
    Promise,
    console,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, sandbox, { filename: "gui/init.js" })
  sandbox.module.exports(ctx)

  return {
    slots,
    toasts,
    rpcCalls,
    events,
    clock,
    pages,
    openedSettings,
    setSnapshot(next) {
      snapshot = { ...snapshot, ...next }
    },
  }
}

const view = { Memo: (_key, _version, build) => build(), Handler: (fn) => fn }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function findChild(tree, type) {
  return tree.children.find((child) => child.type === type)
}

function findSettingRow(tree, id) {
  if (!tree || typeof tree !== "object") return null
  if (tree.type === "settingsRow" && tree.props?.id === id) return tree
  for (const child of [...(tree.children ?? []), tree.control].filter(Boolean)) {
    const found = findSettingRow(child, id)
    if (found) return found
  }
  return null
}

test("gui: plugin.toml manifest and package exports", () => {
  const toml = readText("gui/plugin.toml")
  const pick = (name) => new RegExp(`^${name}\\s*=\\s*(.+)$`, "m").exec(toml)?.[1]?.trim()
  const pkg = readJson("package.json")

  assert.equal(pick("id"), '"opencode-purge"')
  assert.match(pick("contract"), /^"\d+\.\d+"$/)
  assert.equal(pick("entry"), '"init.js"')
  assert.equal(pick("version"), `"${pkg.version}"`)
  assert.match(toml, /^capabilities\s*=\s*\["server-rpc"\]$/m)
  assert.ok(fs.existsSync(path.join(root, "gui", "init.js")))
  assert.ok(fs.existsSync(path.join(root, "gui", "package.json")))

  assert.equal(pkg.exports["./gui-experimental"], "./gui/plugin.toml")
  assert.ok(pkg.files.includes("gui"))
})

test("gui: locale catalogs match each other and cover every key used by init.js", () => {
  const zh = readJson("gui/locales/zh.json")
  const en = readJson("gui/locales/en.json")
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())

  const code = readText("gui/init.js")
  const used = new Set([...code.matchAll(/"(?:badge|action|toast|error)\.[A-Za-z0-9_.]+"/g)].map((m) => m[0].slice(1, -1)))
  assert.ok(used.size > 10)
  for (const key of used) {
    assert.ok(key in zh, `zh missing key ${key}`)
    assert.ok(key in en, `en missing key ${key}`)
  }

  const errorKeys = [...code.matchAll(/"(error\.[A-Z_]+)"/g)].map((m) => m[1].replace(/^error\./, ""))
  assert.deepEqual([...new Set(errorKeys)].sort(), Object.keys(ERRORS).sort())
})

test("gui: renders badge, refreshes via RPC, toggles and shows a success toast", async () => {
  const gui = loadGui("zh")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  assert.equal(slot.id, "status")
  assert.equal(slot.at, "sidebar.footer")

  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()

  const offTree = slot.render(view, props)
  const offBadge = findChild(offTree, "badge")
  assert.ok(offBadge.props.text.includes("Purge OFF"))
  assert.equal(gui.rpcCalls[0].id, "opencode-purge")
  assert.equal(gui.rpcCalls[0].method, "status")
  assert.equal(gui.rpcCalls[0].options.directory, "D:/proj")

  const button = findChild(offTree, "button")
  await button.props.onPress()
  assert.ok(gui.toasts.some((t) => t.kind === "success" && t.title.includes("已开启")))

  const onTree = slot.render(view, props)
  const onBadge = findChild(onTree, "badge")
  assert.ok(onBadge.props.text.includes("Purge ON"))
})

test("gui: accepts unwrapped RPC payloads as well as { output } envelopes", async () => {
  const gui = loadGui("zh", { wrapped: false })
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()
  const offTree = slot.render(view, props)
  assert.ok(findChild(offTree, "badge").props.text.includes("Purge OFF"))

  await findChild(offTree, "button").props.onPress()
  assert.ok(gui.toasts.some((t) => t.kind === "success" && t.title.includes("已开启")))
  assert.ok(findChild(slot.render(view, props), "badge").props.text.includes("Purge ON"))
})

test("gui: click renders one toast even when the server event arrives before RpcAsync resolves", async () => {
  const gui = loadGui("zh", { emitOnToggle: true })
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()

  const button = findChild(slot.render(view, props), "button")
  await button.props.onPress()
  await tick()
  const enabledToasts = gui.toasts.filter((t) => t.title === "Purge 已开启")
  assert.equal(enabledToasts.length, 1)
  assert.ok(findChild(slot.render(view, props), "badge").props.text.includes("Purge ON"))

  gui.toasts.length = 0
  await findChild(slot.render(view, props), "button").props.onPress()
  await tick()
  const disabledToasts = gui.toasts.filter((t) => t.title === "Purge 已关闭")
  assert.equal(disabledToasts.length, 1)
  assert.ok(findChild(slot.render(view, props), "badge").props.text.includes("Purge OFF"))
})

test("gui: click suppresses only events inside the 2500ms window", async () => {
  const gui = loadGui("zh", { startTime: 1_000_000 })
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()
  await findChild(slot.render(view, props), "button").props.onPress()
  await tick()
  const afterPress = gui.toasts.length
  assert.equal(afterPress, 1)

  gui.clock.value += 1000
  gui.events.on[0].cb({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:/proj" },
    data: { action: "models", enabled: true, policy: "all", pluginVersion: "0.8.0" },
  })
  await tick()
  assert.equal(gui.toasts.length, afterPress)

  gui.clock.value += 2000
  gui.events.on[0].cb({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:/proj" },
    data: { action: "models", enabled: true, policy: "all", pluginVersion: "0.8.0" },
  })
  await tick()
  assert.equal(gui.toasts.length, afterPress + 1)
  assert.equal(gui.toasts.at(-1).title, "模型策略已更新")
})

test("gui: Server.Connected refreshes status after reconnect", async () => {
  const gui = loadGui("zh")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()
  assert.equal(gui.rpcCalls.filter((call) => call.method === "status").length, 1)

  gui.setSnapshot({ enabled: true, source: "project", matched: true, model: "deepseek/deepseek-chat" })
  assert.equal(gui.events.connected.length, 1)
  gui.events.connected[0]()
  await tick()
  assert.equal(gui.rpcCalls.filter((call) => call.method === "status").length, 2)
  assert.ok(findChild(slot.render(view, props), "badge").props.text.includes("Purge ON"))
})

test("gui: view.Memo version key changes when model availability changes", async () => {
  const gui = loadGui("zh")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  gui.setSnapshot({ enabled: true, source: "project", matched: false, model: "", ready: true })
  const calls = []
  const cache = new Map()
  const memoView = {
    Handler: (fn) => fn,
    Memo(key, version, build) {
      calls.push({ key, version })
      const id = `${key}:${version}`
      if (cache.has(id)) return cache.get(id)
      const tree = build()
      cache.set(id, tree)
      return tree
    },
  }
  slot.render(memoView, props)
  await tick()
  let tree = slot.render(memoView, props)
  assert.equal(findChild(tree, "badge").props.text, "Purge ON · 本项目")
  const firstVersion = calls.at(-1).version

  gui.setSnapshot({ model: "deepseek/deepseek-chat", matched: false })
  gui.events.connected[0]()
  await tick()
  tree = slot.render(memoView, props)
  const secondVersion = calls.at(-1).version
  assert.notEqual(secondVersion, firstVersion)
  assert.ok(secondVersion.includes("deepseek/deepseek-chat"))
  assert.equal(findChild(tree, "badge").props.text, "Purge 未命中")
})

test("gui: left navigation entry below automations opens the Purge settings page", async () => {
  const gui = loadGui("zh")
  const nav = gui.slots.find((item) => item.at === "sidebar.section")
  assert.ok(nav)
  assert.equal(nav.id, "navigation")
  const entry = nav.render(view, {})
  assert.equal(entry.type, "button")
  assert.equal(entry.props.key, "opencode-purge-sidebar-entry")
  assert.equal(entry.props.text, "Purge 设置")
  assert.equal(entry.props.icon, "shield")
  assert.equal(entry.props.variant, "ghost")
  assert.equal(entry.props.w, "full")
  assert.equal(entry.props.justify, "start")
  assert.equal(entry.props.px, 12)
  const footer = gui.slots.find((item) => item.at === "sidebar.footer")
  const footerTree = footer.render(view, { directory: "D:/proj", server: "local" })
  assert.ok(!footerTree.children.some((child) => child.props?.key === "opencode-purge-settings"))
  await entry.props.onPress()
  assert.deepEqual(gui.openedSettings, ["opencode-purge"])
  assert.equal(gui.pages.length, 1)
  assert.equal(gui.pages[0].id, "opencode-purge")
})

test("gui: settings page renders the shared view model and actions call server RPC", async () => {
  const gui = loadGui("zh")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()
  const page = gui.pages[0]
  assert.equal(page.icon, "shield")
  let tree = page.render(view, {})
  assert.equal(tree.type, "col")
  assert.equal(findSettingRow(tree, "opencode-purge-overview-state").control.props.value, "Purge OFF")
  assert.equal(findSettingRow(tree, "opencode-purge-action-session-toggle").control.props.disabled, true)

  await findSettingRow(tree, "opencode-purge-action-toggle-enabled").control.props.onPress()
  await tick()
  assert.ok(gui.rpcCalls.some((call) => call.method === "setEnabled" && call.input.enabled === true))
  tree = page.render(view, {})
  assert.equal(findSettingRow(tree, "opencode-purge-overview-state").control.props.value, "Purge ON · 本项目")

  await findSettingRow(tree, "opencode-purge-action-layer-boost").control.props.onPress()
  await tick()
  assert.ok(gui.rpcCalls.some((call) => call.method === "setLayers" && call.input.boost === false))
  tree = page.render(view, {})
  assert.equal(findSettingRow(tree, "opencode-purge-layers-layer-row-boost").control.props.value, "已关闭")
  assert.ok(
    gui.toasts.some((toast) => toast.title === "提示词层已更新" && toast.description === "当前启用：main, capability"),
  )

  await findSettingRow(tree, "opencode-purge-action-model-none").control.props.onPress()
  await tick()
  assert.ok(
    gui.rpcCalls.some((call) => call.method === "setModelPolicy" && Array.isArray(call.input.include) && call.input.include.length === 0),
  )
  tree = page.render(view, {})
  assert.equal(findSettingRow(tree, "opencode-purge-models-policy").control.props.value, "none")
  assert.ok(gui.toasts.some((toast) => toast.title === "模型策略已更新"))
})

test("gui: server event toasts for the matching directory only", async () => {
  const gui = loadGui("en")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  slot.render(view, props)
  await tick()

  gui.setSnapshot({ enabled: true, source: "project", matched: true, model: "deepseek/deepseek-chat" })
  const handler = gui.events.on[0].cb
  assert.equal(gui.events.on[0].prefix, "rpc.opencode-purge.")

  handler({
    type: "rpc.opencode-purge.status",
    server: "local",
    location: { directory: "D:/proj" },
    data: {
      action: "enabled",
      enabled: true,
      matched: true,
      model: "deepseek/deepseek-chat",
      pluginVersion: "0.8.0",
      upstreamVersion: "1.8.22",
      policy: "all",
      code: "OK",
    },
  })
  await tick()
  assert.ok(
    gui.toasts.some((t) => t.kind === "success" && t.title === "Purge enabled" && t.description.includes("deepseek/deepseek-chat")),
  )

  const before = gui.toasts.length
  handler({
    type: "rpc.opencode-purge.status",
    server: "local",
    location: { directory: "D:/other" },
    data: { action: "disabled", enabled: false },
  })
  assert.equal(gui.toasts.length, before)

  const tree = slot.render(view, props)
  assert.ok(findChild(tree, "badge").props.text.includes("Purge ON · project"))
})

test("gui: enabling before any model is known shows pending copy, not unmatched", async () => {
  const gui = loadGui("zh")
  const slot = gui.slots.find((item) => item.at === "sidebar.footer")
  const props = { directory: "D:/proj", server: "local" }
  gui.setSnapshot({ enabled: false, source: "default", matched: false, model: "" })
  slot.render(view, props)
  await tick()

  const offTree = slot.render(view, props)
  const button = findChild(offTree, "button")
  await button.props.onPress()

  const enabledToast = gui.toasts.find((t) => t.title === "Purge 已开启")
  assert.ok(enabledToast)
  assert.equal(enabledToast.kind, "show")
  assert.equal(enabledToast.variant, "default")
  assert.match(enabledToast.description, /尚未收到模型信息/)
  assert.ok(!enabledToast.description.includes("未命中策略"))

  const onBadge = findChild(slot.render(view, props), "badge")
  assert.ok(onBadge.props.text.includes("Purge ON"))

  const gui2 = loadGui("zh")
  gui2.slots[0].render(view, props)
  await tick()
  gui2.events.on[0].cb({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:/proj" },
    data: { action: "enabled", enabled: true, model: "deepseek/deepseek-chat", matched: false, policy: "openai/*" },
  })
  await tick()
  const unmatched = gui2.toasts.find((t) => t.title === "Purge 已开启")
  assert.ok(unmatched)
  assert.match(unmatched.description, /未命中策略/)
})

test("gui: error events use localized error copy", async () => {
  const gui = loadGui("zh")
  const handler = gui.events.on[0].cb
  handler({
    type: "rpc.opencode-purge.status",
    location: { directory: "D:/proj" },
    data: { action: "error", enabled: false, code: "E_BAD_COMMAND" },
  })
  assert.ok(gui.toasts.some((t) => t.kind === "error" && t.description.includes("无法识别的命令")))
})
