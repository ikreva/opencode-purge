// Configuration loading: defaults <- purge.jsonc <- ctx.options (opencode.jsonc object form).
// JSONC parsing is implemented locally so the runtime stays dependency-free.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { normalizePolicy } from "./model.js"

export const CONFIG_SCHEMA_VERSION = 1

const KNOWN_KEYS = new Set([
  "$schema",
  "schemaVersion",
  "defaultEnabled",
  "layers",
  "modelPolicy",
  "excludeSessions",
  "agents",
  "debug",
  "experimental",
  "home",
])

export function defaultConfig() {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    defaultEnabled: false,
    defaultEnabledSet: false,
    layers: { main: true, boost: true, capability: true },
    modelPolicy: { include: ["*"], exclude: [] },
    excludeSessions: [],
    agents: [],
    debug: false,
    experimental: { lateGuard: false },
    home: undefined,
  }
}

export function configDir(env = process.env) {
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(base, "opencode")
}

export function configPath(env = process.env) {
  if (env.OPENCODE_PURGE_CONFIG) return env.OPENCODE_PURGE_CONFIG
  return path.join(configDir(env), "purge.jsonc")
}

export function stripJsonc(input) {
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
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++
      i++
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

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function readConfigFile(filePath, warnings) {
  if (!filePath) return { found: false, value: undefined }
  try {
    if (!fs.existsSync(filePath)) return { found: false, value: undefined }
    const text = fs.readFileSync(filePath, "utf8")
    return { found: true, value: parseJsonc(text) }
  } catch (error) {
    warnings.push(`E_CONFIG_INVALID: cannot parse ${filePath}: ${error.message}`)
    return { found: true, value: undefined }
  }
}

function applyLayer(config, raw, source, warnings) {
  if (!isPlainObject(raw)) {
    warnings.push(`E_CONFIG_INVALID: ${source} is not an object, ignored`)
    return
  }
  for (const key of Object.keys(raw)) {
    if (!KNOWN_KEYS.has(key)) warnings.push(`E_CONFIG_INVALID: unknown key "${key}" in ${source}`)
  }
  if (raw.$schema !== undefined && typeof raw.$schema !== "string") {
    warnings.push(`E_CONFIG_INVALID: $schema must be a string in ${source}`)
  }
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== CONFIG_SCHEMA_VERSION) {
    warnings.push(`E_CONFIG_INVALID: unsupported schemaVersion ${JSON.stringify(raw.schemaVersion)} in ${source}`)
  }
  if (raw.defaultEnabled !== undefined) {
    if (typeof raw.defaultEnabled === "boolean") {
      config.defaultEnabled = raw.defaultEnabled
      config.defaultEnabledSet = true
    } else {
      warnings.push(`E_CONFIG_INVALID: defaultEnabled must be a boolean in ${source}`)
    }
  }
  if (raw.layers !== undefined) {
    if (!isPlainObject(raw.layers)) {
      warnings.push(`E_CONFIG_INVALID: layers must be an object in ${source}`)
    } else {
      for (const key of Object.keys(raw.layers)) {
        if (!["main", "boost", "capability"].includes(key)) {
          warnings.push(`E_CONFIG_INVALID: unknown layer "${key}" in ${source}`)
          continue
        }
        if (typeof raw.layers[key] === "boolean") config.layers[key] = raw.layers[key]
        else warnings.push(`E_CONFIG_INVALID: layers.${key} must be a boolean in ${source}`)
      }
    }
  }
  if (raw.modelPolicy !== undefined) {
    config.modelPolicy = normalizePolicy(raw.modelPolicy, warnings, `modelPolicy (${source})`)
  }
  if (raw.excludeSessions !== undefined) {
    if (Array.isArray(raw.excludeSessions)) {
      config.excludeSessions = raw.excludeSessions.filter((item) => typeof item === "string" && item.length > 0)
    } else {
      warnings.push(`E_CONFIG_INVALID: excludeSessions must be an array of strings in ${source}`)
    }
  }
  if (raw.agents !== undefined) {
    if (Array.isArray(raw.agents)) {
      config.agents = raw.agents.filter((item) => typeof item === "string" && item.length > 0)
    } else {
      warnings.push(`E_CONFIG_INVALID: agents must be an array of strings in ${source}`)
    }
  }
  if (raw.debug !== undefined) {
    if (typeof raw.debug === "boolean") config.debug = raw.debug
    else warnings.push(`E_CONFIG_INVALID: debug must be a boolean in ${source}`)
  }
  if (raw.experimental !== undefined) {
    if (!isPlainObject(raw.experimental)) {
      warnings.push(`E_CONFIG_INVALID: experimental must be an object in ${source}`)
    } else if (raw.experimental.lateGuard !== undefined) {
      if (typeof raw.experimental.lateGuard === "boolean") config.experimental.lateGuard = raw.experimental.lateGuard
      else warnings.push(`E_CONFIG_INVALID: experimental.lateGuard must be a boolean in ${source}`)
    }
  }
  if (raw.home !== undefined) {
    if (typeof raw.home === "string" && raw.home.length > 0) config.home = raw.home
    else warnings.push(`E_CONFIG_INVALID: home must be a non-empty string in ${source}`)
  }
}

export function loadConfig({ options, env = process.env, filePath } = {}) {
  const warnings = []
  const config = defaultConfig()
  const file = filePath ?? configPath(env)
  const sources = []

  const fileResult = readConfigFile(file, warnings)
  if (fileResult.found && fileResult.value !== undefined) {
    applyLayer(config, fileResult.value, `file:${file}`, warnings)
    sources.push(file)
  }

  if (options !== undefined && options !== null) {
    if (isPlainObject(options)) {
      applyLayer(config, options, "opencode.jsonc options", warnings)
      sources.push("options")
    } else {
      warnings.push("E_CONFIG_INVALID: plugin options must be an object, ignored")
    }
  }

  return { config, warnings, sources, filePath: file }
}
