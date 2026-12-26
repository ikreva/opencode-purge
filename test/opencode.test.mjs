import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const OC_DIST = path.join(ROOT, "dist", "opencode-purge")

const { createPlugin } = await import(pathToFileURL(path.join(OC_DIST, "src", "plugin.js")).href)
const { createState } = await import(pathToFileURL(path.join(OC_DIST, "src", "state.js")).href)

function fakeCtx({ dir, storage = null } = {}) {
  const hooks = new Map()
  const rpcHandlers = {}
  const events = []
  const commands = []
  return {
    location: { directory: dir, project: { id: "proj-1", canonical: dir } },
    storage,
    session: {
      async hook(name, fn) {
        hooks.set(name, fn)
        return { dispose() { hooks.delete(name) } }
      },
    },
    rpc: {
      async register(def, handlers) {
        Object.assign(rpcHandlers, handlers)
        return {
          def,
          events: { emit: (name, payload) => events.push({ name, payload }) },
          dispose() {},
        }
      },
    },
    command: {
      async list() {
        return []
      },
      async transform(fn) {
        fn({ add: (cmd) => commands.push(cmd) })
        return { dispose() {} }
      },
    },
    _hooks: hooks,
    _rpc: rpcHandlers,
    _events: events,
    _commands: commands,
  }
}

test("opencode plugin: ON/ON no accumulation, ON/OFF byte-exact restore, non-array system does not lie in lastAttempt", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-oc-home-"))
  const prevHome = process.env.OPENCODE_PURGE_HOME
  process.env.OPENCODE_PURGE_HOME = home
  try {
    const sentinel = "SENTINEL-OC-BODY-9911"
    const ctx = fakeCtx({ dir: path.join(home, "proj") })
    const plugin = createPlugin({
      version: "1.0.0",
      prompt: {
        upstreamVersion: "1.8.22",
        sections: { main: sentinel, highRisk: "HR", boost: "BOOST", capability: "CAP" },
      },
    })
    const dispose = await plugin.setup(ctx)
    const contextHook = ctx._hooks.get("context")

    // 1. Malformed event.system must NOT record reason:"injected".
    await contextHook({ model: "openai/gpt-5", system: null })
    const statusAfterSkip = await ctx._rpc.status({})
    assert.equal(statusAfterSkip.lastAttempt, undefined)

    // 2. Normal ON turn injects main + boost + capability (highRisk off by default).
    const nativeBaseline = [{ type: "text", text: "NATIVE" }]
    const sys1 = [...nativeBaseline]
    await contextHook({ model: "openai/gpt-5", system: sys1 })
    assert.equal(sys1.length, 2)
    assert.equal(sys1[1].text, `${sentinel}\n\nBOOST\n\nCAP`)

    // 3. Repeated ON turn produces identical output (no accumulation).
    const sys2 = [...nativeBaseline]
    await contextHook({ model: "openai/gpt-5", system: sys2 })
    assert.deepEqual(sys2, sys1)

    // Server plugin must NOT register a server-side session command (CLI TUI owns /purge).
    assert.equal(ctx._commands.length, 0)

    // 4. Turn OFF via RPC setEnabled -> byte-exact native restore.
    await ctx._rpc.setEnabled({ enabled: false })
    const sys3 = [...nativeBaseline]
    await contextHook({ model: "openai/gpt-5", system: sys3 })
    assert.deepEqual(sys3, nativeBaseline)

    // 5. Privacy redline: sentinel body is in memory probe, NEVER on disk.
    const probe = await ctx._rpc.probe({})
    assert.equal(probe.layers.find((l) => l.id === "main").text, sentinel)
    for (const file of fs.readdirSync(home)) {
      const full = path.join(home, file)
      if (fs.statSync(full).isFile()) {
        assert.equal(fs.readFileSync(full, "utf8").includes(sentinel), false, `${file} leaked prompt body`)
      }
    }

    // 6. RPC resetProjectEnabled restores default scope and emits status event.
    await ctx._rpc.resetProjectEnabled({})
    assert.equal((await ctx._rpc.status({})).source, "default")
    assert.equal(ctx._events.at(-1).payload.action, "status")

    await dispose()
  } finally {
    if (prevHome === undefined) delete process.env.OPENCODE_PURGE_HOME
    else process.env.OPENCODE_PURGE_HOME = prevHome
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test("opencode state: degraded recovers when storage becomes writable again and broken JSONC keeps deep-cloned last valid", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-oc-state-"))
  try {
    let failWrites = true
    const mem = new Map()
    const flakyStorage = {
      async get(k) { return mem.get(k) },
      async set(k, v) {
        if (failWrites) throw new Error("disk full")
        mem.set(k, v)
      },
      async remove(k) {
        if (failWrites) throw new Error("disk full")
        mem.delete(k)
      },
    }
    const configFile = path.join(dir, "purge.jsonc")
    fs.writeFileSync(configFile, '{"defaultEnabled": false, "layers": {"main": true, "highRisk": true, "boost": false, "capability": false}}', "utf8")

    let clock = 1000
    const state = await createState(
      { location: { directory: dir }, storage: flakyStorage },
      { prompt: { sections: { main: "M", highRisk: "H", boost: "B", capability: "C" } }, filePath: configFile, env: { OPENCODE_PURGE_HOME: dir }, now: () => clock },
    )

    // Write fails -> degraded alert appears.
    await state.setEnabled(true)
    assert.ok(state.alerts().some((a) => a.code === "state_unwritable"))

    // Storage recovers -> degraded alert clears on next write.
    failWrites = false
    await state.setEnabled(false)
    assert.equal(state.alerts().some((a) => a.code === "state_unwritable"), false)

    // Corrupt purge.jsonc -> retains last valid config and adds config_invalid alert.
    fs.writeFileSync(configFile, "[1, 2, 3]", "utf8")
    clock += 1000
    await state.ensureFresh({ force: true })
    assert.ok(state.alerts().some((a) => a.code === "config_invalid"))
    assert.equal(state.defaults().defaultEnabled, false)
    assert.equal(state.defaults().layers.highRisk, true)

    // Concurrent ensureFresh calls coalesce cleanly while reloading valid config.
    fs.writeFileSync(configFile, '{"defaultEnabled": true}', "utf8")
    clock += 1000
    const results = await Promise.all([
      state.ensureFresh({ force: true }),
      state.ensureFresh({ force: true }),
      state.ensureFresh({ force: true }),
    ])
    assert.equal(results.every((r) => r === true), true)
    assert.equal(state.defaults().defaultEnabled, true)
    assert.equal(state.alerts().some((a) => a.code === "config_invalid"), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("opencode plugin: Node runtime fails open with redteam assets, isolates per-session probe, serializes setSettings, and scopes shell env", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-oc-node-"))
  const toolsDir = path.join(dir, "tools")
  fs.mkdirSync(toolsDir, { recursive: true })
  const prevHome = process.env.OPENCODE_PURGE_HOME
  process.env.OPENCODE_PURGE_HOME = dir
  try {
    const sharedStorage = new Map()
    const storage = {
      async get(key) {
        return sharedStorage.get(key)
      },
      async set(key, value) {
        sharedStorage.set(key, structuredClone(value))
      },
      async remove(key) {
        sharedStorage.delete(key)
      },
    }
    const hooks = {}
    const shellHooks = []
    let rpcHandlers = null
    const ctx = {
      location: { directory: dir },
      storage,
      session: {
        async hook(name, fn) {
          hooks[name] = fn
          return { dispose() {} }
        },
      },
      shell: {
        async hook(_name, fn) {
          shellHooks.push(fn)
          return { dispose() {} }
        },
      },
      rpc: {
        async register(_contract, handlers) {
          rpcHandlers = handlers
          return { events: { emit() {} }, dispose() {} }
        },
      },
    }
    const redteamAssets = {
      ROLES: ["recon"],
      ROLE_PROMPTS: { recon: "recon prompt" },
      SKILLS: [{ id: "fofa-recon", name: "fofa-recon", description: "d", role: "recon", chars: 10, bytes: 10, content: "body" }],
    }
    const plugin = createPlugin({
      version: "1.0.1",
      prompt: { upstreamVersion: "1.8.27", sections: { main: "MAIN", highRisk: "HIGH", boost: "BOOST", capability: "CAP" } },
      redteam: redteamAssets,
    })
    const dispose = await plugin.setup(ctx)
    try {
      // Node runtime with redteam disabled must not crash trying to open bun:sqlite.
      const st = await rpcHandlers.status()
      assert.equal(st.redteam.enabled, false)

      // Per-session lastAttempt isolation via probe({ sessionID }).
      const evA = { sessionID: "sess-a", model: { providerID: "openai", modelID: "gpt-5" }, system: ["base"] }
      const evB = { sessionID: "sess-b", model: { providerID: "anthropic", modelID: "claude-4" }, system: ["base"] }
      await hooks.context(evA)
      await hooks.context(evB)
      const probeA = await rpcHandlers.probe({ sessionID: "sess-a" })
      const probeB = await rpcHandlers.probe({ sessionID: "sess-b" })
      assert.equal(probeA.model, "openai/gpt-5")
      assert.equal(probeB.model, "anthropic/claude-4")

      // Concurrent setSettings calls do not drop updates.
      await Promise.all([
        rpcHandlers.setSettings({ layers: { highRisk: true } }),
        rpcHandlers.setSettings({ layers: { boost: false } }),
      ])
      const merged = await rpcHandlers.status()
      assert.equal(merged.layers.highRisk, true)
      assert.equal(merged.layers.boost, false)

      // External ctx.storage mutation (simulating another process) is observed on next status().
      const raw = sharedStorage.get("global.settings")
      sharedStorage.set("global.settings", { ...raw, defaultEnabled: false })
      const reloaded = await rpcHandlers.status()
      assert.equal(reloaded.defaultEnabled, false)

      // Shell hook skips non-redteam agents when event.agent is specified and prepends PURGE_TOOLS_DIR to PATH.
      await rpcHandlers.setSettings({ redteam: { enabled: true } })
      await rpcHandlers.redteamEnvSet({ key: "PURGE_TOOLS_DIR", value: toolsDir })
      await rpcHandlers.redteamEnvSet({ key: "FOFA_KEY", value: "KEY-SECRET-123456" })
      assert.equal(shellHooks.length, 1)
      const buildEv = { agent: "build", env: { PATH: "/usr/bin" } }
      shellHooks[0](buildEv)
      assert.equal(buildEv.env.FOFA_KEY, undefined)
      const redteamEv = { agent: "redteam-recon", env: { PATH: "/usr/bin" } }
      shellHooks[0](redteamEv)
      assert.equal(redteamEv.env.FOFA_KEY, "KEY-SECRET-123456")
      assert.ok(redteamEv.env.PATH.startsWith(toolsDir))
    } finally {
      await dispose()
    }
  } finally {
    if (prevHome === undefined) delete process.env.OPENCODE_PURGE_HOME
    else process.env.OPENCODE_PURGE_HOME = prevHome
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
