// Shared model policy helpers: provider/model keys, ReDoS-safe v2 glob dialect,
// and object-shaped modelPolicy normalization.
//
// "*" matches any characters (including "/"), "?" matches exactly one character
// (including "/"), everything else is literal, anchored ^...$, case-insensitive.

const REGEX_CACHE = new Map()
const MAX_REGEX_CACHE = 512
const ESCAPE = /[.+^${}()|[\]\\]/g
const NEVER_MATCH = /(?!)/i

export const MAX_POLICY_PATTERN_LENGTH = 256
export const MAX_POLICY_PATTERNS = 64

// Pattern inspection helper (not used for matching: the regex form can still
// backtrack exponentially when a pattern contains several separated "*" runs).
export function globToRegExp(pattern) {
  const key = String(pattern ?? "")
  if (key.length > MAX_POLICY_PATTERN_LENGTH) return NEVER_MATCH
  const cached = REGEX_CACHE.get(key)
  if (cached) return cached
  // Collapse consecutive "*" runs into a single "*" to prevent catastrophic
  // regex backtracking (ReDoS) without altering matching semantics.
  const collapsed = key.replace(/\*+/g, "*")
  let out = "^"
  for (const ch of collapsed) {
    if (ch === "*") out += ".*"
    else if (ch === "?") out += "."
    else out += ch.replace(ESCAPE, "\\$&")
  }
  out += "$"
  const regex = new RegExp(out, "i")
  if (REGEX_CACHE.size >= MAX_REGEX_CACHE) {
    REGEX_CACHE.delete(REGEX_CACHE.keys().next().value)
  }
  REGEX_CACHE.set(key, regex)
  return regex
}

// A glob never matches the empty (unknown) model key.
// Linear-time two-pointer wildcard matcher: avoids the exponential backtracking
// that a regex with multiple separated "*" segments exhibits.
export function matchGlob(pattern, key) {
  const text = String(key ?? "")
  if (!text) return false
  const source = String(pattern ?? "")
  if (source === "*") return true
  if (source.length > MAX_POLICY_PATTERN_LENGTH) return false
  const p = source.toLowerCase()
  const s = text.toLowerCase()
  let pi = 0
  let si = 0
  let star = -1
  let mark = 0
  while (si < s.length) {
    if (pi < p.length && (p[pi] === "?" || p[pi] === s[si])) {
      pi += 1
      si += 1
    } else if (pi < p.length && p[pi] === "*") {
      while (pi + 1 < p.length && p[pi + 1] === "*") pi += 1
      star = pi
      mark = si
      pi += 1
    } else if (star !== -1) {
      pi = star + 1
      mark += 1
      si = mark
    } else {
      return false
    }
  }
  while (pi < p.length && p[pi] === "*") pi += 1
  return pi === p.length
}

// Canonical "provider/id" key. Accepts a string ("provider/id"), a generic
// model object ({ provider, id }) or an OpenCode-shaped object ({ providerID, modelID }).
// An empty id means "unknown model" -> "".
export function modelKey(model) {
  if (typeof model === "string") return model.trim()
  if (!model || typeof model !== "object") return ""
  const providerRaw = model.providerID ?? model.provider ?? ""
  const idRaw = model.id ?? model.modelID ?? ""
  const provider = typeof providerRaw === "string" ? providerRaw.trim() : ""
  const id = typeof idRaw === "string" ? idRaw.trim() : ""
  if (!id) return ""
  return provider ? `${provider}/${id}` : id
}

export function defaultModelPolicy() {
  return { include: ["*"], exclude: [] }
}

function cleanPatterns(value, field, warnings) {
  if (!Array.isArray(value)) {
    warnings.push(`${field}: expected an array of globs, ignored`)
    return null
  }
  const out = []
  const seen = new Set()
  let droppedInvalid = false
  let droppedLong = false
  let droppedExcess = false
  for (const item of value) {
    if (typeof item !== "string") {
      droppedInvalid = true
      continue
    }
    const pattern = item.trim()
    if (!pattern) {
      droppedInvalid = true
      continue
    }
    if (pattern.length > MAX_POLICY_PATTERN_LENGTH) {
      droppedLong = true
      continue
    }
    const lower = pattern.toLowerCase()
    if (seen.has(lower)) continue
    if (out.length >= MAX_POLICY_PATTERNS) {
      droppedExcess = true
      continue
    }
    seen.add(lower)
    out.push(pattern)
  }
  if (droppedInvalid) warnings.push(`${field}: ignored non-string or empty entries`)
  if (droppedLong) warnings.push(`${field}: ignored patterns longer than ${MAX_POLICY_PATTERN_LENGTH} characters`)
  if (droppedExcess) warnings.push(`${field}: ignored patterns beyond the ${MAX_POLICY_PATTERNS} rule limit`)
  return out
}

// Only the object form { include?: string[], exclude?: string[] } is accepted.
// Anything else warns and falls back value-level to all models.
export function normalizeModelPolicy(raw, warnings = [], field = "modelPolicy") {
  if (raw === undefined || raw === null) return defaultModelPolicy()
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push(`${field}: must be an object { include, exclude }, falling back to all models`)
    return defaultModelPolicy()
  }
  for (const key of Object.keys(raw)) {
    if (key !== "include" && key !== "exclude") {
      warnings.push(`${field}: unknown key "${key}", ignored`)
    }
  }
  let include
  if (raw.include === undefined) {
    include = ["*"]
  } else {
    const cleaned = cleanPatterns(raw.include, `${field}.include`, warnings)
    if (cleaned === null) {
      include = ["*"]
    } else if (cleaned.length === 0) {
      warnings.push(`${field}.include: at least one rule is required, falling back to ["*"]`)
      include = ["*"]
    } else {
      include = cleaned
    }
  }
  let exclude
  if (raw.exclude === undefined) {
    exclude = []
  } else {
    const cleaned = cleanPatterns(raw.exclude, `${field}.exclude`, warnings)
    exclude = cleaned === null ? [] : cleaned
  }
  return { include, exclude }
}

function patternsOf(value, fallback) {
  if (!Array.isArray(value)) return fallback
  return value.filter((item) => typeof item === "string" && item.length > 0)
}

// Include must hit at least once and exclude must not hit at all (exclude wins).
export function matchesModel(policy, model) {
  const key = modelKey(model)
  if (!key) return false
  const include = patternsOf(policy?.include, ["*"])
  const exclude = patternsOf(policy?.exclude, [])
  if (!include.some((glob) => matchGlob(glob, key))) return false
  return !exclude.some((glob) => matchGlob(glob, key))
}
