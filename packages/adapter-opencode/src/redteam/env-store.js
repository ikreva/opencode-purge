// Dedicated local storage for Red Team runtime environment overrides.
// Stored in `<dataDir>/redteam/env.json` (0600 on POSIX), isolated from `purge.jsonc`
// and project repositories. Injected dynamically into AI shell executions via
// OpenCode V2 `ctx.shell.hook("create.before")` so changes take effect immediately
// without restarting OpenCode.

import fs from "node:fs"
import path from "node:path"
import { atomicWriteText, readTextFileSafe, statFingerprint } from "../../../core/storage-fs.js"
import { REDTEAM_ENV_KEYS, REDTEAM_SECRET_ENV_KEYS, maskRedteamSecret } from "../../../core/redteam-model.js"

export { REDTEAM_ENV_KEYS }
export const SECRET_ENV_KEYS = REDTEAM_SECRET_ENV_KEYS

const KEY_SET = new Set(REDTEAM_ENV_KEYS)
const MAX_ENV_VALUE_LEN = 1024
const PEM_KEY_RE = /-----\s*BEGIN[\sA-Z]*PRIVATE KEY\s*-----/i

export const maskSecret = maskRedteamSecret

export function sanitizeEnvValue(value, key = "") {
  const raw = String(value ?? "")
  if (/[\r\n\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error("environment value must not contain newlines or control characters")
  }
  const trimmed = raw.trim()
  if (trimmed.length > MAX_ENV_VALUE_LEN) {
    throw new Error(`environment value too long (max ${MAX_ENV_VALUE_LEN} characters)`)
  }
  if (key === "REDTEAM_VPS_KEY" && PEM_KEY_RE.test(trimmed)) {
    throw new Error("REDTEAM_VPS_KEY expects a local SSH key file path, not private key contents")
  }
  return trimmed
}

function previewFor(key, value) {
  const trimmed = String(value ?? "").trim()
  if (!trimmed) return ""
  if (SECRET_ENV_KEYS.has(key)) return maskSecret(trimmed)
  return trimmed
}

function parseStoredVars(rawText) {
  try {
    const parsed = JSON.parse(rawText)
    const src = parsed && typeof parsed === "object" && parsed.vars && typeof parsed.vars === "object" ? parsed.vars : {}
    const out = {}
    for (const key of REDTEAM_ENV_KEYS) {
      if (typeof src[key] !== "string") continue
      try {
        const clean = sanitizeEnvValue(src[key], key)
        if (clean) out[key] = clean
      } catch {
        // Ignore corrupted individual entries.
      }
    }
    return out
  } catch {
    return {}
  }
}

export function createEnvStore(dataDir = null) {
  const filePath =
    typeof dataDir === "string" && dataDir.trim().length > 0
      ? path.join(dataDir, "redteam", "env.json")
      : null

  let cache = {}
  let loadedFp = ""

  function reloadIfNeeded({ strict = false } = {}) {
    if (!filePath) return true
    const fp = statFingerprint(filePath)
    if (fp === loadedFp) return true
    if (fp === "missing") {
      cache = {}
      loadedFp = fp
      return true
    }
    if (fp.startsWith("error:")) {
      if (strict) throw new Error(`cannot stat env store (${fp})`)
      return false
    }
    try {
      const text = readTextFileSafe(filePath)
      if (text === undefined) {
        cache = {}
        loadedFp = "missing"
        return true
      }
      cache = parseStoredVars(text)
      loadedFp = fp
      return true
    } catch (error) {
      // Never wipe cache or advance loadedFp on transient Windows EPERM/EBUSY
      // read errors, otherwise the next set() would erase all other saved keys.
      if (strict) throw error
      return false
    }
  }

  function persist() {
    if (!filePath) return
    const payload = `${JSON.stringify({ version: 1, vars: cache }, null, 2)}\n`
    atomicWriteText(filePath, payload, { mode: 0o600 })
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(filePath, 0o600)
      } catch {
        // Best-effort permission tightening.
      }
    }
    loadedFp = statFingerprint(filePath)
  }

  function assertKey(key) {
    const name = String(key ?? "").trim()
    if (!KEY_SET.has(name)) throw new Error(`unsupported redteam env key: ${name}`)
    return name
  }

  function overrides() {
    reloadIfNeeded()
    return { ...cache }
  }

  function set(key, value) {
    const name = assertKey(key)
    const clean = sanitizeEnvValue(value, name)
    reloadIfNeeded({ strict: true })
    if (!clean) delete cache[name]
    else cache[name] = clean
    persist()
    return { key: name, configured: Boolean(clean) }
  }

  function resolveLoaded(name, procEnv) {
    const uiVal = typeof cache[name] === "string" ? cache[name] : ""
    if (uiVal) {
      return { configured: true, source: "ui", value: uiVal, preview: previewFor(name, uiVal) }
    }
    const envVal = String(procEnv?.[name] ?? "").trim()
    if (envVal) {
      return { configured: true, source: "env", value: envVal, preview: previewFor(name, envVal) }
    }
    return { configured: false, source: "none", value: "", preview: "" }
  }

  function resolve(key, procEnv = process.env) {
    const name = assertKey(key)
    reloadIfNeeded()
    return resolveLoaded(name, procEnv)
  }

  function statusSummary(procEnv = process.env, { includeSecretPreview = true } = {}) {
    reloadIfNeeded()
    const out = {}
    for (const key of REDTEAM_ENV_KEYS) {
      const info = resolveLoaded(key, procEnv)
      out[key] = {
        configured: info.configured,
        source: info.source,
        preview: SECRET_ENV_KEYS.has(key) && !includeSecretPreview ? "" : info.preview,
      }
    }
    return out
  }

  function injectableEnv() {
    return overrides()
  }

  function toolsDir(procEnv = process.env) {
    return resolve("PURGE_TOOLS_DIR", procEnv).value
  }

  return {
    filePath,
    overrides,
    set,
    resolve,
    statusSummary,
    injectableEnv,
    toolsDir,
  }
}
