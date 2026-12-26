// Red-team SQLite store (Bun only, bun:sqlite).
//
// - One database per data directory: <dataDir>/redteam/redteam.db
// - WAL + busy_timeout=5000 + foreign_keys=ON, migration version via PRAGMA user_version
// - Every record is scoped to an engagement; reads/writes use the active engagement
// - SQL-first filtering, pagination, aggregation and indexed asset upsert
// - Legacy store.json is never imported: it is renamed to store.json.bak
//
// Node can import this module (for unit tests of modules that accept an injected
// store), but opening the store without Bun throws an explicit error.

import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { MAX_ENGAGEMENT_NAME_LEN, normalizeEngagementScopeText } from "../../../core/redteam-model.js"
import { renameFileSafe } from "../../../core/storage-fs.js"

export const SCHEMA_VERSION = 2
export const DEFAULT_ENGAGEMENT = "default"
const MAX_RECORD_JSON_BYTES = 262144
const MAX_RECORD_FIELDS = 128

export const TABLES = Object.freeze([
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
])

// Typed SQL columns back common filters, sorting and foreign keys; the full
// record is also stored in `data` JSON so tools can attach arbitrary fields
// without schema migrations.
const TABLE_SPECS = Object.freeze({
  assets: {
    columns: {
      ip: "TEXT",
      port: "INTEGER",
      kind: "TEXT",
      priority: "TEXT",
      status: "TEXT",
      test_status: "TEXT",
      url: "TEXT",
      scope: "TEXT",
    },
    indexes: [
      ["ip", "port"],
      ["url"],
      ["priority"],
      ["status"],
    ],
  },
  vulns: {
    columns: { target: "TEXT", status: "TEXT", severity: "TEXT", asset_id: "FK_ASSETS" },
    indexes: [["status"], ["target"]],
  },
  credentials: {
    columns: { target: "TEXT", status: "TEXT", username: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" },
    indexes: [["status"]],
  },
  webshells: {
    columns: { url: "TEXT", status: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" },
    indexes: [["status"]],
  },
  tunnels: {
    columns: { kind: "TEXT", status: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" },
    indexes: [["status"]],
  },
  access: {
    columns: { target: "TEXT", status: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" },
    indexes: [["status"]],
  },
  chain: { columns: { stage_code: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" } },
  evidence: { columns: { target: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" } },
  pocs: { columns: { title: "TEXT", asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" } },
  scores: { columns: { asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" } },
  attack_files: { columns: { asset_id: "FK_ASSETS", vuln_id: "FK_VULNS" } },
})

const RESERVED_FIELDS = new Set([
  "id",
  "created_at",
  "updated_at",
  "engagement_id",
  "engagement",
  "__proto__",
  "constructor",
  "prototype",
])

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`
}

function tableSpec(key) {
  const spec = TABLE_SPECS[key]
  if (!spec) throw new Error(`unknown redteam table: ${String(key)}`)
  return spec
}

function cleanText(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim()
}

function normalizeEngagementName(name) {
  const value = cleanText(name)
  if (!value) throw new Error("engagement name is required")
  if (value.length > MAX_ENGAGEMENT_NAME_LEN) {
    throw new Error(`engagement name is too long (max ${MAX_ENGAGEMENT_NAME_LEN})`)
  }
  return value
}

export function assertBun() {
  if (typeof Bun === "undefined") {
    throw new Error("redteam store requires Bun (bun:sqlite); start OpenCode with Bun, or inject a test store")
  }
}

function loadSqlite() {
  assertBun()
  // createRequire keeps Node able to import this module (for injected-store tests)
  // without resolving bun:sqlite at module initialization time.
  const require = createRequire(import.meta.url)
  return require("bun:sqlite")
}

function backupLegacyStore(dir) {
  const legacy = path.join(dir, "store.json")
  if (!fs.existsSync(legacy)) return null
  const bak = path.join(dir, "store.json.bak")
  try {
    if (fs.existsSync(bak)) fs.rmSync(bak, { force: true })
    renameFileSafe(legacy, bak)
    return bak
  } catch {
    return null
  }
}

function tightenPosixPermissions(dir, dbPath) {
  if (process.platform === "win32") return
  try {
    fs.chmodSync(dir, 0o700)
  } catch {
    // best-effort permission tightening
  }
  for (const target of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      if (fs.existsSync(target)) fs.chmodSync(target, 0o600)
    } catch {
      // best-effort permission tightening
    }
  }
}

function sanitizeFields(fields) {
  const out = {}
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return out
  let count = 0
  for (const [key, value] of Object.entries(fields)) {
    if (!key || RESERVED_FIELDS.has(key) || value === undefined) continue
    if (typeof value === "function" || typeof value === "symbol") continue
    if (count >= MAX_RECORD_FIELDS) throw new Error(`too many fields (max ${MAX_RECORD_FIELDS})`)
    Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
    count += 1
  }
  return out
}

function encodeRecordData(merged) {
  const json = JSON.stringify(merged)
  if (Buffer.byteLength(json, "utf8") > MAX_RECORD_JSON_BYTES) {
    throw new Error(`record payload too large (max ${MAX_RECORD_JSON_BYTES} bytes)`)
  }
  return json
}

function columnValue(type, value, column) {
  if (value === undefined || value === null || value === "") return null
  if (type === "INTEGER") {
    const n = Number(value)
    if (!Number.isFinite(n)) return null
    return Math.trunc(n)
  }
  if (type === "FK_ASSETS" || type === "FK_VULNS") {
    const n = Number(value)
    if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
      throw new Error(`invalid ${column}: expected a positive integer id`)
    }
    return n
  }
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

function isIntegerColumnType(type) {
  return type === "INTEGER" || type === "FK_ASSETS" || type === "FK_VULNS"
}

function fkTarget(type) {
  if (type === "FK_ASSETS") return { table: "assets", column: "asset_id" }
  if (type === "FK_VULNS") return { table: "vulns", column: "vuln_id" }
  return null
}

function schemaSql() {
  const lines = [
    `CREATE TABLE IF NOT EXISTS engagements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      scope TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`,
  ]
  for (const key of TABLES) {
    const spec = TABLE_SPECS[key]
    const cols = [
      "id INTEGER PRIMARY KEY AUTOINCREMENT",
      "engagement_id INTEGER NOT NULL REFERENCES engagements(id) ON DELETE CASCADE",
      "created_at TEXT NOT NULL",
      "updated_at TEXT",
      "data TEXT NOT NULL",
    ]
    for (const [name, type] of Object.entries(spec.columns)) {
      if (type === "FK_ASSETS") cols.push(`${name} INTEGER REFERENCES assets(id) ON DELETE SET NULL`)
      else if (type === "FK_VULNS") cols.push(`${name} INTEGER REFERENCES vulns(id) ON DELETE SET NULL`)
      else cols.push(`${name} ${type}`)
    }
    lines.push(`CREATE TABLE IF NOT EXISTS ${quoteIdent(key)} (${cols.join(", ")})`)
    lines.push(`CREATE INDEX IF NOT EXISTS ${quoteIdent(`idx_${key}_engagement_id`)} ON ${quoteIdent(key)} (engagement_id, id DESC)`)
    for (const idxCols of spec.indexes ?? []) {
      const idxName = `idx_${key}_${idxCols.join("_")}`
      const colList = ["engagement_id", ...idxCols].map(quoteIdent).join(", ")
      lines.push(`CREATE INDEX IF NOT EXISTS ${quoteIdent(idxName)} ON ${quoteIdent(key)} (${colList})`)
    }
  }
  return lines.join(";\n") + ";"
}

const SELECT_COLUMNS_BY_TABLE = Object.freeze(
  Object.fromEntries(
    TABLES.map((key) => [
      key,
      ["id", "created_at", "updated_at", "data", ...Object.keys(TABLE_SPECS[key].columns)].map(quoteIdent).join(", "),
    ]),
  ),
)

const INSERT_SQL_BY_TABLE = Object.freeze(
  Object.fromEntries(
    TABLES.map((key) => {
      const columns = Object.keys(TABLE_SPECS[key].columns)
      return [
        key,
        `INSERT INTO ${quoteIdent(key)} (engagement_id, created_at, data${columns.map((c) => `, ${quoteIdent(c)}`).join("")}) VALUES (?, ?, ?${columns.map(() => ", ?").join("")})`,
      ]
    }),
  ),
)

const UPDATE_SQL_BY_TABLE = Object.freeze(
  Object.fromEntries(
    TABLES.map((key) => {
      const columns = Object.keys(TABLE_SPECS[key].columns)
      return [
        key,
        `UPDATE ${quoteIdent(key)} SET data = ?, updated_at = ?${columns.map((c) => `, ${quoteIdent(c)} = ?`).join("")} WHERE id = ? AND engagement_id = ?`,
      ]
    }),
  ),
)

export function createStore(dataDir, { now = () => new Date().toISOString(), file = null } = {}) {
  assertBun()
  const { Database } = loadSqlite()
  const dir = path.join(String(dataDir ?? ""), "redteam")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const legacyBackup = backupLegacyStore(dir)
  const dbPath = file ? path.resolve(file) : path.join(dir, "redteam.db")
  if (file) fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 })

  const db = new Database(dbPath)
  let closed = false
  try {
    // Configure busy_timeout BEFORE journal_mode=WAL so concurrent processes
    // opening the same database wait instead of failing immediately with SQLITE_BUSY.
    db.exec("PRAGMA busy_timeout=5000")
    db.exec("PRAGMA journal_mode=WAL")
    db.exec("PRAGMA synchronous=NORMAL")
    db.exec("PRAGMA foreign_keys=ON")
    tightenPosixPermissions(path.dirname(dbPath), dbPath)

    const migrateTx = db.transaction(() => {
      const currentVersion = Number(db.query("PRAGMA user_version").get()?.user_version ?? 0)
      if (currentVersion > SCHEMA_VERSION) {
        throw new Error(`redteam database schema version ${currentVersion} is newer than supported ${SCHEMA_VERSION}`)
      }
      if (currentVersion < 1) {
        db.exec(schemaSql())
      }
      if (currentVersion < 2) {
        const cols = db.query("PRAGMA table_info(engagements)").all()
        if (!cols.some((c) => c?.name === "scope")) {
          db.exec("ALTER TABLE engagements ADD COLUMN scope TEXT NOT NULL DEFAULT ''")
        }
      }
      if (currentVersion < SCHEMA_VERSION) {
        db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
      }
    })
    if (typeof migrateTx.immediate === "function") migrateTx.immediate()
    else migrateTx()
    tightenPosixPermissions(path.dirname(dbPath), dbPath)

    const statements = new Map()
    function stmt(sql) {
      if (closed) throw new Error("redteam store is closed")
      let statement = statements.get(sql)
      if (!statement) {
        statement = db.query(sql)
        statements.set(sql, statement)
      }
      return statement
    }

    const createdAt = now()
    stmt("INSERT OR IGNORE INTO engagements (name, created_at) VALUES (?, ?)").run(DEFAULT_ENGAGEMENT, createdAt)
    stmt("INSERT OR IGNORE INTO meta (key, value) VALUES ('current_engagement', ?)").run(DEFAULT_ENGAGEMENT)
    const currentMeta = stmt("SELECT value FROM meta WHERE key = 'current_engagement'").get()?.value
    if (!currentMeta || !stmt("SELECT id FROM engagements WHERE name = ?").get(currentMeta)) {
      stmt("UPDATE meta SET value = ? WHERE key = 'current_engagement'").run(DEFAULT_ENGAGEMENT)
    }

    function runImmediate(fn) {
      const tx = db.transaction(fn)
      return typeof tx.immediate === "function" ? tx.immediate() : tx()
    }

    function engagementRow(name) {
      return stmt("SELECT id, name, scope, created_at FROM engagements WHERE name = ?").get(name) ?? null
    }

    function engagementRowInsensitive(name) {
      return stmt("SELECT id, name, scope, created_at FROM engagements WHERE LOWER(name) = LOWER(?)").get(name) ?? null
    }

    function engagementInfo(row) {
      return row
        ? {
            id: Number(row.id),
            name: String(row.name),
            scope: String(row.scope ?? ""),
            created_at: String(row.created_at),
          }
        : null
    }

    function currentEngagementRow(requestedName = "") {
      const explicit = typeof requestedName === "string" ? requestedName.trim() : ""
      if (explicit) return engagementRow(explicit) ?? engagementRowInsensitive(explicit)
      const row = stmt(
        "SELECT e.id, e.name, e.scope, e.created_at FROM meta m JOIN engagements e ON e.name = m.value WHERE m.key = 'current_engagement'",
      ).get()
      return row ?? engagementRow(DEFAULT_ENGAGEMENT)
    }

    function currentEngagement() {
      return String(currentEngagementRow()?.name ?? DEFAULT_ENGAGEMENT)
    }

    function currentEngagementInfo() {
      return engagementInfo(currentEngagementRow())
    }

    function listEngagements() {
      return stmt("SELECT id, name, scope, created_at FROM engagements ORDER BY id ASC").all().map(engagementInfo)
    }

    function setEngagement(name) {
      const value = normalizeEngagementName(name)
      const row = engagementRow(value) ?? engagementRowInsensitive(value)
      if (!row) throw new Error(`unknown engagement: ${value}`)
      stmt(
        "INSERT INTO meta (key, value) VALUES ('current_engagement', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(row.name))
      return engagementInfo(row)
    }

    function createEngagement(name, { scope = "" } = {}) {
      const value = normalizeEngagementName(name)
      if (value.toLowerCase() === DEFAULT_ENGAGEMENT) {
        throw new Error(`reserved engagement name: ${DEFAULT_ENGAGEMENT}`)
      }
      const cleanScope = normalizeEngagementScopeText(scope)
      const createdAtValue = now()
      const row = runImmediate(() => {
        if (engagementRowInsensitive(value)) {
          throw new Error(`engagement already exists: ${value}`)
        }
        stmt("INSERT INTO engagements (name, scope, created_at) VALUES (?, ?, ?)").run(value, cleanScope, createdAtValue)
        const inserted = engagementRow(value)
        stmt(
          "INSERT INTO meta (key, value) VALUES ('current_engagement', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(value)
        return inserted
      })
      return engagementInfo(row)
    }

    function updateEngagementScope(name, scope = "") {
      const value = normalizeEngagementName(name)
      const cleanScope = normalizeEngagementScopeText(scope)
      const row = runImmediate(() => {
        const existing = engagementRow(value) ?? engagementRowInsensitive(value)
        if (!existing) throw new Error(`unknown engagement: ${value}`)
        stmt("UPDATE engagements SET scope = ? WHERE id = ?").run(cleanScope, Number(existing.id))
        return engagementRow(existing.name)
      })
      return engagementInfo(row)
    }

    function deleteEngagement(name) {
      const value = normalizeEngagementName(name)
      if (value.toLowerCase() === DEFAULT_ENGAGEMENT) {
        throw new Error("cannot delete default engagement")
      }
      return runImmediate(() => {
        const row = engagementRow(value) ?? engagementRowInsensitive(value)
        if (!row) throw new Error(`unknown engagement: ${value}`)
        const wasCurrent = currentEngagement() === row.name
        stmt("DELETE FROM engagements WHERE id = ?").run(Number(row.id))
        if (wasCurrent) {
          const fallback =
            stmt("SELECT name FROM engagements WHERE LOWER(name) != ? ORDER BY id DESC LIMIT 1").get(
              DEFAULT_ENGAGEMENT,
            )?.name ?? DEFAULT_ENGAGEMENT
          stmt(
            "INSERT INTO meta (key, value) VALUES ('current_engagement', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          ).run(fallback)
        }
        return { deleted: String(row.name), current: currentEngagement() }
      })
    }

    function sessionEngagement(sessionID) {
      const sid = typeof sessionID === "string" ? sessionID.trim() : ""
      if (!sid) return currentEngagement()
      const val = stmt("SELECT value FROM meta WHERE key = ?").get(`session_engagement:${sid}`)?.value
      if (val && engagementRow(val)) return String(val)
      return currentEngagement()
    }

    function bindSessionEngagement(sessionID, name) {
      const sid = typeof sessionID === "string" ? sessionID.trim() : ""
      const value = normalizeEngagementName(name)
      const row = runImmediate(() => {
        let target = engagementRow(value) ?? engagementRowInsensitive(value)
        if (!target) {
          if (value.toLowerCase() === DEFAULT_ENGAGEMENT) {
            target = engagementRow(DEFAULT_ENGAGEMENT)
          } else {
            stmt("INSERT INTO engagements (name, created_at) VALUES (?, ?)").run(value, now())
            target = engagementRow(value)
          }
        }
        if (sid) {
          stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
            `session_engagement:${sid}`,
            String(target.name),
          )
        } else {
          stmt(
            "INSERT INTO meta (key, value) VALUES ('current_engagement', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          ).run(String(target.name))
        }
        return target
      })
      return engagementInfo(row)
    }

    function checkForeignKey(engId, type, id, column) {
      const target = fkTarget(type)
      if (!target) return
      const row = stmt(`SELECT engagement_id FROM ${quoteIdent(target.table)} WHERE id = ?`).get(id)
      if (!row) throw new Error(`${column} ${id} does not exist`)
      if (Number(row.engagement_id) !== Number(engId)) throw new Error(`${column} ${id} belongs to another engagement`)
    }

    function typedValues(engId, key, merged) {
      const spec = tableSpec(key)
      const values = {}
      for (const [column, type] of Object.entries(spec.columns)) {
        const raw = merged[column]
        const value = columnValue(type, raw, column)
        if (value !== null) checkForeignKey(engId, type, value, column)
        values[column] = value
        if (column in merged) merged[column] = value
      }
      return values
    }

    function materialize(row, engagementName, key) {
      if (!row) return null
      let data = {}
      try {
        const parsed = JSON.parse(row.data)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed
      } catch {
        data = {}
      }
      const out = { id: Number(row.id), ...data, engagement: engagementName, created_at: String(row.created_at) }
      if (row.updated_at) out.updated_at = String(row.updated_at)
      // Typed columns are authoritative (for example ON DELETE SET NULL clears
      // asset_id/vuln_id in the column while the JSON copy still has the old id).
      for (const column of Object.keys(TABLE_SPECS[key].columns)) {
        if (column in out || (row[column] !== null && row[column] !== undefined)) {
          out[column] = row[column] === undefined ? null : row[column]
        }
      }
      return out
    }

    function get(key, id) {
      tableSpec(key)
      const numericId = Number(id)
      if (!Number.isFinite(numericId) || !Number.isInteger(numericId)) return null
      const eng = currentEngagementRow()
      if (!eng) return null
      const row = stmt(
        `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE id = ? AND engagement_id = ?`,
      ).get(numericId, Number(eng.id))
      return materialize(row, eng.name, key)
    }

    function add(key, fields) {
      const spec = tableSpec(key)
      const eng = currentEngagementRow()
      if (!eng) throw new Error("no engagement available")
      const merged = sanitizeFields(fields)
      const values = typedValues(eng.id, key, merged)
      const createdAtValue = now()
      const columns = Object.keys(spec.columns)
      const params = [Number(eng.id), createdAtValue, encodeRecordData(merged), ...columns.map((c) => values[c])]
      const result = stmt(INSERT_SQL_BY_TABLE[key]).run(...params)
      return { id: Number(result.lastInsertRowid), ...merged, engagement: eng.name, created_at: createdAtValue }
    }

    function update(key, id, fields) {
      const spec = tableSpec(key)
      const eng = currentEngagementRow()
      if (!eng) return null
      const numericId = Number(id)
      if (!Number.isFinite(numericId) || !Number.isInteger(numericId)) return null
      const existing = stmt(
        `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE id = ? AND engagement_id = ?`,
      ).get(numericId, Number(eng.id))
      if (!existing) return null
      const previous = materialize(existing, eng.name, key) ?? {}
      delete previous.id
      delete previous.engagement
      delete previous.created_at
      delete previous.updated_at
      const patch = sanitizeFields(fields)
      const merged = { ...previous, ...patch }
      const values = typedValues(eng.id, key, merged)
      const updatedAt = now()
      const columns = Object.keys(spec.columns)
      const params = [encodeRecordData(merged), updatedAt, ...columns.map((c) => values[c]), numericId, Number(eng.id)]
      stmt(UPDATE_SQL_BY_TABLE[key]).run(...params)
      return {
        id: numericId,
        ...merged,
        engagement: eng.name,
        created_at: String(existing.created_at),
        updated_at: updatedAt,
      }
    }

    function upsertAsset(fields) {
      const clean = sanitizeFields(fields)
      const run = db.transaction(() => {
        const eng = currentEngagementRow()
        if (!eng) throw new Error("no engagement available")
        const ip = typeof clean.ip === "string" ? clean.ip.trim() : clean.ip !== undefined && clean.ip !== null ? String(clean.ip).trim() : ""
        const url = typeof clean.url === "string" ? clean.url.trim() : ""
        if (ip) clean.ip = ip
        if (url) clean.url = url
        let existing = null
        if (ip) {
          const port = columnValue("INTEGER", clean.port, "port")
          if (port === null) {
            existing = stmt(
              `SELECT id FROM "assets" WHERE engagement_id = ? AND (kind IS NULL OR kind != 'link') AND ip = ? AND port IS NULL ORDER BY id ASC LIMIT 1`,
            ).get(Number(eng.id), ip)
          } else {
            existing = stmt(
              `SELECT id FROM "assets" WHERE engagement_id = ? AND (kind IS NULL OR kind != 'link') AND ip = ? AND port = ? ORDER BY id ASC LIMIT 1`,
            ).get(Number(eng.id), ip, port)
          }
        } else if (url) {
          existing = stmt(
            `SELECT id FROM "assets" WHERE engagement_id = ? AND (kind IS NULL OR kind != 'link') AND (ip IS NULL OR ip = '') AND url = ? ORDER BY id ASC LIMIT 1`,
          ).get(Number(eng.id), url)
        }
        if (existing) return update("assets", Number(existing.id), clean)
        return add("assets", clean)
      })
      return run()
    }

    function query(key, filter = {}, { limit, offset, order = "asc", excludeKind = null } = {}) {
      const spec = tableSpec(key)
      const eng = currentEngagementRow()
      if (!eng) return []

      const clauses = ["engagement_id = ?"]
      const params = [Number(eng.id)]
      const jsFilters = []

      if (excludeKind && "kind" in spec.columns) {
        clauses.push("(kind IS NULL OR kind != ?)")
        params.push(String(excludeKind))
      }

      const entries = Object.entries(filter ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== "")
      for (const [col, rawVal] of entries) {
        if (col === "id") {
          const n = Number(rawVal)
          if (!Number.isFinite(n) || !Number.isInteger(n)) return []
          clauses.push("id = ?")
          params.push(n)
          continue
        }
        const colType = spec.columns[col]
        if (colType) {
          if (isIntegerColumnType(colType)) {
            const n = Number(rawVal)
            if (!Number.isFinite(n) || !Number.isInteger(n)) return []
            clauses.push(`${quoteIdent(col)} = ?`)
            params.push(n)
          } else {
            clauses.push(`${quoteIdent(col)} = ?`)
            params.push(String(rawVal))
          }
        } else {
          jsFilters.push([col, String(rawVal)])
        }
      }

      const dirSql = order === "desc" ? "DESC" : "ASC"
      const start = Number.isFinite(Number(offset)) && Number(offset) > 0 ? Math.floor(Number(offset)) : 0
      const max = Number.isFinite(Number(limit)) && Number(limit) >= 0 ? Math.floor(Number(limit)) : null

      let sql = `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE ${clauses.join(" AND ")} ORDER BY id ${dirSql}`
      if (jsFilters.length === 0) {
        if (max !== null) {
          sql += " LIMIT ? OFFSET ?"
          params.push(max, start)
        } else if (start > 0) {
          sql += " LIMIT -1 OFFSET ?"
          params.push(start)
        }
        return stmt(sql).all(...params).map((row) => materialize(row, eng.name, key))
      }

      const rows = stmt(sql).all(...params)
      const out = []
      for (const row of rows) {
        const item = materialize(row, eng.name, key)
        if (jsFilters.every(([k, v]) => String(item?.[k] ?? "") === v)) out.push(item)
      }
      return max === null ? out.slice(start) : out.slice(start, start + max)
    }

    function queryAssets({ ip = "", status = "", priority = "", sort = "", limit = 200 } = {}) {
      const eng = currentEngagementRow()
      if (!eng) return { count: 0, assets: [] }
      const clauses = ["engagement_id = ?", "(kind IS NULL OR kind != 'link')"]
      const params = [Number(eng.id)]
      if (ip !== undefined && ip !== null && String(ip) !== "") {
        clauses.push(`"ip" = ?`)
        params.push(String(ip))
      }
      if (status !== undefined && status !== null && String(status) !== "") {
        clauses.push(`"status" = ?`)
        params.push(String(status))
      }
      if (priority !== undefined && priority !== null && String(priority) !== "") {
        clauses.push(`"priority" = ?`)
        params.push(String(priority))
      }
      let orderSql = "id DESC"
      if (sort === "priority") {
        clauses.push(`("priority" IS NOT NULL AND "priority" != '')`)
        orderSql = `CASE "priority" WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 9 END ASC, id DESC`
      } else if (sort === "todo") {
        clauses.push(`("priority" IS NULL OR "priority" = '')`)
      }
      const whereSql = clauses.join(" AND ")
      const safeLimit = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(500, Math.floor(Number(limit)))) : 200
      const countVal = Number(stmt(`SELECT COUNT(*) AS n FROM "assets" WHERE ${whereSql}`).get(...params)?.n ?? 0)
      const rows = stmt(
        `SELECT ${SELECT_COLUMNS_BY_TABLE.assets} FROM "assets" WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ?`,
      ).all(...params, safeLimit)
      return {
        count: countVal,
        assets: rows.map((row) => materialize(row, eng.name, "assets")),
      }
    }

    function list(
      key,
      { status = "", priority = "", search = "", excludeKind = null, engagement = "", limit = 20, offset = 0, order = "desc" } = {},
    ) {
      const spec = tableSpec(key)
      const eng = currentEngagementRow(engagement)
      if (!eng) return { engagement: engagement || DEFAULT_ENGAGEMENT, total: 0, items: [] }

      const clauses = ["engagement_id = ?"]
      const params = [Number(eng.id)]
      if (excludeKind && "kind" in spec.columns) {
        clauses.push("(kind IS NULL OR kind != ?)")
        params.push(String(excludeKind))
      }
      if (status !== "") {
        if (!("status" in spec.columns)) return { engagement: eng.name, total: 0, items: [] }
        clauses.push(`"status" = ?`)
        params.push(String(status))
      }
      if (priority !== "") {
        if (!("priority" in spec.columns)) return { engagement: eng.name, total: 0, items: [] }
        clauses.push(`"priority" = ?`)
        params.push(String(priority))
      }
      const needle = String(search ?? "").trim().toLowerCase()
      if (needle !== "") {
        clauses.push("(INSTR(LOWER(data), ?) > 0 OR INSTR(CAST(id AS TEXT), ?) > 0)")
        params.push(needle, needle)
      }

      const whereSql = clauses.join(" AND ")
      const dirSql = order === "asc" ? "ASC" : "DESC"
      const safeLimit = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(200, Math.floor(Number(limit)))) : 20
      const safeOffset = Number.isFinite(Number(offset)) ? Math.max(0, Math.floor(Number(offset))) : 0

      const total = Number(stmt(`SELECT COUNT(*) AS n FROM ${quoteIdent(key)} WHERE ${whereSql}`).get(...params)?.n ?? 0)
      const rows = stmt(
        `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE ${whereSql} ORDER BY id ${dirSql} LIMIT ? OFFSET ?`,
      ).all(...params, safeLimit, safeOffset)

      return {
        engagement: eng.name,
        total,
        items: rows.map((row) => materialize(row, eng.name, key)),
      }
    }

    function recent(key, limit = 5, { excludeKind = null } = {}) {
      const spec = tableSpec(key)
      const eng = currentEngagementRow()
      if (!eng) return []
      const max = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(200, Math.floor(Number(limit)))) : 5
      if (excludeKind && "kind" in spec.columns) {
        return stmt(
          `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE engagement_id = ? AND (kind IS NULL OR kind != ?) ORDER BY id DESC LIMIT ?`,
        )
          .all(Number(eng.id), String(excludeKind), max)
          .map((row) => materialize(row, eng.name, key))
      }
      return stmt(
        `SELECT ${SELECT_COLUMNS_BY_TABLE[key]} FROM ${quoteIdent(key)} WHERE engagement_id = ? ORDER BY id DESC LIMIT ?`,
      )
        .all(Number(eng.id), max)
        .map((row) => materialize(row, eng.name, key))
    }

    function remove(key, id) {
      tableSpec(key)
      const eng = currentEngagementRow()
      if (!eng) return 0
      const numericId = Number(id)
      if (Number.isFinite(numericId) && Number.isInteger(numericId)) {
        stmt(`DELETE FROM ${quoteIdent(key)} WHERE id = ? AND engagement_id = ?`).run(numericId, Number(eng.id))
      }
      return count(key, eng.id)
    }

    function count(key, engId, { excludeKind = null } = {}) {
      const spec = tableSpec(key)
      const id = engId ?? currentEngagementRow()?.id
      if (id === undefined || id === null) return 0
      if (excludeKind && "kind" in spec.columns) {
        return Number(
          stmt(`SELECT COUNT(*) AS n FROM ${quoteIdent(key)} WHERE engagement_id = ? AND (kind IS NULL OR kind != ?)`).get(
            Number(id),
            String(excludeKind),
          )?.n ?? 0,
        )
      }
      return Number(stmt(`SELECT COUNT(*) AS n FROM ${quoteIdent(key)} WHERE engagement_id = ?`).get(Number(id))?.n ?? 0)
    }

    function counts({ excludeAssetLinks = false, engagement = "" } = {}) {
      const eng = currentEngagementRow(engagement)
      const out = {}
      for (const key of TABLES) {
        out[key] = eng
          ? count(key, eng.id, excludeAssetLinks && key === "assets" ? { excludeKind: "link" } : undefined)
          : 0
      }
      return out
    }

    function assetStats() {
      const eng = currentEngagementRow()
      if (!eng) {
        return { total: 0, assessed: 0, web: 0, internal: 0, by_priority: { high: 0, medium: 0, low: 0 } }
      }
      const row = stmt(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN priority IS NOT NULL AND priority != '' THEN 1 ELSE 0 END) AS assessed,
          SUM(CASE WHEN url IS NOT NULL AND url != '' THEN 1 ELSE 0 END) AS web,
          SUM(CASE WHEN scope = 'internal' THEN 1 ELSE 0 END) AS internal,
          SUM(CASE WHEN priority = 'high' THEN 1 ELSE 0 END) AS p_high,
          SUM(CASE WHEN priority = 'medium' THEN 1 ELSE 0 END) AS p_medium,
          SUM(CASE WHEN priority = 'low' THEN 1 ELSE 0 END) AS p_low
        FROM "assets"
        WHERE engagement_id = ? AND (kind IS NULL OR kind != 'link')
      `).get(Number(eng.id))
      return {
        total: Number(row?.total ?? 0),
        assessed: Number(row?.assessed ?? 0),
        web: Number(row?.web ?? 0),
        internal: Number(row?.internal ?? 0),
        by_priority: {
          high: Number(row?.p_high ?? 0),
          medium: Number(row?.p_medium ?? 0),
          low: Number(row?.p_low ?? 0),
        },
      }
    }

    function addMany(key, rows) {
      tableSpec(key)
      const listRows = Array.isArray(rows) ? rows : []
      if (listRows.length === 0) return 0
      let inserted = 0
      const run = db.transaction(() => {
        for (const fields of listRows) {
          add(key, fields)
          inserted += 1
        }
      })
      run()
      return inserted
    }

    function transaction(fn) {
      if (typeof fn !== "function") throw new Error("transaction requires a function")
      return db.transaction(fn)()
    }

    function close() {
      if (closed) return
      closed = true
      statements.clear()
      try {
        db.exec("PRAGMA wal_checkpoint(PASSIVE)")
      } catch {
        // Best-effort checkpoint before close.
      }
      try {
        db.close()
      } catch {
        // ignore close failures during shutdown
      }
    }

    return {
      driver: "bun:sqlite",
      file: dbPath,
      dir,
      legacyBackup,
      currentEngagement,
      currentEngagementInfo,
      listEngagements,
      setEngagement,
      createEngagement,
      updateEngagementScope,
      deleteEngagement,
      sessionEngagement,
      bindSessionEngagement,
      get,
      add,
      addMany,
      upsertAsset,
      update,
      query,
      queryAssets,
      list,
      recent,
      remove,
      count,
      counts,
      assetStats,
      transaction,
      close,
    }
  } catch (error) {
    try {
      db.close()
    } catch {
      // ignore
    }
    throw error
  }
}

export default createStore
