import { test, expect } from "bun:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath, pathToFileURL } from "node:url"

import { Database } from "bun:sqlite"
import { createStore, TABLES, SCHEMA_VERSION } from "../packages/adapter-opencode/src/redteam/db.js"
import { createRedteam } from "../packages/adapter-opencode/src/redteam.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const runtime = await import(pathToFileURL(path.join(ROOT, "dist", "opencode-purge", "runtime", "redteam.js")).href)
const { createPlugin } = await import(pathToFileURL(path.join(ROOT, "dist", "opencode-purge", "src", "plugin.js")).href)
const assets = { skills: runtime.SKILLS, rolePrompts: runtime.ROLE_PROMPTS }

function tmpDir(prefix = "purge-redteam-db-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  } catch {
    // Windows may keep WAL handles briefly; tests are still valid.
  }
}

function makeEditor() {
  const map = new Map()
  return {
    list: () => [...map.values()],
    get: (id) => map.get(id),
    add: (item) => map.set(item.id ?? item.name, item),
    update: (id, fn) => {
      const item = map.get(id) ?? [...map.values()].find((row) => row.name === id)
      if (item) fn(item)
    },
    remove: (id) => map.delete(id),
    size: () => map.size,
    has: (id) => map.has(id),
  }
}

function makeDomain(editor) {
  const callbacks = []
  return {
    transform: async (cb) => {
      callbacks.push(cb)
      cb(editor)
      return {
        dispose() {
          const idx = callbacks.indexOf(cb)
          if (idx >= 0) callbacks.splice(idx, 1)
        },
      }
    },
    reload: async () => {
      for (const cb of callbacks) cb(editor)
    },
  }
}

test("redteam-db: Node refuses to open the store with a clear Bun error", () => {
  const script = `
    import(${JSON.stringify(pathToFileURL(path.join(ROOT, "dist", "opencode-purge", "src", "redteam", "db.js")).href)})
      .then((m) => { try { m.createStore(process.argv[1]); console.log("OPENED"); } catch (e) { console.log(String(e.message)); } })
  `
  const out = spawnSync("node", ["-e", script, tmpDir()], { encoding: "utf8" })
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stdout, /requires Bun \(bun:sqlite\)/)
  assert.equal(out.stdout.includes("OPENED"), false)
})

test("redteam-db: schema, WAL, legacy backup, CRUD, foreign keys and unknown fields", () => {
  const dir = tmpDir()
  const store = createStore(dir)
  try {
    assert.equal(store.file, path.join(dir, "redteam", "redteam.db"))
    assert.equal(fs.existsSync(store.file), true)

    const raw = new Database(store.file)
    try {
      assert.equal(String(raw.query("PRAGMA journal_mode").get().journal_mode).toLowerCase(), "wal")
      assert.equal(Number(raw.query("PRAGMA user_version").get().user_version), SCHEMA_VERSION)
      const names = raw
        .query("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name)
      for (const table of ["engagements", "meta", ...TABLES]) assert.ok(names.includes(table), `missing table ${table}`)
    } finally {
      raw.close()
    }

    const asset = store.add("assets", { ip: "10.0.0.5", port: "6379", title: "redis", custom_field: { a: 1 } })
    assert.equal(asset.ip, "10.0.0.5")
    assert.equal(asset.port, 6379) // typed column normalized consistently on add()
    assert.equal(asset.engagement, "default")
    assert.equal(store.query("assets", { ip: "10.0.0.5" }).length, 1)
    assert.equal(store.query("assets", { ip: "10.0.0.6" }).length, 0)

    const updated = store.update("assets", asset.id, { priority: "high", custom_field: { a: 2 } })
    assert.equal(updated.priority, "high")
    assert.equal(updated.created_at, asset.created_at)
    assert.deepEqual(updated.custom_field, { a: 2 })
    assert.ok(updated.updated_at)
    assert.equal(store.get("assets", asset.id).priority, "high")

    // upsertAsset deduplicates by (ip, port) (including padded whitespace) and keeps distinct URL-only assets separate.
    const merged = store.upsertAsset({ ip: " 10.0.0.5 ", port: 6379, service: "redis" })
    assert.equal(merged.id, asset.id)
    assert.equal(merged.ip, "10.0.0.5")
    assert.equal(merged.service, "redis")
    const paddedNew = store.upsertAsset({ ip: " 10.0.0.9 ", port: 80, title: "padded" })
    assert.equal(paddedNew.ip, "10.0.0.9")
    const paddedMerged = store.upsertAsset({ ip: "10.0.0.9", port: 80, title: "padded-2" })
    assert.equal(paddedMerged.id, paddedNew.id)
    const urlA = store.upsertAsset({ url: "https://a.example.com", title: "a" })
    const urlB = store.upsertAsset({ url: "https://b.example.com", title: "b" })
    assert.notEqual(urlA.id, urlB.id)
    const urlAMerged = store.upsertAsset({ url: " https://a.example.com ", title: "a2" })
    assert.equal(urlAMerged.id, urlA.id)
    assert.equal(urlAMerged.title, "a2")

    const vuln = store.add("vulns", { title: "Redis unauth", target: "10.0.0.5:6379", asset_id: String(asset.id), status: "confirmed" })
    assert.equal(vuln.asset_id, asset.id)
    assert.equal(store.query("vulns", { status: "confirmed" }).length, 1)
    assert.throws(() => store.add("vulns", { title: "bad", asset_id: 99999 }), /does not exist/)
    assert.throws(() => store.add("vulns", { title: "bad", asset_id: "abc" }), /invalid asset_id/)

    assert.equal(store.remove("assets", asset.id), 3)
    assert.equal(store.get("vulns", vuln.id).asset_id, null) // ON DELETE SET NULL

    // Missing table names fail loudly.
    assert.throws(() => store.add("secrets", { a: 1 }), /unknown redteam table/)

    // Closed store rejects all operations consistently.
    store.close()
    assert.throws(() => store.query("assets"), /closed/)
    assert.throws(() => store.list("assets"), /closed/)
    assert.throws(() => store.counts(), /closed/)
    assert.throws(() => store.assetStats(), /closed/)
    assert.throws(() => store.setEngagement("default"), /closed/)
  } finally {
    store.close()
    removeDir(dir)
  }
})

test("redteam-db: legacy store.json is renamed to store.json.bak and never imported", () => {
  const dir = tmpDir()
  const legacyDir = path.join(dir, "redteam")
  fs.mkdirSync(legacyDir, { recursive: true })
  const legacy = path.join(legacyDir, "store.json")
  fs.writeFileSync(legacy, JSON.stringify({ assets: [{ id: 1, ip: "9.9.9.9" }], engagement: "old" }), "utf8")
  const store = createStore(dir)
  try {
    assert.equal(fs.existsSync(legacy), false)
    const bak = path.join(legacyDir, "store.json.bak")
    assert.equal(fs.existsSync(bak), true)
    assert.match(fs.readFileSync(bak, "utf8"), /9\.9\.9\.9/)
    assert.equal(store.query("assets").length, 0)
    assert.equal(store.currentEngagement(), "default")
    assert.equal(store.legacyBackup, bak)
  } finally {
    store.close()
    removeDir(dir)
  }
})

test("redteam-db: engagements isolate data and survive reopen; 20 concurrent asset_add calls do not lose rows", async () => {
  const dir = tmpDir()
  let store = createStore(dir)
  const editor = makeEditor()
  const ctx = { agent: makeDomain(makeEditor()), skill: makeDomain(makeEditor()), tool: makeDomain(editor) }
  const state = { dataDir: dir, snapshot: () => ({ redteam: { enabled: true, roles: {}, skills: {} } }) }
  const controller = createRedteam({ ctx, state, assets, store })
  await controller.refresh({ reloadHost: false })
  const addTool = editor.get("redteam_asset_add")

  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      addTool.execute({ ip: `10.1.0.${index + 1}`, port: 8000 + index, title: `svc-${index + 1}` }),
    ),
  )
  for (const result of results) {
    const payload = JSON.parse(result.content[0].text)
    assert.equal(payload.ok, true)
  }
  assert.equal(store.count("assets"), 20)

  // Switch to a new engagement -> empty, filtered queries scoped to it.
  store.createEngagement("eng-a")
  assert.equal(store.query("assets").length, 0)
  assert.equal(store.add("assets", { ip: "10.2.0.1", port: 80, title: "a-only" }).engagement, "eng-a")
  const assetA = store.add("assets", { ip: "10.2.0.2", port: 443, title: "a-two" })
  const vulnA = store.add("vulns", { title: "a-vuln", target: "10.2.0.2", asset_id: assetA.id })
  assert.equal(store.query("assets").length, 2)
  assert.throws(() => store.add("vulns", { title: "cross", asset_id: 1 }), /another engagement/)

  // switching back/forth is isolated
  store.setEngagement("default")
  assert.equal(store.query("assets").length, 20)
  assert.equal(store.query("vulns").length, 0)
  assert.equal(store.get("vulns", vulnA.id), null)
  assert.equal(store.update("vulns", vulnA.id, { status: "exploited" }), null)

  store.setEngagement("eng-a")
  store.close()
  store = createStore(dir)
  try {
    assert.equal(store.currentEngagement(), "eng-a")
    assert.equal(store.query("assets").length, 2)
    assert.equal(store.query("vulns")[0].title, "a-vuln")
    assert.equal(store.listEngagements().map((item) => item.name).join(","), "default,eng-a")
    assert.throws(() => store.setEngagement("missing"), /unknown engagement/)
    assert.throws(() => store.createEngagement("eng-a"), /already exists/)
    assert.throws(() => store.createEngagement("ENG-A"), /already exists/)
    assert.throws(() => store.createEngagement("DEFAULT"), /reserved engagement name/)
    assert.throws(() => store.deleteEngagement("default"), /cannot delete default/)

    // Deleting active custom engagement cascades its scoped records and falls back cleanly.
    const deleted = store.deleteEngagement("eng-a")
    assert.equal(deleted.deleted, "eng-a")
    assert.equal(deleted.current, "default")
    assert.equal(store.currentEngagement(), "default")
    assert.equal(store.listEngagements().map((item) => item.name).join(","), "default")
    assert.equal(store.query("assets").length, 20)
    assert.equal(store.query("vulns").length, 0)
  } finally {
    store.close()
    removeDir(dir)
  }
})

test("redteam-db: 10,000 asset inserts inside a transaction finish under 2 seconds and filters work", () => {
  const dir = tmpDir()
  const store = createStore(dir)
  try {
    const rows = Array.from({ length: 10000 }, (_, index) => ({
      ip: `10.${Math.floor(index / 65536)}.${Math.floor(index / 256) % 256}.${index % 256}`,
      port: 80 + (index % 5),
      priority: index % 2 === 0 ? "high" : "low",
      title: `host-${index}`,
    }))
    const started = performance.now()
    const inserted = store.addMany("assets", rows)
    const elapsed = performance.now() - started
    assert.equal(inserted, 10000)
    assert.ok(elapsed < 2000, `10k inserts took ${elapsed.toFixed(0)}ms`)
    assert.equal(store.count("assets"), 10000)
    assert.equal(store.query("assets", { ip: "10.0.0.42" }).length, 1)
    assert.equal(store.query("assets", { priority: "high" }).length, 5000)
    assert.equal(store.query("assets", { ip: "10.0.0.42", priority: "high" }).length, 1)
    assert.equal(store.query("assets", {}, { limit: 25, offset: 9975 }).length, 25)

    // SQL-first list/search/stats/recent stay fast even on 10,000 rows.
    const listStarted = performance.now()
    const paged = store.list("assets", { priority: "high", limit: 20, offset: 0, order: "desc" })
    const searched = store.list("assets", { search: "host-9999", limit: 20, offset: 0 })
    const stats = store.assetStats()
    const recent = store.recent("assets", 5)
    const prioritized = store.queryAssets({ sort: "priority", limit: 10 })
    const todo = store.queryAssets({ sort: "todo", limit: 10 })
    const queryElapsed = performance.now() - listStarted
    assert.ok(queryElapsed < 200, `10k SQL queries took ${queryElapsed.toFixed(1)}ms`)
    assert.equal(paged.total, 5000)
    assert.equal(paged.items.length, 20)
    assert.equal(paged.items[0].title, "host-9998")
    assert.equal(searched.total, 1)
    assert.equal(searched.items[0].title, "host-9999")
    assert.equal(stats.total, 10000)
    assert.equal(stats.by_priority.high, 5000)
    assert.equal(stats.by_priority.low, 5000)
    assert.equal(recent.length, 5)
    assert.equal(recent[0].title, "host-9999")
    assert.equal(prioritized.count, 10000)
    assert.equal(prioritized.assets.length, 10)
    assert.equal(prioritized.assets.every((row) => row.priority === "high"), true)
    assert.equal(todo.count, 0)
    assert.equal(todo.assets.length, 0)
  } finally {
    store.close()
    removeDir(dir)
  }
})

function pluginCtx(dir) {
  const agents = makeEditor()
  const skills = makeEditor()
  const tools = makeEditor()
  const hooks = new Map()
  const rpcHandlers = {}
  const events = []
  const shellHooks = []
  return {
    location: { directory: dir, project: { id: "proj-rt", canonical: dir } },
    session: {
      async hook(name, fn) {
        hooks.set(name, fn)
        return { dispose() {} }
      },
    },
    shell: {
      async hook(name, fn) {
        if (name === "create.before") shellHooks.push(fn)
        return { dispose() {} }
      },
    },
    rpc: {
      async register(def, handlers) {
        Object.assign(rpcHandlers, handlers)
        return { def, events: { emit: (name, payload) => events.push({ name, payload }) }, dispose() {} }
      },
    },
    agent: makeDomain(agents),
    skill: makeDomain(skills),
    tool: makeDomain(tools),
    _rpc: rpcHandlers,
    _events: events,
    _agents: agents,
    _skills: skills,
    _tools: tools,
    _shellHooks: shellHooks,
  }
}

test("redteam rpc: overview/list/engagement/envStatus are read-only, engagement-scoped and never leak secrets", async () => {
  const home = tmpDir("purge-redteam-rpc-")
  const prevHome = process.env.OPENCODE_PURGE_HOME
  process.env.OPENCODE_PURGE_HOME = home
  const prevEnv = {
    FOFA_KEY: process.env.FOFA_KEY,
    REDTEAM_VPS_HOST: process.env.REDTEAM_VPS_HOST,
    REDTEAM_VPS_KEY: process.env.REDTEAM_VPS_KEY,
  }
  const secretFofa = "{{SECRET_fofa_db_test}}"
  const secretVps = "{{SECRET_vps_db_test}}"
  process.env.FOFA_KEY = secretFofa
  process.env.REDTEAM_VPS_HOST = "ops@203.0.113.55"
  process.env.REDTEAM_VPS_KEY = secretVps
  try {
    const ctx = pluginCtx(path.join(home, "project"))
    const plugin = createPlugin({
      version: "1.0.0",
      prompt: { upstreamVersion: "1.8.22", sections: { main: "M", highRisk: "H", boost: "B", capability: "C" } },
      redteam: assets,
    })
    const dispose = await plugin.setup(ctx)
    try {
      await ctx._rpc.setSettings({ redteam: { enabled: true } })
      assert.equal(ctx._tools.has("redteam_asset_add"), true)

      // Default target: add an asset, a vuln, a credential and a chain step via tools.
      const addAsset = ctx._tools.get("redteam_asset_add")
      const addVuln = ctx._tools.get("redteam_vuln_add")
      const addCred = ctx._tools.get("redteam_credential_add")
      const addChain = ctx._tools.get("redteam_chain_add")
      const eventsBeforeTools = ctx._events.length
      await addAsset.execute({ ip: "10.0.0.5", port: 6379, title: "redis", service: "redis", priority: "high" })
      const asset2 = JSON.parse((await addAsset.execute({ ip: "10.0.0.6", port: 8080, title: "console" })).content[0].text).asset
      await addVuln.execute({ title: "unauth redis", target: "10.0.0.5:6379", severity: "high", status: "confirmed", asset_id: 1 })
      await addCred.execute({ username: "admin", target: "10.0.0.6", status: "valid", secret_value: "not-an-env-secret" })
      await addChain.execute({ stage_code: "recon", tool: "nmap", result: "6379 open" })
      assert.ok(ctx._events.length > eventsBeforeTools, "mutating AI tools must notify UI panels via status events")

      let overview = await ctx._rpc.redteamOverview({})
      assert.equal(overview.engagement, "default")
      assert.equal(overview.counts.assets, 2)
      assert.equal(overview.counts.vulns, 1)
      assert.equal(overview.counts.credentials, 1)
      assert.equal(overview.counts.chain, 1)
      assert.equal(overview.recent, undefined)
      assert.deepEqual(overview.engagements.map((item) => item.name), ["default"])

      // List returns newest records first without legacy duplicate `rows` field.
      let list = await ctx._rpc.redteamList({ kind: "assets", limit: 1, offset: 0 })
      assert.equal(list.engagement, "default")
      assert.equal(list.total, 2)
      assert.equal(list.items.length, 1)
      assert.equal(list.rows, undefined)
      assert.equal(list.items[0].id, asset2.id)
      let page2 = await ctx._rpc.redteamList({ kind: "assets", limit: 1, offset: 1 })
      assert.equal(page2.items[0].ip, "10.0.0.5")
      const filtered = await ctx._rpc.redteamList({ kind: "assets", query: "console" })
      assert.equal(filtered.total, 1)
      assert.equal(filtered.items[0].ip, "10.0.0.6")

      // Invalid table/read operations are rejected; no write/delete RPCs exist.
      await expect(ctx._rpc.redteamList({ kind: "not_a_table" })).rejects.toThrow(/unknown redteam table/)
      assert.equal(typeof ctx._rpc.redteamAdd, "undefined")
      assert.equal(typeof ctx._rpc.redteamDelete, "undefined")

      // envStatus: returns 6 canonical keys, masks FOFA_KEY, echoes non-secret host/path, never leaks FOFA plaintext.
      const env = await ctx._rpc.redteamEnvStatus({})
      assert.equal(env.hint, undefined)
      assert.equal(env.env.FOFA_KEY.configured, true)
      assert.equal(env.env.FOFA_KEY.source, "env")
      assert.equal(env.env.FOFA_KEY.preview.includes("••••"), true)
      assert.equal(env.env.REDTEAM_VPS_HOST.configured, true)
      assert.equal(env.env.REDTEAM_VPS_HOST.preview, "ops@203.0.113.55")
      assert.equal(env.env.REDTEAM_VPS_KEY.configured, true)
      assert.equal(env.env.REDTEAM_VPS_KEY.preview, secretVps)
      assert.equal(env.env.REDTEAM_VPS_USER.configured, false)
      assert.equal(env.env.PURGE_TOOLS_DIR.configured, false)
      assert.equal(env.env.WORDLISTS_DIR.configured, false)
      assert.equal(env.platform.os, process.platform)
      assert.equal(env.platform.bun, true)
      assert.ok(Array.isArray(env.commands.missing))
      const envText = JSON.stringify(env)
      assert.equal(envText.includes(secretFofa), false)

      // redteamEnvSet saves UI override immediately (no restart), masks FOFA_KEY, and injects into shell.hook only when redteam enabled.
      const uiSecret = "UI-FOFA-KEY-99887766"
      const updatedEnv = await ctx._rpc.redteamEnvSet({ key: "FOFA_KEY", value: uiSecret })
      assert.equal(updatedEnv.env.FOFA_KEY.source, "ui")
      assert.equal(updatedEnv.env.FOFA_KEY.preview, "UI-F••••7766")
      assert.equal(JSON.stringify(updatedEnv).includes(uiSecret), false)
      await ctx._rpc.redteamEnvSet({ key: "REDTEAM_VPS_USER", value: "kali" })
      assert.equal(ctx._shellHooks.length, 1)
      const shellEventOn = { command: "echo test", env: {} }
      ctx._shellHooks[0](shellEventOn)
      assert.equal(shellEventOn.env.FOFA_KEY, uiSecret)
      assert.equal(shellEventOn.env.REDTEAM_VPS_USER, "kali")
      // Turning redteam mode off stops shell env injection.
      await ctx._rpc.setSettings({ redteam: { enabled: false } })
      const shellEventOff = { command: "echo test", env: {} }
      ctx._shellHooks[0](shellEventOff)
      assert.equal(shellEventOff.env.FOFA_KEY, undefined)
      await ctx._rpc.setSettings({ redteam: { enabled: true } })

      // Create a new target: lists become empty immediately.
      const created = await ctx._rpc.redteamEngagement({ action: "create", name: "eng-a" })
      assert.equal(created.engagement, "eng-a")
      assert.deepEqual(created.engagements.map((item) => item.name), ["default", "eng-a"])
      assert.equal((await ctx._rpc.redteamList({ kind: "assets" })).total, 0)
      overview = await ctx._rpc.redteamOverview({})
      assert.equal(overview.counts.assets, 0)
      assert.equal(ctx._events.at(-1).payload.action, "status")

      await addAsset.execute({ ip: "10.9.0.1", port: 443, title: "eng-a-web" })
      await addVuln.execute({ title: "eng-a vuln", target: "10.9.0.1" })
      const listA = await ctx._rpc.redteamList({ kind: "assets" })
      assert.equal(listA.engagement, "eng-a")
      assert.equal(listA.total, 1)
      assert.equal(listA.items[0].ip, "10.9.0.1")
      assert.equal((await ctx._rpc.redteamList({ kind: "vulns" })).items[0].title, "eng-a vuln")

      // Switch back: default still has its own rows, not eng-a's.
      const back = await ctx._rpc.redteamEngagement({ action: "set", name: "default" })
      assert.equal(back.engagement, "default")
      assert.equal((await ctx._rpc.redteamList({ kind: "assets" })).total, 2)
      assert.equal((await ctx._rpc.redteamList({ kind: "assets" })).items.some((item) => item.ip === "10.9.0.1"), false)
      const get = await ctx._rpc.redteamEngagement({})
      assert.equal(get.engagement, "default")
      await expect(ctx._rpc.redteamEngagement({ action: "set", name: "missing" })).rejects.toThrow(/unknown engagement/)
      await expect(ctx._rpc.redteamEngagement({ action: "create", name: "eng-a" })).rejects.toThrow(/already exists/)
      await expect(ctx._rpc.redteamEngagement({ action: "delete", name: "default" })).rejects.toThrow(/cannot delete default/)

      // Delete custom engagement via RPC: cascades its rows and leaves default intact.
      const deletedRpc = await ctx._rpc.redteamEngagement({ action: "delete", name: "eng-a" })
      assert.equal(deletedRpc.engagement, "default")
      assert.deepEqual(deletedRpc.engagements.map((item) => item.name), ["default"])
      assert.equal((await ctx._rpc.redteamList({ kind: "assets" })).total, 2)

      // Recreate eng-a to verify restart persistence of multiple engagements.
      await ctx._rpc.redteamEngagement({ action: "create", name: "eng-a" })
      await ctx._rpc.redteamEngagement({ action: "set", name: "default" })

      // Restart persistence: close plugin, create a fresh plugin/state on the same data dir.
      await dispose()
      const ctx2 = pluginCtx(path.join(home, "project"))
      const plugin2 = createPlugin({ version: "1.0.0", prompt: { upstreamVersion: "1.8.22", sections: { main: "M", highRisk: "H", boost: "B", capability: "C" } }, redteam: assets })
      const dispose2 = await plugin2.setup(ctx2)
      try {
        const overview2 = await ctx2._rpc.redteamOverview({})
        assert.equal(overview2.engagement, "default")
        assert.equal(overview2.counts.assets, 2)
        assert.deepEqual(overview2.engagements.map((item) => item.name), ["default", "eng-a"])
        const env2 = await ctx2._rpc.redteamEnvStatus({})
        assert.equal(env2.env.FOFA_KEY.source, "ui")
        assert.equal(env2.env.FOFA_KEY.preview, "UI-F••••7766")
        assert.equal(env2.env.REDTEAM_VPS_USER.preview, "kali")
        assert.equal(JSON.stringify(env2).includes(secretFofa), false)
        assert.equal(JSON.stringify(env2).includes(uiSecret), false)
        // Clearing UI override falls back cleanly to system env.
        const cleared = await ctx2._rpc.redteamEnvSet({ key: "FOFA_KEY", value: "" })
        assert.equal(cleared.env.FOFA_KEY.source, "env")
      } finally {
        await dispose2()
      }
    } finally {
      try {
        await dispose()
      } catch {}
    }
  } finally {
    if (prevHome === undefined) delete process.env.OPENCODE_PURGE_HOME
    else process.env.OPENCODE_PURGE_HOME = prevHome
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key]
      else process.env[key] = prevEnv[key]
    }
    removeDir(home)
  }
})

test("redteam-db: prototype-pollution guard, payload size cap, and session engagement binding", () => {
  const home = tmpDir("purge-redteam-guard-")
  try {
    const store = createStore(home)
    try {
      store.createEngagement("eng-a", { scope: "*.example.com only; exclude 10.0.0.1" })
      assert.equal(store.currentEngagementInfo().scope, "*.example.com only; exclude 10.0.0.1")
      store.updateEngagementScope("eng-a", "updated-scope")
      assert.equal(store.currentEngagementInfo().scope, "updated-scope")
      store.setEngagement("default")
      const added = store.add("assets", JSON.parse('{"ip":"10.1.2.3","__proto__":{"polluted":true},"constructor":"bad"}'))
      assert.equal(({}).polluted, undefined)
      assert.equal(Object.hasOwn(added, "constructor"), false)
      expect(() => store.add("assets", { ip: "10.1.2.4", notes: "x".repeat(300_000) })).toThrow(/too large/)
      store.bindSessionEngagement("sess-x", "eng-a")
      assert.equal(store.sessionEngagement("sess-x"), "eng-a")
      const engAList = store.list("assets", { engagement: "eng-a" })
      assert.equal(engAList.engagement, "eng-a")
      assert.equal(engAList.total, 0)
    } finally {
      store.close()
    }
  } finally {
    removeDir(home)
  }
})

test("redteam rpc: engagement scope injects into commander prompt and redteamExport masks secrets", async () => {
  const home = tmpDir("purge-redteam-export-")
  const prevHome = process.env.OPENCODE_PURGE_HOME
  process.env.OPENCODE_PURGE_HOME = home
  try {
    const ctx = pluginCtx(path.join(home, "project"))
    const plugin = createPlugin({
      version: "1.0.1",
      prompt: { upstreamVersion: "1.8.27", sections: { main: "M", highRisk: "H", boost: "B", capability: "C" } },
      redteam: assets,
    })
    const dispose = await plugin.setup(ctx)
    try {
      await ctx._rpc.setSettings({ redteam: { enabled: true, skills: { "redteam-setup": true } } })
      await ctx._rpc.redteamEngagement({ action: "create", name: "corp-a", scope: "Only *.corp-a.test; no DoS" })
      const overview = await ctx._rpc.redteamOverview({})
      assert.equal(overview.engagement, "corp-a")
      assert.equal(overview.scope, "Only *.corp-a.test; no DoS")
      // Commander prompt must include the authorization scope boundary.
      assert.ok(ctx._agents.get("redteam").system.includes("Only *.corp-a.test; no DoS"))

      await ctx._tools.get("redteam_credential_add").execute({ username: "admin", secret_value: "RAW-CRED-SECRET-4455", target: "10.1.1.1" })
      await ctx._tools.get("redteam_poc_add").execute({ title: "SSRF POC", target: "https://corp-a.test", payload: "curl ..." })
      const exported = await ctx._rpc.redteamExport({})
      assert.equal(exported.engagement, "corp-a")
      assert.equal(exported.scope, "Only *.corp-a.test; no DoS")
      assert.equal(exported.sections.credentials.length, 1)
      assert.equal(exported.sections.pocs.length, 1)
      assert.equal(JSON.stringify(exported).includes("RAW-CRED-SECRET-4455"), false)
    } finally {
      await dispose()
    }
  } finally {
    if (prevHome === undefined) delete process.env.OPENCODE_PURGE_HOME
    else process.env.OPENCODE_PURGE_HOME = prevHome
    removeDir(home)
  }
})
