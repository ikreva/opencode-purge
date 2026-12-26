import { describe, expect, mock, test } from "bun:test"

const jsx = (type, props) => ({ type, props })
mock.module("react/jsx-dev-runtime", () => ({ jsxDEV: jsx, Fragment: "Fragment" }))
mock.module("react/jsx-runtime", () => ({ jsx, jsxs: jsx, Fragment: "Fragment" }))
mock.module("solid-js", () => ({
  Show: (props) => (props.when ? props.children : props.fallback ?? null),
}))

import {
  buildMainRows,
  buildPolicyRows,
  buildPreviewRows,
  buildRedteamConfigRows,
  buildRedteamRows,
} from "../packages/core/tui-engine.js"
import { policyDraft } from "../packages/core/policy-editor.js"
import { buildViewModel } from "../packages/core/viewmodel.js"
import { createTuiTheme } from "../packages/adapter-opencode/src/tui/theme.ts"
const { createTuiViews } = await import("../packages/adapter-opencode/src/tui/views.tsx")

function makeViews({
  redteamEnabled = true,
  policyMode = "all",
  previewExpanded = "main",
  detailId = "1",
  selectedId = "redteam:tab:assets",
} = {}) {
  const status = {
    version: "1.0.1",
    upstreamVersion: "1.8.22",
    enabled: true,
    source: "default",
    defaultEnabled: true,
    defaultsSource: "builtin",
    layers: { main: true, highRisk: false, boost: true, capability: true },
    modelPolicy:
      policyMode === "pick"
        ? { include: ["openai/gpt-5"], exclude: [] }
        : policyMode === "rules"
          ? { include: ["openai/*"], exclude: ["*mini*"] }
          : { include: ["*"], exclude: [] },
    redteam: {
      enabled: redteamEnabled,
      roles: { recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false },
      skills: { "fofa-recon": true },
    },
    redteamSkills: [
      {
        id: "fofa-recon",
        name: "fofa-recon",
        description: "FOFA recon",
        role: "recon",
        chars: 1200,
        bytes: 1500,
        tokens: 500,
        catalogTokens: 20,
      },
    ],
    prompt: { chars: 120, approxTokens: 40 },
    alerts: [],
  }
  const probe = {
    reason: "injected",
    injected: true,
    model: "openai/gpt-5",
    modelKnown: true,
    layers: [
      { id: "main", enabled: true, applied: true, chars: 120, approxTokens: 40, text: "hello world\nline 2" },
    ],
    totals: { chars: 120, approxTokens: 40 },
    lastAttempt: { reason: "injected", model: "openai/gpt-5", layers: 1, chars: 120, at: "2026-01-01T00:00:00Z" },
  }
  const model = buildViewModel({ status, probe, error: false })
  const t = (key, vars = {}) => `${key}:${JSON.stringify(vars)}`
  const draftVal = policyDraft(model.card.defaults.modelPolicy)
  const catalogVal = {
    dir: "/proj",
    state: "ready",
    models: [{ key: "openai/gpt-5", label: "GPT-5", providerName: "OpenAI" }],
  }
  const redteamConfigVal = { query: "", searchBefore: "", searchEditing: false, expanded: { recon: true } }
  const redteamDataVal = {
    loaded: true,
    loading: false,
    error: "",
    kind: "assets",
    query: "",
    filterBefore: "",
    filterEditing: false,
    offset: 0,
    limit: 20,
    detailId,
    toolsShowAll: false,
    unfilteredTotal: 1,
    overview: {
      engagement: "default",
      engagements: [{ id: 1, name: "default" }],
      counts: { assets: 1, vulns: 0, credentials: 0, webshells: 0, tunnels: 0, chain: 0 },
    },
    list: {
      kind: "assets",
      total: 1,
      limit: 20,
      offset: 0,
      items: [{ id: 1, ip: "10.0.0.5", port: 6379, service: "redis" }],
    },
    env: {
      platform: { os: "win32", arch: "x64", runtime: "windows", bun: true, bunVersion: "1.5.0", wsl: false },
      commands: { present: ["python3"], missing: ["nmap", "httpx"], total: 3 },
      env: {
        FOFA_KEY: { configured: true, source: "ui", preview: "ab12••••ef90" },
        REDTEAM_VPS_HOST: { configured: false, source: "none", preview: "" },
        REDTEAM_VPS_USER: { configured: false, source: "none", preview: "" },
        REDTEAM_VPS_KEY: { configured: false, source: "none", preview: "" },
        PURGE_TOOLS_DIR: { configured: false, source: "none", preview: "" },
        WORDLISTS_DIR: { configured: false, source: "none", preview: "" },
      },
    },
  }
  const mainRows = () => buildMainRows(model, t)
  const previewRows = () => buildPreviewRows(model, previewExpanded, t)
  const policyRows = () => buildPolicyRows(draftVal, catalogVal.models, t)
  const redteamConfigRows = () => buildRedteamConfigRows(model.card.redteam, redteamConfigVal, t)
  const redteamRows = () =>
    buildRedteamRows(
      {
        ...redteamDataVal,
        engagement: redteamDataVal.overview.engagement,
        engagements: redteamDataVal.overview.engagements,
        counts: redteamDataVal.overview.counts,
        redteam: model.card.redteam,
        totalUnfiltered: 1,
      },
      t,
    )

  const theme = createTuiTheme({})
  return createTuiViews({
    t,
    theme,
    currentWidth: () => 96,
    currentDir: () => "/proj",
    currentModel: () => model,
    currentRows: policyRows,
    mainRows,
    previewRows,
    previewExpanded: () => previewExpanded,
    redteamConfigRows,
    redteamRows,
    draft: () => draftVal,
    catalog: () => catalogVal,
    ruleErrorKey: () => "",
    redteamConfig: () => redteamConfigVal,
    redteamData: () => redteamDataVal,
    selected: () => selectedId,
    clickRow: () => {},
  })
}

describe("tui/views.tsx runtime render", () => {
  test("every TUI screen renders without throwing undefined-identifier or runtime errors", () => {
    const viewsAll = makeViews({ redteamEnabled: true, policyMode: "all", selectedId: "preview:back" })
    expect(viewsAll.renderMainView()).toBeTruthy()
    expect(viewsAll.renderPreviewView()).toBeTruthy()
    expect(viewsAll.renderPolicyView()).toBeTruthy()
    expect(viewsAll.renderRedteamConfigView()).toBeTruthy()

    const viewsRedteam = makeViews({ redteamEnabled: true, selectedId: "redteam:tab:assets" })
    expect(viewsRedteam.renderRedteamView()).toBeTruthy()

    const viewsPick = makeViews({ redteamEnabled: true, policyMode: "pick", selectedId: "policy:mode:pick" })
    expect(viewsPick.renderPolicyView()).toBeTruthy()

    const viewsRules = makeViews({ redteamEnabled: true, policyMode: "rules", selectedId: "policy:mode:rules" })
    expect(viewsRules.renderPolicyView()).toBeTruthy()

    const viewsModeOff = makeViews({ redteamEnabled: false, selectedId: "redteam:enable-now" })
    const modeOffNode = viewsModeOff.renderRedteamView()
    expect(modeOffNode).toBeTruthy()
    expect(modeOffNode.props.when).toBe(false)
    expect(modeOffNode.props.fallback).toBeTruthy()
  })
})
