import test from "node:test"
import assert from "node:assert/strict"
import Module from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const GUI_DIR = path.join(ROOT, "dist", "opencode-purge", "gui")
const GUI_INIT = path.join(GUI_DIR, "init.js")

function loadGuiInit({ rpcHandler, modelsList = [], dialogService = null, copied = null }) {
  const origLoad = Module._load
  const toasts = []
  const openedSettings = []
  const openedPanels = []
  const memoKeys = []
  const memoCache = new Map()
  const memoBuilds = new Map()
  const withdrawn = []
  const panels = []
  const dialogs = []
  const commands = []
  const slots = []
  const createdEditors = []
  let slotDef = null
  let sidebarSlotDef = null
  let pageDef = null
  const eventListeners = []
  const connectedListeners = []
  const i18nChangedListeners = []

  const fakePlugin = {
    defineWindow(factory) {
      return factory
    },
  }
  const fakeUi = new Proxy({}, {
    get(_target, prop) {
      return (...args) => ({ type: String(prop), args })
    },
  })

  Module._load = function patched(request, parent, isMain) {
    if (request === "@opencode/plugin") return fakePlugin
    if (request === "@opencode/ui") return fakeUi
    return origLoad.call(this, request, parent, isMain)
  }
  let factory
  const req = Module.createRequire(import.meta.url)
  try {
    for (const cached of Object.keys(req.cache)) {
      if (cached.startsWith(GUI_DIR)) delete req.cache[cached]
    }
    factory = req(GUI_INIT)
  } finally {
    Module._load = origLoad
  }

  const ctx = {
    GetService(name) {
      if (name === "Server") {
        return {
          RpcAsync: rpcHandler,
          OnEvent: () => ({ Connect: (fn) => eventListeners.push(fn) }),
          Connected: { Connect: (fn) => connectedListeners.push(fn) },
        }
      }
      if (name === "Toast") {
        return {
          Success: (title, msg) => toasts.push({ variant: "success", title, msg }),
          Error: (title, msg) => toasts.push({ variant: "error", title, msg }),
          Show: (spec) => toasts.push({ variant: "info", ...spec }),
        }
      }
      if (name === "I18n") {
        return {
          T: (key, vars = {}) => `${key}:${JSON.stringify(vars)}`,
          Changed: { Connect: (fn) => i18nChangedListeners.push(fn) },
        }
      }
      if (name === "Layout") {
        return {
          OpenSettings: (id) => openedSettings.push(id),
          OpenPanel: (id) => {
            openedPanels.push(id)
            return true
          },
        }
      }
      if (name === "Models") {
        return { List: () => modelsList }
      }
      if (name === "Dialog") {
        return dialogService
      }
      if (name === "System" && Array.isArray(copied)) {
        return { CopyText: (text) => copied.push(String(text)) }
      }
      return null
    },
    CreateSignal: () => ({ Fire() {} }),
    CreateEditor: (init) => {
      let text = String(init ?? "")
      let focused = false
      let version = 1
      const changedListeners = []
      const focusListeners = []
      const keyListeners = []
      const editor = {
        Text: () => text,
        Version: () => version,
        SetText: (v) => {
          text = String(v ?? "")
          version += 1
          for (const fn of changedListeners) fn()
        },
        Focused: () => focused,
        Focus: () => {
          focused = true
          version += 1
          for (const fn of focusListeners) fn(true)
        },
        Blur: () => {
          focused = false
          version += 1
          for (const fn of focusListeners) fn(false)
        },
        EmitKey: (keyName) => {
          for (const fn of keyListeners) fn(keyName)
        },
        Changed: { Connect: (fn) => changedListeners.push(fn) },
        FocusChanged: { Connect: (fn) => focusListeners.push(fn) },
        KeyPressed: { Connect: (fn) => keyListeners.push(fn) },
      }
      createdEditors.push(editor)
      return editor
    },
    AddSettingsPage(def) {
      pageDef = def
      return { Withdraw() { withdrawn.push("settings") } }
    },
    AddSlot(def) {
      slots.push(def)
      if (def.at === "composer.toolbar") slotDef = def
      if (def.at === "sidebar.section") sidebarSlotDef = def
      return { Withdraw() { withdrawn.push(`slot:${def.id}`) } }
    },
    AddPanel(def) {
      panels.push(def)
      return { Withdraw() { withdrawn.push(`panel:${def.id}`) } }
    },
    AddDialog(def) {
      dialogs.push(def)
      return { Withdraw() { withdrawn.push(`dialog:${def.id}`) } }
    },
    AddCommand(def) {
      commands.push(def)
      return { Withdraw() { withdrawn.push(`command:${def.id}`) } }
    },
  }

  factory(ctx)
  const fakeView = {
    dark: false,
    Memo(id, key, fn) {
      memoKeys.push({ id, key })
      const prev = memoCache.get(id)
      if (prev && prev.key === key) return prev.value
      const value = fn()
      memoCache.set(id, { key, value })
      memoBuilds.set(id, (memoBuilds.get(id) ?? 0) + 1)
      return value
    },
    Handler: (fn) => fn,
  }
  return {
    slotDef,
    sidebarSlotDef,
    slots,
    pageDef,
    panels,
    dialogs,
    commands,
    createdEditors,
    toasts,
    openedSettings,
    openedPanels,
    memoKeys,
    memoBuilds,
    withdrawn,
    eventListeners,
    connectedListeners,
    i18nChangedListeners,
    fakeView,
  }
}

function findProps(node, predicate, seen = new Set()) {
  if (!node || typeof node !== "object" || seen.has(node)) return null
  seen.add(node)
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findProps(item, predicate, seen)
      if (hit) return hit
    }
    return null
  }
  if (Array.isArray(node.args)) {
    const first = node.args[0]
    if (first && typeof first === "object" && !Array.isArray(first) && predicate(first)) return first
    for (const arg of node.args) {
      const hit = findProps(arg, predicate, seen)
      if (hit) return hit
    }
  }
  if (Array.isArray(node.children)) return findProps(node.children, predicate, seen)
  return null
}

test("opencode-gui: firstRun fires only when enabled=true, view.Memo excludes 40KB prompt body, and sessionID scopes open-settings", async () => {
  const bigPrompt = `SENTINEL-GUI-${"X".repeat(2000)}`
  const statusPayload = {
    version: "1.0.0",
    upstreamVersion: "1.8.22",
    enabled: true,
    source: "default",
    defaultEnabled: true,
    defaultsSource: "builtin",
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy: { include: ["OpenAI/GPT-5"], exclude: [] },
    prompt: { chars: bigPrompt.length, approxTokens: Math.ceil(bigPrompt.length / 3) },
    lastAttempt: { reason: "injected", model: "openai/gpt-5", layers: 3, chars: 12345, at: "2026-12-25T00:00:00.000Z" },
    alerts: [],
  }
  const probePayload = {
    reason: "injected",
    injected: true,
    model: "openai/gpt-5",
    modelKnown: true,
    layers: [
      { id: "main", enabled: true, applied: true, chars: bigPrompt.length, approxTokens: 700, text: bigPrompt },
      { id: "highRisk", enabled: false, applied: false, chars: 0, approxTokens: 0, text: "" },
      { id: "boost", enabled: true, applied: true, chars: 5, approxTokens: 2, text: "BOOST" },
      { id: "capability", enabled: true, applied: true, chars: 3, approxTokens: 1, text: "CAP" },
    ],
    totals: { chars: bigPrompt.length + 8, approxTokens: 703 },
    lastAttempt: statusPayload.lastAttempt,
  }

  let statusCalls = 0
  const harness = loadGuiInit({
    rpcHandler: async (_id, method) => {
      if (method === "status") {
        statusCalls += 1
        await new Promise((r) => setTimeout(r, 10))
      }
      return {
        ok: true,
        json: method === "probe" ? probePayload : statusPayload,
      }
    },
    modelsList: [{ providerId: "openai", modelId: "gpt-5", name: "GPT-5" }],
  })

  // Repeated renders of the same session while initial status RPC is in flight must coalesce into 1 RPC.
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  await new Promise((r) => setTimeout(r, 35))
  assert.equal(statusCalls, 1, "in-flight initial refresh must not be starved by repeated renders")

  // First-run toast fired because enabled === true.
  assert.ok(harness.toasts.some((t) => String(t.description ?? "").includes("purge.toast.firstRun")))

  // Render settings page -> Memo key must NOT embed the large prompt body!
  const mainSettingsTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const pageMemo = harness.memoKeys.find((m) => m.id === "opencode-purge-settings-page")
  assert.ok(pageMemo)
  assert.equal(pageMemo.key.includes("SENTINEL-GUI-"), false, "view.Memo key must not serialize prompt bodies")

  // Main settings page places Preview entry inside Status card (no standalone preview card on main page).
  assert.equal(findProps(mainSettingsTree, (props) => props.key === "opencode-purge-card-preview"), null)
  const openPreviewBtn = findProps(mainSettingsTree, (props) => props.key === "opencode-purge-status-preview-open")
  assert.ok(openPreviewBtn)
  await openPreviewBtn.onPress()
  let previewTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(previewTree, (props) => props.key === "opencode-purge-preview-page"))
  const expandMainBtn = findProps(previewTree, (props) => props.key === "opencode-purge-preview-layer-main-toggle")
  assert.ok(expandMainBtn)
  await expandMainBtn.onPress()
  previewTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const textBox = findProps(previewTree, (props) => props.key === "opencode-purge-preview-layer-main-text")
  assert.ok(textBox)
  assert.equal(textBox.scrollY, true)
  assert.ok(typeof textBox.h === "number" && textBox.h >= 120 && textBox.h <= 360, "expanded preview box must set bounded h for scrollbar")
  const previewBackBtn = findProps(previewTree, (props) => props.key === "opencode-purge-preview-back")
  assert.ok(previewBackBtn)
  await previewBackBtn.onPress()
  const backToMainTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(backToMainTree, (props) => props.key === "opencode-purge-status-preview-open"))

  // Switching Desktop language via I18n.Changed must Withdraw previous handles and invalidate Memo keys immediately.
  const prevSlotMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-composer").at(-1)
  const prevPageMemo = pageMemo
  assert.equal(harness.i18nChangedListeners.length, 1)
  harness.i18nChangedListeners[0]()
  assert.ok(harness.withdrawn.includes("settings"), "re-registering settings page must call Withdraw()")
  assert.ok(harness.withdrawn.includes("panel:redteam-data"), "re-registering redteam panel must call Withdraw()")
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const nextSlotMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-composer").at(-1)
  const nextPageMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-settings-page").at(-1)
  assert.notEqual(nextSlotMemo.key, prevSlotMemo.key, "I18n.Changed must bust composer slot Memo key")
  assert.notEqual(nextPageMemo.key, prevPageMemo.key, "I18n.Changed must bust settings page Memo key")

  // Switching dark/light theme (`view.dark`) must also bust Memo keys.
  harness.fakeView.dark = true
  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const darkPageMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-settings-page").at(-1)
  assert.notEqual(darkPageMemo.key, nextPageMemo.key, "view.dark switch must bust settings page Memo key")

  // Foreign session open-settings does NOT hijack this window; matching session DOES.
  harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "open-settings", sessionID: "s-other" } })
  assert.equal(harness.openedSettings.length, 0)
  harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "open-settings", sessionID: "s-1" } })
  assert.equal(harness.openedSettings.length, 1)
})

test("opencode-gui: firstRun does NOT fire when enabled=false", async () => {
  const harness = loadGuiInit({
    rpcHandler: async (_id, method) => ({
      ok: true,
      json:
        method === "probe"
          ? { reason: "disabled", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
          : {
              version: "1.0.0",
              upstreamVersion: "1.8.22",
              enabled: false,
              source: "default",
              defaultEnabled: false,
              defaultsSource: "config",
              layers: { main: true, highRisk: false, boost: true, capability: true },
              modelPolicy: { include: ["*"], exclude: [] },
              prompt: { chars: 10, approxTokens: 4 },
              alerts: [],
            },
    }),
  })
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(harness.toasts.some((t) => String(t.description ?? "").includes("purge.toast.firstRun")), false)
})

test("opencode-gui: composer switch toggles project without session, global default without directory, and status card omits follow button", async () => {
  const rpcCalls = []
  let statusState = {
    version: "1.0.0",
    upstreamVersion: "1.8.22",
    enabled: true,
    source: "default",
    defaultEnabled: true,
    defaultsSource: "builtin",
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy: { include: ["*"], exclude: [] },
    redteam: {
      enabled: true,
      roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
      skills: { "fofa-recon": true, "credential-attack": true, "chisel-tunnel": true },
    },
    prompt: { chars: 10, approxTokens: 4 },
    alerts: [],
  }
  const harness = loadGuiInit({
    rpcHandler: async (_id, method, input) => {
      rpcCalls.push({ method, input })
      if (method === "setEnabled") {
        statusState = { ...statusState, enabled: input.enabled === true, source: "project" }
      } else if (method === "setSettings" && typeof input?.defaultEnabled === "boolean") {
        statusState = {
          ...statusState,
          defaultEnabled: input.defaultEnabled,
          defaultsSource: "settings",
          enabled: statusState.source === "project" ? statusState.enabled : input.defaultEnabled,
        }
      }
      return {
        ok: true,
        json:
          method === "probe"
            ? { reason: statusState.enabled ? "not_selected" : "disabled", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
            : statusState,
      }
    },
  })

  const findByKey = (node, key) => {
    if (!node || typeof node !== "object") return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findByKey(item, key)
        if (hit) return hit
      }
      return null
    }
    const props = Array.isArray(node.args) ? node.args[0] : null
    if (props && typeof props === "object" && props.key === key) return props
    if (Array.isArray(node.args)) {
      for (const arg of node.args.slice(1)) {
        const hit = findByKey(arg, key)
        if (hit) return hit
      }
    }
    return null
  }

  // Project directory present, NO sessionId -> toggles project via setEnabled.
  harness.slotDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const projTree = harness.slotDef.render(harness.fakeView, { directory: "/proj" })
  assert.equal(findByKey(projTree, "opencode-purge-dot-halo"), null, "composer status dot should omit oversized outer halo")
  const dot = findByKey(projTree, "opencode-purge-dot")
  assert.ok(dot)
  assert.equal(dot.w, 8)
  assert.equal(dot.h, 8)
  assert.equal(dot.fill, "border-strong", "idle/unmatched dot should use calm neutral token instead of warning amber")
  const projSwitch = findByKey(projTree, "opencode-purge-toggle")
  assert.ok(projSwitch)
  assert.equal(projSwitch.checked, true)
  await projSwitch.onChange({ checked: false })
  assert.equal(rpcCalls.some((c) => c.method === "setEnabled" && c.input.enabled === false), true)
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.toast.disabled")))

  // Settings status card must omit follow-default / cancel-follow buttons (Option A + 2A).
  const pageTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.equal(findByKey(pageTree, "opencode-purge-follow-default"), null)
  assert.equal(findByKey(pageTree, "opencode-purge-cancel-follow"), null)

  // No project directory and no sessionId -> toggles global default via setSettings.
  statusState = { ...statusState, source: "default", enabled: true, defaultEnabled: true }
  harness.slotDef.render(harness.fakeView, {})
  await new Promise((r) => setTimeout(r, 20))
  const blankTreeReady = harness.slotDef.render(harness.fakeView, {})
  const blankSwitch = findByKey(blankTreeReady, "opencode-purge-toggle")
  assert.ok(blankSwitch)
  assert.equal(blankSwitch.checked, true)
  await blankSwitch.onChange({ checked: false })
  assert.equal(rpcCalls.some((c) => c.method === "setSettings" && c.input.defaultEnabled === false), true)
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.toast.globalDisabled")))
})

test("opencode-gui: red-team side panel + fullscreen dialog load data, switch/create targets, filter, detail and redact env secrets", async () => {
  const secret = "SENTINEL-GUI-SECRET-7731"
  const baseStatus = {
    version: "1.0.0",
    upstreamVersion: "1.8.22",
    enabled: true,
    source: "default",
    defaultEnabled: true,
    defaultsSource: "builtin",
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy: { include: ["*"], exclude: [] },
    redteam: {
      enabled: true,
      roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
      skills: { "fofa-recon": true, "credential-attack": true, "chisel-tunnel": true },
    },
    prompt: { chars: 10, approxTokens: 4 },
    alerts: [],
  }
  const baseProbe = { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
  let engagement = "default"
  const engagements = [
    { id: 1, name: "default", created_at: "2026-01-01T00:00:00.000Z" },
    { id: 2, name: "eng-a", created_at: "2026-01-01T00:00:00.000Z" },
  ]
  let nextEngagementId = 3
  const rowsByEngagement = {
    default: [
      { id: 1, ip: "10.0.0.5", port: 6379, title: "redis", service: "redis", status: "open" },
      { id: 2, ip: "10.0.0.6", port: 8080, title: "console", status: "open" },
    ],
    "eng-a": [{ id: 3, ip: "10.1.0.5", port: 443, title: "eng-a-web", status: "open" }],
    "eng-new": [],
  }
  const rpcCalls = []
  const dialogService = {
    opened: [],
    closed: 0,
    selections: [],
    prompts: [],
    async SelectAsync(spec) {
      this.selections.push(spec)
      return "eng-a"
    },
    async PromptAsync(spec) {
      this.prompts.push(spec)
      return "eng-new"
    },
    Open(id, data) {
      this.opened.push({ id, data })
    },
    Close(id) {
      this.closed += 1
      this.lastClosedId = id
    },
  }
  const copied = []
  const harness = loadGuiInit({
    dialogService,
    copied,
    rpcHandler: async (_id, method, input) => {
      rpcCalls.push({ method, input })
      if (method === "status") return { ok: true, json: baseStatus }
      if (method === "probe") return { ok: true, json: baseProbe }
      if (method === "redteamOverview") {
        const rows = rowsByEngagement[engagement] ?? []
        return {
          ok: true,
          json: {
            engagement,
            engagements,
            counts: { assets: rows.length, vulns: 0, credentials: 0, webshells: 0, tunnels: 0, chain: 0, access: 0, evidence: 0, pocs: 0, scores: 0, attack_files: 0 },
            recent: { assets: rows, vulns: [], credentials: [], webshells: [], tunnels: [], chain: [] },
          },
        }
      }
      if (method === "redteamList") {
        const query = String(input?.query ?? "").toLowerCase()
        const all = (rowsByEngagement[engagement] ?? []).filter((row) => !query || JSON.stringify(row).toLowerCase().includes(query))
        const limit = Number(input?.limit ?? 20)
        const offset = Number(input?.offset ?? 0)
        const items = all.slice(offset, offset + limit)
        return {
          ok: true,
          json: { engagement, kind: input?.kind ?? "assets", total: all.length, limit, offset, items },
        }
      }
      if (method === "redteamEnvStatus") {
        return {
          ok: true,
          json: {
            platform: { os: "win32", arch: "x64", bun: true, bunVersion: "1.5.0", wsl: false, runtime: "windows", secretValue: secret },
            commands: { present: ["nmap"], missing: ["hydra", "proxychains4"], total: 3 },
            hint: "WSL/Kali guidance hint",
            env: {
              FOFA_KEY: { configured: true, source: "env", preview: "SENT••••7731", value: secret },
              REDTEAM_VPS_HOST: { configured: false, source: "none", preview: "", raw: secret },
              REDTEAM_VPS_USER: { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_KEY: { configured: true, source: "env", preview: "C:\\keys\\id_rsa", plaintext: secret },
              PURGE_TOOLS_DIR: { configured: false, source: "none", preview: "" },
              WORDLISTS_DIR: { configured: false, source: "none", preview: "" },
            },
          },
        }
      }
      if (method === "redteamEnvSet") {
        const k = String(input?.key ?? "")
        const v = String(input?.value ?? "").trim()
        const masked = k === "FOFA_KEY" && v ? `${v.slice(0, 4)}••••${v.slice(-4)}` : v
        return {
          ok: true,
          json: {
            platform: { os: "win32", arch: "x64", bun: true, bunVersion: "1.5.0", wsl: false, runtime: "windows" },
            commands: { present: ["nmap"], missing: ["hydra", "proxychains4"], total: 3 },
            env: {
              FOFA_KEY: k === "FOFA_KEY" ? { configured: Boolean(v), source: v ? "ui" : "none", preview: masked } : { configured: true, source: "env", preview: "SENT••••7731" },
              REDTEAM_VPS_HOST: k === "REDTEAM_VPS_HOST" ? { configured: Boolean(v), source: v ? "ui" : "none", preview: v } : { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_USER: { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_KEY: { configured: true, source: "env", preview: "C:\\keys\\id_rsa" },
              PURGE_TOOLS_DIR: { configured: false, source: "none", preview: "" },
              WORDLISTS_DIR: { configured: false, source: "none", preview: "" },
            },
          },
        }
      }
      if (method === "redteamEngagement") {
        const action = input?.action ?? "get"
        const name = String(input?.name ?? "").trim()
        if (action === "set") {
          if (!engagements.some((item) => item.name === name)) return { ok: false, error: "unknown engagement" }
          engagement = name
        } else if (action === "create") {
          if (engagements.some((item) => item.name === name)) return { ok: false, error: "already exists" }
          engagements.push({ id: nextEngagementId++, name, created_at: "2026-01-01T00:00:00.000Z" })
          rowsByEngagement[name] = []
          engagement = name
        } else if (action === "delete") {
          if (name.toLowerCase() === "default") return { ok: false, error: "cannot delete default" }
          const idx = engagements.findIndex((item) => item.name === name)
          if (idx < 0) return { ok: false, error: "unknown engagement" }
          engagements.splice(idx, 1)
          delete rowsByEngagement[name]
          if (engagement === name) engagement = engagements[engagements.length - 1]?.name ?? "default"
        }
        return { ok: true, json: { engagement, engagements } }
      }
      return { ok: true, json: baseStatus }
    },
  })

  assert.equal(harness.panels.length, 1)
  assert.equal(harness.panels[0].id, "redteam-data")
  assert.equal(harness.dialogs.length, 1)
  assert.equal(harness.dialogs[0].id, "redteam-fullscreen")
  assert.equal(harness.dialogs[0].size, "fullscreen")
  const panelProps = { directory: "/proj", sessionId: "s-1", width: 420 }
  harness.panels[0].render(harness.fakeView, panelProps)
  await new Promise((r) => setTimeout(r, 30))
  let tree = harness.panels[0].render(harness.fakeView, panelProps)

  for (const method of ["redteamOverview", "redteamList", "redteamEnvStatus"]) {
    assert.ok(rpcCalls.some((call) => call.method === method), `panel should call ${method}`)
  }
  const serialized = JSON.stringify(tree)
  assert.equal(serialized.includes(secret), false, "normalized env must never carry raw secret values or extra fields")
  assert.ok(serialized.includes("10.0.0.5:6379"), "assets list should render item titles")

  // Red-team panel Memo slots must be O(1) (revision-based) and never embed record payloads.
  const redteamListMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-redteam-panel-list").at(-1)
  const redteamEnvMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-redteam-panel-env").at(-1)
  assert.ok(redteamListMemo && redteamEnvMemo)
  assert.equal(redteamListMemo.key.includes("10.0.0.5"), false, "redteam list Memo key must not serialize asset records")
  assert.equal(redteamListMemo.key.includes("redis"), false, "redteam list Memo key must not serialize asset titles")
  assert.equal(redteamEnvMemo.key.includes("hydra"), false, "redteam env Memo key must not serialize env command lists")

  // I18n.Changed busts red-team Memo slots too.
  harness.i18nChangedListeners[0]()
  harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  const redteamListAfterI18n = harness.memoKeys.filter((m) => m.id === "opencode-purge-redteam-panel-list").at(-1)
  assert.notEqual(redteamListAfterI18n.key, redteamListMemo.key, "I18n.Changed must bust redteam list Memo key")

  // Missing tools are collapsed by default; summary + toggle + copy buttons are shown.
  assert.equal(serialized.includes("opencode-purge-redteam-env-tools-details"), false, "missing tools detail should stay collapsed by default")
  const toggleToolsBtn = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-tools-toggle")
  assert.ok(toggleToolsBtn)
  await toggleToolsBtn.onPress()
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  const expandedEnv = JSON.stringify(tree)
  assert.ok(expandedEnv.includes("opencode-purge-redteam-env-tools-details"))
  assert.ok(expandedEnv.includes("guideLinuxOnly.windows"), "expanded missing tools should include localized platform guide")

  // Layout is unified across both narrow (width=420) and wide (width=900) panels.
  const wideTree = harness.panels[0].render(harness.fakeView, { ...panelProps, width: 900 })
  for (const variantTree of [tree, wideTree]) {
    assert.ok(findProps(variantTree, (props) => props.key === "opencode-purge-redteam-engagement-actions"))
    assert.ok(findProps(variantTree, (props) => props.key === "opencode-purge-redteam-env-fofa-row"))
    assert.ok(findProps(variantTree, (props) => props.key === "opencode-purge-redteam-env-tools-controls" && props.w === "full"))
    assert.ok(findProps(variantTree, (props) => props.key === "opencode-purge-redteam-env-keys-controls" && props.w === "full"))
    assert.ok(findProps(variantTree, (props) => props.key === "opencode-purge-redteam-env-keys-badge"))
  }

  // Selective copy: clicking an individual tool chip copies only that tool name; clicking Copy group copies that group.
  const hydraChip = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-tool-hydra")
  const copyGroupBtn = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-tools-group-linuxOnly-copy")
  const copyToolsBtn = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-tools-copy")
  const copyTplBtn = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-copy-template")
  assert.ok(hydraChip && copyGroupBtn && copyToolsBtn && copyTplBtn)
  await hydraChip.onPress()
  await copyGroupBtn.onPress()
  await copyToolsBtn.onPress()
  await copyTplBtn.onPress()
  assert.equal(copied.length, 4)
  assert.equal(copied[0], "hydra")
  assert.equal(copied[1], "hydra proxychains4")
  assert.ok(copied[2].includes("hydra, proxychains4"))
  assert.ok(copied[3].includes('$env:FOFA_KEY = ""'))
  assert.equal(copied.join("\n").includes(secret), false)

  // Inline runtime config editor: FOFA_KEY uses secure: true, submits via Enter, shows masked preview without leaking plaintext.
  const editFofaBtn = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-fofa-edit")
  assert.ok(editFofaBtn)
  await editFofaBtn.onPress()
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  const fofaInput = findProps(tree, (props) => props.key === "opencode-purge-redteam-env-input-fofa-control")
  assert.ok(fofaInput)
  assert.equal(fofaInput.secure, true, "FOFA_KEY input must use native secure masked field")
  const envEditor = harness.createdEditors[7]
  assert.ok(envEditor)
  envEditor.SetText("ab1234567890ef90")
  await fofaInput.onSubmit()
  await new Promise((r) => setTimeout(r, 20))
  assert.ok(rpcCalls.some((c) => c.method === "redteamEnvSet" && c.input.key === "FOFA_KEY" && c.input.value === "ab1234567890ef90"))
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  const afterEnvSave = JSON.stringify(tree)
  assert.ok(afterEnvSave.includes("ab12••••ef90"), "FOFA_KEY should echo masked preview")
  assert.equal(afterEnvSave.includes("ab1234567890ef90"), false, "FOFA_KEY plaintext must never appear in rendered tree")

  const envCallsAfterInit = rpcCalls.filter((call) => call.method === "redteamEnvStatus").length
  assert.equal(envCallsAfterInit, 1)

  // Detail toggle shows key/value lines for the selected record.
  const detailButton = findProps(tree, (props) => props.key === "opencode-purge-redteam-item-1-detail")
  assert.ok(detailButton)
  await detailButton.onPress()
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  assert.ok(JSON.stringify(tree).includes("opencode-purge-redteam-detail"))
  assert.ok(JSON.stringify(tree).includes("service"))

  // Fullscreen button opens the fullscreen dialog; dialog replaces it with a Close button.
  // First row of Environment card shows active roles/skills + Configure button that jumps directly to Redteam Config.
  const findNode = (node, pred) => {
    if (!node || typeof node !== "object") return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findNode(item, pred)
        if (hit) return hit
      }
      return null
    }
    if (pred(node)) return node
    if (Array.isArray(node.args)) {
      for (const arg of node.args) {
        const hit = findNode(arg, pred)
        if (hit) return hit
      }
    }
    return null
  }
  const envCardNode = findNode(tree, (n) => n.type === "settingsList" && n.args?.[0]?.key === "opencode-purge-redteam-env")
  assert.ok(envCardNode, "Environment card should render")
  assert.equal(
    envCardNode.args?.[1]?.[0]?.args?.[0]?.id,
    "opencode-purge-redteam-env-roles",
    "Roles & skills row must be the FIRST row in the Environment card",
  )
  const panelBodyProps = findProps(tree, (p) => p.key === "opencode-purge-redteam-panel-body")
  const panelScrollProps = findProps(tree, (p) => p.key === "opencode-purge-redteam-panel-scroll")
  assert.equal(panelBodyProps?.h, "full", "side panel root must fill panel-body viewport height")
  assert.equal(panelScrollProps?.scrollY, true, "side panel must mount a vertical scroll container")
  assert.equal(panelScrollProps?.grow, 1)
  assert.equal(panelScrollProps?.minH, 0)
  const fullscreenButton = findProps(tree, (props) => props.key === "opencode-purge-redteam-fullscreen")
  assert.ok(fullscreenButton)
  await fullscreenButton.onPress()
  assert.equal(dialogService.opened.length, 1)
  assert.equal(dialogService.opened[0].id, "redteam-fullscreen")
  const dialogTree = harness.dialogs[0].render(harness.fakeView, {})
  assert.equal(findProps(dialogTree, (props) => props.key === "opencode-purge-redteam-fullscreen"), null)
  const dialogBodyProps = findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-dialog-body")
  const dialogScrollProps = findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-dialog-scroll")
  assert.equal(dialogBodyProps?.h, "full", "fullscreen dialog root must fill viewport height")
  assert.equal(dialogBodyProps?.grow, 1)
  assert.equal(dialogScrollProps?.scrollY, true, "fullscreen dialog must also mount a vertical scroll container")
  assert.equal(dialogScrollProps?.grow, 1)
  assert.equal(dialogScrollProps?.minH, 0)
  const envRolesConfigureBtn = findProps(dialogTree, (props) => props.key === "opencode-purge-redteam-env-roles-configure")
  assert.ok(envRolesConfigureBtn, "Environment card must expose Configure button for roles & skills")
  await envRolesConfigureBtn.onPress()
  assert.equal(dialogService.closed, 1, "clicking Configure from fullscreen closes fullscreen dialog first")
  assert.equal(harness.openedSettings.includes("opencode-purge"), true, "clicking Configure opens Purge settings")
  const configPageFromData = harness.pageDef.render(harness.fakeView, panelProps)
  assert.ok(
    JSON.stringify(configPageFromData).includes("opencode-purge-redteam-config-page"),
    "clicking Configure from Red Team data must land directly on the Roles & skills config sub-page",
  )
  const configBackBtn = findProps(configPageFromData, (props) => props.key === "opencode-purge-redteam-config-back")
  assert.ok(configBackBtn)
  await configBackBtn.onPress()
  const closeDialogButton = findProps(dialogTree, (props) => props.key === "opencode-purge-redteam-close")
  assert.ok(closeDialogButton)
  await closeDialogButton.onPress()
  assert.equal(dialogService.closed, 2)
  assert.equal(dialogService.lastClosedId, "redteam-fullscreen")

  // Filter box mounts native ui.field inside its own editor.Version()-keyed Memo slot:
  // focusing/typing rebuilds ONLY the filter slot without rebuilding the list or env card!
  const filterField = findProps(tree, (props) => props.key === "opencode-purge-redteam-filter-control")
  assert.ok(filterField, "redteam filter must mount native ui.field directly")
  assert.equal(filterField.dir, "auto")
  assert.equal(filterField.clearable, true)
  assert.deepEqual(filterField.keys, ["Escape"])
  assert.equal(filterField.h, undefined, "ui.field should not pass unsupported h prop")
  const queryEditor = harness.createdEditors[3]
  assert.ok(queryEditor, "redteam filter editor should be created")
  const filterBuildsBeforeFocus = harness.memoBuilds.get("opencode-purge-redteam-filter-slot") ?? 0
  const listBuildsBeforeFocus = harness.memoBuilds.get("opencode-purge-redteam-panel-list") ?? 0
  const envBuildsBeforeFocus = harness.memoBuilds.get("opencode-purge-redteam-panel-env") ?? 0
  queryEditor.Focus()
  harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  assert.equal(
    harness.memoBuilds.get("opencode-purge-redteam-filter-slot"),
    filterBuildsBeforeFocus + 1,
    "focusing filter editor must rebuild its own ui.field Memo slot via editor.Version()",
  )
  assert.equal(
    harness.memoBuilds.get("opencode-purge-redteam-panel-list"),
    listBuildsBeforeFocus,
    "focusing filter editor must NOT rebuild the list slot",
  )
  assert.equal(
    harness.memoBuilds.get("opencode-purge-redteam-panel-env"),
    envBuildsBeforeFocus,
    "focusing filter editor must NOT rebuild the env card slot",
  )
  queryEditor.SetText("redis")
  await new Promise((r) => setTimeout(r, 330))
  assert.ok(rpcCalls.some((call) => call.method === "redteamList" && call.input.query === "redis"))
  assert.equal(rpcCalls.filter((call) => call.method === "redteamEnvStatus").length, 1, "filter must not re-probe env")
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  assert.ok(JSON.stringify(tree).includes("10.0.0.5:6379"))
  assert.equal(JSON.stringify(tree).includes("10.0.0.6:8080"), false)
  // Escape inside filter clears query cleanly.
  queryEditor.EmitKey("Escape")
  assert.equal(queryEditor.Text(), "")
  queryEditor.SetText("redis")
  await new Promise((r) => setTimeout(r, 330))

  // Opening and closing policy editor in Settings must NOT clear the red-team filter box,
  // policy search box must NOT use the broken `search` icon, and policy page auto-saves without Apply/Cancel buttons.
  const settingsTree = harness.pageDef.render(harness.fakeView, panelProps)
  const policyEditBtn = findProps(settingsTree, (props) => props.key === "opencode-purge-defaults-policy-edit")
  assert.ok(policyEditBtn)
  await policyEditBtn.onPress()
  assert.equal(queryEditor.Text(), "redis")
  const policyTree = harness.pageDef.render(harness.fakeView, panelProps)
  assert.equal(JSON.stringify(policyTree).includes('"icon":"search"'), false)
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-apply"), null)
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-cancel"), null)
  const policyBackBtn = findProps(policyTree, (props) => props.key === "opencode-purge-policy-back")
  assert.ok(policyBackBtn)
  await policyBackBtn.onPress()
  assert.equal(queryEditor.Text(), "redis")

  queryEditor.SetText("")
  await new Promise((r) => setTimeout(r, 330))

  // Switch target: inline target picker lists all targets and switches to eng-a (without relying on Dialog.SelectAsync or re-probing env).
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  const switchButton = findProps(tree, (props) => props.key === "opencode-purge-redteam-engage-switch")
  await switchButton.onPress()
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  assert.ok(findProps(tree, (props) => props.key === "opencode-purge-redteam-target-picker"))
  const pickEngA = findProps(tree, (props) => props.key === "opencode-purge-redteam-target-pick-eng-a")
  assert.ok(pickEngA)
  await pickEngA.onPress()
  await new Promise((r) => setTimeout(r, 30))
  assert.ok(rpcCalls.some((call) => call.method === "redteamEngagement" && call.input.action === "set" && call.input.name === "eng-a"))
  assert.equal(rpcCalls.filter((call) => call.method === "redteamEnvStatus").length, 1, "engagement switch must not re-probe env")

  // Explicit Refresh button DOES refresh env status.
  const refreshButton = findProps(tree, (props) => props.key === "opencode-purge-redteam-refresh")
  assert.ok(refreshButton)
  await refreshButton.onPress()
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(rpcCalls.filter((call) => call.method === "redteamEnvStatus").length, 2, "explicit refresh should reload env")
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  const afterSwitch = JSON.stringify(tree)
  assert.ok(afterSwitch.includes("eng-a"))
  assert.ok(afterSwitch.includes("10.1.0.5:443"))
  assert.equal(afterSwitch.includes("10.0.0.5:6379"), false, "switching target must not keep the old target's assets")
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.redteam.data.switched")))

  // New target: inline create form auto-focuses input, rejects reserved "default" name, then creates eng-new via Enter (onSubmit).
  const newButton = findProps(tree, (props) => props.key === "opencode-purge-redteam-engage-new")
  await newButton.onPress()
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  assert.ok(findProps(tree, (props) => props.key === "opencode-purge-redteam-target-create"))
  const targetNameEditor = harness.createdEditors[5]
  assert.ok(targetNameEditor)
  assert.equal(targetNameEditor.Focused(), true, "opening New target form should auto-focus the input editor")
  targetNameEditor.SetText("default")
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  const createCallsBefore = rpcCalls.filter((c) => c.method === "redteamEngagement" && c.input.action === "create").length
  await findProps(tree, (props) => props.key === "opencode-purge-redteam-target-create-submit").onPress()
  assert.equal(rpcCalls.filter((c) => c.method === "redteamEngagement" && c.input.action === "create").length, createCallsBefore)
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.redteam.data.nameReserved")))

  targetNameEditor.SetText("eng-new")
  tree = harness.panels[harness.panels.length - 1].render(harness.fakeView, panelProps)
  const targetInputField = findProps(tree, (props) => props.key === "opencode-purge-redteam-target-name-input-control")
  assert.ok(targetInputField && typeof targetInputField.onSubmit === "function")
  await targetInputField.onSubmit()
  await new Promise((r) => setTimeout(r, 30))
  assert.ok(rpcCalls.some((call) => call.method === "redteamEngagement" && call.input.action === "create" && call.input.name === "eng-new"))
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  const afterNew = JSON.stringify(tree)
  assert.ok(afterNew.includes("eng-new"))
  assert.ok(afterNew.includes("purge.redteam.data.empty"))
  assert.ok(afterNew.includes("purge.redteam.data.emptyGuide"))
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.redteam.data.created")))
  assert.equal(JSON.stringify(tree).includes(secret), false, "dialog/panel renders must not leak env secret values")

  // Delete custom target with 2-step inline confirmation (default cannot be deleted).
  await findProps(tree, (props) => props.key === "opencode-purge-redteam-engage-switch").onPress()
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  assert.equal(findProps(tree, (props) => props.key === "opencode-purge-redteam-target-del-default"), null)
  const delEngNew = findProps(tree, (props) => props.key === "opencode-purge-redteam-target-del-eng-new")
  assert.ok(delEngNew)
  await delEngNew.onPress()
  tree = harness.panels[0].render(harness.fakeView, panelProps)
  assert.ok(findProps(tree, (props) => props.key === "opencode-purge-redteam-target-delete-confirm"))
  await findProps(tree, (props) => props.key === "opencode-purge-redteam-target-del-confirm").onPress()
  await new Promise((r) => setTimeout(r, 30))
  assert.ok(rpcCalls.some((call) => call.method === "redteamEngagement" && call.input.action === "delete" && call.input.name === "eng-new"))
  assert.ok(harness.toasts.some((t) => String(t.msg ?? "").includes("purge.redteam.data.deleted")))

  // Burst status events coalesce into ONE redteamOverview/redteamList reload with ZERO redteamEnvStatus re-probes.
  const overviewBeforeBurst = rpcCalls.filter((call) => call.method === "redteamOverview").length
  const envBeforeBurst = rpcCalls.filter((call) => call.method === "redteamEnvStatus").length
  for (let i = 0; i < 5; i += 1) {
    harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "status" } })
  }
  await new Promise((r) => setTimeout(r, 330))
  assert.equal(
    rpcCalls.filter((call) => call.method === "redteamOverview").length - overviewBeforeBurst,
    1,
    "5 burst status events must coalesce into 1 redteamOverview RPC",
  )
  assert.equal(
    rpcCalls.filter((call) => call.method === "redteamEnvStatus").length,
    envBeforeBurst,
    "status events must not re-run redteamEnvStatus binary probes",
  )

  // Server.Connected reconnect refreshes active red-team data (including env).
  const overviewBeforeReconnect = rpcCalls.filter((call) => call.method === "redteamOverview").length
  const envBeforeReconnect = rpcCalls.filter((call) => call.method === "redteamEnvStatus").length
  assert.equal(harness.connectedListeners.length, 1)
  harness.connectedListeners[0]()
  await new Promise((r) => setTimeout(r, 30))
  assert.ok(rpcCalls.filter((call) => call.method === "redteamOverview").length > overviewBeforeReconnect)
  assert.ok(rpcCalls.filter((call) => call.method === "redteamEnvStatus").length > envBeforeReconnect)
})

test("opencode-gui: red-team settings stay compact on main page and open hierarchical roles/skills sub-page with presets and search", async () => {
  const rpcCalls = []
  let redteamState = {
    enabled: true,
    roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
    skills: { "fofa-recon": true },
  }
  const catalog = [
    { id: "redteam-setup", name: "redteam-setup", description: "Setup guide", role: "plan", chars: 300, bytes: 300 },
    { id: "fofa-recon", name: "fofa-recon", description: "FOFA recon", role: "recon", chars: 600, bytes: 600 },
    { id: "nuclei-scan", name: "nuclei-scan", description: "Nuclei templates", role: "vuln-scan", chars: 900, bytes: 900 },
    { id: "suo5-tunnel", name: "suo5-tunnel", description: "SOCKS5 tunnel", role: "internal", chars: 1200, bytes: 1200 },
  ]
  const currentStatus = () => ({
    version: "1.0.0",
    upstreamVersion: "1.8.22",
    enabled: true,
    source: "default",
    defaultEnabled: true,
    defaultsSource: "settings",
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy: { include: ["*"], exclude: [] },
    redteam: redteamState,
    redteamSkills: catalog,
    prompt: { chars: 10, approxTokens: 4 },
    alerts: [],
  })
  const harness = loadGuiInit({
    rpcHandler: async (_id, method, input) => {
      rpcCalls.push({ method, input })
      if (method === "setSettings" && input?.redteam) {
        redteamState = {
          enabled: typeof input.redteam.enabled === "boolean" ? input.redteam.enabled : redteamState.enabled,
          roles: { ...redteamState.roles, ...(input.redteam.roles ?? {}) },
          skills: Object.fromEntries(
            Object.entries({ ...redteamState.skills, ...(input.redteam.skills ?? {}) }).filter(([, v]) => v === true),
          ),
        }
      }
      return {
        ok: true,
        json:
          method === "probe"
            ? { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
            : currentStatus(),
      }
    },
  })

  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const mainTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })

  // Main page stays compact: has Configure button, does NOT dump individual skills,
  // and its view.Memo key excludes the static redteamSkills catalog.
  const mainMemo = harness.memoKeys.filter((m) => m.id === "opencode-purge-settings-page").at(-1)
  assert.ok(mainMemo)
  assert.equal(mainMemo.key.includes("SOCKS5 tunnel"), false, "settings Memo key must not serialize static redteamSkills descriptions")
  const configureBtn = findProps(mainTree, (props) => props.key === "opencode-purge-redteam-configure")
  assert.ok(configureBtn)
  assert.equal(findProps(mainTree, (props) => props.key === "opencode-purge-redteam-skill-fofa-recon-switch"), null)

  // Open sub-page -> groups collapsed by default.
  await configureBtn.onPress()
  let cfgTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-config-page"))
  assert.equal(findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-skill-fofa-recon-switch"), null)

  // Expand recon group -> shows child skill switch.
  const expandRecon = findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-group-recon-toggle")
  assert.ok(expandRecon)
  await expandRecon.onPress()
  cfgTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-skill-fofa-recon-switch"))

  // Apply "web" preset -> sends single setSettings RPC with roles + skills.
  const webPreset = findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-preset-web")
  assert.ok(webPreset)
  await webPreset.onPress()
  assert.equal(redteamState.roles.exploit, false)
  assert.equal(redteamState.skills["nuclei-scan"], true)
  assert.equal(redteamState.skills["suo5-tunnel"], undefined)

  // Search auto-expands matching group ("nuclei").
  const skillSearchEditor = harness.createdEditors[4]
  assert.ok(skillSearchEditor)
  skillSearchEditor.SetText("nuclei")
  cfgTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-skill-nuclei-scan-switch"))
  assert.equal(findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-group-recon"), null)

  // Back button returns to main settings page.
  const backBtn = findProps(cfgTree, (props) => props.key === "opencode-purge-redteam-config-back")
  assert.ok(backBtn)
  await backBtn.onPress()
  const returned = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(returned, (props) => props.key === "opencode-purge-redteam-configure"))
  assert.ok(findProps(returned, (props) => props.key === "opencode-purge-redteam-open-data"))
})

test("opencode-gui: sidebar nav entry (when redteam enabled), settings button, and command palette open Red Team data even on blank home screen", async () => {
  let redteamEnabled = false
  const dialogService = {
    opened: [],
    Open(id, data) {
      this.opened.push({ id, data })
    },
  }
  const harness = loadGuiInit({
    dialogService,
    rpcHandler: async (_id, method) => ({
      ok: true,
      json:
        method === "probe"
          ? { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
          : {
              version: "1.0.0",
              upstreamVersion: "1.8.22",
              enabled: true,
              source: "default",
              defaultEnabled: true,
              defaultsSource: "settings",
              layers: { main: true, highRisk: false, boost: true, capability: true },
              modelPolicy: { include: ["*"], exclude: [] },
              redteam: { enabled: redteamEnabled, roles: { recon: true }, skills: {} },
              redteamSkills: [],
              prompt: { chars: 10, approxTokens: 4 },
              alerts: [],
            },
    }),
  })

  // Command palette entry is registered.
  assert.equal(harness.commands.some((cmd) => cmd.id === "redteam-data"), true)
  assert.ok(harness.sidebarSlotDef)

  // Red Team mode OFF -> sidebar stays clean (hidden).
  harness.sidebarSlotDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const hiddenTree = harness.sidebarSlotDef.render(harness.fakeView, { directory: "/proj" })
  assert.equal(findProps(hiddenTree, (props) => props.key === "opencode-purge-redteam-sidebar-entry"), null)

  // Red Team mode ON -> sidebar shows entry; on blank home screen (no sessionId) clicking it opens fullscreen dialog.
  redteamEnabled = true
  harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "status" } })
  await new Promise((r) => setTimeout(r, 20))
  const visibleTree = harness.sidebarSlotDef.render(harness.fakeView, { directory: "/proj" })
  const sidebarEntry = findProps(visibleTree, (props) => props.key === "opencode-purge-redteam-sidebar-entry")
  assert.ok(sidebarEntry)
  await sidebarEntry.onPress()
  assert.equal(dialogService.opened.length, 1)
  assert.equal(dialogService.opened[0].id, "redteam-fullscreen")
  assert.equal(harness.openedPanels.length, 0)

  // Settings card button always opens fullscreen dialog (works directly on top of Settings).
  const settingsTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const settingsOpenData = findProps(settingsTree, (props) => props.key === "opencode-purge-redteam-open-data")
  assert.ok(settingsOpenData)
  await settingsOpenData.onPress()
  assert.equal(dialogService.opened.length, 2)

  // Inside an active session (sessionId present), clicking sidebar or command palette prefers Layout.OpenPanel.
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  await new Promise((r) => setTimeout(r, 20))
  await harness.commands.find((cmd) => cmd.id === "redteam-data").run()
  assert.deepEqual(harness.openedPanels, ["redteam-data"])
})

test("opencode-gui: model policy sub-page auto-saves valid edits immediately without Apply button", async () => {
  const rpcCalls = []
  let savedPolicy = { include: ["*"], exclude: [] }
  const harness = loadGuiInit({
    modelsList: [{ providerId: "openai", modelId: "gpt-5", name: "GPT-5" }],
    rpcHandler: async (_id, method, input) => {
      rpcCalls.push({ method, input })
      if (method === "setSettings" && input?.modelPolicy) {
        savedPolicy = input.modelPolicy
      }
      return {
        ok: true,
        json:
          method === "probe"
            ? { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } }
            : {
                version: "1.0.0",
                upstreamVersion: "1.8.22",
                enabled: true,
                source: "default",
                defaultEnabled: true,
                defaultsSource: "settings",
                layers: { main: true, highRisk: false, boost: true, capability: true },
                modelPolicy: savedPolicy,
                prompt: { chars: 10, approxTokens: 4 },
                alerts: [],
              },
      }
    },
  })

  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const mainTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await findProps(mainTree, (props) => props.key === "opencode-purge-defaults-policy-edit").onPress()

  // Switching to "pick" with 0 models selected does NOT send an invalid setSettings RPC.
  let policyTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-all").fill, "surface-active")
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-pick").fill, "bg-base")
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-pick").shadow, "raised")
  await findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-pick").onPress()
  assert.equal(rpcCalls.filter((c) => c.method === "setSettings").length, 0)

  // Toggling a model immediately auto-saves via setSettings without any Apply button.
  policyTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-pick").fill, "surface-active")
  assert.equal(findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-all").fill, "bg-base")
  await findProps(policyTree, (props) => props.key === "opencode-purge-policy-model-switch-openai/gpt-5").onChange({ checked: true })
  assert.deepEqual(savedPolicy, { include: ["openai/gpt-5"], exclude: [] })

  // Switching back to "all" immediately auto-saves.
  policyTree = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await findProps(policyTree, (props) => props.key === "opencode-purge-policy-tab-all").onPress()
  assert.deepEqual(savedPolicy, { include: ["*"], exclude: [] })
})

test("opencode-gui: red-team mode-off fullscreen dialog closes on Open Settings / Close and enables Red Team mode directly via Enable Now", async () => {
  let redteamEnabled = false
  const dialogService = {
    opened: [],
    closed: 0,
    Open(id, props) {
      this.opened.push({ id, props })
    },
    Close() {
      this.closed += 1
    },
  }
  const harness = loadGuiInit({
    dialogService,
    rpcHandler: async (_id, method, input) => {
      if (method === "setSettings" && typeof input?.redteam?.enabled === "boolean") {
        redteamEnabled = input.redteam.enabled
      }
      if (method === "redteamOverview") {
        return { ok: true, json: { engagement: "default", engagements: [{ name: "default" }], counts: { assets: 0, vulns: 0, credentials: 0, webshells: 0, tunnels: 0, chain: 0 } } }
      }
      if (method === "redteamList") {
        return { ok: true, json: { kind: "assets", total: 0, limit: 20, offset: 0, items: [] } }
      }
      if (method === "redteamEnvStatus") {
        return { ok: true, json: { platform: { runtime: "windows", arch: "x64", bun: true }, commands: { present: [], missing: [], total: 0 }, env: {} } }
      }
      if (method === "probe") {
        return { ok: true, json: { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } } }
      }
      return {
        ok: true,
        json: {
          version: "1.0.0",
          upstreamVersion: "1.8.22",
          enabled: true,
          source: "default",
          defaultEnabled: true,
          defaultsSource: "builtin",
          layers: { main: true, highRisk: false, boost: true, capability: true },
          modelPolicy: { include: ["*"], exclude: [] },
          redteam: {
            enabled: redteamEnabled,
            roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
            skills: { "fofa-recon": true },
          },
          prompt: { chars: 10, approxTokens: 4 },
          alerts: [],
        },
      }
    },
  })

  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const dialogTree = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-enable-now"), "mode-off should show Enable now")
  assert.ok(findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-open-settings"), "mode-off should show Open settings")
  assert.ok(findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-mode-off-close"), "fullscreen mode-off should show Close")

  // Clicking Open Settings closes the fullscreen dialog first and opens Purge settings.
  await findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-open-settings").onPress()
  assert.equal(dialogService.closed, 1)
  assert.equal(harness.openedSettings.includes("opencode-purge"), true)

  // Clicking Enable Now enables Red Team mode directly and transitions to the live Red Team Data view.
  await findProps(dialogTree, (p) => p.key === "opencode-purge-redteam-enable-now").onPress()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(redteamEnabled, true)
  const liveTree = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  assert.equal(findProps(liveTree, (p) => p.key === "opencode-purge-redteam-mode-off"), null)
  assert.ok(findProps(liveTree, (p) => p.key === "opencode-purge-redteam-env"), "panel should immediately show live Red Team data & env")
})

test("opencode-gui: RPC errors do not loop, same-project session switch preserves UI state, project override shows reset button, and topics route env reload", async () => {
  // 1. Error state stops auto-refresh loop and exposes Retry button.
  let failCalls = 0
  const errHarness = loadGuiInit({
    rpcHandler: async () => {
      failCalls += 1
      return { ok: false, error: "server down" }
    },
  })
  errHarness.slotDef.render(errHarness.fakeView, { directory: "/proj", sessionId: "s-1" })
  await new Promise((r) => setTimeout(r, 20))
  const countAfterFirst = failCalls
  errHarness.slotDef.render(errHarness.fakeView, { directory: "/proj", sessionId: "s-1" })
  errHarness.pageDef.render(errHarness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(failCalls, countAfterFirst, "error state must not trigger infinite RPC retry loop on re-render")
  const errPageTree = errHarness.pageDef.render(errHarness.fakeView, { directory: "/proj" })
  assert.ok(findProps(errPageTree, (p) => p.key === "opencode-purge-status-retry"), "status error state should render Retry button")

  // 2. Same-project session switch preserves open policy sub-page; project override shows reset button; topics route env reload.
  const calls = []
  let envFetches = 0
  let listFetches = 0
  let statusState = {
    version: "1.0.1",
    upstreamVersion: "1.8.27",
    enabled: false,
    source: "project",
    defaultEnabled: true,
    defaultsSource: "settings",
    configPresent: true,
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy: { include: ["*"], exclude: [] },
    redteam: {
      enabled: true,
      roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
      skills: {},
    },
    prompt: { chars: 10, approxTokens: 4 },
    alerts: [],
  }
  const harness = loadGuiInit({
    rpcHandler: async (_id, method, input) => {
      calls.push({ method, input })
      if (method === "resetProjectEnabled") {
        statusState = { ...statusState, enabled: true, source: "default" }
      }
      if (method === "redteamOverview") {
        return { ok: true, json: { engagement: "default", engagements: [{ name: "default" }], counts: { assets: 0, vulns: 0, credentials: 0, webshells: 0, tunnels: 0, chain: 0 } } }
      }
      if (method === "redteamList") {
        listFetches += 1
        return { ok: true, json: { kind: "assets", total: 0, limit: 20, offset: 0, items: [] } }
      }
      if (method === "redteamEnvStatus") {
        envFetches += 1
        return { ok: true, json: { platform: { runtime: "windows", arch: "x64", bun: true }, commands: { present: [], missing: [], total: 0 }, env: {} } }
      }
      if (method === "probe") {
        return { ok: true, json: { reason: "disabled", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } } }
      }
      return { ok: true, json: statusState }
    },
  })
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-1" })
  await new Promise((r) => setTimeout(r, 20))
  const mainPage = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  const resetProjBtn = findProps(mainPage, (p) => p.key === "opencode-purge-project-reset")
  assert.ok(resetProjBtn, "project override should render Use global default button")
  await resetProjBtn.onPress()
  assert.ok(calls.some((c) => c.method === "resetProjectEnabled"))

  // Open policy sub-page, then switch session within same directory -> policy page stays open.
  const mainPage2 = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await findProps(mainPage2, (p) => p.key === "opencode-purge-defaults-policy-edit").onPress()
  harness.slotDef.render(harness.fakeView, { directory: "/proj", sessionId: "s-2" })
  await new Promise((r) => setTimeout(r, 20))
  const afterSessionSwitch = harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(afterSessionSwitch, (p) => p.key === "opencode-purge-policy-page"), "same-project session switch must not wipe open sub-page")

  // Load redteam panel, verify topics=["attempt"] does NOT reload list, while topics=["redteam-env"] reloads env.
  harness.panels[0].render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const listsBefore = listFetches
  const envsBefore = envFetches
  harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "status", topics: ["attempt"] } })
  await new Promise((r) => setTimeout(r, 320))
  assert.equal(listFetches, listsBefore, "attempt-only event should not reload redteam data")
  harness.eventListeners[0]({ location: { directory: "/proj" }, data: { action: "status", topics: ["redteam-env"] } })
  await new Promise((r) => setTimeout(r, 320))
  assert.ok(envFetches > envsBefore, "redteam-env topic must trigger env status reload")
})

test("opencode-gui: redteam onboarding auto-enables setup guide, shows quick presets, supports target scope, exports redacted Markdown, and warns on missing paths", async () => {
  const copied = []
  const rpcCalls = []
  let redteamState = {
    enabled: false,
    roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
    skills: {},
  }
  let engagements = [{ id: 1, name: "default", scope: "", created_at: "2026-01-01T00:00:00Z" }]
  let activeEngagement = "default"
  const harness = loadGuiInit({
    copied,
    rpcHandler: async (_id, method, input) => {
      rpcCalls.push({ method, input })
      if (method === "setSettings" && input?.redteam) {
        redteamState = {
          enabled: typeof input.redteam.enabled === "boolean" ? input.redteam.enabled : redteamState.enabled,
          roles: { ...redteamState.roles, ...(input.redteam.roles ?? {}) },
          skills: { ...redteamState.skills, ...(input.redteam.skills ?? {}) },
        }
      }
      if (method === "redteamEngagement" && input?.action === "create") {
        engagements = [...engagements, { id: 2, name: input.name, scope: input.scope ?? "", created_at: "2026-01-01T00:00:00Z" }]
        activeEngagement = input.name
        return { ok: true, json: { engagement: activeEngagement, scope: input.scope ?? "", engagements } }
      }
      if (method === "redteamOverview") {
        const cur = engagements.find((e) => e.name === activeEngagement)
        return {
          ok: true,
          json: {
            engagement: activeEngagement,
            scope: cur?.scope ?? "",
            engagements,
            counts: { assets: 1, vulns: 0, credentials: 0, webshells: 0, tunnels: 0, chain: 0, access: 0, evidence: 0, pocs: 1 },
          },
        }
      }
      if (method === "redteamList") {
        return { ok: true, json: { engagement: activeEngagement, kind: input.kind || "assets", total: 1, limit: 20, offset: 0, items: [{ id: 1, ip: "10.0.0.1", port: 80 }] } }
      }
      if (method === "redteamExport") {
        const cur = engagements.find((e) => e.name === activeEngagement)
        return {
          ok: true,
          json: {
            engagement: activeEngagement,
            scope: cur?.scope ?? "",
            generatedAt: "2026-12-27T00:00:00Z",
            counts: { assets: 1 },
            sections: { assets: [{ id: 1, ip: "10.0.0.1", port: 80 }] },
          },
        }
      }
      if (method === "redteamEnvStatus") {
        return {
          ok: true,
          json: {
            platform: { runtime: "windows", arch: "x64", bun: true },
            commands: { present: [], missing: [], total: 0 },
            env: {
              FOFA_KEY: { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_HOST: { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_USER: { configured: false, source: "none", preview: "" },
              REDTEAM_VPS_KEY: { configured: false, source: "none", preview: "" },
              PURGE_TOOLS_DIR: { configured: true, source: "ui", preview: "Z:/missing-dir", pathExists: false },
              WORDLISTS_DIR: { configured: false, source: "none", preview: "" },
            },
          },
        }
      }
      if (method === "probe") {
        return { ok: true, json: { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } } }
      }
      return {
        ok: true,
        json: {
          version: "1.0.1",
          upstreamVersion: "1.8.27",
          enabled: true,
          source: "default",
          defaultEnabled: true,
          defaultsSource: "builtin",
          layers: { main: true, highRisk: false, boost: true, capability: true },
          modelPolicy: { include: ["*"], exclude: [] },
          redteam: redteamState,
          redteamSkills: [
            { id: "redteam-setup", name: "redteam-setup", description: "setup", role: "plan", chars: 100, bytes: 100 },
            { id: "fofa-recon", name: "fofa-recon", description: "fofa", role: "recon", chars: 100, bytes: 100 },
          ],
          prompt: { chars: 10, approxTokens: 4 },
          alerts: [],
        },
      }
    },
  })

  harness.pageDef.render(harness.fakeView, { directory: "/proj" })
  await new Promise((r) => setTimeout(r, 20))
  const modeOffDialog = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  // Clicking Enable Now with 0 skills auto-enables redteam-setup (2B).
  await findProps(modeOffDialog, (p) => p.key === "opencode-purge-redteam-enable-now").onPress()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(redteamState.enabled, true)
  assert.equal(redteamState.skills["redteam-setup"], true)

  // Quick preset bar (2A) + Export button + 9 tabs (including POC) + missing path badge render cleanly.
  let liveTree = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  assert.ok(findProps(liveTree, (p) => p.key === "opencode-purge-redteam-quick-presets"))
  assert.ok(findProps(liveTree, (p) => p.key === "opencode-purge-redteam-tab-pocs"))
  assert.ok(findProps(liveTree, (p) => p.key === "opencode-purge-redteam-export"))
  const toolsDirBadge = findProps(liveTree, (p) => p.key === "opencode-purge-redteam-env-tools-dir")
  assert.equal(toolsDirBadge.variant, "warning")
  assert.ok(toolsDirBadge.text.includes("purge.redteam.data.env.pathMissing"))

  // Create target with optional scope.
  await findProps(liveTree, (p) => p.key === "opencode-purge-redteam-engage-new").onPress()
  liveTree = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  const nameField = findProps(liveTree, (p) => p.key === "opencode-purge-redteam-target-name-input-control")
  const scopeField = findProps(liveTree, (p) => p.key === "opencode-purge-redteam-target-scope-input-control")
  nameField.editor.SetText("corp-b")
  scopeField.editor.SetText("Only 10.20.0.0/16")
  await scopeField.onSubmit()
  await new Promise((r) => setTimeout(r, 20))
  assert.ok(rpcCalls.some((c) => c.method === "redteamEngagement" && c.input.action === "create" && c.input.name === "corp-b" && c.input.scope === "Only 10.20.0.0/16"))

  // Export copies Markdown summary containing target name & scope.
  liveTree = harness.dialogs[0].render(harness.fakeView, { directory: "/proj" })
  await findProps(liveTree, (p) => p.key === "opencode-purge-redteam-export").onPress()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(copied.length, 1)
  assert.ok(copied[0].includes("corp-b"))
  assert.ok(copied[0].includes("Only 10.20.0.0/16"))
})
