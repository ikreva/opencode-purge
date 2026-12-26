// Single decision function `resolve`, cached layer joining, and read-only
// preview probe builder shared across all Purge adapters.

import { LAYER_IDS } from "./config.js"
import { matchesModel, modelKey } from "./model.js"
import { approxTokens, estimateTokens } from "./tokens.js"

export { LAYER_IDS, approxTokens, estimateTokens }
export const REASONS = Object.freeze(["prompt_unbuilt", "disabled", "not_selected", "injected"])

const SECTION_TOKEN_CACHE = new WeakMap()

function cachedSectionTokens(sections, id) {
  const text = sections?.[id]
  if (typeof text !== "string" || text.length === 0) return 0
  if (!sections || typeof sections !== "object") return estimateTokens(text)
  let byId = SECTION_TOKEN_CACHE.get(sections)
  if (!byId) {
    byId = new Map()
    SECTION_TOKEN_CACHE.set(sections, byId)
  }
  const hit = byId.get(id)
  if (hit && hit.text === text) return hit.tokens
  const tokens = estimateTokens(text)
  byId.set(id, { text, tokens })
  return tokens
}

export function sectionsOf(snapshot) {
  const raw = snapshot?.sections && typeof snapshot.sections === "object" ? snapshot.sections : {}
  const out = {}
  for (const id of LAYER_IDS) out[id] = typeof raw[id] === "string" ? raw[id] : ""
  return out
}

export function selectLayers(snapshot) {
  const sections = snapshot?.sections && typeof snapshot.sections === "object" ? snapshot.sections : {}
  return LAYER_IDS.filter(
    (id) => snapshot?.layers?.[id] === true && typeof sections[id] === "string" && sections[id].length > 0,
  )
}

// Pure: no disk, no state, never throws. Returns exactly six fields.
export function resolve(snapshot, model) {
  const snap = snapshot && typeof snapshot === "object" ? snapshot : {}
  const scope = snap.scope === "project" ? "project" : "default"
  const sections = snap.sections && typeof snap.sections === "object" ? snap.sections : {}
  const stop = (reason) => ({ injected: false, reason, scope, layers: [], chars: 0, approxTokens: 0 })

  // 1. No injectable layer at all.
  const candidate = selectLayers(snap)
  if (candidate.length === 0) return stop("prompt_unbuilt")
  // 2. Switch is off.
  if (snap.enabled !== true) return stop("disabled")
  // 3./4. Unknown model or policy miss both land on not_selected.
  const key = modelKey(model)
  if (key === "" || !matchesModel(snap.modelPolicy, model)) return stop("not_selected")
  // 5. Injected.
  let chars = 0
  let totalTokens = 0
  for (const id of candidate) {
    chars += sections[id].length
    totalTokens += cachedSectionTokens(sections, id)
  }
  // When multiple tiny ASCII layers are joined, keep totals strictly aligned with the joined text.
  const approx = candidate.length <= 1 ? totalTokens : chars < 64 ? estimateTokens(candidate.map((id) => sections[id]).join("")) : totalTokens
  return {
    injected: true,
    reason: "injected",
    scope,
    layers: candidate,
    chars,
    approxTokens: approx,
  }
}

// Cache joined layer text by sections object identity + 4-bit layer mask so
// repeated per-turn injections avoid reallocating ~40 KB strings.
const JOIN_CACHE = new WeakMap()

function layerMask(ids) {
  let mask = 0
  if (!Array.isArray(ids)) return 0
  for (const id of ids) {
    const idx = LAYER_IDS.indexOf(id)
    if (idx >= 0) mask |= 1 << idx
  }
  return mask
}

export function joinLayers(sections, ids) {
  if (!sections || typeof sections !== "object") return ""
  const mask = layerMask(ids)
  if (mask === 0) return ""
  let byMask = JOIN_CACHE.get(sections)
  if (!byMask) {
    byMask = new Map()
    JOIN_CACHE.set(sections, byMask)
  }
  if (byMask.has(mask)) return byMask.get(mask)
  const chunks = []
  for (let i = 0; i < LAYER_IDS.length; i++) {
    if ((mask & (1 << i)) === 0) continue
    const text = sections[LAYER_IDS[i]]
    if (typeof text === "string" && text.length > 0) chunks.push(text)
  }
  const joined = chunks.join("\n\n")
  byMask.set(mask, joined)
  return joined
}

export function injectedText(snapshot, layers) {
  return joinLayers(snapshot?.sections, layers)
}

// Read-only preview payload for OpenCode `probe`.
// Layer bodies stay in memory/RPC only and never hit disk or logs.
export function buildProbe(snapshot, model, { lastAttempt = null } = {}) {
  const snap = snapshot && typeof snapshot === "object" ? snapshot : {}
  const rawSections = snap.sections && typeof snap.sections === "object" ? snap.sections : null
  const sections = sectionsOf(snap)
  const result = resolve(snap, model)
  const key = modelKey(model)
  const applied = new Set(result.layers)
  const layers = LAYER_IDS.map((id) => {
    const text = sections[id]
    const chars = text.length
    return {
      id,
      enabled: snap.layers?.[id] === true,
      applied: applied.has(id),
      chars,
      approxTokens: cachedSectionTokens(rawSections ?? sections, id),
      text,
    }
  })
  const probe = {
    reason: result.reason,
    injected: result.injected === true,
    model: key,
    modelKnown: key !== "",
    layers,
    totals: { chars: result.chars, approxTokens: result.approxTokens },
  }
  if (lastAttempt && typeof lastAttempt === "object") probe.lastAttempt = { ...lastAttempt }
  return probe
}
