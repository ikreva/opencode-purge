// Platform detection, single-pass PATH (+ PURGE_TOOLS_DIR) command scanner,
// and read-only preflight/env-status reporters for Red Team mode.
// Never downloads, installs, or echoes raw secret values into LLM context.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  REDTEAM_ENV_KEYS,
  REDTEAM_LINUX_ONLY_COMMANDS,
  REDTEAM_PREFLIGHT_COMMANDS,
  REDTEAM_PREFLIGHT_ENV_KEYS,
  requiredRedteamCommands,
  requiredRedteamEnvKeys,
} from "../../../core/redteam-model.js"
import { createEnvStore } from "./env-store.js"

export const PREFLIGHT_COMMANDS = REDTEAM_PREFLIGHT_COMMANDS
export const LINUX_ONLY_COMMANDS = REDTEAM_LINUX_ONLY_COMMANDS
export const PREFLIGHT_ENV_KEYS = REDTEAM_PREFLIGHT_ENV_KEYS

const LINUX_ONLY_SET = new Set(LINUX_ONLY_COMMANDS)
const PATH_ENV_KEYS = new Set(["REDTEAM_VPS_KEY", "PURGE_TOOLS_DIR", "WORDLISTS_DIR"])
const COMMAND_SCAN_CACHE_MS = 5000

function expandHomePath(raw) {
  const trimmed = String(raw ?? "").trim().replace(/^"(.*)"$/, "$1")
  if (!trimmed) return ""
  if (trimmed === "~") return os.homedir()
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2))
  }
  return trimmed
}

function checkConfiguredPathExists(key, rawValue) {
  const expanded = expandHomePath(rawValue)
  if (!expanded) return false
  try {
    const stat = fs.statSync(expanded)
    if (key === "REDTEAM_VPS_KEY") return stat.isFile()
    return stat.isDirectory()
  } catch {
    return false
  }
}
const MAX_TOOLS_SUBDIRS = 64
const WINDOWS_EXEC_EXTS = new Set([".exe", ".cmd", ".bat", ".com", ".ps1"])
// On Windows, winget / scoop / choco / python.org install `python.exe` and `py.exe`
// rather than `python3.exe` (which is usually a 0-byte WindowsApps Store stub).
const WINDOWS_COMMAND_ALIASES = Object.freeze({
  python3: Object.freeze(["python", "py"]),
})
let commandScanCache = null

function isFilesystemRoot(dirPath) {
  const resolved = path.resolve(dirPath)
  return path.dirname(resolved) === resolved
}

export function extraToolsDirs(extraToolsDir = "", maxSubdirs = MAX_TOOLS_SUBDIRS) {
  const trimmed = expandHomePath(extraToolsDir)
  if (!trimmed || isFilesystemRoot(trimmed)) return []
  const dirs = [trimmed]
  try {
    let count = 0
    for (const entry of fs.readdirSync(trimmed, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      dirs.push(path.join(trimmed, entry.name))
      count += 1
      if (count >= maxSubdirs) break
    }
  } catch {
    // Ignore inaccessible tools directory.
  }
  return dirs
}

function isWindowsStoreAliasStub(filePath, stat) {
  // Windows 10/11 places 0-byte Store app-execution aliases (notably python3.exe)
  // in %LOCALAPPDATA%\Microsoft\WindowsApps; treat them as absent.
  if (stat.size !== 0) return false
  return /[\\/]microsoft[\\/]windowsapps[\\/]/i.test(filePath)
}

function isExecutableFile(filePath, isWindows) {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) return false
    if (isWindows) return !isWindowsStoreAliasStub(filePath, stat)
    fs.accessSync(filePath, fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}

function windowsPathExts() {
  const raw = String(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .map((ext) => ext.trim().toLowerCase())
    .filter((ext) => WINDOWS_EXEC_EXTS.has(ext))
  const set = new Set([...raw, ".exe", ".cmd", ".bat", ".com", ".ps1"])
  return [...set]
}

// Single-pass PATH (+ optional PURGE_TOOLS_DIR & 1-level subdirs) scan:
// checks all preflight commands in ~2 ms without spawning child processes.
function probeCommandsOnPath(names, extraToolsDir = "") {
  const isWindows = process.platform === "win32"
  const rawPath = String(process.env.PATH ?? process.env.Path ?? "")
  const dirs = rawPath
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, "$1"))
    .filter(Boolean)

  for (const toolDir of extraToolsDirs(extraToolsDir)) dirs.push(toolDir)

  const pathExts = isWindows ? windowsPathExts() : [""]

  const targets = new Map()
  for (const name of names) {
    const key = isWindows ? name.toLowerCase() : name
    const candidates = new Set()
    if (isWindows) {
      const namesToTry = [key, ...(WINDOWS_COMMAND_ALIASES[key] ?? [])]
      for (const alias of namesToTry) {
        if (path.extname(alias)) candidates.add(alias)
        for (const ext of pathExts) candidates.add(`${alias}${ext}`)
      }
    } else {
      candidates.add(key)
    }
    targets.set(name, candidates)
  }

  const found = new Set()
  const seenDirs = new Set()
  for (const dir of dirs) {
    if (found.size === names.length) break
    const normDir = isWindows ? dir.toLowerCase() : dir
    if (seenDirs.has(normDir)) continue
    seenDirs.add(normDir)

    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }

    const byKey = new Map()
    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue
      const k = isWindows ? entry.name.toLowerCase() : entry.name
      if (!byKey.has(k)) byKey.set(k, entry.name)
    }

    for (const [name, candidates] of targets) {
      if (found.has(name)) continue
      for (const candidate of candidates) {
        const actual = byKey.get(candidate)
        if (!actual) continue
        if (isExecutableFile(path.join(dir, actual), isWindows)) {
          found.add(name)
          break
        }
      }
    }
  }

  const present = []
  const missing = []
  for (const name of names) {
    if (found.has(name)) present.push(name)
    else missing.push(name)
  }
  return { present, missing }
}

function isWsl() {
  if (process.platform !== "linux") return false
  if (String(process.env.WSL_DISTRO_NAME ?? "").trim()) return true
  try {
    return /microsoft|wsl/i.test(fs.readFileSync("/proc/version", "utf8"))
  } catch {
    return false
  }
}

function platformInfo() {
  const bun = typeof Bun !== "undefined"
  const wsl = isWsl()
  const runtime = wsl ? "wsl" : process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux"
  return {
    os: process.platform,
    arch: process.arch,
    bun,
    bunVersion: bun ? String(Bun.version ?? "") : "",
    wsl,
    runtime,
  }
}

function envStatus(envStore, { includeSecretPreview = true } = {}) {
  const source = envStore ?? createEnvStore(null)
  return source.statusSummary(process.env, { includeSecretPreview })
}

function preflightHint(platform, missing) {
  const linuxMissing = missing.filter((name) => LINUX_ONLY_SET.has(name))
  if (platform.runtime === "windows") {
    if (missing.length === 0) {
      return "Windows 原生：检查命令均已找到；hydra、proxychains、impacket、enum4linux 等 Linux-only 技能仍建议在 WSL/Kali 中执行。"
    }
    const parts = [`Windows 原生缺少 ${missing.length} 项工具；`]
    if (linuxMissing.length > 0) {
      parts.push(`其中 Linux-only（${linuxMissing.join(", ")}）请改用 WSL/Kali 或远程 Kali，先让用户选择；`)
    }
    parts.push("其余工具用官方 Release 或 winget/choco/scoop 等包管理器安装（先向用户确认）。")
    return parts.join("")
  }
  const packageHint =
    platform.runtime === "macos"
      ? "用 Homebrew（/opt/homebrew/bin 或 /usr/local/bin）或官方 Release 安装（先向用户确认）。"
      : platform.runtime === "wsl"
        ? "用 WSL 发行版的包管理器（如 apt）或官方 Release 安装（先向用户确认）。"
        : "用发行版包管理器（apt/dnf/pacman 等）或官方 Release 安装（先向用户确认）。"
  if (missing.length === 0) return `${platform.os}/${platform.arch}：检查命令均已找到，首次使用仍先执行 --version / --help 记录实际版本。`
  return `${platform.runtime === "macos" ? "macOS" : platform.runtime === "wsl" ? "WSL" : "Linux"}（${platform.os}/${platform.arch}）缺少 ${missing.length} 项工具；${packageHint}`
}

function scanCommands(useCache = false, extraToolsDir = "") {
  const pathValue = String(process.env.PATH ?? process.env.Path ?? "")
  const pathExt = process.platform === "win32" ? String(process.env.PATHEXT ?? "") : ""
  const cacheKey = `${pathValue}\u0000${pathExt}\u0000${extraToolsDir}`
  if (
    useCache &&
    commandScanCache &&
    commandScanCache.key === cacheKey &&
    Date.now() - commandScanCache.at < COMMAND_SCAN_CACHE_MS
  ) {
    return { present: [...commandScanCache.present], missing: [...commandScanCache.missing] }
  }
  const { present, missing } = probeCommandsOnPath(PREFLIGHT_COMMANDS, extraToolsDir)
  commandScanCache = { at: Date.now(), key: cacheKey, present: [...present], missing: [...missing] }
  return { present, missing }
}

function buildPreflight(useCache, { envStore = null, redteam = null, includeSecretPreview = true } = {}) {
  const platform = platformInfo()
  const store = envStore ?? createEnvStore(null)
  const extraToolsDir = store.toolsDir(process.env)
  const scanned = scanCommands(useCache, extraToolsDir)
  const required = requiredRedteamCommands(redteam)
  const reqSet = required !== null ? new Set(required) : null
  const present = reqSet ? scanned.present.filter((name) => reqSet.has(name)) : scanned.present
  const missing = reqSet ? scanned.missing.filter((name) => reqSet.has(name)) : scanned.missing
  const total = present.length + missing.length
  const env = envStatus(store, { includeSecretPreview })
  const requiredEnv = requiredRedteamEnvKeys(redteam)
  const scopedEnvKeys = requiredEnv !== null ? PREFLIGHT_ENV_KEYS.filter((k) => requiredEnv.includes(k)) : PREFLIGHT_ENV_KEYS
  const envMissing = scopedEnvKeys.filter((key) => !env[key]?.configured)
  const linuxOnlyMissing = missing.filter((name) => LINUX_ONLY_SET.has(name))
  return {
    ok: missing.length === 0 && envMissing.length === 0,
    platform,
    commands: { present, missing, total, scoped: reqSet !== null },
    linuxOnly: { missing: linuxOnlyMissing, recommended: platform.runtime === "windows" ? "wsl-kali-or-remote-kali" : "native" },
    env: { ...env, missing: envMissing, required: requiredEnv ?? [...REDTEAM_ENV_KEYS] },
    hint: preflightHint(platform, missing),
    note: "只报告，不下载、不安装。缺什么就向用户要：先说明要什么、为什么、官方安装方式和装到哪里，确认后再执行；首次使用工具先 --version / --help。",
  }
}

// Read-only preflight for the AI tool: reports platform, command presence (scoped
// to the active red-team roles & skills when provided) and env configured/source flags
// without echoing values into LLM context.
export function collectPreflight({ envStore = null, redteam = null } = {}) {
  const report = buildPreflight(false, { envStore, redteam, includeSecretPreview: false })
  const sanitizedEnv = { missing: report.env.missing, required: report.env.required }
  for (const key of REDTEAM_ENV_KEYS) {
    const item = report.env[key] ?? { configured: false, source: "none" }
    sanitizedEnv[key] = { configured: item.configured === true, source: item.source }
  }
  return { ...report, env: sanitizedEnv }
}

export function collectEnvStatus({ envStore = null, useCache = true } = {}) {
  const preflight = buildPreflight(useCache, { envStore, includeSecretPreview: true })
  const env = {}
  for (const key of REDTEAM_ENV_KEYS) {
    const item = preflight.env[key] ?? { configured: false, source: "none", preview: "" }
    const entry = {
      configured: item.configured === true,
      source: item.source,
      preview: item.preview,
    }
    if (entry.configured && PATH_ENV_KEYS.has(key) && entry.preview) {
      entry.pathExists = checkConfiguredPathExists(key, entry.preview)
    }
    env[key] = entry
  }
  return {
    platform: preflight.platform,
    commands: preflight.commands,
    env,
  }
}
