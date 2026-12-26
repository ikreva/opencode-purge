// OpenCode V2 state adapter: two-layer scope (global.settings + project.<hash>)
// backed by ctx.storage with a Windows-safe atomic JSON file fallback.
// Config parsing/validation and filesystem atomicity come from packages/core.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  LAYER_IDS,
  cloneConfig,
  defaultConfig,
  isPlainObject,
  normalizeConfig,
  parseConfigText,
} from "../../core/config.js"
import { estimateTokens, sectionsOf } from "../../core/resolve.js"
import {
  atomicWriteJson,
  normalizeDirectoryPath,
  readJsonFile,
  removeFileSafe,
  sha256Prefix,
  statFingerprint,
} from "../../core/storage-fs.js"
import { alertKey } from "../../core/viewmodel.js"

const REFRESH_MS = 500
const SETTINGS_KEY = "global.settings"

export function dataDir(env = process.env) {
  const custom = typeof env.OPENCODE_PURGE_HOME === "string" ? env.OPENCODE_PURGE_HOME.trim() : ""
  if (custom) return custom
  const stateHome = typeof env.XDG_STATE_HOME === "string" ? env.XDG_STATE_HOME.trim() : ""
  const dataHome = typeof env.XDG_DATA_HOME === "string" ? env.XDG_DATA_HOME.trim() : ""
  const base = stateHome || dataHome || path.join(os.homedir(), ".local", "share")
  return path.join(base, "opencode", "plugins", "opencode-purge")
}

function projectId(ctx) {
  const project = ctx?.location?.project
  if (project?.id) return String(project.id).trim()
  const dir = project?.canonical || ctx?.location?.directory || ""
  const norm = normalizeDirectoryPath(dir)
  return norm || "default"
}

export function projectHash(ctx) {
  return sha256Prefix(projectId(ctx), 16)
}

export async function createState(ctx, { prompt = {}, env = process.env, now = Date.now, filePath, logger = null } = {}) {
  const storage =
    ctx?.storage && typeof ctx.storage.get === "function" && typeof ctx.storage.set === "function"
      ? ctx.storage
      : null
  const backend = storage ? "storage" : "file"
  const directory = dataDir(env)
  const configFile = filePath ?? path.join(directory, "purge.jsonc")
  const settingsFile = path.join(directory, "settings.json")
  const hash = projectHash(ctx)
  const projectKey = `project.${hash}`
  const projectFile = path.join(directory, `${hash}.json`)
  const projectDirectory = typeof ctx?.location?.directory === "string" ? ctx.location.directory : ""

  const sections = sectionsOf({ sections: prompt?.sections })
  const upstreamVersion = String(prompt?.upstreamVersion ?? "unbuilt")
  const promptChars = LAYER_IDS.reduce((total, id) => total + sections[id].length, 0)
  const promptTokens = LAYER_IDS.reduce((total, id) => total + estimateTokens(sections[id]), 0)

  const warned = new Set()
  const warnings = []
  function warn(message) {
    if (!message || warned.has(message)) return
    warned.add(message)
    warnings.push(message)
    if (typeof logger === "function") {
      try {
        logger("warn", { message })
      } catch {
        // Logging failures must never break state loading.
      }
    }
  }

  // Last successfully parsed config snapshot for this state instance (deep-cloned).
  let lastValidDefaults = null
  let cfg = { defaults: defaultConfig(), present: false, valid: true, warnings: [], errorDetail: "" }
  let lastConfigFp = null
  let lastSettingsFp = null
  let lastProjectFp = null
  let lastCheck = 0

  function loadConfigSnapshot() {
    const local = []
    let text
    try {
      text = fs.readFileSync(configFile, "utf8")
    } catch (error) {
      if (error?.code === "ENOENT") {
        lastValidDefaults = null
        return { defaults: defaultConfig(), present: false, valid: true, warnings: local, errorDetail: "" }
      }
      const detail = `${error?.code ?? "read error"}: ${String(error?.message ?? error).slice(0, 160)}`
      local.push(`config_invalid: ${detail}`)
      return {
        defaults: lastValidDefaults ? cloneConfig(lastValidDefaults) : defaultConfig(),
        present: true,
        valid: false,
        warnings: local,
        errorDetail: detail,
      }
    }
    try {
      const parsed = parseConfigText(text, configFile, local)
      if (!parsed.ok) {
        const detail = "top level must be an object"
        local.push(`config_invalid: ${detail}`)
        return {
          defaults: lastValidDefaults ? cloneConfig(lastValidDefaults) : defaultConfig(),
          present: true,
          valid: false,
          warnings: local,
          errorDetail: detail,
        }
      }
      lastValidDefaults = cloneConfig(parsed.config)
      return { defaults: cloneConfig(parsed.config), present: true, valid: true, warnings: local, errorDetail: "" }
    } catch (error) {
      const detail = String(error?.message ?? error).slice(0, 160)
      local.push(`config_invalid: cannot parse: ${detail}`)
      return {
        defaults: lastValidDefaults ? cloneConfig(lastValidDefaults) : defaultConfig(),
        present: true,
        valid: false,
        warnings: local,
        errorDetail: detail,
      }
    }
  }

  cfg = loadConfigSnapshot()
  for (const item of cfg.warnings) warn(item)
  lastConfigFp = statFingerprint(configFile)
  lastCheck = now()

  let settings = null
  let project = { enabled: undefined }
  let degraded = false
  let queue = Promise.resolve()

  function normalizeSettings(raw) {
    if (raw === undefined || raw === null) return null
    if (!isPlainObject(raw)) {
      warn("state: settings override is not an object, ignored")
      return null
    }
    const local = []
    const normalized = normalizeConfig(raw, local)
    for (const item of local) warn(`state: ${item}`)
    return normalized
  }

  function normalizeProject(raw) {
    if (raw === undefined || raw === null) return { enabled: undefined }
    if (!isPlainObject(raw)) {
      warn("state: project override is not an object, ignored")
      return { enabled: undefined }
    }
    return { enabled: typeof raw.enabled === "boolean" ? raw.enabled : undefined }
  }

  async function readSettings({ retainOnError = false } = {}) {
    try {
      const raw = storage ? await storage.get(SETTINGS_KEY) : readJsonFile(settingsFile)
      if (!storage) lastSettingsFp = statFingerprint(settingsFile)
      return { ok: true, value: normalizeSettings(raw) }
    } catch (error) {
      warn(`state: cannot read settings: ${error?.message ?? error}`)
      return { ok: false, value: retainOnError ? settings : null }
    }
  }

  async function readProject({ retainOnError = false } = {}) {
    try {
      const raw = storage ? await storage.get(projectKey) : readJsonFile(projectFile)
      if (!storage) lastProjectFp = statFingerprint(projectFile)
      return { ok: true, value: normalizeProject(raw) }
    } catch (error) {
      warn(`state: cannot read project override: ${error?.message ?? error}`)
      return { ok: false, value: retainOnError ? project : { enabled: undefined } }
    }
  }

  async function persist(write, label) {
    try {
      await write()
      degraded = false
      return true
    } catch (error) {
      degraded = true
      warn(`state_unwritable: ${label}: ${error?.message ?? error}`)
      return false
    }
  }

  function enqueue(task) {
    const next = queue.then(task)
    queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  async function storeValue(key, file, value) {
    if (storage) {
      if (value === undefined) {
        if (typeof storage.remove === "function") await storage.remove(key)
        else await storage.set(key, null)
        return
      }
      await storage.set(key, value)
      return
    }
    if (value === undefined) removeFileSafe(file)
    else atomicWriteJson(file, value)
  }

  function compose() {
    const projectOverride = typeof project.enabled === "boolean" ? project.enabled : undefined
    const defaultEnabled = settings ? settings.defaultEnabled === true : cfg.defaults.defaultEnabled === true
    const enabled = typeof projectOverride === "boolean" ? projectOverride : defaultEnabled
    const scope = typeof projectOverride === "boolean" ? "project" : "default"
    return { enabled, scope, projectOverride, defaultEnabled }
  }

  function defaultsSource() {
    if (settings) return "settings"
    if (cfg.present && (cfg.valid || lastValidDefaults)) return "config"
    return "builtin"
  }

  function defaults() {
    const source = defaultsSource()
    const base = settings ?? cfg.defaults
    return {
      defaultEnabled: base.defaultEnabled === true,
      layers: { ...base.layers },
      modelPolicy: { include: [...base.modelPolicy.include], exclude: [...base.modelPolicy.exclude] },
      redteam: {
        enabled: base.redteam.enabled === true,
        roles: { ...base.redteam.roles },
        skills: { ...base.redteam.skills },
      },
      source,
    }
  }

  function snapshot() {
    const { enabled, scope } = compose()
    const current = defaults()
    return {
      enabled,
      scope,
      layers: { ...current.layers },
      modelPolicy: { include: [...current.modelPolicy.include], exclude: [...current.modelPolicy.exclude] },
      redteam: {
        enabled: current.redteam.enabled === true,
        roles: { ...current.redteam.roles },
        skills: { ...current.redteam.skills },
      },
      // Keep the same sections object identity so core/resolve.js join cache hits.
      sections,
      upstreamVersion,
    }
  }

  function alerts() {
    const list = []
    if (cfg.present && cfg.valid === false) {
      list.push({
        code: "config_invalid",
        message: cfg.errorDetail ? `${alertKey("config_invalid")} (${cfg.errorDetail})` : alertKey("config_invalid"),
        path: configFile,
      })
    }
    if (degraded) {
      list.push({ code: "state_unwritable", message: alertKey("state_unwritable"), path: directory })
    }
    if (promptChars === 0) {
      list.push({ code: "prompt_unbuilt", message: alertKey("prompt_unbuilt") })
    }
    return list
  }

  function promptInfo() {
    return {
      chars: promptChars,
      approxTokens: promptTokens,
      upstreamVersion,
      unbuilt: promptChars === 0,
      sections: { ...sections },
    }
  }

  // Reload config and persisted state (both ctx.storage and file-backed) when
  // changed, throttled and coalesced across concurrent callers.
  let freshInflight = null
  async function runEnsureFresh(force) {
    const current = now()
    if (!force && current - lastCheck < REFRESH_MS) return false
    lastCheck = current
    let changed = false

    const configFp = statFingerprint(configFile)
    if (force || configFp !== lastConfigFp) {
      lastConfigFp = configFp
      cfg = loadConfigSnapshot()
      for (const item of cfg.warnings) warn(item)
      changed = true
    }

    if (storage) {
      const prevSettingsJson = JSON.stringify(settings)
      const prevProjectJson = JSON.stringify(project)
      const nextSettings = await readSettings({ retainOnError: true })
      if (nextSettings.ok) {
        settings = nextSettings.value
        if (JSON.stringify(settings) !== prevSettingsJson) changed = true
      }
      const nextProject = await readProject({ retainOnError: true })
      if (nextProject.ok) {
        project = nextProject.value
        if (JSON.stringify(project) !== prevProjectJson) changed = true
      }
    } else {
      const settingsFp = statFingerprint(settingsFile)
      if (force || settingsFp !== lastSettingsFp) {
        const nextSettings = await readSettings({ retainOnError: true })
        if (nextSettings.ok) {
          settings = nextSettings.value
          changed = true
        }
      }
      const projectFp = statFingerprint(projectFile)
      if (force || projectFp !== lastProjectFp) {
        const nextProject = await readProject({ retainOnError: true })
        if (nextProject.ok) {
          project = nextProject.value
          changed = true
        }
      }
    }

    return changed
  }

  async function ensureFresh({ force = false } = {}) {
    if (!force && freshInflight) return freshInflight
    const task = enqueue(() => runEnsureFresh(force)).finally(() => {
      if (freshInflight === task) freshInflight = null
    })
    freshInflight = task
    return task
  }

  async function setEnabled(value) {
    return enqueue(async () => {
      project = { enabled: value === true }
      const payload = { enabled: project.enabled }
      await persist(() => storeValue(projectKey, projectFile, payload), "project")
      if (!storage) lastProjectFp = statFingerprint(projectFile)
      return snapshot()
    })
  }

  async function resetEnabled() {
    return enqueue(async () => {
      project = { enabled: undefined }
      await persist(() => storeValue(projectKey, projectFile, undefined), "project")
      if (!storage) lastProjectFp = statFingerprint(projectFile)
      return snapshot()
    })
  }

  async function setSettings(patch = {}) {
    return enqueue(async () => {
      // Force-refresh persisted state inside the serialized queue before merging
      // partial patches so concurrent GUI/TUI or multi-project edits never clobber.
      await runEnsureFresh(true)
      const base = defaults()
      const redteamPatch = isPlainObject(patch?.redteam) ? patch.redteam : {}
      const merged = {
        defaultEnabled: typeof patch?.defaultEnabled === "boolean" ? patch.defaultEnabled : base.defaultEnabled,
        layers: isPlainObject(patch?.layers) ? { ...base.layers, ...patch.layers } : { ...base.layers },
        modelPolicy: patch?.modelPolicy !== undefined ? patch.modelPolicy : base.modelPolicy,
        redteam: {
          enabled:
            typeof redteamPatch.enabled === "boolean" ? redteamPatch.enabled : base.redteam.enabled === true,
          roles: isPlainObject(redteamPatch.roles) ? { ...base.redteam.roles, ...redteamPatch.roles } : { ...base.redteam.roles },
          skills: isPlainObject(redteamPatch.skills)
            ? { ...base.redteam.skills, ...redteamPatch.skills }
            : { ...base.redteam.skills },
        },
      }
      const local = []
      const normalized = normalizeConfig(merged, local)
      for (const item of local) warn(`settings: ${item}`)
      settings = normalized
      const payload = cloneConfig(settings)
      await persist(() => storeValue(SETTINGS_KEY, settingsFile, payload), "settings")
      if (!storage) lastSettingsFp = statFingerprint(settingsFile)
      return snapshot()
    })
  }

  async function resetSettings() {
    return enqueue(async () => {
      settings = null
      await persist(() => storeValue(SETTINGS_KEY, settingsFile, undefined), "settings")
      if (!storage) lastSettingsFp = statFingerprint(settingsFile)
      return snapshot()
    })
  }

  settings = (await readSettings()).value
  project = (await readProject()).value

  return {
    backend,
    dataDir: directory,
    projectDirectory,
    configFile,
    settingsFile,
    projectFile,
    configPresent: () => cfg.present === true,
    snapshot,
    defaults,
    alerts,
    prompt: promptInfo,
    warnings: () => [...warnings],
    ensureFresh,
    setEnabled,
    resetEnabled,
    setSettings,
    resetSettings,
  }
}
