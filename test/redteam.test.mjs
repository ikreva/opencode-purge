import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  LINUX_ONLY_COMMANDS,
  PREFLIGHT_COMMANDS,
  collectPreflight,
  createRedteam,
  redteamAgentIds,
  redteamSkillIds,
} from "../packages/adapter-opencode/src/redteam.js"
import { REDTEAM_ENV_KEYS } from "../packages/adapter-opencode/src/redteam/env-store.js"
import {
  REDTEAM_ROLE_BASE_TOOLS,
  REDTEAM_ROLE_ENV_KEYS,
  REDTEAM_ROLE_IDS,
  REDTEAM_SKILL_DEFAULT_ROLE,
  REDTEAM_SKILL_ENV_KEYS,
  REDTEAM_SKILL_TOOLS,
} from "../packages/core/viewmodel.js"
import { normalizeConfig } from "../packages/core/config.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const runtime = await import("../dist/opencode-purge/runtime/redteam.js")
const assets = { skills: runtime.SKILLS, rolePrompts: runtime.ROLE_PROMPTS }
const TABLES = [
  "assets",
  "vulns",
  "credentials",
  "webshells",
  "tunnels",
  "access",
  "chain",
  "evidence",
  "pocs",
  "scores",
  "attack_files",
]

// In-memory fake store for Node tests. The real store is bun:sqlite and is
// covered by test/redteam-db.test.mjs under Bun.
function makeMemoryStore() {
  const tables = Object.fromEntries(TABLES.map((key) => [key, []]))
  let engagements = [{ id: 1, name: "default", created_at: "2026-01-01T00:00:00.000Z" }]
  let nextEngagementId = 2
  let seq = 0
  let current = "default"
  const now = () => "2026-01-01T00:00:00.000Z"
  const scoped = (key) => tables[key].filter((row) => row.engagement === current)
  const clean = (fields) => {
    const out = { ...(fields ?? {}) }
    delete out.id
    delete out.created_at
    delete out.updated_at
    delete out.engagement
    return out
  }
  return {
    driver: "fake",
    currentEngagement: () => current,
    listEngagements: () => engagements.map((row) => ({ ...row })),
    setEngagement(name) {
      const found = engagements.find((row) => row.name === name)
      if (!found) throw new Error(`unknown engagement: ${name}`)
      current = found.name
      return { ...found }
    },
    createEngagement(name) {
      if (engagements.some((row) => row.name === name)) throw new Error(`engagement already exists: ${name}`)
      const row = { id: nextEngagementId++, name, created_at: now() }
      engagements.push(row)
      current = name
      return { ...row }
    },
    add(key, fields) {
      const row = { id: ++seq, ...clean(fields), engagement: current, created_at: now() }
      tables[key].push(row)
      return { ...row }
    },
    upsertAsset(fields) {
      const c = clean(fields)
      const ip = typeof c.ip === "string" ? c.ip.trim() : c.ip !== undefined && c.ip !== null ? String(c.ip).trim() : ""
      const url = typeof c.url === "string" ? c.url.trim() : ""
      let existing = null
      if (ip) {
        const port = c.port === undefined || c.port === null || c.port === "" ? null : Math.trunc(Number(c.port))
        existing = scoped("assets").find(
          (row) => row.kind !== "link" && String(row.ip ?? "") === ip && (row.port ?? null) === port,
        )
      } else if (url) {
        existing = scoped("assets").find((row) => row.kind !== "link" && !row.ip && row.url === url)
      }
      if (existing) return this.update("assets", existing.id, c)
      return this.add("assets", c)
    },
    get(key, id) {
      return scoped(key).find((row) => String(row.id) === String(id)) ?? null
    },
    update(key, id, fields) {
      const row = scoped(key).find((item) => String(item.id) === String(id))
      if (!row) return null
      Object.assign(row, clean(fields), { updated_at: now() })
      return { ...row }
    },
    query(key, filter = {}, { limit, offset, order = "asc", excludeKind = null } = {}) {
      let out = scoped(key).filter((row) => {
        if (excludeKind && row.kind === excludeKind) return false
        return Object.entries(filter).every(
          ([k, v]) => v === undefined || v === null || v === "" || String(row?.[k] ?? "") === String(v),
        )
      })
      if (order === "desc") out = out.slice().reverse()
      const start = Number.isFinite(Number(offset)) && Number(offset) > 0 ? Math.floor(Number(offset)) : 0
      const max = Number.isFinite(Number(limit)) && Number(limit) >= 0 ? Math.floor(Number(limit)) : null
      return (max === null ? out.slice(start) : out.slice(start, start + max)).map((row) => ({ ...row }))
    },
    list(key, { status = "", priority = "", search = "", excludeKind = null, limit = 20, offset = 0, order = "desc" } = {}) {
      const needle = String(search ?? "").trim().toLowerCase()
      let rows = this.query(key, { status: status || undefined, priority: priority || undefined }, { order, excludeKind })
      if (needle) rows = rows.filter((row) => JSON.stringify(row).toLowerCase().includes(needle))
      return { engagement: current, total: rows.length, items: rows.slice(offset, offset + limit) }
    },
    queryAssets({ ip = "", status = "", priority = "", sort = "", limit = 200 } = {}) {
      const cap = Math.max(1, Math.min(500, Math.floor(Number(limit) || 200)))
      let rows = scoped("assets").filter((row) => {
        if (row.kind === "link") return false
        if (ip && String(row.ip ?? "") !== String(ip)) return false
        if (status && String(row.status ?? "") !== String(status)) return false
        if (priority && String(row.priority ?? "") !== String(priority)) return false
        if (sort === "priority" && !row.priority) return false
        if (sort === "todo" && row.priority) return false
        return true
      })
      if (sort === "priority") {
        const rank = { high: 0, medium: 1, low: 2 }
        rows = rows.slice().sort((a, b) => (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9) || b.id - a.id)
      } else {
        rows = rows.slice().reverse()
      }
      return { count: rows.length, assets: rows.slice(0, cap).map((row) => ({ ...row })) }
    },
    recent(key, limit = 5, { excludeKind = null } = {}) {
      return this.query(key, {}, { order: "desc", limit, excludeKind })
    },
    remove(key, id) {
      tables[key] = tables[key].filter((row) => !(row.engagement === current && String(row.id) === String(id)))
      return scoped(key).length
    },
    count(key) {
      return scoped(key).length
    },
    counts({ excludeAssetLinks = false } = {}) {
      return Object.fromEntries(
        TABLES.map((key) => [
          key,
          excludeAssetLinks && key === "assets"
            ? scoped(key).filter((row) => row.kind !== "link").length
            : scoped(key).length,
        ]),
      )
    },
    assetStats() {
      const rows = scoped("assets").filter((row) => row.kind !== "link")
      return {
        total: rows.length,
        assessed: rows.filter((row) => row.priority).length,
        web: rows.filter((row) => row.url).length,
        internal: rows.filter((row) => row.scope === "internal").length,
        by_priority: {
          high: rows.filter((row) => row.priority === "high").length,
          medium: rows.filter((row) => row.priority === "medium").length,
          low: rows.filter((row) => row.priority === "low").length,
        },
      }
    },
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

function makeCtx() {
  const out = { agents: makeEditor(), skills: makeEditor(), tools: makeEditor(), reloads: 0, transforms: 0 }
  const domain = (editor) => {
    const callbacks = []
    return {
      transform: async (cb) => {
        out.transforms += 1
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
        out.reloads += 1
        for (const cb of callbacks) cb(editor)
      },
    }
  }
  out.ctx = { agent: domain(out.agents), skill: domain(out.skills), tool: domain(out.tools) }
  return out
}

function snapshot(redteam) {
  return { redteam }
}

function withEnv(overrides, fn) {
  const previous = {}
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key]
    if (overrides[key] === undefined) delete process.env[key]
    else process.env[key] = overrides[key]
  }
  try {
    return fn()
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

test("redteam: config normalization defaults to off and keeps only known roles", () => {
  const warnings = []
  const cfg = normalizeConfig({ redteam: { enabled: true, roles: { recon: false, bogus: true }, skills: { "fofa-recon": true, "x": false } } }, warnings)
  assert.equal(cfg.redteam.enabled, true)
  assert.equal(cfg.redteam.roles.recon, false)
  assert.equal(cfg.redteam.roles.assess, true)
  assert.equal(cfg.redteam.skills["fofa-recon"], true)
  assert.equal(cfg.redteam.skills.x, undefined)
  assert.ok(warnings.some((w) => w.includes("bogus")))
})

test("redteam: plans agents and skills from role/skill switches", () => {
  const rt = {
    enabled: true,
    roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
    skills: { "fofa-recon": true, "dir-bruteforce": true },
  }
  assert.deepEqual(redteamAgentIds(rt), ["redteam", "redteam-recon", "redteam-assess"])
  assert.deepEqual(redteamSkillIds(assets, rt), ["fofa-recon"])
  assert.deepEqual(redteamAgentIds({ enabled: false, roles: {}, skills: {} }), [])
  assert.deepEqual(redteamSkillIds(assets, { enabled: false, skills: { "fofa-recon": true } }), [])
})

test("redteam: registration adds commander, enabled roles, enabled skills and tools; off removes them", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-redteam-"))
  try {
    let rt = { enabled: true, roles: { recon: true, assess: false, "vuln-scan": true, exploit: false, internal: false }, skills: { "fofa-recon": true } }
    const fake = makeCtx()
    const store = makeMemoryStore()
    let dataChanges = 0
    const state = { dataDir: tmp, snapshot: () => snapshot(rt) }
    const controller = createRedteam({ ctx: fake.ctx, state, assets, store, onDataChanged: () => { dataChanges += 1 } })
    await controller.refresh({ reloadHost: false })

    assert.equal(fake.agents.has("redteam"), true)
    assert.equal(fake.agents.has("redteam-recon"), true)
    assert.equal(fake.agents.has("redteam-assess"), false)
    assert.equal(fake.skills.has("fofa-recon"), true)
    assert.equal(fake.skills.has("dir-bruteforce"), false)
    assert.ok(fake.tools.size() > 20)

    // Environment policy is appended to commander + role prompts (OpenCode V2 uses `system`).
    const commander = fake.agents.get("redteam")
    const recon = fake.agents.get("redteam-recon")
    for (const agent of [commander, recon]) {
      assert.match(agent.system, /环境策略/)
      assert.match(agent.system, /WSL/)
      assert.match(agent.system, /--version/)
    }
    assert.equal(Object.prototype.hasOwnProperty.call(assets.rolePrompts, "_env"), false)

    // Core write tools expose explicit JSON Schema properties (never blank `{}`).
    for (const toolName of [
      "redteam_vuln_add",
      "redteam_credential_add",
      "redteam_webshell_add",
      "redteam_tunnel_add",
      "redteam_chain_add",
      "redteam_http_evidence_add",
      "redteam_poc_add",
    ]) {
      const def = fake.tools.get(toolName)
      assert.ok(def, `missing tool ${toolName}`)
      assert.ok(Object.keys(def.input.properties).length >= 5, `${toolName} should declare explicit properties`)
    }

    // Tool calls go through the injected store and stay scoped to the active engagement.
    const add = fake.tools.get("redteam_asset_add")
    const added = JSON.parse((await add.execute({ ip: "10.0.0.5", port: 6379, title: "redis" })).content[0].text)
    assert.equal(added.ok, true)
    assert.equal(added.asset.ip, "10.0.0.5")
    assert.equal(controller.store.currentEngagement(), "default")
    assert.equal(dataChanges, 1)

    // Distinct URL-only assets (no IP) must NOT overwrite each other.
    await add.execute({ url: "https://a.example.com", title: "site-a" })
    await add.execute({ url: "https://b.example.com", title: "site-b" })
    const stats = JSON.parse((await fake.tools.get("redteam_asset_stats").execute({})).content[0].text)
    assert.equal(stats.total, 3)

    // Missing id/ip on get/assess/test fails cleanly instead of touching the first record.
    assert.equal(JSON.parse((await fake.tools.get("redteam_asset_get").execute({})).content[0].text).ok, false)
    assert.equal(JSON.parse((await fake.tools.get("redteam_asset_assess").execute({ priority: "high" })).content[0].text).ok, false)
    assert.equal(JSON.parse((await fake.tools.get("redteam_asset_test").execute({ test: "x" })).content[0].text).ok, false)

    // Credential/webshell/tunnel/access list tools all support status filtering, limit capping, and return count + named array.
    await fake.tools.get("redteam_credential_add").execute({ username: "admin", status: "valid" })
    await fake.tools.get("redteam_credential_add").execute({ username: "guest", status: "invalid" })
    const validCreds = JSON.parse((await fake.tools.get("redteam_credential_list").execute({ status: "valid" })).content[0].text)
    assert.equal(validCreds.ok, true)
    assert.equal(validCreds.count, 1)
    assert.equal(validCreds.credentials[0].username, "admin")
    const limitedCreds = JSON.parse((await fake.tools.get("redteam_credential_list").execute({ limit: 1 })).content[0].text)
    assert.equal(limitedCreds.count, 1)

    // Asset query supports priority sorting and todo filtering via store.queryAssets.
    await fake.tools.get("redteam_asset_assess").execute({ id: 1, priority: "low" })
    await fake.tools.get("redteam_asset_assess").execute({ id: 2, priority: "high" })
    const byPriority = JSON.parse((await fake.tools.get("redteam_asset_query").execute({ sort: "priority", limit: 2 })).content[0].text)
    assert.equal(byPriority.ok, true)
    assert.equal(byPriority.count, 2)
    assert.equal(byPriority.assets[0].priority, "high")
    const todoAssets = JSON.parse((await fake.tools.get("redteam_asset_query").execute({ sort: "todo" })).content[0].text)
    assert.equal(todoAssets.ok, true)
    assert.equal(todoAssets.count, 1)
    assert.equal(todoAssets.assets[0].url, "https://b.example.com")

    // Engagement tools create/switch targets; records are isolated per target.
    const open = fake.tools.get("redteam_engagement_open")
    const switched = JSON.parse((await open.execute({ name: "target-b" })).content[0].text)
    assert.equal(switched.engagement, "target-b")
    assert.equal(JSON.parse((await fake.tools.get("redteam_asset_stats").execute({})).content[0].text).total, 0)
    await open.execute({ name: "default" })
    assert.equal(JSON.parse((await fake.tools.get("redteam_asset_stats").execute({})).content[0].text).total, 3)
    assert.ok(dataChanges >= 7)

    rt = { enabled: false, roles: { recon: true }, skills: { "fofa-recon": true } }
    await controller.refresh()
    assert.equal(fake.agents.size(), 0)
    assert.equal(fake.skills.size(), 0)
    assert.equal(fake.tools.size(), 0)
    assert.equal(fake.transforms, 3, "transforms should register once and replay via reload()")
    assert.ok(fake.reloads >= 1)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("redteam: agent registration works with OpenCode V2 update-creates-if-missing AgentEditor (no editor.add) and optional system field", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-redteam-v2-"))
  try {
    // Realistic OpenCode V2 Agent.Info.default(id): `system` is optional and may not exist as an own key yet.
    const map = new Map([
      ["build", { id: "build", name: "Build", mode: "primary", hidden: false, permissions: [] }],
    ])
    const v2AgentEditor = {
      list: () => [...map.values()],
      get: (id) => map.get(id),
      update: (id, fn) => {
        let entry = map.get(id)
        if (!entry) {
          entry = { id, name: id, mode: "primary", hidden: false, description: "", permissions: [] }
          map.set(id, entry)
        }
        fn(entry)
      },
      remove: (id) => map.delete(id),
    }
    const ctx = {
      agent: { transform: async (cb) => { cb(v2AgentEditor); return { dispose() {} } }, reload: async () => {} },
      skill: { transform: async () => ({ dispose() {} }), reload: async () => {} },
      tool: { transform: async () => ({ dispose() {} }), reload: async () => {} },
    }
    const rt = { enabled: true, roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false }, skills: {} }
    const controller = createRedteam({
      ctx,
      state: { dataDir: tmp, snapshot: () => snapshot(rt) },
      assets,
      store: makeMemoryStore(),
    })
    await controller.refresh({ reloadHost: false })

    const commander = map.get("redteam")
    assert.ok(commander, "commander must be registered via editor.update when editor.add is absent")
    assert.equal(commander.name, "Redteam")
    assert.equal(commander.mode, "primary")
    assert.equal(commander.hidden, false)
    assert.match(commander.system, /红队指挥官/)
    assert.match(commander.system, /环境策略/)
    assert.equal(commander.instructions, undefined, "must write OpenCode V2 `system`, not stale `instructions`")

    const recon = map.get("redteam-recon")
    assert.ok(recon, "enabled subagent must be registered")
    assert.equal(recon.mode, "subagent")
    assert.match(recon.system, /信息收集/)
    assert.equal(map.has("redteam-assess"), false)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("redteam: preflight reports platform, missing commands, hints and env booleans without secret values", () => {
  const secretKey = "SECRET-FOFA-KEY-9911"
  const secretVps = "SECRET-VPS-PRIVATE-KEY-7788"
  const started = performance.now()
  const report = withEnv(
    { FOFA_KEY: secretKey, REDTEAM_VPS_HOST: "ops@203.0.113.10", REDTEAM_VPS_KEY: secretVps },
    () => collectPreflight(),
  )
  const elapsed = performance.now() - started
  assert.ok(elapsed < 150, `zero-spawn preflight should be fast (took ${elapsed.toFixed(1)}ms)`)
  assert.equal(report.platform.os, process.platform)
  assert.equal(report.platform.arch, process.arch)
  assert.equal(typeof report.platform.bun, "boolean")
  assert.equal(typeof report.platform.runtime, "string")
  assert.equal(report.platform.isBun, undefined)
  assert.equal(report.tools, undefined)
  assert.ok(Array.isArray(report.commands.missing))
  assert.ok(Array.isArray(report.commands.present))
  assert.equal(report.commands.missing.length + report.commands.present.length, report.commands.total)
  assert.ok(report.commands.total >= 20)
  assert.equal(report.env.FOFA_KEY.configured, true)
  assert.equal(report.env.REDTEAM_VPS_HOST.configured, true)
  assert.equal(report.env.REDTEAM_VPS_KEY.configured, true)
  assert.equal(report.env.missing.includes("FOFA_KEY"), false)
  assert.equal(typeof report.hint, "string")
  assert.ok(report.hint.length > 0)
  const serialized = JSON.stringify(report)
  assert.equal(serialized.includes(secretKey), false)
  assert.equal(serialized.includes(secretVps), false)
  assert.equal(serialized.includes("203.0.113.10"), false)
  if (process.platform === "win32") {
    assert.match(report.hint, /Windows/)
    assert.match(report.hint, /WSL\/Kali|检查命令均已找到/)
    assert.ok(report.linuxOnly.missing.every((name) => LINUX_ONLY_COMMANDS.includes(name)))

    // Windows winget/scoop Python installs provide python.exe (not python3.exe),
    // while 0-byte Microsoft\WindowsApps stubs must still be ignored.
    const winTmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-win-py-"))
    try {
      const stubDir = path.join(winTmp, "Microsoft", "WindowsApps")
      const scoopDir = path.join(winTmp, "scoop", "shims")
      fs.mkdirSync(stubDir, { recursive: true })
      fs.mkdirSync(scoopDir, { recursive: true })
      fs.writeFileSync(path.join(stubDir, "python3.exe"), "")
      fs.writeFileSync(path.join(stubDir, "python.exe"), "")
      const stubOnly = withEnv({ PATH: stubDir, Path: stubDir }, () => collectPreflight())
      assert.equal(stubOnly.commands.present.includes("python3"), false, "0-byte WindowsApps stub must be ignored")

      fs.writeFileSync(path.join(scoopDir, "python.exe"), "stub-shim-content")
      const withScoop = withEnv({ PATH: `${stubDir};${scoopDir}`, Path: `${stubDir};${scoopDir}` }, () =>
        collectPreflight(),
      )
      assert.equal(withScoop.commands.present.includes("python3"), true, "real python.exe should satisfy python3 on Windows")
    } finally {
      fs.rmSync(winTmp, { recursive: true, force: true })
    }
  }
})

test("redteam: preflight with empty env reports required env keys as missing", () => {
  const report = withEnv(
    { FOFA_KEY: undefined, REDTEAM_VPS_HOST: undefined, REDTEAM_VPS_KEY: undefined },
    () => collectPreflight(),
  )
  assert.equal(report.env.FOFA_KEY.configured, false)
  assert.equal(report.env.REDTEAM_VPS_HOST.configured, false)
  assert.equal(report.env.REDTEAM_VPS_KEY.configured, false)
  assert.equal(report.env.missing.includes("FOFA_KEY"), true)
  assert.equal(report.ok, false)
})

test("redteam: env store masks FOFA_KEY, persists UI overrides, and preflight scans PURGE_TOOLS_DIR", async () => {
  const { createEnvStore, maskSecret } = await import("../packages/adapter-opencode/src/redteam/env-store.js")
  const { collectEnvStatus } = await import("../packages/adapter-opencode/src/redteam.js")
  assert.equal(maskSecret(""), "")
  assert.equal(maskSecret("short"), "••••••")
  assert.equal(maskSecret("12345678"), "12••••78")
  assert.equal(maskSecret("ab1234567890ef90"), "ab12••••ef90")

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-envstore-"))
  try {
    const toolsDir = path.join(tmp, "tools")
    const fscanDir = path.join(toolsDir, "fscan")
    fs.mkdirSync(fscanDir, { recursive: true })
    const fakeBin = path.join(fscanDir, process.platform === "win32" ? "fscan.exe" : "fscan")
    fs.writeFileSync(fakeBin, "stub", "utf8")
    if (process.platform !== "win32") fs.chmodSync(fakeBin, 0o755)

    const store = createEnvStore(tmp)
    store.set("FOFA_KEY", "ab1234567890ef90")
    store.set("REDTEAM_VPS_HOST", "203.0.113.42")
    store.set("PURGE_TOOLS_DIR", toolsDir)

    const status = collectEnvStatus({ envStore: store, useCache: false })
    assert.equal(status.env.FOFA_KEY.configured, true)
    assert.equal(status.env.FOFA_KEY.source, "ui")
    assert.equal(status.env.FOFA_KEY.preview, "ab12••••ef90")
    assert.equal(JSON.stringify(status).includes("ab1234567890ef90"), false)
    assert.equal(status.env.REDTEAM_VPS_HOST.preview, "203.0.113.42")
    assert.equal(status.env.PURGE_TOOLS_DIR.preview, toolsDir)
    assert.equal(status.env.PURGE_TOOLS_DIR.pathExists, true)
    assert.equal(status.commands.present.includes("fscan"), true, "PURGE_TOOLS_DIR/fscan binary should be auto-discovered")

    // Nonexistent path reports pathExists: false so UI warns the user immediately.
    store.set("WORDLISTS_DIR", path.join(tmp, "does-not-exist-wordlists"))
    const statusMissingPath = collectEnvStatus({ envStore: store, useCache: false })
    assert.equal(statusMissingPath.env.WORDLISTS_DIR.configured, true)
    assert.equal(statusMissingPath.env.WORDLISTS_DIR.pathExists, false)

    // Preflight scopes env.required to the active preset (recon does not request VPS).
    const reconPreflight = collectPreflight({
      envStore: store,
      redteam: {
        enabled: true,
        roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
        skills: { "redteam-setup": true, "fofa-recon": true },
      },
    })
    assert.equal(reconPreflight.env.required.includes("FOFA_KEY"), true)
    assert.equal(reconPreflight.env.required.includes("REDTEAM_VPS_HOST"), false)
    const fullPreflight = collectPreflight({
      envStore: store,
      redteam: {
        enabled: true,
        roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
        skills: { "redteam-setup": true, "vps-reverse-shell": true },
      },
    })
    assert.equal(fullPreflight.env.required.includes("REDTEAM_VPS_HOST"), true)

    // Reload from disk in a fresh store instance.
    const reloaded = createEnvStore(tmp)
    assert.equal(reloaded.injectableEnv().FOFA_KEY, "ab1234567890ef90")
    assert.throws(() => reloaded.set("FOFA_KEY", "bad\nline"), /newlines/)
    assert.throws(() => reloaded.set("REDTEAM_VPS_KEY", "-----BEGIN RSA PRIVATE KEY-----\nabc"), /newlines|file path/)
    assert.throws(() => reloaded.set("REDTEAM_VPS_KEY", "-----BEGIN OPENSSH PRIVATE KEY-----"), /file path/)
    assert.throws(() => reloaded.set("UNKNOWN_KEY", "1"), /unsupported/)

    // Non-secret preview is not truncated at 200 chars (up to 1024).
    const longPath = `/opt/wordlists/${"segment/".repeat(32)}list`
    reloaded.set("WORDLISTS_DIR", longPath)
    assert.equal(collectEnvStatus({ envStore: reloaded, useCache: false }).env.WORDLISTS_DIR.preview, longPath)

    // Clearing UI override removes it from injectableEnv.
    reloaded.set("FOFA_KEY", "")
    assert.equal(reloaded.injectableEnv().FOFA_KEY, undefined)

    // Scoped AI preflight checks only tools required by active roles/skills.
    const scopedPreflight = collectPreflight({
      envStore: reloaded,
      redteam: {
        enabled: true,
        roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
        skills: { "fofa-recon": true, "lateral-movement": true },
      },
    })
    assert.equal(scopedPreflight.commands.scoped, true)
    const checkedNames = [...scopedPreflight.commands.present, ...scopedPreflight.commands.missing].sort()
    assert.deepEqual(checkedNames, ["httpx", "nmap", "python3"])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test("redteam: skill and role prompts contain no hard-coded Kali/DSH paths or environment assertions", () => {
  const root = path.join(ROOT, "packages", "prompts", "redteam")
  const files = []
  for (const dir of ["skills", "roles"]) {
    for (const name of fs.readdirSync(path.join(root, dir))) {
      if (name.endsWith(".md")) files.push(path.join(root, dir, name))
    }
  }
  const banned = [
    /\/usr\/bin\//,
    /\/usr\/sbin\//,
    /\/usr\/share\/seclists/,
    /\/usr\/share\/wordlists/,
    /~\/\.dsh/,
    /\$DSH_HOME/,
    /\.dsh\//,
    /dsh-redteam-mode/,
    /dsh web/,
    /\$PURGE_HOME/,
    /onboarding\.complete/,
    /setup\.sh/,
    /本机已就位/,
    /本机已装好/,
    /已安装并运行/,
    /已实测/,
    /13,742/,
    /13,000\+/,
    /DISPLAY=:10\.0/,
    /<你的VPS_IP>/,
    /run_in_background/,
    /tools\/parse\.py/,
    /scripts\/exec-proof\.mjs/,
    /redteam_web_list/,
    /\/root\/frps/,
    /\/home\/ubuntu\//,
    /cap\/sh\/up\/www/,
    /\u200b/,
  ]
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8")
    for (const pattern of banned) {
      assert.equal(pattern.test(text), false, `${path.basename(file)} still matches ${pattern}`)
    }
  }
  // Built skill content comes from the cleaned sources.
  for (const skill of runtime.SKILLS) {
    assert.equal(/~\/\.dsh|\/usr\/bin\/|\/usr\/share\/seclists|\$DSH_HOME/.test(skill.content), false, skill.id)
  }
  // Environment policy file is not published as a role of its own.
  assert.equal(runtime.ROLE_PROMPTS._env, undefined)
  assert.ok(runtime.ROLE_ENV.includes("环境策略"))
})

test("redteam: tool/env mappings stay 100% aligned with skill frontmatter, PREFLIGHT_COMMANDS, and registered redteam_* tools", async () => {
  const preflightSet = new Set(PREFLIGHT_COMMANDS)
  const envKeySet = new Set(REDTEAM_ENV_KEYS)
  const reachableTools = new Set()
  const reachableEnvs = new Set()

  // Every role has valid base tools and env keys.
  for (const role of REDTEAM_ROLE_IDS) {
    assert.ok(Array.isArray(REDTEAM_ROLE_BASE_TOOLS[role]), `missing REDTEAM_ROLE_BASE_TOOLS.${role}`)
    assert.ok(Array.isArray(REDTEAM_ROLE_ENV_KEYS[role]), `missing REDTEAM_ROLE_ENV_KEYS.${role}`)
    for (const tool of REDTEAM_ROLE_BASE_TOOLS[role]) {
      assert.ok(preflightSet.has(tool), `unknown tool ${tool} in REDTEAM_ROLE_BASE_TOOLS.${role}`)
      reachableTools.add(tool)
    }
    for (const key of REDTEAM_ROLE_ENV_KEYS[role]) {
      assert.ok(envKeySet.has(key), `unknown env key ${key} in REDTEAM_ROLE_ENV_KEYS.${role}`)
      reachableEnvs.add(key)
    }
  }

  // Every skill on disk has exact entries in tools/env/default-role maps matching frontmatter.
  const skillDir = path.join(ROOT, "packages", "prompts", "redteam", "skills")
  const diskSkillIds = fs
    .readdirSync(skillDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.replace(/\.md$/, ""))
    .sort()

  assert.deepEqual(Object.keys(REDTEAM_SKILL_TOOLS).sort(), diskSkillIds)
  assert.deepEqual(Object.keys(REDTEAM_SKILL_ENV_KEYS).sort(), diskSkillIds)
  assert.deepEqual(Object.keys(REDTEAM_SKILL_DEFAULT_ROLE).sort(), diskSkillIds)

  for (const id of diskSkillIds) {
    const text = fs.readFileSync(path.join(skillDir, `${id}.md`), "utf8")
    const roleMatch = text.match(/^role:\s*(\S+)\s*$/m)
    assert.ok(roleMatch, `${id}.md missing frontmatter role`)
    assert.equal(
      REDTEAM_SKILL_DEFAULT_ROLE[id],
      roleMatch[1],
      `REDTEAM_SKILL_DEFAULT_ROLE[${id}] (${REDTEAM_SKILL_DEFAULT_ROLE[id]}) != frontmatter role (${roleMatch[1]})`,
    )
    for (const tool of REDTEAM_SKILL_TOOLS[id]) {
      assert.ok(preflightSet.has(tool), `unknown tool ${tool} in REDTEAM_SKILL_TOOLS[${id}]`)
      reachableTools.add(tool)
    }
    for (const key of REDTEAM_SKILL_ENV_KEYS[id]) {
      assert.ok(envKeySet.has(key), `unknown env key ${key} in REDTEAM_SKILL_ENV_KEYS[${id}]`)
      reachableEnvs.add(key)
    }
  }

  // No orphan commands or env keys: every preflight command & runtime env key is reachable.
  assert.deepEqual([...reachableTools].sort(), [...PREFLIGHT_COMMANDS].sort())
  assert.deepEqual([...reachableEnvs].sort(), [...REDTEAM_ENV_KEYS].sort())

  // Every redteam_* tool name referenced in roles/*.md and skills/*.md must actually be registered.
  const fake = makeCtx()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-tools-check-"))
  try {
    const controller = createRedteam({
      ctx: fake.ctx,
      state: { dataDir: tmp, snapshot: () => snapshot({ enabled: true, roles: {}, skills: {} }) },
      assets,
      store: makeMemoryStore(),
    })
    await controller.refresh({ reloadHost: false })
    const registered = new Set(fake.tools.list().map((item) => item.name))
    const root = path.join(ROOT, "packages", "prompts", "redteam")
    for (const dir of ["roles", "skills"]) {
      for (const name of fs.readdirSync(path.join(root, dir))) {
        if (!name.endsWith(".md")) continue
        const text = fs.readFileSync(path.join(root, dir, name), "utf8")
        for (const match of text.matchAll(/\bredteam_[a-z0-9_]+\b/g)) {
          const toolName = match[0]
          assert.ok(registered.has(toolName), `${dir}/${name} references unregistered tool ${toolName}`)
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
