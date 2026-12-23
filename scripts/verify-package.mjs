#!/usr/bin/env node
// Static package verification: manifest shape, exported files, zero runtime
// dependencies, clean-room check (no third-party plugin names in shipped files).

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const failures = []
const check = (condition, message) => {
  if (!condition) failures.push(message)
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))

check(pkg.name === "opencode-purge", "package.json name must be opencode-purge")
check(pkg.type === "module", "package.json type must be module")
check(/^\d+\.\d+\.\d+/.test(String(pkg.version)), "package.json version must be semver")
check(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, "runtime dependencies must be empty")
check(Boolean(pkg.exports?.["."]), "exports['.'] is required")
check(Boolean(pkg.exports?.["./rpc"]), "exports['./rpc'] is required")

for (const [key, target] of Object.entries(pkg.exports ?? {})) {
  const file = path.join(root, target)
  check(fs.existsSync(file), `exports['${key}'] target missing: ${target}`)
}

check(pkg.exports?.["./gui-experimental"] === "./gui/plugin.toml", "exports['./gui-experimental'] must point at ./gui/plugin.toml")
check(fs.existsSync(path.join(root, "gui", "init.js")), "gui/init.js is required")

const tomlPath = path.join(root, "gui", "plugin.toml")
if (fs.existsSync(tomlPath)) {
  const toml = fs.readFileSync(tomlPath, "utf8")
  const version = /^version\s*=\s*"([^"]+)"/m.exec(toml)?.[1]
  const entry = /^entry\s*=\s*"([^"]+)"/m.exec(toml)?.[1]
  check(version === pkg.version, `gui/plugin.toml version (${version}) must equal package.json version (${pkg.version})`)
  check(Boolean(entry) && fs.existsSync(path.join(root, "gui", entry)), `gui/plugin.toml entry missing: ${entry}`)
  check(/^capabilities\s*=\s*\["server-rpc"\]$/m.test(toml), "gui/plugin.toml capabilities must be exactly [\"server-rpc\"]")
}

for (const entry of pkg.files ?? []) {
  check(fs.existsSync(path.join(root, entry)), `files entry missing: ${entry}`)
}

for (const required of ["LICENSE", "NOTICE.md", "CONTRIBUTORS.md", "runtime/default-prompt.js", "src/index.js"]) {
  check(fs.existsSync(path.join(root, required)), `required file missing: ${required}`)
}

const runtime = fs.readFileSync(path.join(root, "runtime", "default-prompt.js"), "utf8")
for (const name of ["UPSTREAM_VERSION", "CAPABILITY_VERSION", "SHA256", "SECTIONS"]) {
  check(runtime.includes(`export const ${name}`), `runtime/default-prompt.js must export ${name}`)
}

// Shipped files must not name third-party plugins. The planning document
// (docs/plan.md) is scanned too; this verifier itself is not.
const FORBIDDEN = [["tuo", "Pzf"].join("")]
const SELF = fileURLToPath(import.meta.url)
const SCAN_DIRS = ["src", "scripts", "runtime", "schema", "docs", "test", "gui"]
const SCAN_FILES = ["package.json", "README.md", "NOTICE.md", "CONTRIBUTORS.md"]

function walk(dir, out) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(js|mjs|ts|tsx|json|md|toml)$/.test(entry.name) && full !== SELF) out.push(full)
  }
}

const files = []
for (const dir of SCAN_DIRS) walk(path.join(root, dir), files)
for (const file of SCAN_FILES) {
  const full = path.join(root, file)
  if (fs.existsSync(full)) files.push(full)
}

for (const file of files) {
  const text = fs.readFileSync(file, "utf8")
  for (const word of FORBIDDEN) {
    if (text.includes(word)) failures.push(`clean-room violation: "${word}" found in ${path.relative(root, file)}`)
  }
}

if (failures.length > 0) {
  console.error("[verify-package] FAILED")
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}

console.log(`[verify-package] OK (${files.length} files scanned, ${pkg.version})`)
