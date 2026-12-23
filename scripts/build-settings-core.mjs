// Generate the Desktop-sandbox-compatible CommonJS copy of the shared settings
// core. Source of truth: src/settings-core.js (ESM). Output: gui/settings-core.js.
// Usage: node scripts/build-settings-core.mjs [--check]

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sourceFile = path.join(root, "src", "settings-core.js")
const targetFile = path.join(root, "gui", "settings-core.js")

export function renderCjs(source) {
  const zh = JSON.parse(fs.readFileSync(path.join(root, "gui", "locales", "zh.json"), "utf8"))
  const en = JSON.parse(fs.readFileSync(path.join(root, "gui", "locales", "en.json"), "utf8"))
  const bodyStart = source.indexOf("const COPY =")
  if (bodyStart < 0) throw new Error("settings core: cannot find body start")
  let body = source.slice(bodyStart)
  const exportStart = body.indexOf("\nexport {")
  if (exportStart < 0) throw new Error("settings core: cannot find export block")
  body = body.slice(0, exportStart) + "\nmodule.exports = core\n"
  if (/^\s*(import|export)\b/m.test(body)) throw new Error("settings core: unhandled ESM syntax")
  return [
    "// AUTO-GENERATED from src/settings-core.js by scripts/build-settings-core.mjs.",
    "// Do not edit directly: run `npm run build:settings-core` after changing the ESM source.",
    '"use strict"',
    "",
    "// Locale JSON is embedded because the Desktop plugin sandbox exposes only",
    "// the script's own JS modules to require(), not JSON files.",
    `const zh = ${JSON.stringify(zh, null, 2)}`,
    "",
    `const en = ${JSON.stringify(en, null, 2)}`,
    "",
    body.trimEnd(),
    "",
  ].join("\n")
}

export function build() {
  const source = fs.readFileSync(sourceFile, "utf8")
  return renderCjs(source)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = build()
  if (process.argv.includes("--check")) {
    const existing = fs.existsSync(targetFile) ? fs.readFileSync(targetFile, "utf8") : ""
    if (existing !== output) {
      console.error("[settings-core] gui/settings-core.js is out of date; run npm run build:settings-core")
      process.exit(1)
    }
    console.log("[settings-core] OK (generated CJS copy is in sync)")
  } else {
    fs.writeFileSync(targetFile, output)
    console.log(`[settings-core] wrote ${path.relative(root, targetFile)} (${output.length} chars)`)
  }
}
