// Metadata-only diagnostics and logging (privacy redline: prompt bodies never
// enter logs, warnings, errors, or lastAttempt records).

let stdoutWritable = Boolean(process.stdout && !process.stdout.destroyed)
if (process.stdout && typeof process.stdout.on === "function") {
  process.stdout.on("error", () => {
    stdoutWritable = false
  })
}

export function createLogger(tag) {
  const prefix = `[${tag}]`
  return function log(action, fields = {}) {
    if (!stdoutWritable) return
    const parts = [`${prefix} ${action}`]
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null || value === "") continue
      let rendered
      if (typeof value === "string") rendered = value
      else {
        try {
          rendered = JSON.stringify(value)
        } catch {
          rendered = String(value)
        }
      }
      parts.push(`${key}=${rendered}`)
    }
    try {
      process.stdout.write(`${parts.join(" ")}\n`)
    } catch {
      stdoutWritable = false
    }
  }
}

export function buildLastAttempt({ reason = "disabled", model = "", layers = 0, chars = 0, at = Date.now() } = {}) {
  const stamp =
    typeof at === "string"
      ? at
      : new Date(Number.isFinite(Number(at)) ? Number(at) : Date.now()).toISOString()
  const count = Array.isArray(layers) ? layers.length : Number.isFinite(Number(layers)) ? Number(layers) : 0
  return {
    reason: String(reason ?? "disabled"),
    model: String(model ?? ""),
    layers: count,
    chars: Number.isFinite(Number(chars)) ? Number(chars) : 0,
    at: stamp,
  }
}

const MAX_SESSION_ATTEMPTS = 64

export function createDiagnostics({ log = () => {} } = {}) {
  let latestAttempt = null
  const bySession = new Map()
  const warnings = []
  const seen = new Set()

  function warn(message) {
    const text = String(message ?? "")
    if (!text || seen.has(text)) return
    if (seen.size >= 100) {
      const oldest = seen.values().next().value
      seen.delete(oldest)
      const index = warnings.indexOf(oldest)
      if (index >= 0) warnings.splice(index, 1)
    }
    seen.add(text)
    warnings.push(text)
    log("warn", { message: text })
  }

  function attempt(record) {
    const built = buildLastAttempt(record)
    latestAttempt = built
    const sid = typeof record?.sessionID === "string" ? record.sessionID.trim() : ""
    if (sid) {
      if (bySession.has(sid)) bySession.delete(sid)
      else if (bySession.size >= MAX_SESSION_ATTEMPTS) {
        bySession.delete(bySession.keys().next().value)
      }
      bySession.set(sid, built)
    }
  }

  function failure(error, where = "unknown") {
    warn(`${where}: ${String(error?.message ?? error).slice(0, 300)}`)
  }

  function lastAttempt(sessionID = "") {
    const sid = typeof sessionID === "string" ? sessionID.trim() : ""
    if (sid && bySession.has(sid)) return { ...bySession.get(sid) }
    return latestAttempt ? { ...latestAttempt } : null
  }

  return {
    warn,
    attempt,
    failure,
    lastAttempt,
    warnings: () => [...warnings],
  }
}
