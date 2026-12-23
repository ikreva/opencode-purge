#!/usr/bin/env node
// Bump package.json version and keep gui/plugin.toml in sync.
// Usage: node scripts/bump-version.mjs [--root <dir>] [--part minor|patch|major]
// Prints the new version to stdout.

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const args = process.argv.slice(2)
const valueOf = (flag, fallback) => {
  const index = args.indexOf(flag)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}
const root = valueOf("--root", path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."))
const part = valueOf("--part", "minor")

const pkgPath = path.join(root, "package.json")
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
const [major, minor, patch] = String(pkg.version).split("-")[0].split(".").map(Number)

let next
if (part === "major") next = `${major + 1}.0.0`
else if (part === "patch") next = `${major}.${minor}.${patch + 1}`
else next = `${major}.${minor + 1}.0`

pkg.version = next
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8")

const tomlPath = path.join(root, "gui", "plugin.toml")
if (fs.existsSync(tomlPath)) {
  const toml = fs.readFileSync(tomlPath, "utf8")
  fs.writeFileSync(tomlPath, toml.replace(/^version\s*=\s*"[^"]*"/m, `version = "${next}"`), "utf8")
}

console.log(next)
