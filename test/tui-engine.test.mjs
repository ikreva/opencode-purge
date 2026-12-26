import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

import {
  appendPickQuery,
  backspacePickQuery,
  buildMainRows,
  buildPolicyRows,
  buildPreviewRows,
  buildRedteamConfigRows,
  buildRedteamRows,
  clipParts,
  layoutForWidth,
  normalizeModelCatalog,
  policyWindowFor,
  sanitizeText,
  selectionAfterKey,
  truncatePlain,
  tuiFallbackPalette,
  visibleWidth,
} from "../packages/core/tui-engine.js"
import { createTuiTheme } from "../packages/adapter-opencode/src/tui/theme.ts"
import {
  REDTEAM_PRESETS,
  buildRedteamGroups,
  buildViewModel,
  formatEngagementName,
  formatEnvTemplate,
  formatMissingToolsReport,
  formatMissingToolsSummary,
  formatPlatformSummary,
  formatRedteamRolesSummary,
  groupMissingTools,
  normalizeRedteamEnvStatus,
  normalizeRedteamList,
  normalizeRedteamOverview,
  redteamGroupTogglePatch,
  redteamItemTitle,
  redteamPageInfo,
  redteamPresetPatch,
  requiredRedteamCommands,
  requiredRedteamEnvKeys,
  scopeEnvCommands,
  scopeEnvSpecs,
  sortEngagementsForDisplay,
  validateEngagementName,
} from "../packages/core/viewmodel.js"

test("tui-engine: Unicode width handles CJK, emoji, ZWJ, flags, variation selectors, and combining marks", () => {
  assert.equal(visibleWidth("Purge"), 5)
  assert.equal(visibleWidth("主提示词"), 8)
  assert.equal(visibleWidth("👨‍👩‍👧‍👦"), 2)
  assert.equal(visibleWidth("🇨🇳"), 2)
  assert.equal(visibleWidth("e\u0301"), 1)
  assert.equal(sanitizeText("a\x1b[31mb\tc\nd"), "a[31mb c d")
  assert.equal(truncatePlain("主提示词测试文本", 7), "主提示…")
  assert.equal(visibleWidth(truncatePlain("主提示词测试文本", 7)), 7)})

test("tui-engine: layout, row building, preview sub-screen, auto-save policy rows, windowing, and selection wrap", () => {
  assert.equal(layoutForWidth(140).width, 120)
  assert.equal(layoutForWidth(120).width, 120)
  assert.equal(layoutForWidth(120).framed, true)
  assert.equal(layoutForWidth(80).width, 80)
  assert.equal(layoutForWidth(42).framed, false)
  assert.equal(tuiFallbackPalette(false).accent, "#a798d7")
  assert.equal(tuiFallbackPalette(true).accent, "#6e52b5")
  assert.equal(tuiFallbackPalette(false).border, "#49525c")
  assert.equal(tuiFallbackPalette(true).border, "#c8d1da")

  const vm = buildViewModel({
    status: { enabled: true, source: "default", defaultEnabled: true, defaultsSource: "settings" },
    probe: {
      reason: "injected",
      injected: true,
      model: "openai/gpt-5",
      modelKnown: true,
      layers: [{ id: "main", enabled: true, applied: true, chars: 10, approxTokens: 4, text: "MAIN BODY" }],
      totals: { chars: 10, approxTokens: 4 },
    },
  })
  const rows = buildMainRows(vm, (k) => k)
  assert.equal(rows.some((r) => r.id === "follow"), false)
  assert.equal(rows.some((r) => r.id === "preview-refresh"), false)
  assert.equal(rows[0].id, "status-preview")
  assert.equal(rows[1].id, "reset-defaults")
  assert.equal(rows[2].id, "default-enabled")
  assert.equal(selectionAfterKey(rows, "status-preview", "up"), "close")
  assert.equal(selectionAfterKey(rows, "close", "down"), "status-preview")

  const pRows = buildPreviewRows(vm, "main", (k) => k)
  assert.equal(pRows[0].id, "preview:back")
  assert.equal(pRows[1].id, "preview:refresh")
  const mainLayerRow = pRows.find((r) => r.id === "preview:layer:main")
  assert.ok(mainLayerRow)
  assert.equal(mainLayerRow.parts?.[0]?.tone, "success")
  assert.ok(mainLayerRow.label.includes("purge.card.preview.collapse"))

  const catalog = normalizeModelCatalog({
    data: [
      { providerID: "openai", id: "gpt-5", name: "GPT-5" },
      { providerID: "openai", id: "disabled-model", enabled: false },
      ...Array.from({ length: 12 }, (_, i) => ({ providerID: "z", id: `m-${String(i).padStart(2, "0")}` })),
    ],
  })
  assert.equal(catalog.some((m) => m.key.includes("disabled-model")), false)

  let draft = { mode: "pick", pick: ["openai/gpt-5"], rules: { include: [], exclude: [] }, query: "" }
  const policyRows = buildPolicyRows(draft, catalog, (k) => k)
  assert.equal(policyRows[0].id, "policy:back")
  assert.equal(policyRows.some((r) => r.kind === "apply" || r.kind === "cancel"), false)
  const win = policyWindowFor(policyRows, "policy:model:z/m-09", 8)
  assert.equal(win.visibleIds.length, 8)
  assert.ok(win.range.includes("/ 13"))

  draft = appendPickQuery(draft, "gpt")
  assert.equal(draft.query, "gpt")
  draft = backspacePickQuery(draft)
  assert.equal(draft.query, "gp")})

test("tui/theme: supports nested and flat OpenCode theme tokens, light/dark detection, and selected row contrast", () => {
  const nestedTheme = createTuiTheme({
    themeMode: "light",
    theme: {
      text: { base: "#1f2328", muted: "#59636e", feedback: { success: { base: "#1a7f37" } } },
      border: { subtle: "#d0d7de", active: "#0969da" },
      background: { base: "#ffffff", raised: { high: "#eaeef2", base: "#f6f8fa" } },
    },
  })
  assert.equal(nestedTheme.themeIsLight(), true)
  assert.equal(nestedTheme.borderColor(), "#d0d7de")
  assert.equal(nestedTheme.activeBorderColor(), "#0969da")
  assert.equal(nestedTheme.selectedBg(), "#eaeef2")
  assert.equal(nestedTheme.selectedFg(), "#1f2328")
  assert.equal(nestedTheme.toneColor("success"), "#1a7f37")

  // Flat OpenCode TUI theme.json tokens (RGBA objects + strings) work natively without falling back.
  const rgba = (r, g, b) => ({ toInts: () => [r, g, b, 255] })
  const flatDark = createTuiTheme({
    theme: {
      background: rgba(16, 18, 22),
      backgroundPanel: rgba(24, 28, 34),
      backgroundElement: rgba(34, 40, 48),
      text: "#e6edf3",
      textMuted: "#8b949e",
      borderSubtle: "#30363d",
      borderActive: "#58a6ff",
      accent: "#79c0ff",
      success: "#3fb950",
      warning: "#d29922",
      error: "#f85149",
    },
  })
  assert.equal(flatDark.themeIsLight(), false)
  assert.equal(flatDark.baseColor(), "#e6edf3")
  assert.equal(flatDark.mutedColor(), "#8b949e")
  assert.equal(flatDark.borderColor(), "#30363d")
  assert.equal(flatDark.activeBorderColor(), "#58a6ff")
  assert.deepEqual(flatDark.selectedBg().toInts(), [34, 40, 48, 255])
  assert.ok(flatDark.contrastRatio(flatDark.selectedFg(), flatDark.selectedBg()) >= 3.0)
  assert.equal(flatDark.toneColor("success"), "#3fb950")

  // Poorly configured selectedListItemText that matches selectedBg is rejected by the contrast guard.
  const lowContrast = createTuiTheme({
    themeMode: "dark",
    theme: {
      backgroundElement: "#22262c",
      selectedListItemText: "#262a30",
      text: "#f0f6fc",
    },
  })
  assert.equal(lowContrast.selectedFg(), "#f0f6fc")})

test("tui-engine: red-team data rows cover nav, tabs, filter, list, pagination and detail marker", () => {
  const vm = buildViewModel({
    status: { enabled: true, source: "default", defaultEnabled: true, defaultsSource: "settings" },
    probe: { reason: "injected", injected: true, model: "openai/gpt-5", modelKnown: true, layers: [], totals: { chars: 10, approxTokens: 4 } },
  })
  const mainRows = buildMainRows(vm, (k) => k)
  assert.ok(mainRows.some((row) => row.id === "redteam-data" && row.kind === "redteamData"))

  const model = {
    loaded: true,
    kind: "assets",
    query: "",
    filterEditing: false,
    detailId: "2",
    engagement: "eng-a",
    counts: { assets: 25, vulns: 1, credentials: 0, webshells: 0, tunnels: 0, chain: 2 },
    list: {
      kind: "assets",
      items: [
        { id: 1, ip: "10.0.0.5", port: 6379, title: "redis" },
        { id: 2, ip: "10.0.0.6", port: 8080, title: "console" },
      ],
      total: 25,
      limit: 20,
      offset: 0,
    },
    totalUnfiltered: 25,
  }
  const showVars = (key, vars) => `${key}:${JSON.stringify(vars ?? {})}`
  const rows = buildRedteamRows(model, showVars)
  assert.equal(rows[0].kind, "redteamBack")
  assert.ok(rows.some((row) => row.id === "redteam:engage:switch" && row.inlineGroup === "redteam:nav"))
  assert.ok(rows.some((row) => row.id === "redteam:export" && row.inlineGroup === "redteam:nav"))
  assert.equal(rows.filter((row) => row.kind === "redteamTab").length, 9)
  assert.ok(rows.some((row) => row.id === "redteam:tab:assets" && row.label.startsWith("●") && row.inlineGroup === "redteam:tabs"))
  assert.ok(rows.some((row) => row.id === "redteam:tab:pocs" && row.inlineGroup === "redteam:tabs"))
  assert.ok(rows.some((row) => row.id === "redteam:filter"))
  assert.equal(rows.find((row) => row.id === "redteam:item:2").label.startsWith("▸ "), true)
  assert.ok(rows.some((row) => row.id === "redteam:detail:copy" && row.kind === "redteamCopyDetail"))
  // 2D horizontal/vertical navigation: Left/Right cycles within inline button bar, Up/Down steps between bars/rows.
  assert.equal(selectionAfterKey(rows, "redteam:tab:assets", "right"), "redteam:tab:vulns")
  assert.equal(selectionAfterKey(rows, "redteam:tab:assets", "left"), "redteam:tab:pocs")
  assert.equal(selectionAfterKey(rows, "redteam:tab:assets", "down"), "redteam:filter")
  assert.equal(selectionAfterKey(rows, "redteam:tab:vulns", "up"), "redteam:back")
  assert.equal(selectionAfterKey(rows, "redteam:back", "right"), "redteam:engage:switch")
  assert.equal(selectionAfterKey(rows, "redteam:filter", "right"), "redteam:filter")
  assert.equal(rows.find((row) => row.id === "redteam:item:1").label.startsWith("▸ "), false)
  assert.ok(rows.some((row) => row.id === "redteam:page:info" && row.interactive === false))
  assert.equal(rows.find((row) => row.id === "redteam:page:prev").disabled, true)
  assert.equal(rows.find((row) => row.id === "redteam:page:next").disabled, false)
  // Arrow navigation skips non-interactive info rows.
  assert.equal(selectionAfterKey(rows, "redteam:item:2", "down"), "redteam:detail:copy")
  assert.equal(selectionAfterKey(rows, "redteam:detail:copy", "down"), "redteam:page:prev")
  assert.equal(selectionAfterKey(rows, "redteam:page:prev", "up"), "redteam:detail:copy")

  // Empty state is explicit and filter label shows typed query both while editing and after committing.
  const empty = buildRedteamRows(
    { ...model, detailId: null, query: "zz", filterEditing: true, totalUnfiltered: 25, list: { ...model.list, items: [], total: 0 } },
    showVars,
  )
  assert.ok(empty.some((row) => row.id === "redteam:filter" && row.label.includes("zz")))
  assert.ok(empty.some((row) => row.id === "redteam:empty" && row.interactive === false && row.label.startsWith("purge.redteam.data.filterEmpty")))
  assert.equal(selectionAfterKey(empty, "redteam:filter", "down"), "redteam:back")
  const committedFilter = buildRedteamRows(
    {
      ...model,
      detailId: null,
      query: "redis",
      filterEditing: false,
      totalUnfiltered: 25,
      env: {
        env: {
          FOFA_KEY: { configured: true, source: "ui", preview: "ab12••••ef90" },
          REDTEAM_VPS_HOST: { configured: true, source: "ui", preview: "203.0.113.10" },
          REDTEAM_VPS_USER: { configured: false, source: "none", preview: "" },
          REDTEAM_VPS_KEY: { configured: false, source: "none", preview: "" },
          PURGE_TOOLS_DIR: { configured: false, source: "none", preview: "" },
          WORDLISTS_DIR: { configured: false, source: "none", preview: "" },
        },
      },
      redteam: {
        enabled: true,
        roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
        skills: { "fofa-recon": true, "passive-recon": true },
      },
    },
    showVars,
  )
  assert.ok(committedFilter.some((row) => row.id === "redteam:filter" && row.label.includes("redis") && row.label.includes("[f / Esc]")))
  assert.ok(committedFilter.some((row) => row.id === "redteam:env:roles" && row.kind === "redteamConfigOpen" && row.section === "envRoles"))
  assert.ok(committedFilter.some((row) => row.id === "redteam:env:scope" && row.kind === "redteamEnvScope" && row.section === "envScope"))
  assert.equal(committedFilter.filter((row) => row.kind === "redteamEnvItem").length, 2)
  assert.ok(committedFilter.some((row) => row.id === "redteam:env:fofa" && row.label.includes("ab12••••ef90")))
  assert.equal(committedFilter.some((row) => row.id === "redteam:env:vps-host"), false)

  // Mode-off parity with Desktop GUI: exposes Enable Now + Open Settings only.
  const modeOffRows = buildRedteamRows({ ...model, redteam: { enabled: false } }, showVars)
  assert.deepEqual(
    modeOffRows.map((row) => ({ id: row.id, kind: row.kind, section: row.section })),
    [
      { id: "redteam:enable-now", kind: "redteamEnableNow", section: "modeOff" },
      { id: "redteam:back", kind: "redteamBack", section: "modeOff" },
    ],
  )})

test("tui.tsx + tui/policy-actions.ts + tui/redteam-actions.ts + tui/views.tsx: renders 3-card main view, preview sub-screen, instant-save policy, redteam views, yields KeyLayer, guards dialogs, coalesces event reloads and refreshes on reconnect", () => {
  const controllerSrc = fs.readFileSync(path.join(ROOT, "packages", "adapter-opencode", "src", "tui.tsx"), "utf8")
  const policyActionsSrc = fs.readFileSync(path.join(ROOT, "packages", "adapter-opencode", "src", "tui", "policy-actions.ts"), "utf8")
  const redteamActionsSrc = fs.readFileSync(path.join(ROOT, "packages", "adapter-opencode", "src", "tui", "redteam-actions.ts"), "utf8")
  const combinedControllerSrc = `${controllerSrc}\n${policyActionsSrc}\n${redteamActionsSrc}`
  const viewsSrc = fs.readFileSync(path.join(ROOT, "packages", "adapter-opencode", "src", "tui", "views.tsx"), "utf8")
  assert.match(viewsSrc, /id="opencode-purge-redteam-card"[\s\S]*row\.section === "redteam"/)
  assert.match(viewsSrc, /id="opencode-purge-redteam-config"/)
  assert.match(viewsSrc, /id="opencode-purge-redteam-mode-off"/)
  assert.match(viewsSrc, /id="opencode-purge-preview-page"/)
  assert.match(viewsSrc, /id="opencode-purge-preview-body"/)
  assert.match(viewsSrc, /row\.section === "envRoles"/)
  assert.match(viewsSrc, /row\.section === "envScope"/)
  assert.match(viewsSrc, /purge\.redteam\.data\.engagementSummary/)
  assert.match(viewsSrc, /formatPlatformSummary\(t,\s*env\.platform\)/)
  assert.match(viewsSrc, /formatMissingToolsReport\(t,\s*toolScope\.scopedEnv\)/)
  assert.match(viewsSrc, /scopeEnvCommands\(env,\s*currentModel\(\)\.card\.redteam/)
  assert.match(combinedControllerSrc, /openRedteamConfig\("redteam"\)/)
  assert.match(combinedControllerSrc, /row\.kind === "redteamEnableNow"/)
  assert.match(combinedControllerSrc, /row\.kind === "redteamEnvScope"/)
  assert.match(combinedControllerSrc, /purge\.redteam\.backToData/)
  assert.match(viewsSrc, /dividerColor\(\)/)
  assert.match(viewsSrc, /activeBorderColor\(\)/)
  assert.match(combinedControllerSrc, /async function savePolicyIfValid/)
  assert.match(controllerSrc, /!promptActive\(\)\s*&&\s*!\(screen\(\)\s*===\s*"redteam"[\s\S]*?redteamData\(\)\.filterEditing\)\s*&&\s*!\(screen\(\)\s*===\s*"redteam-config"\s*&&\s*redteamConfig\(\)\.searchEditing\)/)
  assert.match(redteamActionsSrc, /async function switchRedteamEngagement[\s\S]*?setPromptBusy\(true\)[\s\S]*?finally[\s\S]*?setPromptBusy\(false\)/)
  assert.match(redteamActionsSrc, /async function createRedteamEngagement[\s\S]*?setPromptBusy\(true\)[\s\S]*?finally[\s\S]*?setPromptBusy\(false\)/)
  assert.match(redteamActionsSrc, /function scheduleEventReload[\s\S]*?setTimeout\([\s\S]*?loadRedteam\(\{\s*includeEnv:\s*wantEnv\s*\}\)/)
  assert.match(controllerSrc, /on\("server\.connected"[\s\S]*?screen\(\)\s*===\s*"redteam"[\s\S]*?loadRedteam\(\{\s*includeEnv:\s*true\s*\}\)/)
  assert.match(combinedControllerSrc, /function clearRedteamFilter/)
  assert.match(combinedControllerSrc, /function clearRedteamSkillSearch/)
  assert.match(controllerSrc, /key\.ctrl === true && key\.name\?\.toLowerCase\(\) === "u"/)
  assert.match(controllerSrc, /text\.toLowerCase\(\) === "f" \|\| text === "\/"/)})

test("viewmodel: missing tools grouping, localized report formatting and platform env templates", () => {
  const grouped = groupMissingTools(["nmap", "fscan", "hydra", "nuclei", "chisel", "proxychains4"])
  assert.deepEqual(grouped.package, ["nmap", "nuclei"])
  assert.deepEqual(grouped.binary, ["fscan", "chisel"])
  assert.deepEqual(grouped.linuxOnly, ["hydra", "proxychains4"])

  const tr = (key, vars = {}) => `${key}:${JSON.stringify(vars)}`
  const summary = formatMissingToolsSummary(tr, ["nmap", "fscan", "hydra"])
  assert.ok(summary.includes("summaryPackage"))
  assert.ok(summary.includes("summaryBinary"))
  assert.ok(summary.includes("summaryLinuxOnly"))

  const plat = formatPlatformSummary(tr, { runtime: "windows", arch: "x64", bun: true })
  assert.ok(plat.includes("runtime.windows"))
  assert.ok(plat.includes("bunReady"))

  assert.ok(
    formatRedteamRolesSummary(tr, {
      roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true },
      skills: { "fofa-recon": true },
    }).includes("rolesAll"),
  )
  const someRoles = formatRedteamRolesSummary(tr, {
    roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
    skills: { "fofa-recon": true, "lateral-movement": true },
  })
  assert.ok(someRoles.includes("rolesSome"))
  assert.ok(someRoles.includes("purge.redteam.role.recon"))
  assert.ok(someRoles.includes("purge.redteam.role.assess"))
  assert.ok(someRoles.includes('"skillsOn":1'))
  assert.ok(
    formatRedteamRolesSummary(tr, {
      roles: { recon: false, assess: false, "vuln-scan": false, exploit: false, internal: false },
      skills: {},
    }).includes("rolesNone"),
  )

  const report = formatMissingToolsReport(tr, {
    platform: { runtime: "windows" },
    commands: { missing: ["nmap", "fscan", "hydra"] },
  })
  assert.ok(report.includes("nmap"))
  assert.ok(report.includes("fscan"))
  assert.ok(report.includes("hydra"))
  assert.ok(report.includes("guidePackage.windows"))
  assert.ok(report.includes("guideLinuxOnly.windows"))

  assert.equal(formatEnvTemplate({ runtime: "windows" }).includes('$env:FOFA_KEY = ""'), true)
  assert.equal(formatEnvTemplate({ runtime: "linux" }).includes('export FOFA_KEY=""'), true)

  // Dynamic missing-tools scoping by active redteam roles & skills.
  const reconOnly = requiredRedteamCommands({
    enabled: true,
    roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
    skills: { "fofa-recon": true, "passive-recon": true, "lateral-movement": true },
  })
  assert.deepEqual(reconOnly.sort(), ["httpx", "nmap", "python3"])
  const noneNeeded = requiredRedteamCommands({
    enabled: true,
    roles: { recon: false, assess: true, "vuln-scan": false, exploit: false, internal: false },
    skills: { "redteam-setup": true },
  })
  assert.deepEqual(noneNeeded, [])
  const scoped = scopeEnvCommands(
    {
      platform: { runtime: "windows" },
      commands: { present: ["python3"], missing: ["nmap", "httpx", "hydra", "impacket-wmiexec"], total: 5 },
      env: {},
    },
    {
      enabled: true,
      roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
      skills: { "fofa-recon": true },
    },
  )
  assert.equal(scoped.scoped, true)
  assert.equal(scoped.total, 3)
  assert.deepEqual(scoped.missing, ["nmap", "httpx"])
  const full = scopeEnvCommands(
    {
      platform: { runtime: "windows" },
      commands: { present: ["python3"], missing: ["nmap", "httpx", "hydra", "impacket-wmiexec"], total: 5 },
      env: {},
    },
    {
      enabled: true,
      roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
      skills: { "fofa-recon": true },
    },
    { showAll: true },
  )
  assert.equal(full.scoped, false)
  assert.equal(full.missing.length, 4)

  // Dynamic runtime-config scoping: recon-only hides VPS items unless showAll is set.
  const reconEnvKeys = requiredRedteamEnvKeys({
    enabled: true,
    roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
    skills: { "fofa-recon": true, "passive-recon": true, "lateral-movement": true },
  })
  assert.deepEqual(reconEnvKeys, ["FOFA_KEY", "PURGE_TOOLS_DIR"])
  const reconEnvScope = scopeEnvSpecs({
    enabled: true,
    roles: { recon: true, assess: false, "vuln-scan": false, exploit: false, internal: false },
    skills: { "fofa-recon": true },
  })
  assert.equal(reconEnvScope.scoped, true)
  assert.deepEqual(reconEnvScope.specs.map((s) => s.key), ["FOFA_KEY", "PURGE_TOOLS_DIR"])
  assert.equal(scopeEnvSpecs({ roles: { recon: true } }, { showAll: true }).specs.length, 6)})

test("viewmodel + tui-engine: hierarchical red-team groups, presets, search auto-expand, and compact main card", () => {
  const catalog = [
    { id: "redteam-setup", name: "redteam-setup", description: "Setup guide", role: "plan", chars: 300, bytes: 300 },
    { id: "fofa-recon", name: "fofa-recon", description: "FOFA recon", role: "recon", chars: 600, bytes: 600 },
    { id: "nuclei-scan", name: "nuclei-scan", description: "Nuclei templates", role: "vuln-scan", chars: 900, bytes: 900 },
    { id: "suo5-tunnel", name: "suo5-tunnel", description: "SOCKS5 tunnel", role: "internal", chars: 1200, bytes: 1200 },
  ]
  const vm = buildViewModel({
    status: {
      enabled: true,
      source: "default",
      defaultEnabled: true,
      defaultsSource: "settings",
      redteam: {
        enabled: true,
        roles: { recon: true, assess: true, "vuln-scan": true, exploit: true, internal: false },
        skills: { "fofa-recon": true, "suo5-tunnel": true },
      },
      redteamSkills: catalog,
    },
    probe: { reason: "injected", injected: true, model: "openai/gpt-5", modelKnown: true, layers: [], totals: { chars: 10, approxTokens: 4 } },
  })
  const rt = vm.card.redteam
  // Disabled role's skill (suo5-tunnel under internal=false) is excluded from effective totals.
  assert.equal(rt.totals.rolesEnabled, 4)
  assert.equal(rt.totals.rolesTotal, 5)
  assert.equal(rt.totals.enabled, 1)
  assert.equal(rt.totals.skillsTotal, 4)
  assert.equal(rt.totals.chars, 600)

  // Main TUI card stays compact (mode + configure + data = 3 rows, not flat skills/roles).
  const mainRows = buildMainRows(vm, (k) => k)
  const mainRedteam = mainRows.filter((row) => row.section === "redteam")
  assert.deepEqual(mainRedteam.map((row) => row.kind), ["redteamMode", "redteamConfig", "redteamData"])

  // Collapsed by default; disabled role stays collapsed even if expanded flag is true.
  const collapsed = buildRedteamGroups(rt, { expanded: { recon: false, internal: true } })
  assert.equal(collapsed.find((g) => g.id === "recon").expanded, false)
  assert.equal(collapsed.find((g) => g.id === "internal").expanded, false)

  // Search filters visible groups and auto-expands matching enabled groups.
  const searched = buildRedteamGroups(rt, { query: "nuclei" })
  assert.deepEqual(searched.filter((g) => g.visible).map((g) => g.id), ["vuln-scan"])
  assert.equal(searched.find((g) => g.id === "vuln-scan").expanded, true)

  // Presets generate explicit boolean patches so state.setSettings merges cleanly.
  assert.equal(REDTEAM_PRESETS.length, 4)
  const reconPatch = redteamPresetPatch("recon", rt)
  assert.equal(reconPatch.roles.recon, true)
  assert.equal(reconPatch.roles.exploit, false)
  assert.equal(reconPatch.skills["fofa-recon"], true)
  assert.equal(reconPatch.skills["redteam-setup"], true)
  assert.equal(reconPatch.skills["nuclei-scan"], false)
  assert.equal(reconPatch.skills["suo5-tunnel"], false)
  const clearPatch = redteamPresetPatch("clear", rt)
  assert.equal(clearPatch.roles, undefined)
  assert.equal(clearPatch.skills["fofa-recon"], false)
  const bulkPatch = redteamGroupTogglePatch("recon", true, rt)
  assert.deepEqual(bulkPatch.skills, { "fofa-recon": true })

  // TUI config sub-screen rows show presets, search, collapsed groups, and expanded skills.
  const cfgCollapsed = buildRedteamConfigRows(rt, { query: "", expanded: {} }, (k) => k)
  assert.equal(cfgCollapsed.filter((r) => r.kind === "redteamPreset").length, 4)
  assert.equal(cfgCollapsed.some((r) => r.kind === "redteamSkill"), false)
  const cfgExpanded = buildRedteamConfigRows(rt, { query: "", expanded: { recon: true } }, (k) => k)
  assert.equal(cfgExpanded.some((r) => r.id === "redteam-cfg:skill:fofa-recon"), true)
  assert.equal(cfgExpanded.some((r) => r.id === "redteam-cfg:bulk:recon"), true)})

test("viewmodel: red-team overview normalization, pagination, titles and env redaction", () => {
  const overview = normalizeRedteamOverview({
    engagement: "eng-a",
    engagements: [{ id: 1, name: "default", created_at: "t0" }, { id: 2, name: "eng-a", created_at: "t1" }],
    counts: { assets: "3", vulns: 2, credentials: -1, unknown: 99 },
  })
  assert.equal(overview.engagement, "eng-a")
  assert.equal(overview.counts.assets, 3)
  assert.equal(overview.counts.credentials, 0)
  assert.equal(overview.counts.unknown, undefined)
  assert.equal(overview.recent, undefined)
  assert.deepEqual(overview.engagements.map((item) => item.name), ["default", "eng-a"])

  // Target display formatting, sorting (real targets ahead of default), and validation.
  assert.equal(formatEngagementName((k) => k, "default"), "purge.redteam.data.defaultTargetName")
  assert.equal(formatEngagementName((k) => k, "172.16.1.254"), "172.16.1.254")
  assert.deepEqual(
    sortEngagementsForDisplay([{ name: "default" }, { name: "172.16.1.254" }, { name: "example.com" }]).map((x) => x.name),
    ["172.16.1.254", "example.com", "default"],
  )
  assert.equal(validateEngagementName("  ").key, "purge.redteam.data.nameRequired")
  assert.equal(validateEngagementName("DEFAULT").key, "purge.redteam.data.nameReserved")
  assert.equal(validateEngagementName("a\nb").key, "purge.redteam.data.nameInvalid")
  assert.equal(validateEngagementName("x".repeat(81)).key, "purge.redteam.data.nameTooLong")
  assert.equal(validateEngagementName("ENG-A", [{ name: "eng-a" }]).key, "purge.redteam.data.nameDuplicate")
  assert.deepEqual(validateEngagementName(" 10.10.1.0/24 ", [{ name: "default" }]), { ok: true, name: "10.10.1.0/24" })

  const list = normalizeRedteamList({ kind: "assets", engagement: "eng-a", total: 41, limit: 20, offset: 40, items: [{ id: 1 }] }, "assets")
  const page = redteamPageInfo(list)
  assert.equal(page.pageNumber, 3)
  assert.equal(page.totalPages, 3)
  assert.equal(page.hasPrev, true)
  assert.equal(page.hasNext, false)
  assert.equal(page.rangeStart, 41)
  assert.equal(page.rangeEnd, 41)

  assert.equal(redteamItemTitle("assets", { ip: "10.0.0.5", port: 6379, title: "redis", priority: "high" }), "10.0.0.5:6379 · redis · high")
  // Credential titles must not print password/secret_value fields.
  const credTitle = redteamItemTitle("credentials", { id: 2, username: "admin", target: "10.0.0.6", secret_value: "TOPSECRET", password: "TOPSECRET" })
  assert.equal(credTitle.includes("TOPSECRET"), false)
  assert.match(credTitle, /admin @ 10\.0\.0\.6/)

  const env = normalizeRedteamEnvStatus({
    platform: { os: "win32", arch: "x64", bun: true, runtime: "windows", secret: "LEAK1" },
    commands: { present: ["nmap"], missing: ["hydra"], total: 2 },
    hint: "hint",
    env: {
      FOFA_KEY: { configured: true, source: "ui", preview: "LEAK2-SECRET-KEY", value: "LEAK2" },
      REDTEAM_VPS_HOST: { configured: true, source: "ui", preview: "203.0.113.10", raw: "LEAK3" },
      REDTEAM_VPS_KEY: { configured: true, source: "env", preview: "C:\\keys\\id_rsa", plaintext: "LEAK4" },
      OTHER: { configured: true, value: "LEAK5" },
    },
  })
  assert.equal(env.platform.runtime, "windows")
  assert.equal(env.hint, undefined)
  assert.equal(env.env.FOFA_KEY.configured, true)
  assert.equal(env.env.FOFA_KEY.source, "ui")
  assert.equal(env.env.FOFA_KEY.preview, "LEAK••••-KEY")
  assert.equal(env.env.REDTEAM_VPS_HOST.preview, "203.0.113.10")
  assert.equal(env.env.REDTEAM_VPS_USER.configured, false)
  assert.equal(env.env.PURGE_TOOLS_DIR.configured, false)
  assert.equal(env.env.WORDLISTS_DIR.configured, false)
  const json = JSON.stringify(env)
  for (const leak of ["LEAK1", "LEAK2", "LEAK3", "LEAK4", "LEAK5"]) assert.equal(json.includes(leak), false)
})

test("tui-engine: 5-tier semantic color contract and clipParts", () => {
  const mainVm = buildViewModel({
    status: {
      version: "1.0.0",
      upstreamVersion: "1.8.22",
      enabled: true,
      source: "default",
      defaultEnabled: true,
      defaultsSource: "settings",
      layers: { main: true, highRisk: false, boost: true, capability: true },
      modelPolicy: { include: ["*"], exclude: [] },
      redteam: {
        enabled: true,
        roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
        skills: { "fofa-recon": true },
      },
      redteamSkills: [{ id: "fofa-recon", name: "fofa-recon", description: "FOFA", role: "recon", chars: 100, bytes: 100 }],
      prompt: { chars: 120, approxTokens: 40 },
      alerts: [],
    },
    probe: {
      reason: "injected",
      injected: true,
      model: "openai/gpt-5",
      modelKnown: true,
      layers: [{ id: "main", enabled: true, applied: true, chars: 10, approxTokens: 4, text: "hello" }],
      totals: { chars: 10, approxTokens: 4 },
    },
    error: false,
  })
  const allInteractiveSets = [
    buildMainRows(mainVm, (k) => k),
    buildPreviewRows(mainVm, "", (k) => k),
    buildPolicyRows({ mode: "rules", pick: [], rules: { include: ["openai/*"], exclude: ["*mini*"] }, query: "" }, [], (k) => k),
    buildRedteamConfigRows(mainVm.card.redteam, { expanded: { recon: true } }, (k) => k),
    buildRedteamRows({ redteam: { enabled: false } }, (k) => k),
    buildRedteamRows({ redteam: mainVm.card.redteam, engagements: [{ name: "default" }, { name: "t1" }], env: { commands: { present: [], missing: ["nmap"], total: 1 }, env: { FOFA_KEY: { configured: false } } } }, (k) => k),
  ]
  for (const rowSet of allInteractiveSets) {
    for (const row of rowSet) {
      if (row.interactive === false || row.disabled === true || row.locked === true) continue
      assert.notEqual(row.tone, "muted", `interactive row ${row.id} must not look like muted comment text`)
      assert.notEqual(row.tone, "dim", `interactive row ${row.id} must not look like disabled dim text`)
    }
  }
  assert.equal(allInteractiveSets[0].find((r) => r.id === "reset-defaults")?.tone, "warning")
  assert.equal(allInteractiveSets[3].find((r) => r.id === "redteam-cfg:preset:clear")?.tone, "warning")
  assert.equal(allInteractiveSets[5].find((r) => r.id === "redteam:engage:delete")?.tone, "warning")

  // clipParts respects grapheme cell width across multi-tone segments.
  const clipped = clipParts(
    [
      { text: "[x]", tone: "success" },
      { text: " 高风险层", tone: "text" },
      { text: " · 默认关闭", tone: "muted" },
    ],
    10,
  )
  assert.ok(visibleWidth(clipped.map((s) => s.text).join("")) <= 10)
  assert.equal(clipped[clipped.length - 1].text, "…")
})
