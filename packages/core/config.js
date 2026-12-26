// Shared JSONC parser and 4-field configuration validator.
// Pure ESM, zero runtime/node dependencies so every host and UI shares one
// exact validation behavior for purge.jsonc and settings overrides.

import { defaultModelPolicy, normalizeModelPolicy } from "./model.js"
import { REDTEAM_ROLE_IDS, REDTEAM_ROLE_TITLES } from "./redteam-model.js"

export const LAYER_IDS = Object.freeze(["main", "highRisk", "boost", "capability"])
export const DEFAULT_LAYERS = Object.freeze({
  main: true,
  highRisk: false,
  boost: true,
  capability: true,
})
export const REDTEAM_ROLES = REDTEAM_ROLE_IDS
export { REDTEAM_ROLE_TITLES }
export function defaultRedteamRoles() {
  const roles = {}
  for (const id of REDTEAM_ROLES) roles[id] = true
  return roles
}
export const DEFAULT_REDTEAM = Object.freeze({
  enabled: false,
  roles: Object.freeze(defaultRedteamRoles()),
  skills: Object.freeze({}),
})
export const DEFAULT_MODEL_POLICY = Object.freeze({
  include: Object.freeze(["*"]),
  exclude: Object.freeze([]),
})
export const CONFIG_FIELDS = Object.freeze(["$schema", "defaultEnabled", "layers", "modelPolicy", "redteam"])
export const SETTINGS_FIELDS = Object.freeze(["defaultEnabled", "layers", "modelPolicy", "redteam"])

const KNOWN_FIELD_SET = new Set(CONFIG_FIELDS)
const SETTINGS_FIELD_SET = new Set(SETTINGS_FIELDS)

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function defaultLayers() {
  return { ...DEFAULT_LAYERS }
}

export function defaultRedteam() {
  return { enabled: false, roles: defaultRedteamRoles(), skills: {} }
}

export function defaultConfig() {
  return {
    defaultEnabled: true,
    layers: defaultLayers(),
    modelPolicy: defaultModelPolicy(),
    redteam: defaultRedteam(),
  }
}

export function cloneConfig(cfg) {
  if (!isPlainObject(cfg)) return defaultConfig()
  const redteam = cfg.redteam && typeof cfg.redteam === "object" ? cfg.redteam : {}
  const roles = {}
  for (const id of REDTEAM_ROLES) roles[id] = redteam.roles?.[id] !== false
  const skills = {}
  if (redteam.skills && typeof redteam.skills === "object" && !Array.isArray(redteam.skills)) {
    for (const [id, on] of Object.entries(redteam.skills)) if (on === true) skills[id] = true
  }
  return {
    defaultEnabled: cfg.defaultEnabled === true,
    layers: {
      main: cfg.layers?.main === true,
      highRisk: cfg.layers?.highRisk === true,
      boost: cfg.layers?.boost === true,
      capability: cfg.layers?.capability === true,
    },
    modelPolicy: {
      include: Array.isArray(cfg.modelPolicy?.include) ? [...cfg.modelPolicy.include] : ["*"],
      exclude: Array.isArray(cfg.modelPolicy?.exclude) ? [...cfg.modelPolicy.exclude] : [],
    },
    redteam: { enabled: redteam.enabled === true, roles, skills },
  }
}

function stripJsonc(input) {
  const text = String(input ?? "").replace(/^\uFEFF/, "")
  let out = ""
  let inString = false
  let escape = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inString) {
      out += ch
      if (escape) escape = false
      else if (ch === "\\") escape = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++
      out += "\n"
      continue
    }
    if (ch === "/" && next === "*") {
      i += 2
      let closed = false
      while (i < text.length) {
        if (text[i] === "*" && text[i + 1] === "/") {
          closed = true
          i += 1
          break
        }
        i++
      }
      if (!closed) throw new SyntaxError("Unterminated block comment in JSONC")
      // Preserve token boundaries so `tr/*c*/ue` stays invalid JSON.
      out += " "
      continue
    }
    out += ch
  }
  return removeTrailingCommas(out)
}

function removeTrailingCommas(text) {
  let out = ""
  let inString = false
  let escape = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      out += ch
      if (escape) escape = false
      else if (ch === "\\") escape = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === ",") {
      let j = i + 1
      while (j < text.length && /\s/.test(text[j])) j++
      if (text[j] === "}" || text[j] === "]") continue
    }
    out += ch
  }
  return out
}

export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text))
}

function normalizeLayers(raw, warnings) {
  if (raw === undefined) return defaultLayers()
  if (!isPlainObject(raw)) {
    warnings.push("layers: must be an object, falling back to the default layers")
    return defaultLayers()
  }
  const layers = defaultLayers()
  for (const key of Object.keys(raw)) {
    if (!LAYER_IDS.includes(key)) {
      warnings.push(`layers: unknown layer "${key}", ignored`)
      continue
    }
    if (typeof raw[key] === "boolean") layers[key] = raw[key]
    else warnings.push(`layers.${key}: must be a boolean, falling back to ${DEFAULT_LAYERS[key]}`)
  }
  if (!LAYER_IDS.some((id) => layers[id] === true)) {
    warnings.push("layers: at least one layer must be enabled, falling back to the default layers")
    return defaultLayers()
  }
  return layers
}

function normalizeRedteam(raw, warnings) {
  if (raw === undefined) return defaultRedteam()
  if (!isPlainObject(raw)) {
    warnings.push("redteam: must be an object, falling back to disabled")
    return defaultRedteam()
  }
  const redteam = defaultRedteam()
  if (typeof raw.enabled === "boolean") redteam.enabled = raw.enabled
  else if (raw.enabled !== undefined) warnings.push("redteam.enabled: must be a boolean")
  if (raw.roles !== undefined) {
    if (!isPlainObject(raw.roles)) {
      warnings.push("redteam.roles: must be an object")
    } else {
      for (const [id, on] of Object.entries(raw.roles)) {
        if (!REDTEAM_ROLES.includes(id)) {
          warnings.push(`redteam.roles: unknown role "${id}", ignored`)
          continue
        }
        if (typeof on === "boolean") redteam.roles[id] = on
        else warnings.push(`redteam.roles.${id}: must be a boolean`)
      }
    }
  }
  if (raw.skills !== undefined) {
    if (!isPlainObject(raw.skills)) {
      warnings.push("redteam.skills: must be an object")
    } else {
      for (const [id, on] of Object.entries(raw.skills)) {
        if (typeof id !== "string" || !id) continue
        if (typeof on !== "boolean") {
          warnings.push(`redteam.skills.${id}: must be a boolean`)
          continue
        }
        if (on) redteam.skills[id] = true
      }
    }
  }
  return redteam
}

// Validate one raw config object into { config, ok }.
// Warnings carry only field names and reasons, never prompt bodies.
export function validateConfig(raw, warnings = [], source = "config") {
  if (!isPlainObject(raw)) {
    warnings.push(`${source}: expected an object, falling back to defaults`)
    return { config: defaultConfig(), ok: false }
  }
  const config = defaultConfig()
  for (const key of Object.keys(raw)) {
    if (!KNOWN_FIELD_SET.has(key)) warnings.push(`unknown field "${key}", ignored`)
  }
  if (raw.defaultEnabled !== undefined) {
    if (typeof raw.defaultEnabled === "boolean") config.defaultEnabled = raw.defaultEnabled
    else warnings.push("defaultEnabled: must be a boolean, falling back to true")
  }
  config.layers = normalizeLayers(raw.layers, warnings)
  config.modelPolicy = normalizeModelPolicy(raw.modelPolicy, warnings, "modelPolicy")
  config.redteam = normalizeRedteam(raw.redteam, warnings)
  return { config, ok: true }
}

export function normalizeConfig(raw, warnings = []) {
  return validateConfig(raw, warnings, "config").config
}

// Parse JSONC text. Throws on syntax errors so callers retain their previous
// valid snapshot instead of silently resetting.
export function parseConfigText(text, source = "purge.jsonc", warnings = []) {
  const raw = parseJsonc(text)
  const { config, ok } = validateConfig(raw, warnings, `file:${source}`)
  return { config, warnings, ok }
}

// Validate an incoming UI settings patch: { defaultEnabled?, layers?, modelPolicy? }.
// Top-level structural type errors are rejected before touching disk; value
// normalization delegates to validateConfig.
export function validateSettingsPatch(raw) {
  const warnings = []
  if (!isPlainObject(raw)) return { ok: false, error: "payload must be an object", patch: null, warnings }
  for (const key of Object.keys(raw)) {
    if (!SETTINGS_FIELD_SET.has(key)) {
      return { ok: false, error: `unknown field "${key}"`, patch: null, warnings }
    }
  }
  if (raw.defaultEnabled !== undefined && typeof raw.defaultEnabled !== "boolean") {
    return { ok: false, error: "defaultEnabled must be a boolean", patch: null, warnings }
  }
  if (raw.layers !== undefined && !isPlainObject(raw.layers)) {
    return { ok: false, error: "layers must be an object", patch: null, warnings }
  }
  if (raw.modelPolicy !== undefined && !isPlainObject(raw.modelPolicy)) {
    return { ok: false, error: "modelPolicy must be an object { include, exclude }", patch: null, warnings }
  }
  if (raw.redteam !== undefined && !isPlainObject(raw.redteam)) {
    return { ok: false, error: "redteam must be an object", patch: null, warnings }
  }
  const { config } = validateConfig(raw, warnings, "settings")
  const patch = {}
  if (raw.defaultEnabled !== undefined) patch.defaultEnabled = config.defaultEnabled
  if (raw.layers !== undefined) patch.layers = config.layers
  if (raw.modelPolicy !== undefined) patch.modelPolicy = config.modelPolicy
  if (raw.redteam !== undefined) patch.redteam = config.redteam
  return { ok: true, error: "", patch, warnings }
}
