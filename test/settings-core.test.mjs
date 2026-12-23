import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import core from "../src/settings-core.js"
import { renderCjs } from "../scripts/build-settings-core.mjs"

const STATUS = {
  enabled: true,
  source: "project",
  excluded: false,
  matched: true,
  ready: true,
  model: "agent-plan/deepseek-v4.1-flash-1214",
  policy: "all",
  layers: { main: true, boost: false, capability: true },
  prompt: { chars: 35631, approxTokens: 11877, sha256: "abc", capabilityVersion: "1" },
  pluginVersion: "0.10.0",
  upstreamVersion: "1.8.22",
  diagnostics: {
    lastError: null,
    lastAttempt: { reason: "injected", model: "agent-plan/deepseek-v4.1-flash-1214", sections: 3 },
    native: {
      keptKeys: ["core/date", "core/environment"],
      droppedKeys: ["core/codemode", "core/mcp-guidance", "core/skill-guidance", "core/temp-dir"],
      partCountBefore: 4,
      partCountAfter: 7,
    },
  },
}

test("settings-core: layers toast copy and locale helpers", () => {
  assert.equal(core.resolveLocale("zh-CN"), "zh")
  assert.equal(core.resolveLocale("en-US"), "en")
  assert.equal(core.formatEnabledLayers({ main: true, boost: false, capability: true }), "main, capability")
  assert.equal(core.formatEnabledLayers({ main: false, boost: false, capability: false }), "—")
  const spec = core.toastSpecForEvent("zh", {
    action: "layers",
    layers: { main: true, boost: true, capability: false },
  })
  assert.equal(spec.title, "提示词层已更新")
  assert.equal(spec.message, "当前启用：main, boost")
  assert.equal(spec.variant, "success")
  assert.equal(spec.duration, 4000)
})

test("settings-core: generated Desktop CJS copy is in sync with the ESM source", () => {
  const source = fs.readFileSync(new URL("../src/settings-core.js", import.meta.url), "utf8")
  const generated = fs.readFileSync(new URL("../gui/settings-core.js", import.meta.url), "utf8")
  assert.equal(generated, renderCjs(source))
  assert.match(generated, /AUTO-GENERATED from src\/settings-core\.js/)
})

test("settings-core: buildSettingsView produces shared sections, rows and actions", () => {
  const tr = (key, vars) => core.translate("en", key, vars)
  const view = core.buildSettingsView(STATUS, { t: tr, sessionID: "ses_abc" })
  assert.equal(view.title, "Purge settings")
  assert.deepEqual(
    view.sections.map((section) => section.id),
    ["overview", "general", "session", "models", "layers", "diagnostics"],
  )
  const byId = Object.fromEntries(view.sections.map((section) => [section.id, section]))
  const overview = Object.fromEntries(byId.overview.rows.map((row) => [row.id, row]))
  assert.equal(overview.state.value, "Purge ON · project")
  assert.equal(overview.state.tone, "on")
  assert.equal(overview.source.value, "Project setting")
  assert.equal(overview.model.value, "agent-plan/deepseek-v4.1-flash-1214")
  assert.equal(overview.matched.value, "Matched")

  assert.equal(byId.general.actions[0].id, "toggle-enabled")
  assert.equal(byId.general.actions[0].label, "Disable this project")
  assert.equal(byId.session.rows[0].value, "Injecting")
  assert.equal(byId.session.actions[0].id, "session-toggle")
  assert.equal(byId.session.actions[0].label, "Exclude this session")
  assert.equal(byId.session.actions[0].disabled, false)

  assert.equal(byId.models.rows[0].value, "all")
  assert.deepEqual(byId.models.actions.map((action) => action.id), ["model-all", "model-none", "model-reset"])
  const layers = Object.fromEntries(byId.layers.rows.map((row) => [row.label, row.value]))
  assert.deepEqual(layers, { main: "On", boost: "Off", capability: "On" })
  assert.deepEqual(
    byId.layers.actions.map((action) => [action.id, action.label]),
    [
      ["layer-main", "Disable main"],
      ["layer-boost", "Enable boost"],
      ["layer-capability", "Disable capability"],
      ["layers-reset", "Reset layers to configured defaults"],
    ],
  )
  const diagnostics = Object.fromEntries(byId.diagnostics.rows.map((row) => [row.id, row.value]))
  assert.equal(diagnostics.reason, "injected")
  assert.match(diagnostics.native, /core\/date, core\/environment/)
  assert.match(diagnostics.native, /4→7/)
  assert.equal(diagnostics["last-error"], "None")
  assert.match(diagnostics.upstream, /1\.8\.22 · 35631 chars · v0\.10\.0/)
})

test("settings-core: buildSettingsView disables session actions without a sessionID", () => {
  const tr = (key, vars) => core.translate("en", key, vars)
  const view = core.buildSettingsView({ ...STATUS, enabled: false, source: "default", model: "", matched: false }, { t: tr })
  const byId = Object.fromEntries(view.sections.map((section) => [section.id, section]))
  assert.equal(byId.overview.rows.find((row) => row.id === "state").value, "Purge OFF")
  assert.equal(byId.overview.rows.find((row) => row.id === "matched").value, "No model observed yet")
  assert.equal(byId.general.actions[0].label, "Enable this project")
  assert.equal(byId.session.rows[0].value, "No session bound")
  assert.equal(byId.session.actions[0].disabled, true)
})

test("settings-core: actionRequest maps every settings action to a server RPC", () => {
  const status = { enabled: false, excluded: false, layers: { main: true, boost: false, capability: true } }
  assert.deepEqual(core.actionRequest("toggle-enabled", status, "ses_1"), {
    method: "setEnabled",
    input: { enabled: true, sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("session-toggle", status, "ses_1"), {
    method: "exclude",
    input: { sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("session-toggle", { ...status, excluded: true }, "ses_1"), {
    method: "include",
    input: { sessionID: "ses_1" },
  })
  assert.equal(core.actionRequest("session-toggle", status, undefined), null)
  assert.deepEqual(core.actionRequest("model-all", status, "ses_1"), {
    method: "setModelPolicy",
    input: { include: ["*"], exclude: [], sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("model-none", status, undefined), {
    method: "setModelPolicy",
    input: { include: [], exclude: [] },
  })
  assert.deepEqual(core.actionRequest("model-reset", status, "ses_1"), {
    method: "resetModelPolicy",
    input: { sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("layer-main", status, "ses_1"), {
    method: "setLayers",
    input: { main: false, sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("layer-boost", status, "ses_1"), {
    method: "setLayers",
    input: { boost: true, sessionID: "ses_1" },
  })
  assert.deepEqual(core.actionRequest("layer-capability", status, undefined), {
    method: "setLayers",
    input: { capability: false },
  })
  assert.deepEqual(core.actionRequest("layers-reset", status, "ses_1"), {
    method: "resetLayers",
    input: { sessionID: "ses_1" },
  })
  assert.equal(core.actionRequest("nope", status, "ses_1"), null)
})

test("settings-core: settingsToastAction maps RPC payload to semantic toast action", () => {
  assert.equal(core.settingsToastAction("toggle-enabled", { enabled: true }), "enabled")
  assert.equal(core.settingsToastAction("toggle-enabled", { enabled: false }), "disabled")
  assert.equal(core.settingsToastAction("session-toggle", { excluded: true }), "excluded")
  assert.equal(core.settingsToastAction("session-toggle", { excluded: false }), "included")
  assert.equal(core.settingsToastAction("model-all", {}), "models")
  assert.equal(core.settingsToastAction("model-reset", {}), "models")
  assert.equal(core.settingsToastAction("layer-main", {}), "layers")
  assert.equal(core.settingsToastAction("layers-reset", {}), "layers")
  assert.equal(core.settingsToastAction("unknown", {}), "status")
})
