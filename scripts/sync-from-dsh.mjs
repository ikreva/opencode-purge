#!/usr/bin/env node
// Sync prompt assets from kingcharleslzy-ai/dsh-purge.
// Usage: node scripts/sync-from-dsh.mjs [--root <dir>] [--from <fixture dir>]
//        [--tag v1.8.22] [--commit <sha>] [--force] [--dry-run]

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { runSync } from "./lib/sync.mjs"

const args = process.argv.slice(2)
const valueOf = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : null
}
const has = (flag) => args.includes(flag)

const root = valueOf("--root")
  ? path.resolve(valueOf("--root"))
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function writeOutputs(result) {
  if (!process.env.GITHUB_OUTPUT) return
  const lines = [
    `changed=${result.changed}`,
    `publish=${result.publish}`,
    `tag=${result.tag}`,
    `commit=${result.commit}`,
  ]
  fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n", "utf8")
}

try {
  const result = await runSync({
    root,
    from: valueOf("--from") ? path.resolve(valueOf("--from")) : null,
    tag: valueOf("--tag"),
    commit: valueOf("--commit"),
    force: has("--force"),
    dryRun: has("--dry-run"),
    log: (message) => console.log(`[sync] ${message}`),
  })
  writeOutputs(result)
  console.log(`[sync] done changed=${result.changed} publish=${result.publish}`)
} catch (error) {
  console.error(`[sync] failed: ${error?.message ?? error}`)
  process.exit(1)
}
