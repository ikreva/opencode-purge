#!/usr/bin/env node
// CLI wrapper around scripts/lib/build.mjs.
// Usage: node scripts/build-default-prompt.mjs [--root <dir>]

import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildPrompt } from "./lib/build.mjs"

const args = process.argv.slice(2)
const rootIndex = args.indexOf("--root")
const root =
  rootIndex >= 0 && args[rootIndex + 1]
    ? path.resolve(args[rootIndex + 1])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const result = buildPrompt(root)
console.log(
  `[build-prompt] ready=${result.ready} upstream=${result.upstreamVersion} chars=${result.chars} sha256=${result.sha256.slice(0, 12)}`,
)
