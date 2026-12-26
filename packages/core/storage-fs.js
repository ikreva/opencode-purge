// Shared Node filesystem helpers: Windows-safe atomic JSON/text writes and reads
// with EPERM/EACCES/EBUSY retries, stat fingerprints, path normalization, and hashing.

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"])
const SLEEP_BUF = typeof SharedArrayBuffer === "function" ? new Int32Array(new SharedArrayBuffer(4)) : null

function defaultSleep(ms) {
  if (!SLEEP_BUF) return
  try {
    Atomics.wait(SLEEP_BUF, 0, 0, ms)
  } catch {
    // best-effort backoff only
  }
}

export function normalizeDirectoryPath(value) {
  const raw = String(value ?? "").trim()
  if (!raw) return ""
  let norm = raw.replace(/\\/g, "/")
  if (norm.startsWith("//?/")) norm = norm.slice(4)
  if (!/^[A-Za-z]:\/?$/.test(norm) && norm !== "/") {
    norm = norm.replace(/\/+$/, "")
  }
  if (/^[A-Za-z]:$/.test(norm)) norm += "/"
  if (/^[A-Za-z]:\//.test(norm) || norm.startsWith("//") || process.platform === "darwin") {
    norm = norm.toLowerCase()
  }
  return norm
}

export function statFingerprint(file) {
  try {
    const st = fs.statSync(file, { bigint: true })
    return `f:${st.mtimeNs}:${st.size}:${st.ino}`
  } catch (error) {
    if (error?.code === "ENOENT") return "missing"
    return `error:${error?.code ?? "unknown"}`
  }
}

export function readTextFileSafe(file, { readFileSync = fs.readFileSync, sleep = defaultSleep, maxRetries = 6 } = {}) {
  let retries = 0
  for (;;) {
    try {
      return readFileSync(file, "utf8")
    } catch (error) {
      if (error?.code === "ENOENT") return undefined
      if (!RETRY_CODES.has(error?.code) || retries >= maxRetries) throw error
      retries += 1
      sleep(10 + retries * 15)
    }
  }
}

export function readJsonFile(file, opts = {}) {
  const text = readTextFileSafe(file, opts)
  if (text === undefined) return undefined
  return JSON.parse(text)
}

export function renameFileSafe(from, to, { renameSync = fs.renameSync, sleep = defaultSleep, maxRetries = 6 } = {}) {
  let retries = 0
  for (;;) {
    try {
      renameSync(from, to)
      return true
    } catch (error) {
      if (!RETRY_CODES.has(error?.code) || retries >= maxRetries) throw error
      retries += 1
      sleep(10 + retries * 15)
    }
  }
}

export function atomicWriteText(
  file,
  text,
  {
    renameSync = fs.renameSync,
    unlinkSync = fs.unlinkSync,
    sleep = defaultSleep,
    maxRetries = 6,
    mode = 0o600,
  } = {},
) {
  let tmp = null
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
    fs.writeFileSync(tmp, text, { encoding: "utf8", flag: "wx", mode })
    renameFileSafe(tmp, file, { renameSync, sleep, maxRetries })
    tmp = null
  } catch (error) {
    if (tmp) {
      try {
        unlinkSync(tmp)
      } catch {
        // best-effort temp cleanup
      }
    }
    throw error
  }
}

export function atomicWriteJson(file, payload, opts = {}) {
  atomicWriteText(file, `${JSON.stringify(payload, null, 2)}\n`, opts)
}

export function removeFileSafe(file, { unlinkSync = fs.unlinkSync, sleep = defaultSleep, maxRetries = 6 } = {}) {
  let retries = 0
  for (;;) {
    try {
      unlinkSync(file)
      return true
    } catch (error) {
      if (error?.code === "ENOENT") return true
      if (!RETRY_CODES.has(error?.code) || retries >= maxRetries) throw error
      retries += 1
      sleep(10 + retries * 15)
    }
  }
}

export function sha256Prefix(input, length = 16) {
  return crypto.createHash("sha256").update(String(input ?? ""), "utf8").digest("hex").slice(0, length)
}
