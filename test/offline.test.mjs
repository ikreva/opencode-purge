import { blockNetwork } from "./no-network.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { loadConfig, parseJsonc } from "../src/config.js"
import { matchesModel, normalizePolicy, describePolicy, modelKey } from "../src/model.js"
import { applySystemSections } from "../src/native-prompt.js"
import { createState, projectHash } from "../src/state.js"
import { createPlugin } from "../src/plugin.js"
import { PurgeRpc } from "../src/rpc.js"
import { errorMessage } from "../src/copy.js"
import { createFakeCtx, fireContext, runCommand, callRpc } from "./fixtures/fake-ctx.mjs"
import { FIXTURE_PROMPT, UNBUILT_PROMPT, INSTRUCTIONS_PART } from "./fixtures/prompt.mjs"

blockNetwork()

const TEST_CONFIG = path.join(os.tmpdir(), "opencode-purge-test-none.jsonc")
process.env.OPENCODE_PURGE_CONFIG = TEST_CONFIG
try {
  fs.unlinkSync(TEST_CONFIG)
} catch {}

const ENV = { OPENCODE_PURGE_CONFIG: TEST_CONFIG }

async function setup(overrides = {}, prompt = FIXTURE_PROMPT) {
  const fake = createFakeCtx(overrides)
  const plugin = createPlugin({ version: "0.8.0-test", prompt })
  const dispose = await plugin.setup(fake.ctx)
  return { ...fake, plugin, dispose }
}

test("jsonc: comments, trailing commas, and strings containing //", () => {
  const text = `{
    // line comment
    "url": "http://example.com/a//b", /* block */
    "list": [1, 2,],
  }`
  assert.deepEqual(parseJsonc(text), { url: "http://example.com/a//b", list: [1, 2] })
})

test("config: defaults <- file <- options, validation warnings", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-cfg-"))
  const file = path.join(dir, "purge.jsonc")
  fs.writeFileSync(
    file,
    `{
      // comment
      "defaultEnabled": true,
      "layers": { "boost": false, },
      "modelPolicy": "all",
    }`,
  )
  const merged = loadConfig({ options: { layers: { capability: false } }, filePath: file, env: ENV })
  assert.deepEqual(merged.warnings, [])
  assert.equal(merged.config.defaultEnabled, true)
  assert.equal(merged.config.defaultEnabledSet, true)
  assert.equal(merged.config.layers.main, true)
  assert.equal(merged.config.layers.boost, false)
  assert.equal(merged.config.layers.capability, false)
  assert.deepEqual(merged.config.modelPolicy, { include: ["*"], exclude: [] })

  const bad = loadConfig({
    options: { nope: 1, layers: { main: "yes" } },
    filePath: path.join(dir, "missing.jsonc"),
    env: ENV,
  })
  assert.ok(bad.warnings.some((w) => w.includes('unknown key "nope"')))
  assert.ok(bad.warnings.some((w) => w.includes("layers.main")))
  assert.equal(bad.config.layers.main, true)
})

test("config: invalid jsonc falls back to defaults with a warning", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-cfg-bad-"))
  const file = path.join(dir, "purge.jsonc")
  fs.writeFileSync(file, "{ not json")
  const result = loadConfig({ options: {}, filePath: file, env: ENV })
  assert.ok(result.warnings.some((w) => w.includes("E_CONFIG_INVALID")))
  assert.equal(result.config.defaultEnabled, false)
})

test("model policy: globs, excludes, describe", () => {
  const policy = normalizePolicy({ include: ["deepseek/*"], exclude: ["deepseek/deepseek-reasoner"] })
  assert.equal(matchesModel(policy, { providerID: "deepseek", id: "deepseek-chat" }), true)
  assert.equal(matchesModel(policy, { providerID: "deepseek", id: "deepseek-reasoner" }), false)
  assert.equal(matchesModel(policy, { providerID: "openai", id: "gpt-5" }), false)
  assert.equal(matchesModel(normalizePolicy("all"), { providerID: "any", id: "model" }), true)
  assert.equal(matchesModel(normalizePolicy("none"), { providerID: "any", id: "model" }), false)
  assert.equal(modelKey({ providerID: "deepseek", id: "deepseek-chat" }), "deepseek/deepseek-chat")
  assert.equal(describePolicy(normalizePolicy("all")), "all")
  assert.equal(describePolicy(normalizePolicy("none")), "none")
  assert.equal(describePolicy(policy), "include=deepseek/* exclude=deepseek/deepseek-reasoner")
})

test("native prompt: drops core identity sources, keeps date/environment and non-core", () => {
  const system = [structuredClone(INSTRUCTIONS_PART), { type: "text", text: "other" }]
  const report = {}
  applySystemSections(system, ["MAIN", "", "CAP"], report)
  assert.equal(system[0].text, "DATE\n\nENV\n\nAGENTS")
  assert.equal(system[1].text, "other")
  assert.deepEqual(system.slice(2), [
    { type: "text", text: "MAIN" },
    { type: "text", text: "CAP" },
  ])
  assert.equal(report.systemIsArray, true)
  assert.equal(report.partCountBefore, 2)
  assert.equal(report.filteredParts, 1)
  assert.deepEqual(report.keptKeys, ["core/date", "core/environment", "project/agents"])
  assert.deepEqual(report.droppedKeys, ["core/identity"])
  assert.equal(report.appendedSections, 2)
  assert.deepEqual(report.appendedLengths, [4, 3])
  assert.equal(report.partCountAfter, 4)
  assert.equal(report.parts[0].instructionsType, "array")
  assert.deepEqual(report.parts[0].instructionsKeys, ["core/identity", "core/date", "core/environment", "project/agents"])
  assert.equal(report.partChanges[0].beforeCount, 4)
  assert.equal(report.partChanges[0].afterCount, 3)
})

test("injector: off by default, native system untouched", async () => {
  const { ctx } = await setup()
  const event = await fireContext(ctx)
  assert.deepEqual(event.system, [{ type: "text", text: "native" }])
})

test("injector: on + matched injects layers in order and filters native instructions", async () => {
  const { ctx } = await setup()
  await runCommand(ctx, "on")
  const event = await fireContext(ctx, {
    system: [structuredClone(INSTRUCTIONS_PART), { type: "text", text: "keep-me" }],
  })
  assert.equal(event.system[0].text, "DATE\n\nENV\n\nAGENTS")
  assert.equal(event.system[1].text, "keep-me")
  assert.deepEqual(event.system.slice(2), [
    { type: "text", text: "MAIN SECTION" },
    { type: "text", text: "BOOST SECTION" },
    { type: "text", text: "CAPABILITY SECTION" },
  ])
  const status = await callRpc(ctx, "status", { sessionID: "ses_1234567890abcdef" })
  assert.equal(status.enabled, true)
  assert.equal(status.model, "deepseek/deepseek-chat")
  assert.equal(status.matched, true)
  assert.equal(status.diagnostics.lastError, null)
  assert.equal(status.diagnostics.lastAttempt.reason, "injected")
  assert.equal(status.diagnostics.lastAttempt.sections, 3)
  assert.equal(status.diagnostics.native.filteredParts, 1)
  assert.deepEqual(status.diagnostics.native.droppedKeys, ["core/identity"])
  assert.deepEqual(status.diagnostics.native.keptKeys, ["core/date", "core/environment", "project/agents"])
})

test("layers: disabling boost removes it", async () => {
  const { ctx } = await setup({ options: { layers: { boost: false } } })
  await runCommand(ctx, "on")
  const event = await fireContext(ctx)
  const texts = event.system.map((part) => part.text)
  assert.ok(texts.includes("MAIN SECTION"))
  assert.ok(!texts.includes("BOOST SECTION"))
  assert.ok(texts.includes("CAPABILITY SECTION"))
})

test("exclude/include are per session", async () => {
  const { ctx } = await setup()
  await runCommand(ctx, "on")
  await runCommand(ctx, "exclude")
  const excluded = await fireContext(ctx, { sessionID: "ses_1234567890abcdef" })
  assert.ok(!excluded.system.some((part) => part.text === "MAIN SECTION"))
  const other = await fireContext(ctx, { sessionID: "ses_other_session" })
  assert.ok(other.system.some((part) => part.text === "MAIN SECTION"))
  await runCommand(ctx, "include")
  const restored = await fireContext(ctx, { sessionID: "ses_1234567890abcdef" })
  assert.ok(restored.system.some((part) => part.text === "MAIN SECTION"))
})

test("model policy: unmatched models are not injected; /purge models changes policy", async () => {
  const { ctx } = await setup()
  await runCommand(ctx, "on")
  await runCommand(ctx, "models only openai/*")
  const ds = await fireContext(ctx)
  assert.ok(!ds.system.some((part) => part.text === "MAIN SECTION"))
  const oa = await fireContext(ctx, { model: { providerID: "openai", id: "gpt-5" } })
  assert.ok(oa.system.some((part) => part.text === "MAIN SECTION"))
  await runCommand(ctx, "models reset")
  const again = await fireContext(ctx)
  assert.ok(again.system.some((part) => part.text === "MAIN SECTION"))
})

test("unknown command emits an error event with E_BAD_COMMAND", async () => {
  const { ctx } = await setup()
  await runCommand(ctx, "bogus")
  const last = ctx.rpc.events.at(-1)
  assert.equal(last.name, "status")
  assert.equal(last.data.action, "error")
  assert.equal(last.data.code, "E_BAD_COMMAND")
  assert.ok(errorMessage("E_BAD_COMMAND").length > 0)
})

test("status --json runs without throwing", async () => {
  const { ctx } = await setup()
  await runCommand(ctx, "status --json")
  const last = ctx.rpc.events.at(-1)
  assert.equal(last.data.action, "status")
})

test("unbuilt prompt is never injected", async () => {
  const { ctx } = await setup({}, UNBUILT_PROMPT)
  await runCommand(ctx, "on")
  const event = await fireContext(ctx)
  assert.deepEqual(event.system, [{ type: "text", text: "native" }])
})

test("state: project scope, global default, corrupt state", async () => {
  const fake0 = createFakeCtx()
  const state0 = await createState(fake0.ctx, { prompt: FIXTURE_PROMPT, env: ENV })
  assert.equal(state0.snapshot().enabled, false)
  assert.equal(state0.snapshot().source, "default")

  const fake1 = createFakeCtx({ options: { defaultEnabled: true } })
  const state1 = await createState(fake1.ctx, { prompt: FIXTURE_PROMPT, env: ENV })
  assert.equal(state1.snapshot().enabled, true)
  assert.equal(state1.snapshot().source, "global-default")
  await state1.setEnabled(false)
  assert.equal(state1.snapshot().enabled, false)
  assert.equal(state1.snapshot().source, "project")

  const fake2 = createFakeCtx()
  const key = `project.${projectHash(fake2.ctx)}.state`
  fake2.store.set(key, "garbage")
  const state2 = await createState(fake2.ctx, { prompt: FIXTURE_PROMPT, env: ENV })
  const snap = state2.snapshot()
  assert.equal(snap.enabled, false)
  assert.ok(snap.stateWarnings.some((w) => w.includes("E_STATE_CORRUPT")))
})

test("rpc: status/toggle/exclude/include/setEnabled and event payloads", async () => {
  const { ctx } = await setup()
  const initial = await callRpc(ctx, "status", {})
  assert.equal(initial.enabled, false)
  assert.equal(initial.pluginVersion, "0.8.0-test")
  assert.equal(initial.upstreamVersion, "test-1")
  assert.equal(initial.policy, "all")
  assert.equal(initial.config.valid, true)

  const toggled = await callRpc(ctx, "toggle", {})
  assert.equal(toggled.enabled, true)
  assert.equal(ctx.rpc.events.at(-1).data.action, "enabled")

  const excluded = await callRpc(ctx, "exclude", { sessionID: "ses_abc" })
  assert.equal(excluded.excluded, true)
  const included = await callRpc(ctx, "include", { sessionID: "ses_abc" })
  assert.equal(included.excluded, false)

  const disabled = await callRpc(ctx, "setEnabled", { enabled: false })
  assert.equal(disabled.enabled, false)
  assert.equal(ctx.rpc.events.at(-1).data.action, "disabled")
})

test("rpc: contract shape", () => {
  assert.equal(PurgeRpc.id, "opencode-purge")
  for (const name of ["status", "toggle", "setEnabled", "exclude", "include"]) {
    assert.equal(PurgeRpc.methods[name].input.type, "object")
    assert.equal(PurgeRpc.methods[name].output.type, "object")
  }
  assert.equal(PurgeRpc.events.status.schema.type, "object")
})

test("commands: falls back to opencode-purge when purge is already registered", async () => {
  const fake = createFakeCtx({ commands: [{ name: "purge", description: "builtin purge" }] })
  const plugin = createPlugin({ version: "0.8.0-test", prompt: FIXTURE_PROMPT })
  const dispose = await plugin.setup(fake.ctx)
  assert.equal(fake.ctx.command._added[0].name, "opencode-purge")
  await runCommand(fake.ctx, "status")
  assert.equal(fake.ctx.rpc.events.at(-1).data.action, "status")
  await dispose()
})

test("dispose unregisters hooks and stops injection", async () => {
  const { ctx, dispose } = await setup()
  await runCommand(ctx, "on")
  const hook = ctx.session._hooks.get("context")
  await dispose()
  const event = { sessionID: "ses_x", system: [] }
  await hook(event)
  assert.deepEqual(event.system, [])
})
