#!/usr/bin/env node
// Zero-dependency builder for the OpenCode-only Purge package.
// Produces one self-contained package:
//   - dist/opencode-purge/  (OpenCode V2 Server + CLI/TUI + Desktop GUI)
//
// Usage:
//   node scripts/build.mjs          # build the package
//   node scripts/build.mjs --check  # verify dist/ matches current sources

import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { splitMainPrompt } from "../packages/prompts/split-main.mjs"
import { REDTEAM_ROLE_IDS, REDTEAM_ROLE_TITLES } from "../packages/core/redteam-model.js"
import { estimateTokens } from "../packages/core/tokens.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, "..")

const OPENCODE_CAPABILITY_VERSION = "2"

export function rootVersion() {
  const pkg = readJson(path.join(ROOT, "package.json"))
  return String(pkg.version ?? "0.0.0")
}

function writeJsonWithVersion(srcFile, destFile, version) {
  const data = readJson(srcFile)
  data.version = version
  delete data.private
  writeText(destFile, `${JSON.stringify(data, null, 2)}\n`)
}

function copyDocRewritingUpstreamLinks(srcFile, destFile) {
  const raw = readText(srcFile)
  const rewritten = raw.replaceAll("packages/prompts/docs/upstream/", "docs/upstream/")
  writeText(destFile, rewritten)
}

function writeTomlWithVersion(srcFile, destFile, version) {
  const raw = readText(srcFile)
  const updated = raw.replace(/^version\s*=\s*"[^"]*"/m, `version = ${JSON.stringify(version)}`)
  writeText(destFile, updated)
}

const CORE_FILES = [
  "tokens.js",
  "model.js",
  "config.js",
  "resolve.js",
  "policy-editor.js",
  "redteam-model.js",
  "viewmodel.js",
  "i18n.js",
  "locale-env.js",
  "tui-engine.js",
  "storage-fs.js",
  "diagnostics.js",
]

const BROWSER_CORE_FILES = ["tokens.js", "i18n.js", "policy-editor.js", "redteam-model.js", "viewmodel.js"]

function sha256(text) {
  return crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex")
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"))
}

function readText(file) {
  return fs.readFileSync(file, "utf8")
}

function writeText(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, "utf8")
}

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else copyFile(s, d)
  }
}

export function loadMergedLocales(target) {
  const dir = path.join(ROOT, "packages", "locales")
  const zh = {
    ...readJson(path.join(dir, "common.zh.json")),
    ...readJson(path.join(dir, `${target}.zh.json`)),
  }
  const en = {
    ...readJson(path.join(dir, "common.en.json")),
    ...readJson(path.join(dir, `${target}.en.json`)),
  }
  return { zh, en }
}

function stripEsmModule(source) {
  const exported = []
  for (const m of source.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    exported.push(m[1])
  }
  // Remove single-line and multi-line import/re-export statements.
  let out = source.replace(/^\s*import\s+[\s\S]*?\s+from\s+["'][^"']+["'];?\r?\n?/gm, "")
  out = out.replace(/^\s*export\s+\*\s+from\s+["'][^"']+["'];?\r?\n?/gm, "")
  out = out.replace(/^\s*export\s+\{[^}]*\}\s+from\s+["'][^"']+["'];?\r?\n?/gm, "")
  out = out.replace(/^\s*export\s+\{[^}]*\};?\r?\n?/gm, "")
  out = out.replace(/^export\s+(?=(?:const|let|var|function|async\s+function|class)\b)/gm, "")
  if (/^\s*(?:import|export)\b/m.test(out)) {
    throw new Error("bundleBrowserCore: unhandled ESM syntax remained after stripping")
  }
  return { code: out.trim(), exported }
}

export function buildBrowserCoreCode(locales) {
  const coreDir = path.join(ROOT, "packages", "core")
  const exportedNames = new Set(["COPY", "translate"])
  const chunks = BROWSER_CORE_FILES.map((name) => {
    const stripped = stripEsmModule(readText(path.join(coreDir, name)))
    for (const sym of stripped.exported) exportedNames.add(sym)
    return `// --- core/${name} ---\n${stripped.code}`
  })
  const localesJson = JSON.stringify({ zh: locales.zh, en: locales.en }, null, 2)
  const exportLines = [...exportedNames].map((name) => `    ${name},`)
  const factory = [
    "(function () {",
    '  "use strict";',
    `  const COPY = ${localesJson};`,
    "",
    ...chunks,
    "",
    "  function translate(locale, key, vars) {",
    "    return translateFromTable(COPY, locale, key, vars || {});",
    "  }",
    "",
    "  return {",
    ...exportLines,
    "  };",
    "})()",
  ].join("\n")

  return [
    "// AUTO-GENERATED by scripts/build.mjs from packages/core/* + packages/locales/*.",
    "// Do not edit by hand.",
    '"use strict";',
    "",
    `module.exports = ${factory};`,
    "",
  ].join("\n")
}

function parseFrontmatter(raw) {
  const text = String(raw ?? "").replace(/\r\n/g, "\n")
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (!match) return { fields: {}, body: text.trim() }
  const fields = {}
  for (const line of match[1].split("\n")) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (kv) fields[kv[1]] = kv[2].trim()
  }
  return { fields, body: text.slice(match[0].length).trim() }
}

function computeRedteamAssets() {
  const root = path.join(ROOT, "packages", "prompts", "redteam")
  const skillsDir = path.join(root, "skills")
  const rolesDir = path.join(root, "roles")
  const skills = []
  if (fs.existsSync(skillsDir)) {
    for (const name of fs.readdirSync(skillsDir).sort()) {
      if (!name.endsWith(".md")) continue
      const raw = readText(path.join(skillsDir, name))
      const { fields, body } = parseFrontmatter(raw)
      const id = name.slice(0, -3)
      const description = fields.description || ""
      skills.push({
        id,
        name: fields.name || id,
        description,
        whenToUse: fields.whenToUse || "",
        role: fields.role || "",
        chars: body.length,
        bytes: Buffer.byteLength(body, "utf8"),
        tokens: estimateTokens(body),
        catalogTokens: estimateTokens(`- ${id}: ${description}`),
        content: body,
      })
    }
  }
  const roles = {}
  let env = ""
  const envFile = path.join(rolesDir, "_env.md")
  if (fs.existsSync(envFile)) {
    const { body } = parseFrontmatter(readText(envFile))
    env = body.trim()
  }
  if (fs.existsSync(rolesDir)) {
    for (const name of fs.readdirSync(rolesDir).sort()) {
      if (!name.endsWith(".md") || name.startsWith("_")) continue
      const id = name.slice(0, -3)
      const raw = readText(path.join(rolesDir, name))
      const { body } = parseFrontmatter(raw)
      roles[id] = env ? `${body}\n\n---\n\n${env}` : body
    }
  }
  return { skills, roles, env }
}

function computeTargetPrompts(target) {
  const promptsRoot = path.join(ROOT, "packages", "prompts")
  const mainRaw = readText(path.join(promptsRoot, "upstream", "main.md"))
  const boostRaw = readText(path.join(promptsRoot, "upstream", "boost.md"))
  const capFile = path.join(promptsRoot, "adapters", target, "capability.md")
  const capability = readText(capFile)
  if (!capability.trim()) throw new Error(`Missing or empty capability prompt: ${capFile}`)
  const split = splitMainPrompt(mainRaw, { strict: true })
  const sections = {
    main: split.main,
    highRisk: split.highRisk,
    boost: boostRaw,
    capability,
  }
  const upstreamManifest = readJson(path.join(promptsRoot, "upstream-manifest.json"))
  const upstreamTag = String(upstreamManifest?.upstream?.tag ?? "").replace(/^v/, "")
  const ready = sections.main.length > 0 || sections.boost.length > 0
  const upstreamVersion = ready ? upstreamTag || "unbuilt" : "unbuilt"
  const hash = sha256(JSON.stringify(sections))
  const chars = Object.values(sections).reduce((sum, text) => sum + text.length, 0)
  const bytes = Buffer.byteLength(JSON.stringify(sections), "utf8")
  const layers = {}
  for (const [id, text] of Object.entries(sections)) {
    layers[id] = { chars: text.length, bytes: Buffer.byteLength(text, "utf8"), sha256: sha256(text) }
  }
  return { sections, upstreamManifest, upstreamVersion, ready, sha256: hash, chars, bytes, layers }
}

function rewriteCoreImports(source, depth = 0) {
  const srcPrefix = "../".repeat(depth + 2) + "core/"
  const distPrefix = (depth === 0 ? "./" : "../".repeat(depth)) + "core/"
  const escaped = srcPrefix.replace(/\./g, "\\.").replace(/\//g, "\\/")
  return source.replace(new RegExp(`(from\\s+["'])${escaped}`, "g"), `$1${distPrefix}`)
}

function buildOpenCode(outDir, { now, version }) {
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  const srcRoot = path.join(ROOT, "packages", "adapter-opencode")
  const coreRoot = path.join(ROOT, "packages", "core")
  const promptsRoot = path.join(ROOT, "packages", "prompts")

  // Copy package.json (stamped with unified version), READMEs, schema, license/notices, upstream docs, capability prompt.
  writeJsonWithVersion(path.join(srcRoot, "package.json"), path.join(outDir, "package.json"), version)
  copyFile(path.join(srcRoot, "README.md"), path.join(outDir, "README.md"))
  copyFile(path.join(srcRoot, "README.en.md"), path.join(outDir, "README.en.md"))
  copyFile(path.join(ROOT, "schema", "purge.schema.json"), path.join(outDir, "schema", "purge.schema.json"))
  copyFile(path.join(ROOT, "LICENSE"), path.join(outDir, "LICENSE"))
  copyDocRewritingUpstreamLinks(path.join(ROOT, "NOTICE.md"), path.join(outDir, "NOTICE.md"))
  copyDocRewritingUpstreamLinks(path.join(ROOT, "CONTRIBUTORS.md"), path.join(outDir, "CONTRIBUTORS.md"))
  copyFile(path.join(promptsRoot, "upstream-manifest.json"), path.join(outDir, "upstream-manifest.json"))
  copyDir(path.join(promptsRoot, "docs", "upstream"), path.join(outDir, "docs", "upstream"))
  copyDir(path.join(promptsRoot, "upstream"), path.join(outDir, "prompts", "upstream"))
  copyFile(
    path.join(promptsRoot, "adapters", "opencode", "capability.md"),
    path.join(outDir, "prompts", "opencode", "capability.md"),
  )

  // Copy shared core into src/core/.
  for (const file of CORE_FILES) {
    copyFile(path.join(coreRoot, file), path.join(outDir, "src", "core", file))
  }

  // Copy OpenCode adapter sources (including nested modules such as src/redteam/db.js
  // and src/tui/*) with depth-aware rewritten core/ imports.
  const copyAdapterSources = (relDir = "", depth = 0) => {
    for (const entry of fs.readdirSync(path.join(srcRoot, "src", relDir), { withFileTypes: true })) {
      const rel = relDir ? path.join(relDir, entry.name) : entry.name
      if (entry.isDirectory()) {
        copyAdapterSources(rel, depth + 1)
      } else if (entry.isFile()) {
        const content = readText(path.join(srcRoot, "src", rel))
        writeText(path.join(outDir, "src", rel), rewriteCoreImports(content, depth))
      }
    }
  }
  copyAdapterSources()

  // GUI files + merged locales + generated CommonJS purge-core.js.
  const locales = loadMergedLocales("opencode")
  writeTomlWithVersion(path.join(srcRoot, "gui", "plugin.toml"), path.join(outDir, "gui", "plugin.toml"), version)
  copyFile(path.join(srcRoot, "gui", "package.json"), path.join(outDir, "gui", "package.json"))
  for (const entry of fs.readdirSync(path.join(srcRoot, "gui"), { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".js")) {
      copyFile(path.join(srcRoot, "gui", entry.name), path.join(outDir, "gui", entry.name))
    }
  }
  writeText(path.join(outDir, "gui", "locales", "zh.json"), `${JSON.stringify(locales.zh, null, 2)}\n`)
  writeText(path.join(outDir, "gui", "locales", "en.json"), `${JSON.stringify(locales.en, null, 2)}\n`)
  writeText(path.join(outDir, "gui", "purge-core.js"), buildBrowserCoreCode(locales))

  // Runtime default-prompt.js & prompt-manifest.json.
  const p = computeTargetPrompts("opencode")
  const runtimeJs = `// Generated by scripts/build.mjs — do not edit by hand.
// Prompt assets are synced from kingcharleslzy-ai/dsh-purge (MIT). See NOTICE.md.

export const UPSTREAM_VERSION = ${JSON.stringify(p.upstreamVersion)}
export const CAPABILITY_VERSION = ${JSON.stringify(OPENCODE_CAPABILITY_VERSION)}
export const SHA256 = ${JSON.stringify(p.sha256)}
export const SECTIONS = ${JSON.stringify(p.sections)}
`
  writeText(path.join(outDir, "runtime", "default-prompt.js"), runtimeJs)

  // Red-team assets: skills are copied for on-disk paths and also embedded in a
  // runtime module (id/name/description/role/chars/content) so registration needs
  // no extra file reads.
  const redteam = computeRedteamAssets()
  const redteamJs = `// Generated by scripts/build.mjs — do not edit by hand.
// Red-team skills adapted from kingcharleslzy-ai/dsh-purge (MIT). See NOTICE.md.

export const REDTEAM_ROLES = ${JSON.stringify(REDTEAM_ROLE_IDS)}
export const REDTEAM_ROLE_TITLES = ${JSON.stringify(REDTEAM_ROLE_TITLES)}
export const ROLE_PROMPTS = ${JSON.stringify(redteam.roles)}
export const ROLE_ENV = ${JSON.stringify(redteam.env)}
export const SKILLS = ${JSON.stringify(redteam.skills)}
`
  writeText(path.join(outDir, "runtime", "redteam.js"), redteamJs)
  copyDir(path.join(promptsRoot, "redteam", "skills"), path.join(outDir, "prompts", "redteam", "skills"))
  copyDir(path.join(promptsRoot, "redteam", "roles"), path.join(outDir, "prompts", "redteam", "roles"))

  const promptManifest = {
    upstream: {
      repository: p.upstreamManifest?.upstream?.repository ?? "https://github.com/kingcharleslzy-ai/dsh-purge",
      tag: p.upstreamManifest?.upstream?.tag ?? "unbuilt",
      commit: p.upstreamManifest?.upstream?.commit ?? "unbuilt",
      license: p.upstreamManifest?.upstream?.license ?? "MIT",
    },
    adapted: {
      generator: "scripts/build.mjs",
      runtimeFile: "runtime/default-prompt.js",
      sha256: p.sha256,
      chars: p.chars,
      bytes: p.bytes,
      capabilityVersion: OPENCODE_CAPABILITY_VERSION,
      ready: p.ready,
      builtAt: now,
      layerSources: {
        main: { origin: "upstream", file: "prompts/upstream/main.md", section: "main" },
        highRisk: { origin: "upstream", file: "prompts/upstream/main.md", section: "highRisk" },
        boost: { origin: "upstream", file: "prompts/upstream/boost.md" },
        capability: {
          origin: "opencode",
          file: "prompts/opencode/capability.md",
          upstreamReference: "prompts/upstream/capability.upstream.md",
          version: OPENCODE_CAPABILITY_VERSION,
        },
      },
    },
  }
  writeText(path.join(outDir, "prompt-manifest.json"), `${JSON.stringify(promptManifest, null, 2)}\n`)
  return p
}

export function buildAll({
  distRoot = path.join(ROOT, "dist"),
  now = new Date().toISOString(),
  version = rootVersion(),
} = {}) {
  const opencodeDir = path.join(distRoot, "opencode-purge")
  const opencode = buildOpenCode(opencodeDir, { now, version })
  return { version, opencodeDir, opencode }
}

const invokedDirectly = (() => {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  if (process.argv.includes("--check")) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-purge-build-check-"))
    try {
      const fixedNow = "1970-01-01T00:00:00.000Z"
      buildAll({ distRoot: tmp, now: fixedNow })
      const problems = []
      const normalizeManifest = (file) => {
        const parsed = readJson(file)
        if (parsed?.adapted && typeof parsed.adapted === "object") parsed.adapted.builtAt = fixedNow
        return JSON.stringify(parsed, null, 2)
      }
      for (const target of ["opencode-purge"]) {
        const expectedDir = path.join(tmp, target)
        const actualDir = path.join(ROOT, "dist", target)
        if (!fs.existsSync(actualDir)) {
          problems.push(`dist/${target} is missing; run npm run build`)
          continue
        }
        const walk = (base, rel = "") => {
          const out = []
          for (const e of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
            const next = rel ? `${rel}/${e.name}` : e.name
            if (e.isDirectory()) out.push(...walk(base, next))
            else out.push(next)
          }
          return out.sort()
        }
        const expFiles = walk(expectedDir)
        const actFiles = walk(actualDir)
        if (JSON.stringify(expFiles) !== JSON.stringify(actFiles)) {
          problems.push(`dist/${target} file list is out of date`)
          continue
        }
        for (const rel of expFiles) {
          if (rel === "prompt-manifest.json") {
            if (normalizeManifest(path.join(actualDir, rel)) !== normalizeManifest(path.join(expectedDir, rel))) {
              problems.push(`dist/${target}/${rel} is stale`)
            }
            continue
          }
          const a = fs.readFileSync(path.join(actualDir, rel))
          const b = fs.readFileSync(path.join(expectedDir, rel))
          if (!a.equals(b)) problems.push(`dist/${target}/${rel} is stale`)
        }
      }
      if (problems.length > 0) {
        console.error("[build --check] STALE:")
        for (const p of problems) console.error(`  - ${p}`)
        process.exit(1)
      }
      console.log("[build --check] OK (dist/ matches sources)")
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  } else {
    const result = buildAll()
    console.log(
      `[build] opencode-purge@${result.version} -> ${path.relative(ROOT, result.opencodeDir)} (prompt ${result.opencode.sha256.slice(0, 12)}, ${result.opencode.chars} chars)`,
    )
  }
}
