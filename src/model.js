// Model policy helpers: provider/model matching with a tiny glob dialect.
// "*" matches any characters (including "/"), "?" matches one character.
// Matching is case-insensitive.

const REGEX_CACHE = new Map()

export function globToRegExp(glob) {
  const key = String(glob)
  const cached = REGEX_CACHE.get(key)
  if (cached) return cached
  let out = "^"
  for (const ch of key) {
    if (ch === "*") out += ".*"
    else if (ch === "?") out += "."
    else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  out += "$"
  const re = new RegExp(out, "i")
  REGEX_CACHE.set(key, re)
  return re
}

export function normalizePolicy(raw, warnings = [], field = "modelPolicy") {
  if (raw === undefined || raw === null) return { include: ["*"], exclude: [] }
  if (typeof raw === "string") {
    const value = raw.trim().toLowerCase()
    if (value === "all") return { include: ["*"], exclude: [] }
    if (value === "none") return { include: [], exclude: [] }
    warnings.push(`${field}: unknown string value "${raw}", expected "all" or "none"`)
    return { include: ["*"], exclude: [] }
  }
  if (Array.isArray(raw)) {
    const include = raw.filter((item) => typeof item === "string" && item.length > 0)
    if (include.length !== raw.length) warnings.push(`${field}: ignored non-string or empty entries`)
    return { include, exclude: [] }
  }
  if (typeof raw === "object") {
    const includeRaw = raw.include === undefined ? ["*"] : raw.include
    const excludeRaw = raw.exclude === undefined ? [] : raw.exclude
    const include = Array.isArray(includeRaw) ? includeRaw.filter((item) => typeof item === "string" && item.length > 0) : ["*"]
    const exclude = Array.isArray(excludeRaw) ? excludeRaw.filter((item) => typeof item === "string" && item.length > 0) : []
    if (!Array.isArray(includeRaw)) warnings.push(`${field}.include: expected an array of globs`)
    if (!Array.isArray(excludeRaw)) warnings.push(`${field}.exclude: expected an array of globs`)
    return { include, exclude }
  }
  warnings.push(`${field}: invalid value, falling back to all models`)
  return { include: ["*"], exclude: [] }
}

export function modelKey(model) {
  if (!model || typeof model !== "object") return ""
  const provider = model.providerID ?? model.provider ?? ""
  const id = model.id ?? model.modelID ?? ""
  if (!id) return ""
  return provider ? `${provider}/${id}` : String(id)
}

export function parseModelKey(key) {
  const text = String(key ?? "")
  const index = text.indexOf("/")
  if (index <= 0) return { providerID: "", id: text }
  return { providerID: text.slice(0, index), id: text.slice(index + 1) }
}

export function matchesModel(policy, model) {
  const key = modelKey(model)
  if (!key) return false
  const include = policy?.include ?? ["*"]
  const exclude = policy?.exclude ?? []
  if (!include.some((glob) => globToRegExp(glob).test(key))) return false
  return !exclude.some((glob) => globToRegExp(glob).test(key))
}

export function describePolicy(policy) {
  const include = policy?.include ?? ["*"]
  const exclude = policy?.exclude ?? []
  if (include.length === 0) return exclude.length ? `none exclude=${exclude.join(",")}` : "none"
  const parts = []
  const isAll = include.length === 1 && include[0] === "*"
  parts.push(isAll ? "all" : `include=${include.join(",")}`)
  if (exclude.length > 0) parts.push(`exclude=${exclude.join(",")}`)
  return parts.join(" ")
}
