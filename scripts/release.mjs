#!/usr/bin/env node
// Safe build, verify, pack, and npm publish helper for dist/opencode-purge/.
//
// Usage:
//   node scripts/release.mjs --dry-run                 # full check + npm publish --dry-run
//   node scripts/release.mjs                           # full check + npm publish --access public
//   node scripts/release.mjs --tag next --provenance   # publish dist-tag with provenance

import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DIST_PKG_DIR = path.join(ROOT, "dist", "opencode-purge")

function runNpm(args, { cwd = ROOT } = {}) {
  const npmCli = process.env.npm_execpath
  const res =
    npmCli && npmCli.endsWith(".js")
      ? spawnSync(process.execPath, [npmCli, ...args], { cwd, stdio: "inherit", shell: false })
      : spawnSync("npm", args, { cwd, stdio: "inherit", shell: process.platform === "win32" })
  if (res.error) throw res.error
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const provenance = args.includes("--provenance") || process.env.GITHUB_ACTIONS === "true"
const skipCheck = args.includes("--skip-check")
const tagIdx = args.indexOf("--tag")
const distTag = tagIdx >= 0 ? String(args[tagIdx + 1] ?? "").trim() : ""

if (tagIdx >= 0 && !distTag) {
  console.error("[release] --tag requires a value (e.g. latest or next)")
  process.exit(1)
}

if (!skipCheck) {
  runNpm(["run", "check"])
  runNpm(["run", "build:check"])
} else {
  runNpm(["run", "build"])
}

const distPkgPath = path.join(DIST_PKG_DIR, "package.json")
if (!fs.existsSync(distPkgPath)) {
  console.error("[release] dist/opencode-purge/package.json missing")
  process.exit(1)
}
const distPkg = JSON.parse(fs.readFileSync(distPkgPath, "utf8"))
if (distPkg.private === true) {
  console.error("[release] refusing to publish: dist/opencode-purge/package.json has private=true")
  process.exit(1)
}

const publishArgs = ["publish", "--access", "public"]
if (distTag) publishArgs.push("--tag", distTag)
if (provenance && !dryRun) publishArgs.push("--provenance")
if (dryRun) publishArgs.push("--dry-run")

console.log(`[release] ${dryRun ? "dry-run" : "publishing"} ${distPkg.name}@${distPkg.version} from dist/opencode-purge`)
runNpm(publishArgs, { cwd: DIST_PKG_DIR })
