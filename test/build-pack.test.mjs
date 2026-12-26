import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { buildAll } from "../scripts/build.mjs"

test("build: opencode-purge dist is self-contained, versioned, and hash-stable", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-build-"))
  try {
    const built = buildAll({ distRoot: tmp })
    assert.equal(built.opencode.sha256, "575869b652a93d7028336cb9453166c9e38c08b2676cfa7ac7b9c35793aab6d3")
    const distPkg = JSON.parse(fs.readFileSync(path.join(built.opencodeDir, "package.json"), "utf8"))
    assert.equal(distPkg.version, built.version)
    assert.equal(distPkg.private, undefined)
    assert.ok(fs.existsSync(path.join(built.opencodeDir, "runtime", "default-prompt.js")))
    assert.ok(fs.existsSync(path.join(built.opencodeDir, "gui", "purge-core.js")))
    assert.ok(fs.existsSync(path.join(built.opencodeDir, "src", "tui.tsx")))
    assert.ok(fs.existsSync(path.join(built.opencodeDir, "prompt-manifest.json")))
    assert.equal(fs.existsSync(path.join(built.opencodeDir, "commands.js")), false)
    assert.equal(built.opencode.ready, true)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
