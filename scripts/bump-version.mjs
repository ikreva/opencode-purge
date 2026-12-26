#!/usr/bin/env node
// Synchronize the unified version across root package.json and the OpenCode adapter.
//
// Usage:
//   node scripts/bump-version.mjs          # sync root version to all adapters
//   node scripts/bump-version.mjs 1.2.0    # update root + all adapters to 1.2.0

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"))
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8")
}

const rootPkgPath = path.join(ROOT, "package.json")
const rootPkg = readJson(rootPkgPath)
const nextVersion = process.argv[2] ? String(process.argv[2]).trim() : String(rootPkg.version ?? "").trim()

if (!SEMVER_RE.test(nextVersion)) {
  console.error(`[bump-version] invalid semver: "${nextVersion}"`)
  process.exit(1)
}

const jsonTargets = [
  "package.json",
  "packages/adapter-opencode/package.json",
]

for (const rel of jsonTargets) {
  const full = path.join(ROOT, rel)
  const doc = readJson(full)
  doc.version = nextVersion
  writeJson(full, doc)
}

const tomlPath = path.join(ROOT, "packages", "adapter-opencode", "gui", "plugin.toml")
const toml = fs.readFileSync(tomlPath, "utf8")
const updatedToml = toml.replace(/^version\s*=\s*"[^"]*"/m, `version = ${JSON.stringify(nextVersion)}`)
if (updatedToml === toml && !new RegExp(`^version\\s*=\\s*"${nextVersion.replace(/\./g, "\\.")}"`, "m").test(toml)) {
  console.error("[bump-version] failed to update gui/plugin.toml version")
  process.exit(1)
}
fs.writeFileSync(tomlPath, updatedToml, "utf8")

console.log(`[bump-version] synced version ${nextVersion} across root and opencode-purge`)
