// Diagnostics: recent injection attempts, recent failures, and the public status
// snapshot shared by /purge status, the RPC status method and the GUI badge.

import { describePolicy, matchesModel, parseModelKey } from "./model.js"

// Detached service processes may inherit a closed stdout pipe. Logging is
// best-effort and must never abort plugin setup with an unhandled EPIPE.
let stdoutWritable = Boolean(process.stdout && !process.stdout.destroyed)
if (process.stdout && typeof process.stdout.on === "function") {
  process.stdout.on("error", () => {
    stdoutWritable = false
  })
}

export function log(action, fields = {}) {
  if (!stdoutWritable) return
  const parts = [`[opencode-purge] ${action}`]
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue
    parts.push(`${key}=${typeof value === "string" ? value : JSON.stringify(value)}`)
  }
  try {
    process.stdout.write(`${parts.join(" ")}\n`)
  } catch {
    stdoutWritable = false
  }
}

export function createDiagnostics({ pluginVersion = "0.0.0" } = {}) {
  const attempts = new Map()
  const errors = []
  const counts = Object.create(null)
  let lastAttempt = null
  let lastError = null
  let lastNative = null

  function attempt(entry) {
    const record = { at: Date.now(), ...entry }
    lastAttempt = record
    counts[record.reason] = (counts[record.reason] ?? 0) + 1
    if (record.sessionID) {
      if (attempts.size >= 64 && !attempts.has(record.sessionID)) {
        attempts.delete(attempts.keys().next().value)
      }
      attempts.set(record.sessionID, record)
    }
  }

  function failure(error, where = "unknown") {
    const record = {
      at: Date.now(),
      where,
      code: error?.code ?? "E_INTERNAL",
      message: String(error?.message ?? error).slice(0, 500),
    }
    lastError = record
    errors.push(record)
    if (errors.length > 20) errors.shift()
    log("error", record)
  }

  function recover() {
    lastError = null
  }

  function native(report) {
    lastNative = report && typeof report === "object" ? { at: Date.now(), ...report } : null
  }

  function snapshot() {
    return { lastAttempt, lastError, counts: { ...counts }, recentErrors: [...errors], native: lastNative }
  }

  return { pluginVersion, attempts, attempt, failure, recover, native, snapshot }
}

export function createStatus({ state, diagnostics, pluginVersion, hooks = {} }) {
  return function status(sessionID) {
    const snap = state.snapshot()
    const diag = diagnostics.snapshot()
    const last = (sessionID && diagnostics.attempts.get(sessionID)) || diag.lastAttempt
    const model = last?.model ?? ""
    const matched = model ? matchesModel(snap.policy, parseModelKey(model)) : false
    const excluded = sessionID ? snap.excluded.has(sessionID) : false
    return {
      pluginVersion,
      upstreamVersion: snap.prompt.upstreamVersion,
      enabled: snap.enabled,
      scope: "project",
      source: snap.source,
      layers: { ...snap.layers },
      model,
      matched,
      excluded,
      ready: snap.ready,
      policy: describePolicy(snap.policy),
      prompt: {
        chars: snap.prompt.chars,
        approxTokens: snap.prompt.approxTokens,
        sha256: snap.prompt.sha256,
        capabilityVersion: snap.prompt.capabilityVersion,
      },
      config: { valid: snap.configWarnings.length === 0, warnings: [...snap.configWarnings] },
      state: { backend: snap.backend, degraded: snap.degraded, warnings: [...snap.stateWarnings] },
      hooks: { ...hooks },
      diagnostics: { lastError: diag.lastError, lastAttempt: diag.lastAttempt, native: diag.native },
    }
  }
}
