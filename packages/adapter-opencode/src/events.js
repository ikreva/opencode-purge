// RPC `status` event payloads. Tags command events with sessionID, directory,
// and topics so concurrent Desktop GUI and CLI/TUI clients only react to
// relevant changes without cross-project leaks or redundant reloads.

export function buildEventPayload(action, extra = {}) {
  const payload = { action: action === "open-settings" ? "open-settings" : "status" }
  const sessionID = typeof extra?.sessionID === "string" ? extra.sessionID.trim() : ""
  if (sessionID) payload.sessionID = sessionID
  const directory = typeof extra?.directory === "string" ? extra.directory.trim() : ""
  if (directory) payload.directory = directory
  if (Array.isArray(extra?.topics)) {
    const topics = extra.topics.filter((t) => typeof t === "string" && t.length > 0)
    if (topics.length > 0) payload.topics = topics
  }
  const toast = extra?.toast
  if (toast && typeof toast === "object" && typeof toast.key === "string" && toast.key.length > 0) {
    const variant = toast.variant === "error" ? "error" : toast.variant === "success" ? "success" : "info"
    payload.toast = { key: toast.key, vars: { ...(toast.vars ?? {}) }, variant }
  }
  return payload
}
