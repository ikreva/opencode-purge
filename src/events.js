// Semantic RPC event payloads. Clients localize their own copy from these fields;
// the server never emits finished sentences for the UI.

export function sessionShort(id) {
  if (typeof id !== "string" || id.length === 0) return ""
  return id.length > 8 ? id.slice(0, 8) : id
}

export function buildSummary(action, snap, extra = {}) {
  const bits = [action, `enabled=${snap.enabled === true}`, `source=${snap.source ?? "default"}`]
  if (snap.model) bits.push(`model=${snap.model}`, `matched=${snap.matched === true}`)
  if (snap.excluded) bits.push("excluded=true")
  if (snap.policy) bits.push(`policy=${snap.policy}`)
  if (extra.sessionID) bits.push(`session=${sessionShort(extra.sessionID)}`)
  if (extra.code && extra.code !== "OK") bits.push(`code=${extra.code}`)
  return bits.join(" ")
}

export function buildEventPayload(action, snap, extra = {}) {
  return {
    action,
    enabled: snap.enabled === true,
    scope: snap.scope ?? "project",
    source: snap.source ?? "default",
    matched: snap.matched === true,
    excluded: snap.excluded === true,
    model: snap.model ?? "",
    policy: snap.policy ?? "",
    layers: snap.layers ? { ...snap.layers } : undefined,
    pluginVersion: snap.pluginVersion ?? "",
    upstreamVersion: snap.upstreamVersion ?? "",
    summary: buildSummary(action, snap, extra),
    code: extra.code ?? "OK",
  }
}
