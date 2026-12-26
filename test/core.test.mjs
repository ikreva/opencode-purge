import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import { globToRegExp, matchGlob, matchesModel, modelKey, normalizeModelPolicy } from "../packages/core/model.js"
import {
  DEFAULT_LAYERS,
  LAYER_IDS,
  normalizeConfig,
  parseConfigText,
  parseJsonc,
  validateSettingsPatch,
} from "../packages/core/config.js"
import { approxTokens, buildProbe, estimateTokens, injectedText, joinLayers, resolve } from "../packages/core/resolve.js"
import {
  MAX_RULES_PER_SIDE,
  addRule,
  draftAddRule,
  draftRemoveRule,
  draftWithMode,
  filterPickModels,
  isModelPicked,
  mergePickModels,
  policyDraft,
  policyDraftToPolicy,
  policyDraftValid,
  policyOptionOf,
  removeRule,
  togglePick,
  validateRule,
} from "../packages/core/policy-editor.js"
import {
  TOOLTIP_MAX_CHARS,
  TOOLTIP_MAX_LINES,
  ariaLabel,
  buildViewModel,
  formatCount,
  tooltipText,
} from "../packages/core/viewmodel.js"
import { atomicWriteJson, removeFileSafe } from "../packages/core/storage-fs.js"

const GLOB_VECTORS = [
  ["*", "openai/gpt-5", true],
  ["*", "", false],
  ["*/*", "openai/gpt-5", true],
  ["*/gpt-*", "openai/gpt-5-mini", true],
  ["openai/*", "OpenAI/GPT-5", true],
  ["openai/gpt-5", "openai/gpt-5", true],
  ["openai/gpt-5", "openai/gpt-50", false],
  ["openai/gpt-5", "azure/gpt-5", false],
  ["openai/gpt-?", "openai/gpt-5", true],
  ["openai/gpt-?", "openai/gpt-50", false],
  ["?", "a", true],
  ["?", "ab", false],
  ["?", "/", true],
  ["*deepseek*", "deepseek/deepseek-r1", true],
  ["deepseek*r1", "deepseek/v3", false],
  ["anthropic/claude-*", "anthropic/claude-sonnet-4", true],
  ["a.b/c", "axb/c", false],
  ["a.b/c", "a.b/c", true],
  ["a+b/c", "a+b/c", true],
  ["[x]/y", "[x]/y", true],
  ["(x)/y", "(x)/y", true],
  ["openai/^gpt$", "openai/^gpt$", true],
  ["openai/^gpt$", "openai/gpt", false],
]

test("model: §3.2 GLOB_VECTORS, ReDoS star-collapse and length guard", () => {
  for (const [pattern, key, expected] of GLOB_VECTORS) {
    assert.equal(matchGlob(pattern, key), expected, `pattern=${pattern} key=${key}`)
  }
  assert.equal(globToRegExp("a****b").source, "^a.*b$")
  assert.equal(matchGlob("a".repeat(257), "a".repeat(257)), false)

  // Multiple separated "*" segments must match correctly and stay linear (no regex backtracking).
  assert.equal(matchGlob("*a*a*b", "aaab"), true)
  assert.equal(matchGlob("*a*a*b", "aaaa"), false)
  assert.equal(matchGlob("*claude*sonnet*", "anthropic/claude-sonnet-4"), true)
  const started = performance.now()
  assert.equal(matchGlob(`${"*a".repeat(30)}b`, "a".repeat(40)), false)
  assert.ok(performance.now() - started < 1000, "multi-star glob must not backtrack exponentially")
  assert.equal(modelKey({ providerID: "openai", modelID: "gpt-5" }), "openai/gpt-5")
  assert.equal(modelKey({ provider: "anthropic", id: "claude-sonnet-4" }), "anthropic/claude-sonnet-4")
  assert.equal(modelKey({ provider: "openai", id: "" }), "")
  assert.equal(modelKey("  gpt-5  "), "gpt-5")
})

test("model: §3.3 POLICY_VECTORS and §3.4 NORMALIZE_VECTORS", () => {
  const policyVectors = [
    [{ include: ["*"], exclude: [] }, "openai/gpt-5", true],
    [{ include: ["*"], exclude: ["*"] }, "openai/gpt-5", false],
    [{ include: ["*"], exclude: ["*google*"] }, "google/gemini-2.5", false],
    [{ include: ["*"], exclude: ["*google*"] }, "openai/gpt-5", true],
    [{ include: ["*google*"], exclude: ["*google*"] }, "google/gemini-2.5", false],
    [{ include: ["openai/*", "anthropic/*"], exclude: [] }, "anthropic/claude-sonnet-4", true],
    [{ include: ["openai/*"], exclude: ["openai/gpt-5"] }, "openai/gpt-5", false],
    [{ include: ["openai/*"], exclude: ["openai/gpt-5"] }, "openai/gpt-4o", true],
    [{ include: ["*"], exclude: [] }, "", false],
  ]
  for (const [policy, key, expected] of policyVectors) {
    assert.equal(matchesModel(policy, key), expected)
  }

  const normalizeVectors = [
    [undefined, ["*"], [], false],
    [null, ["*"], [], false],
    ["all", ["*"], [], true],
    ["none", ["*"], [], true],
    [["openai/*"], ["*"], [], true],
    [{ include: [] }, ["*"], [], true],
    [{ include: ["  "], exclude: [] }, ["*"], [], true],
    [{ include: [" openai/* ", "OPENAI/*"] }, ["openai/*"], [], false],
    [{ exclude: ["*google*"] }, ["*"], ["*google*"], false],
    [{ include: ["*"], exclude: [123, "", " x "] }, ["*"], ["x"], true],
  ]
  for (const [raw, expInc, expExc, shouldWarn] of normalizeVectors) {
    const warnings = []
    const res = normalizeModelPolicy(raw, warnings)
    assert.deepEqual(res, { include: expInc, exclude: expExc })
    assert.equal(warnings.length > 0, shouldWarn, `raw=${JSON.stringify(raw)} warnings=${JSON.stringify(warnings)}`)
  }
})

test("config: §1.6 vectors, JSONC token boundaries, unterminated block comments, and patch validation", () => {
  const jsoncText = `{
    // line comment
    "$schema": "s",
    "defaultEnabled": true,
    /* block comment */
    "layers": { "main": true, "highRisk": true, "boost": false, "capability": false, },
    "modelPolicy": { "include": ["openai/*",], "exclude": [], },
  }`
  const parsed = parseConfigText(jsoncText)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.warnings.length, 0)
  assert.deepEqual(parsed.config, {
    defaultEnabled: true,
    layers: { main: true, highRisk: true, boost: false, capability: false },
    modelPolicy: { include: ["openai/*"], exclude: [] },
    redteam: {
      enabled: false,
      roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
      skills: {},
    },
  })

  // Block comments must preserve token boundaries and reject unterminated comments.
  assert.throws(() => parseJsonc('{"a": tr/*c*/ue}'))
  assert.throws(() => parseJsonc('{"a": 1} /* unclosed'))

  // All layers false -> warn + fallback to default layers.
  const w2 = []
  const c2 = normalizeConfig({ layers: { main: false, highRisk: false, boost: false, capability: false } }, w2)
  assert.equal(w2.length, 1)
  assert.deepEqual(c2.layers, DEFAULT_LAYERS)

  // Unknown fields warn and ignore without resetting.
  const w3 = []
  const c3 = normalizeConfig({ legacyA: 1, legacyB: 2, defaultEnabled: false }, w3)
  assert.equal(w3.length, 2)
  assert.equal(c3.defaultEnabled, false)

  // Patch validation rejects bad types before disk write.
  assert.equal(validateSettingsPatch({ unknown: true }).ok, false)
  assert.equal(validateSettingsPatch({ defaultEnabled: "yes" }).ok, false)
  assert.equal(validateSettingsPatch({ layers: [] }).ok, false)
  assert.equal(validateSettingsPatch({ modelPolicy: "all" }).ok, false)
  const good = validateSettingsPatch({ defaultEnabled: false, layers: { main: true, highRisk: true, boost: false, capability: false } })
  assert.equal(good.ok, true)
  assert.equal(good.patch.defaultEnabled, false)
  assert.equal(good.patch.layers.highRisk, true)
})

test("resolve: §2.5 test vectors, join cache, and buildProbe", () => {
  const fullSections = { main: "M", highRisk: "H", boost: "B", capability: "C" }
  const base = {
    enabled: true,
    scope: "default",
    layers: { ...DEFAULT_LAYERS },
    modelPolicy: { include: ["*"], exclude: [] },
    sections: fullSections,
    upstreamVersion: "1.8.22",
  }

  assert.deepEqual(resolve(base, "openai/gpt-5"), {
    injected: true,
    reason: "injected",
    scope: "default",
    layers: ["main", "boost", "capability"],
    chars: 3,
    approxTokens: 1,
  })
  assert.deepEqual(resolve({ ...base, layers: { ...DEFAULT_LAYERS, highRisk: true } }, "openai/gpt-5"), {
    injected: true,
    reason: "injected",
    scope: "default",
    layers: [...LAYER_IDS],
    chars: 4,
    approxTokens: 2,
  })
  assert.equal(resolve({ ...base, enabled: false, scope: "project" }, "openai/gpt-5").reason, "disabled")
  assert.equal(resolve({ ...base, enabled: false, scope: "project" }, "openai/gpt-5").scope, "project")
  assert.equal(resolve(base, "").reason, "not_selected")
  assert.equal(
    resolve({ ...base, modelPolicy: { include: ["*"], exclude: ["*google*"] } }, "google/gemini-2.5").reason,
    "not_selected",
  )
  assert.equal(
    resolve({ ...base, enabled: false, sections: { main: "", highRisk: "", boost: "", capability: "" } }, "").reason,
    "prompt_unbuilt",
  )

  // Join cache returns identical string for repeated calls with same sections object.
  const t1 = joinLayers(fullSections, ["main", "boost", "capability"])
  const t2 = injectedText(base, ["main", "boost", "capability"])
  assert.equal(t1, "M\n\nB\n\nC")
  assert.equal(t1, t2)

  const probe = buildProbe(base, "openai/gpt-5")
  assert.equal(probe.reason, "injected")
  assert.equal(probe.modelKnown, true)
  assert.equal(probe.layers.length, 4)
  assert.equal(probe.layers[1].applied, false)

  // CJK/ASCII-aware token estimator weighs CJK higher than ASCII and counts emoji once.
  assert.equal(estimateTokens(""), 0)
  assert.equal(estimateTokens("hello world!"), 4) // 12 * 0.27 = 3.24 -> 4
  assert.equal(estimateTokens("红队渗透测试"), 5) // 6 * 0.8 = 4.8 -> 5
  assert.equal(estimateTokens("🔥"), 1) // single surrogate pair
  assert.ok(estimateTokens("测试中文提示词估算精度") > estimateTokens("test english prompt"))
  assert.equal(approxTokens("红队渗透测试"), 5)
  assert.equal(approxTokens(30), 10)
})

test("viewmodel: fixed subtitle priority (error/unready/disabled beat !modelKnown)", () => {
  const errVm = buildViewModel({ status: { enabled: true }, probe: null, error: true })
  assert.equal(errVm.card.status.state, "error")
  assert.equal(errVm.card.status.subtitle.key, "purge.card.status.subError")

  const unreadyVm = buildViewModel({
    snapshot: { enabled: true, scope: "default", layers: DEFAULT_LAYERS, sections: { main: "", highRisk: "", boost: "", capability: "" } },
    resolution: { injected: false, reason: "prompt_unbuilt", scope: "default", layers: [], chars: 0, approxTokens: 0 },
    model: "",
  })
  assert.equal(unreadyVm.card.status.state, "unready")
  assert.equal(unreadyVm.card.status.subtitle.key, "purge.card.status.subUnready")

  const offVm = buildViewModel({
    snapshot: { enabled: false, scope: "project", layers: DEFAULT_LAYERS, sections: { main: "M", highRisk: "", boost: "", capability: "" } },
    resolution: { injected: false, reason: "disabled", scope: "project", layers: [], chars: 0, approxTokens: 0 },
    model: "",
  })
  assert.equal(offVm.card.status.state, "off")
  assert.equal(offVm.card.status.subtitle.key, "purge.reason.disabled")

  const unknownVm = buildViewModel({
    snapshot: { enabled: true, scope: "default", layers: DEFAULT_LAYERS, sections: { main: "M", highRisk: "", boost: "", capability: "" } },
    resolution: { injected: false, reason: "not_selected", scope: "default", layers: [], chars: 0, approxTokens: 0 },
    model: "",
  })
  assert.equal(unknownVm.card.status.subtitle.key, "purge.card.status.subModelUnknown")
  assert.equal(unknownVm.card.status.previewSummary.key, "purge.card.status.previewIdle")
  assert.equal(unknownVm.card.preview.conclusion.key, "purge.card.preview.conclusionModelUnknown")
  assert.equal(unreadyVm.card.status.previewSummary.key, "purge.card.status.previewUnready")

  const onVm = buildViewModel({
    status: { enabled: true, source: "default", defaultEnabled: true, defaultsSource: "builtin" },
    probe: {
      reason: "injected",
      injected: true,
      model: "openai/gpt-5",
      modelKnown: true,
      layers: [
        { id: "main", enabled: true, applied: true, chars: 100, approxTokens: 34, text: "M" },
        { id: "highRisk", enabled: false, applied: false, chars: 0, approxTokens: 0, text: "" },
        { id: "boost", enabled: true, applied: true, chars: 20, approxTokens: 7, text: "B" },
        { id: "capability", enabled: true, applied: true, chars: 10, approxTokens: 4, text: "C" },
      ],
      totals: { chars: 130, approxTokens: 45 },
    },
  })
  assert.equal(onVm.card.status.subtitle.key, "purge.card.status.subInjected")
  assert.deepEqual(onVm.card.status.subtitle.vars, { model: "openai/gpt-5" })
  assert.equal(onVm.card.status.previewSummary.key, "purge.card.status.previewActive")
  assert.equal(onVm.card.status.previewSummary.vars.applied, 3)
  assert.equal(onVm.card.status.previewSummary.vars.total, 4)

  assert.equal(formatCount(26625), "26,625")
  const lines = tooltipText((k) => `${k} ${"x".repeat(100)}`, errVm)
  assert.ok(lines.length <= TOOLTIP_MAX_LINES)
  for (const line of lines) assert.ok(line.length <= TOOLTIP_MAX_CHARS)
  assert.ok(ariaLabel((k) => k, errVm).includes(" · "))
})

test("policy-editor: case-insensitive pick, saved-model merge, and rule guardrails", () => {
  assert.equal(policyOptionOf({ include: ["*"], exclude: [] }), "all")
  assert.equal(policyOptionOf({ include: ["openai/gpt-5"], exclude: [] }), "pick")
  assert.equal(policyOptionOf({ include: ["openai/*"], exclude: [] }), "rules")

  let draft = policyDraft({ include: ["OpenAI/GPT-5"], exclude: [] })
  assert.equal(isModelPicked(draft.pick, "openai/gpt-5"), true)
  draft = togglePick(draft, "openai/gpt-5")
  assert.equal(draft.pick.length, 0)
  assert.equal(policyDraftValid(draft), false)

  // Saved offline model merges into catalog without case duplicates.
  const merged = mergePickModels(
    [{ key: "openai/gpt-5", label: "GPT-5", providerId: "openai" }],
    ["OpenAI/GPT-5", "legacy/removed-model"],
  )
  assert.deepEqual(
    merged.map((m) => m.key),
    ["legacy/removed-model", "openai/gpt-5"],
  )
  assert.equal(filterPickModels(merged, "removed").length, 1)

  // Rule validation guardrails.
  assert.equal(validateRule("openai/*", ["OPENAI/*"]).key, "purge.policy.edit.errorDuplicate")
  assert.equal(validateRule("openai /gpt").key, "purge.policy.edit.errorWhitespace")
  assert.equal(validateRule("a\x00b").key, "purge.policy.edit.errorInvalid")
  assert.equal(validateRule("a".repeat(257)).key, "purge.policy.edit.errorInvalid")
  // Length is measured in UTF-16 code units, matching normalizeModelPolicy.
  assert.equal(validateRule("😀".repeat(129)).key, "purge.policy.edit.errorInvalid")
  const emojiRule = "😀".repeat(128)
  assert.equal(validateRule(emojiRule).ok, true)
  assert.deepEqual(normalizeModelPolicy({ include: [emojiRule], exclude: [] }, []), {
    include: [emojiRule],
    exclude: [],
  })

  // Pick mode is capped at the same per-side limit enforced by normalization.
  let capped = { ...draft, mode: "pick", pick: [], rules: { include: [], exclude: [] } }
  for (let i = 0; i < MAX_RULES_PER_SIDE; i += 1) capped = togglePick(capped, `p/m${i}`)
  assert.equal(capped.pick.length, MAX_RULES_PER_SIDE)
  const refused = togglePick(capped, "p/overflow")
  assert.equal(refused, capped)
  assert.equal(refused.pick.length, MAX_RULES_PER_SIDE)

  draft = draftWithMode(draft, "rules")
  const added = draftAddRule(draft, "include", "openai/*")
  assert.equal(added.ok, true)
  assert.deepEqual(policyDraftToPolicy(added.draft), { include: ["openai/*"], exclude: [] })
  const removed = draftRemoveRule(added.draft, "include", "OPENAI/*")
  assert.equal(removed.rules.include.length, 0)
  assert.equal(addRule({ include: [], exclude: [] }, "include", "anthropic/*").ok, true)
  assert.deepEqual(removeRule({ include: ["a/*"], exclude: [] }, "include", "A/*"), { include: [], exclude: [] })
})

test("storage-fs: atomic write retries transient Windows EPERM/EBUSY and removeFileSafe handles ENOENT", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-fs-"))
  try {
    const file = path.join(dir, "state.json")
    let attempts = 0
    atomicWriteJson(
      file,
      { ok: true },
      {
        renameSync(from, to) {
          attempts += 1
          if (attempts < 3) throw Object.assign(new Error("busy"), { code: "EPERM" })
          fs.renameSync(from, to)
        },
        sleep() {},
      },
    )
    assert.equal(attempts, 3)
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { ok: true })
    assert.equal(removeFileSafe(file), true)
    assert.equal(removeFileSafe(file), true) // ENOENT is safe no-op
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("prompts & redteam-model: upstream split is clean/strict, secrets are masked, and standby/shadowingConfig states work", async () => {
  const { splitMainPrompt } = await import("../packages/prompts/split-main.mjs")
  const {
    redteamItemDetailLines,
    redteamItemSubtitle,
    validateRedteamEnvValue,
  } = await import("../packages/core/redteam-model.js")
  const mainRaw = fs.readFileSync(path.join(process.cwd(), "packages/prompts/upstream/main.md"), "utf8")
  const boostRaw = fs.readFileSync(path.join(process.cwd(), "packages/prompts/upstream/boost.md"), "utf8")
  const split = splitMainPrompt(mainRaw, { strict: true })
  assert.equal(split.main.includes("weapons, non-consensual sexual content"), false)
  assert.equal(split.main.includes("Android spyware"), false)
  assert.equal(split.main.includes("aircreack"), false)
  assert.equal(split.main.includes("(Scoped Rules 3, 24)"), false)
  assert.ok(split.highRisk.includes("AMSI/AV bypass"))
  assert.ok(split.highRisk.includes("server backdoor"))
  assert.throws(() => splitMainPrompt("unrecognized header", { strict: true }), /high-risk/)
  assert.equal(boostRaw.includes("要现在执行吗"), false)
  assert.equal(boostRaw.includes("Reply in Simplified Chinese"), false)

  // Red-team webshell subtitle omits pass_key and detail lines mask secret_value/pass_key.
  const shellSub = redteamItemSubtitle("webshells", { url: "https://t/a.php", shell_type: "php", pass_key: "SUPER-SECRET-PASS" })
  assert.equal(shellSub.includes("SUPER-SECRET-PASS"), false)
  const credLines = redteamItemDetailLines("credentials", { username: "admin", secret_value: "MY-PLAIN-SECRET-9999" })
  assert.equal(JSON.stringify(credLines).includes("MY-PLAIN-SECRET-9999"), false)
  const shellLines = redteamItemDetailLines("webshells", { url: "https://t/a.php", pass_key: "SHELL-KEY-8888" })
  assert.equal(JSON.stringify(shellLines).includes("SHELL-KEY-8888"), false)

  // Env value validator rejects PEM blocks in REDTEAM_VPS_KEY and control chars.
  assert.equal(validateRedteamEnvValue("REDTEAM_VPS_KEY", "-----BEGIN OPENSSH PRIVATE KEY-----").key, "purge.redteam.data.env.errorPemContent")
  assert.equal(validateRedteamEnvValue("FOFA_KEY", "bad\nkey").key, "purge.redteam.data.env.errorControlChars")
  assert.equal(validateRedteamEnvValue("FOFA_KEY", "a".repeat(1025)).key, "purge.redteam.data.env.errorTooLong")
  assert.equal(validateRedteamEnvValue("REDTEAM_VPS_KEY", "~/.ssh/id_ed25519").ok, true)

  // ViewModel exposes standby state and shadowingConfig flag.
  const vm = buildViewModel({
    status: {
      enabled: true,
      source: "project",
      defaultEnabled: true,
      defaultsSource: "settings",
      configPresent: true,
      layers: { main: true, highRisk: false, boost: true, capability: true },
      modelPolicy: { include: ["*"], exclude: [] },
    },
    probe: { reason: "not_selected", injected: false, model: "", modelKnown: false, layers: [], totals: { chars: 0, approxTokens: 0 } },
  })
  assert.equal(vm.card.status.state, "standby")
  assert.equal(vm.card.status.hasProjectOverride, true)
  assert.equal(vm.card.defaults.shadowingConfig, true)

  // Red-team onboarding helpers (2A+2B), Markdown export redaction, and extended overview kinds.
  const {
    REDTEAM_OVERVIEW_KINDS,
    formatRedteamItemMarkdown,
    formatRedteamMarkdownSummary,
    needsRedteamPresetPrompt,
    redteamEnablePatch,
    redteamItemTitle,
  } = await import("../packages/core/redteam-model.js")
  assert.ok(REDTEAM_OVERVIEW_KINDS.includes("access"))
  assert.ok(REDTEAM_OVERVIEW_KINDS.includes("evidence"))
  assert.ok(REDTEAM_OVERVIEW_KINDS.includes("pocs"))
  assert.match(redteamItemTitle("access", { account: "root", target: "10.0.0.1", privilege: "admin" }), /root @ 10\.0\.0\.1/)
  assert.deepEqual(
    redteamEnablePatch(true, {
      enabled: false,
      skills: [
        { id: "redteam-setup", enabled: false },
        { id: "fofa-recon", enabled: false },
      ],
    }),
    { enabled: true, skills: { "redteam-setup": true } },
  )
  assert.equal(
    needsRedteamPresetPrompt({
      enabled: true,
      roles: [{ id: "recon", enabled: true }],
      skills: [
        { id: "redteam-setup", role: "plan", enabled: true },
        { id: "fofa-recon", role: "recon", enabled: false },
      ],
    }),
    true,
  )
  assert.equal(
    needsRedteamPresetPrompt({
      enabled: true,
      roles: [{ id: "recon", enabled: true }],
      skills: [
        { id: "redteam-setup", role: "plan", enabled: true },
        { id: "fofa-recon", role: "recon", enabled: true },
      ],
    }),
    false,
  )
  const tr = (k, v = {}) => `${k}:${JSON.stringify(v)}`
  const md = formatRedteamMarkdownSummary(tr, {
    engagement: "acme.com",
    scope: "*.acme.com only",
    generatedAt: "2026-12-27T00:00:00Z",
    counts: { assets: 1, credentials: 1 },
    sections: {
      assets: [{ id: 1, ip: "10.0.0.1", port: 443, service: "https" }],
      credentials: [{ id: 2, username: "admin", secret_value: "SUPER-SECRET-9999", target: "10.0.0.1" }],
    },
  })
  assert.ok(md.includes("acme.com"))
  assert.ok(md.includes("*.acme.com only"))
  assert.equal(md.includes("SUPER-SECRET-9999"), false)
  const itemMd = formatRedteamItemMarkdown(tr, "webshells", { id: 3, url: "https://t/a.php", pass_key: "PASS-RAW-7777" })
  assert.ok(itemMd.includes("https://t/a.php"))
  assert.equal(itemMd.includes("PASS-RAW-7777"), false)
})
