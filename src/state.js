// Project-scoped state: explicit toggle, excluded sessions, model-policy override.
// Backend: ctx.storage when available, otherwise an atomic JSON file under the
// OpenCode state directory (never inside the project working tree).

import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { loadConfig } from "./config.js"
import { normalizePolicy } from "./model.js"

export const STATE_SCHEMA_VERSION = 1
const CONFIG_REFRESH_MS = 500

export function projectId(ctx) {
  const project = ctx?.location?.project
  const raw = project?.id || project?.canonical || ctx?.location?.directory || "default"
  return String(raw)
}

export function sanitizeKeyPart(value) {
  const text = String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64)
  return text || "default"
}

export function projectHash(ctx) {
  return crypto.createHash("sha256").update(projectId(ctx)).digest("hex").slice(0, 16)
}

export function fallbackStatePath(ctx, env = process.env) {
  const base =
    env.OPENCODE_PURGE_HOME ||
    path.join(env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "share"), "opencode", "plugins", "opencode-purge")
  return path.join(base, `${projectHash(ctx)}.json`)
}

function emptyProject() {
  return { schemaVersion: STATE_SCHEMA_VERSION, enabled: undefined, excludeSessions: [], modelPolicy: undefined, layers: undefined }
}

function normalizePrompt(prompt) {
  const sections = prompt?.sections ?? {}
  const main = typeof sections.main === "string" ? sections.main : ""
  const boost = typeof sections.boost === "string" ? sections.boost : ""
  const capability = typeof sections.capability === "string" ? sections.capability : ""
  const chars = main.length + boost.length + capability.length
  return {
    upstreamVersion: String(prompt?.upstreamVersion ?? "unbuilt"),
    capabilityVersion: String(prompt?.capabilityVersion ?? "1"),
    sha256: String(prompt?.sha256 ?? ""),
    chars,
    approxTokens: Math.ceil(chars / 3),
    sections: { main, boost, capability },
    ready: main.length > 0 || boost.length > 0,
  }
}

export async function createState(ctx, { prompt = {}, env = process.env, now = Date.now } = {}) {
  const storage = ctx?.storage && typeof ctx.storage.get === "function" ? ctx.storage : null
  const backend = storage ? "storage" : "file"
  const storageKey = `project.${sanitizeKeyPart(projectHash(ctx))}.state`
  const file = fallbackStatePath(ctx, env)

  let project = emptyProject()
  let stateWarnings = []
  let cfg = loadConfig({ options: ctx?.options, env })
  let lastConfigCheck = now()
  let degraded = false

  function normalizeProject(raw, source) {
    if (raw === undefined || raw === null) return emptyProject()
    if (typeof raw !== "object" || Array.isArray(raw)) {
      stateWarnings.push(`E_STATE_CORRUPT: ${source} is not an object, reset to defaults`)
      return emptyProject()
    }
    const next = emptyProject()
    if (typeof raw.enabled === "boolean") next.enabled = raw.enabled
    if (Array.isArray(raw.excludeSessions)) {
      next.excludeSessions = [...new Set(raw.excludeSessions.filter((item) => typeof item === "string" && item.length > 0))]
    } else if (raw.excludeSessions !== undefined) {
      stateWarnings.push("E_STATE_CORRUPT: excludeSessions is not an array, ignored")
    }
    if (raw.modelPolicy !== undefined && raw.modelPolicy !== null) {
      const warnings = []
      next.modelPolicy = normalizePolicy(raw.modelPolicy, warnings, "state.modelPolicy")
      if (warnings.length > 0) stateWarnings.push(...warnings)
    }
    if (raw.layers !== undefined && raw.layers !== null) {
      if (typeof raw.layers === "object" && !Array.isArray(raw.layers)) {
        const layers = {}
        for (const key of ["main", "boost", "capability"]) {
          if (typeof raw.layers[key] === "boolean") layers[key] = raw.layers[key]
          else if (raw.layers[key] !== undefined) {
            stateWarnings.push(`E_STATE_CORRUPT: layers.${key} is not a boolean, ignored`)
          }
        }
        if (Object.keys(layers).length > 0) next.layers = layers
      } else {
        stateWarnings.push("E_STATE_CORRUPT: layers is not an object, ignored")
      }
    }
    return next
  }

  async function readProject() {
    try {
      if (storage) return normalizeProject(await storage.get(storageKey), "storage")
      if (!fs.existsSync(file)) return emptyProject()
      return normalizeProject(JSON.parse(fs.readFileSync(file, "utf8")), file)
    } catch (error) {
      stateWarnings.push(`E_STATE_CORRUPT: ${error.message}, reset to defaults`)
      return emptyProject()
    }
  }

  async function writeProject() {
    const payload = {
      schemaVersion: STATE_SCHEMA_VERSION,
      enabled: project.enabled,
      excludeSessions: [...project.excludeSessions],
      modelPolicy: project.modelPolicy ?? undefined,
      layers: project.layers ?? undefined,
      updatedAt: now(),
    }
    let tmp = null
    try {
      if (storage) {
        await storage.set(storageKey, payload)
        return true
      }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8")
      fs.renameSync(tmp, file)
      tmp = null
      return true
    } catch (error) {
      if (tmp) {
        try {
          fs.unlinkSync(tmp)
        } catch {
          // best-effort temp cleanup
        }
      }
      degraded = true
      stateWarnings.push(`E_STATE_UNWRITABLE: ${error.message}`)
      return false
    }
  }

  function effective() {
    if (typeof project.enabled === "boolean") return { enabled: project.enabled, source: "project" }
    return {
      enabled: cfg.config.defaultEnabled === true,
      source: cfg.config.defaultEnabledSet ? "global-default" : "default",
    }
  }

  function snapshot() {
    const eff = effective()
    const info = normalizePrompt(prompt)
    const policy = project.modelPolicy ?? cfg.config.modelPolicy
    const layers = { ...cfg.config.layers, ...(project.layers ?? {}) }
    return {
      enabled: eff.enabled,
      source: eff.source,
      scope: "project",
      excluded: new Set(project.excludeSessions),
      policy,
      layers,
      config: cfg.config,
      configWarnings: [...cfg.warnings],
      stateWarnings: [...stateWarnings],
      warnings: [...cfg.warnings, ...stateWarnings],
      prompt: info,
      ready: info.ready,
      backend,
      degraded,
      project: {
        enabled: project.enabled,
        excludeSessions: [...project.excludeSessions],
        modelPolicy: project.modelPolicy,
        layers: project.layers,
      },
    }
  }

  async function ensureFresh() {
    if (now() - lastConfigCheck < CONFIG_REFRESH_MS) return
    lastConfigCheck = now()
    cfg = loadConfig({ options: ctx?.options, env })
  }

  async function reload() {
    project = await readProject()
    cfg = loadConfig({ options: ctx?.options, env })
    lastConfigCheck = now()
    return snapshot()
  }

  async function setEnabled(value) {
    project.enabled = value === true
    await writeProject()
    return snapshot()
  }

  async function toggle() {
    return setEnabled(!effective().enabled)
  }

  async function exclude(sessionID) {
    if (typeof sessionID !== "string" || sessionID.length === 0) return snapshot()
    if (!project.excludeSessions.includes(sessionID)) project.excludeSessions.push(sessionID)
    await writeProject()
    return snapshot()
  }

  async function include(sessionID) {
    project.excludeSessions = project.excludeSessions.filter((item) => item !== sessionID)
    await writeProject()
    return snapshot()
  }

  async function setModelPolicy(raw) {
    const warnings = []
    project.modelPolicy = normalizePolicy(raw, warnings, "models")
    if (warnings.length > 0) stateWarnings.push(...warnings)
    await writeProject()
    return snapshot()
  }

  async function resetModelPolicy() {
    project.modelPolicy = undefined
    await writeProject()
    return snapshot()
  }

  async function setLayers(patch) {
    const next = { ...(project.layers ?? {}) }
    if (patch && typeof patch === "object") {
      for (const key of ["main", "boost", "capability"]) {
        if (typeof patch[key] === "boolean") next[key] = patch[key]
      }
    }
    project.layers = Object.keys(next).length > 0 ? next : undefined
    await writeProject()
    return snapshot()
  }

  async function resetLayers() {
    project.layers = undefined
    await writeProject()
    return snapshot()
  }

  project = await readProject()

  return {
    backend,
    storageKey,
    file,
    snapshot,
    ensureFresh,
    reload,
    setEnabled,
    toggle,
    exclude,
    include,
    setModelPolicy,
    resetModelPolicy,
    setLayers,
    resetLayers,
    effective,
  }
}
