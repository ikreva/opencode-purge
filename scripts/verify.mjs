#!/usr/bin/env node
// Unified package, contract, locale parity, zero-dependency, clean-room, and
// residual-symbol verifier for the OpenCode-only monorepo and built dist/ package.

import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { ROOT, buildAll, loadMergedLocales, rootVersion } from "./build.mjs"

const failures = []
const check = (condition, message) => {
  if (!condition) failures.push(message)
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"))

function placeholdersOf(text) {
  const out = new Set()
  String(text).replace(/\{\{(\w+)\}\}/g, (_m, name) => {
    out.add(name)
    return ""
  })
  return [...out].sort()
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, exts, out)
    else if (exts.test(entry.name)) out.push(full)
  }
  return out
}

// 1. Build fresh dist target & verify unified version across root and source manifests.
const built = buildAll()
const unifiedVersion = rootVersion()
const srcVersionChecks = [
  ["packages/adapter-opencode/package.json", readJson(path.join(ROOT, "packages/adapter-opencode/package.json")).version],
  [
    "packages/adapter-opencode/gui/plugin.toml",
    /^version\s*=\s*"([^"]+)"/m.exec(
      fs.readFileSync(path.join(ROOT, "packages/adapter-opencode/gui/plugin.toml"), "utf8"),
    )?.[1],
  ],
]
for (const [label, ver] of srcVersionChecks) {
  check(ver === unifiedVersion, `version mismatch in ${label}: got ${ver}, expected ${unifiedVersion}`)
}

// 2. Verify frozen prompt SHA-256 parity for the OpenCode target.
const EXPECTED_OPENCODE_SHA = "575869b652a93d7028336cb9453166c9e38c08b2676cfa7ac7b9c35793aab6d3"
check(
  built.opencode.sha256 === EXPECTED_OPENCODE_SHA,
  `opencode prompt sha256 mismatch: got ${built.opencode.sha256}, expected ${EXPECTED_OPENCODE_SHA}`,
)
check(built.opencode.ready, "opencode prompt bundle must be ready")
const purgeSchema = readJson(path.join(ROOT, "schema", "purge.schema.json"))
check(
  purgeSchema.$id === "https://raw.githubusercontent.com/ikreva/opencode-purge/main/schema/purge.schema.json",
  `schema/purge.schema.json $id mismatch: ${purgeSchema.$id}`,
)

// 3. Verify locale parity (zh/en keys + placeholders) for common + opencode.
{
  const { zh, en } = loadMergedLocales("opencode")
  const zhKeys = Object.keys(zh).sort()
  const enKeys = Object.keys(en).sort()
  check(JSON.stringify(zhKeys) === JSON.stringify(enKeys), "opencode locales: zh/en key sets differ")
  for (const key of zhKeys) {
    check(typeof zh[key] === "string" && zh[key].length > 0, `opencode zh[${key}] must be non-empty string`)
    check(typeof en[key] === "string" && en[key].length > 0, `opencode en[${key}] must be non-empty string`)
    check(
      JSON.stringify(placeholdersOf(zh[key])) === JSON.stringify(placeholdersOf(en[key])),
      `opencode locales: placeholder mismatch on key "${key}"`,
    )
  }
}

// 4. Verify the built OpenCode package.
const ocDir = built.opencodeDir
const ocPkg = readJson(path.join(ocDir, "package.json"))
check(ocPkg.name === "opencode-purge", "opencode package name must be opencode-purge")
check(ocPkg.private === undefined, "dist/opencode-purge/package.json must not set private")
check(ocPkg.version === unifiedVersion, `opencode version must equal unified version ${unifiedVersion}`)
check(ocPkg.type === "module", "opencode package type must be module")
check(!ocPkg.dependencies || Object.keys(ocPkg.dependencies).length === 0, "opencode must have zero dependencies")
check(
  !fs.readFileSync(path.join(ocDir, "CONTRIBUTORS.md"), "utf8").includes("packages/prompts/docs/upstream"),
  "dist/opencode-purge/CONTRIBUTORS.md must rewrite upstream doc links to ./docs/upstream/",
)
for (const [exp, target] of Object.entries(ocPkg.exports ?? {})) {
  check(fs.existsSync(path.join(ocDir, target)), `opencode export ${exp} missing: ${target}`)
}
for (const entry of ocPkg.files ?? []) {
  check(fs.existsSync(path.join(ocDir, entry)), `opencode files entry missing: ${entry}`)
}
const toml = fs.readFileSync(path.join(ocDir, "gui", "plugin.toml"), "utf8")
check(/^version\s*=\s*"([^"]+)"/m.exec(toml)?.[1] === ocPkg.version, "gui/plugin.toml version must match package.json")
check(/^capabilities\s*=\s*\["server-rpc"\]$/m.test(toml), 'gui/plugin.toml capabilities must be ["server-rpc"]')
check(fs.existsSync(path.join(ocDir, "gui", "purge-core.js")), "opencode gui/purge-core.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "ui-helpers.js")), "opencode gui/ui-helpers.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "settings-cards.js")), "opencode gui/settings-cards.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "policy-controller.js")), "opencode gui/policy-controller.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "policy-page.js")), "opencode gui/policy-page.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "preview-page.js")), "opencode gui/preview-page.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "redteam-views.js")), "opencode gui/redteam-views.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "redteam-config-page.js")), "opencode gui/redteam-config-page.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "redteam-env-card.js")), "opencode gui/redteam-env-card.js missing")
check(fs.existsSync(path.join(ocDir, "gui", "redteam-controller.js")), "opencode gui/redteam-controller.js missing")
check(fs.existsSync(path.join(ocDir, "src", "core", "redteam-model.js")), "opencode src/core/redteam-model.js missing")
check(fs.existsSync(path.join(ocDir, "src", "redteam", "db.js")), "opencode src/redteam/db.js missing")
check(fs.existsSync(path.join(ocDir, "src", "redteam", "env-store.js")), "opencode src/redteam/env-store.js missing")
check(fs.existsSync(path.join(ocDir, "src", "redteam", "preflight.js")), "opencode src/redteam/preflight.js missing")
check(fs.existsSync(path.join(ocDir, "src", "redteam", "tools.js")), "opencode src/redteam/tools.js missing")
check(fs.existsSync(path.join(ocDir, "src", "tui", "theme.ts")), "opencode src/tui/theme.ts missing")
check(fs.existsSync(path.join(ocDir, "src", "tui", "views.tsx")), "opencode src/tui/views.tsx missing")
check(fs.existsSync(path.join(ocDir, "src", "tui", "policy-actions.ts")), "opencode src/tui/policy-actions.ts missing")
check(fs.existsSync(path.join(ocDir, "src", "tui", "redteam-actions.ts")), "opencode src/tui/redteam-actions.ts missing")
check(!fs.existsSync(path.join(ocDir, "src", "commands.js")), "opencode must not ship server-side commands.js")

// Prompt manifests must point at files that actually exist in the built package.
const sourceUpstreamManifest = readJson(path.join(ROOT, "packages", "prompts", "upstream-manifest.json"))
check(
  sourceUpstreamManifest.adapted === undefined,
  "packages/prompts/upstream-manifest.json must not carry a stale adapted block",
)
{
  const manifestFile = path.join(ocDir, "prompt-manifest.json")
  check(fs.existsSync(manifestFile), "opencode-purge prompt-manifest.json missing")
  if (fs.existsSync(manifestFile)) {
    const promptManifest = readJson(manifestFile)
    for (const [layer, source] of Object.entries(promptManifest.adapted?.layerSources ?? {})) {
      for (const key of ["file", "upstreamReference"]) {
        const rel = source?.[key]
        if (typeof rel !== "string" || !rel) continue
        check(fs.existsSync(path.join(ocDir, rel)), `layerSources.${layer}.${key} missing: ${rel}`)
      }
    }
  }
}

const ocTuiSrc = fs.readFileSync(path.join(ocDir, "src", "tui.tsx"), "utf8")
const ocTuiThemeSrc = fs.readFileSync(path.join(ocDir, "src", "tui", "theme.ts"), "utf8")
check(/slash:\s*\{\s*name:\s*"purge",\s*arguments:\s*true\s*\}/.test(ocTuiSrc), "opencode tui.tsx must register client-side /purge slash command")
check(ocTuiThemeSrc.includes('typeof v.toInts === "function"'), "opencode tui/theme.ts must support OpenTUI RGBA theme objects")
check(/function themeColor[\s\S]*?const native = firstToken/.test(ocTuiThemeSrc), "opencode tui/theme.ts must prefer native context.theme tokens over fallback palette")

// Ensure gui/purge-core.js loads cleanly via CommonJS require.
const require = createRequire(import.meta.url)
try {
  const cjsCore = require(path.join(ocDir, "gui", "purge-core.js"))
  check(typeof cjsCore.buildViewModel === "function", "gui/purge-core.js must export buildViewModel")
  check(typeof cjsCore.translate === "function", "gui/purge-core.js must export translate")
} catch (error) {
  failures.push(`gui/purge-core.js cannot be required: ${error.message}`)
}

// Check zero third-party runtime imports in the built package.
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g
const ALLOWED_TUI_HOST_IMPORTS = new Set(["solid-js", "@opentui/solid"])
const ALLOWED_GUI_HOST_IMPORTS = new Set(["@opencode/plugin", "@opencode/ui"])
for (const file of walkFiles(path.join(ocDir, "src"), /\.(js|mjs|ts|tsx)$/)) {
  const isTui = /\.(ts|tsx)$/.test(file)
  const text = fs.readFileSync(file, "utf8")
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1]
    if (spec.startsWith("node:") || spec.startsWith("bun:") || spec.startsWith(".")) continue
    if (isTui && ALLOWED_TUI_HOST_IMPORTS.has(spec)) continue
    failures.push(`third-party import "${spec}" in dist/opencode-purge/${path.relative(ocDir, file)}`)
  }
}
for (const file of walkFiles(path.join(ocDir, "gui"), /\.js$/)) {
  const text = fs.readFileSync(file, "utf8")
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1]
    if (spec.startsWith(".") || ALLOWED_GUI_HOST_IMPORTS.has(spec)) continue
    failures.push(`third-party import "${spec}" in dist/opencode-purge/${path.relative(ocDir, file)}`)
  }
}

// 5. Residual v1 symbol check + clean-room check across packages/ and scripts/.
const BANNED_V1 = new RegExp(
  [
    "promptMode",
    "nativeInstructions",
    "highRiskPolicy",
    "excludeSessions",
    "budgetGuard",
    "payloadShape",
    "hostPrompt",
    "native-prompt",
    "after_provider" + "_response",
    "before_provider" + "_request",
    "exports/",
    "defaults\\.json",
  ].join("|"),
)
const FORBIDDEN_CLEANROOM = [["tuo", "Pzf"].join("")]
const SELF = fileURLToPath(import.meta.url)

const scanFiles = [
  ...walkFiles(path.join(ROOT, "packages"), /\.(js|mjs|cjs|ts|tsx|json|html|toml)$/),
  ...walkFiles(path.join(ROOT, "scripts"), /\.(js|mjs)$/),
  path.join(ROOT, "schema", "purge.schema.json"),
].filter((f) => f !== SELF)

for (const file of scanFiles) {
  const text = fs.readFileSync(file, "utf8")
  if (BANNED_V1.test(text)) {
    failures.push(`residual v1 symbol found in ${path.relative(ROOT, file)}`)
  }
  for (const word of FORBIDDEN_CLEANROOM) {
    if (text.includes(word)) failures.push(`clean-room violation "${word}" in ${path.relative(ROOT, file)}`)
  }
}

if (failures.length > 0) {
  console.error("[verify] FAILED")
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}

console.log(
  `[verify] OK (${scanFiles.length} source files scanned; version=${unifiedVersion} for opencode-purge; prompts verified)`,
)
