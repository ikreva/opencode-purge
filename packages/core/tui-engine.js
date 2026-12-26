// Shared TUI engine for OpenCode CLI TUI (zero node builtins, zero host imports).
// Handles grapheme cell-width measurement, truncation, card rows, 8-row scrolling,
// model search, and policy/red-team row models.

import {
  POLICY_MODES,
  RULE_SIDES,
  draftModeOf,
  filterPickModels,
  isModelPicked,
  uniquePatterns,
} from "./policy-editor.js"
import {
  DEFAULT_ENGAGEMENT_NAME,
  LAYER_IDS,
  REDTEAM_KIND_LABEL_KEYS,
  REDTEAM_OVERVIEW_KINDS,
  REDTEAM_PRESETS,
  REDTEAM_QUICK_PRESET_IDS,
  buildRedteamGroups,
  formatCount,
  formatRedteamRolesSummary,
  layerDescKey,
  layerTitleKey,
  needsRedteamPresetPrompt,
  redteamItemTitle,
  redteamPageInfo,
  scopeEnvCommands,
  scopeEnvSpecs,
} from "./viewmodel.js"

export const PICK_WINDOW_SIZE = 8
export const MAX_PICK_QUERY = 128
export const MAX_CARD_WIDTH = 120
export const NARROW_WIDTH = 50

export const TUI_PALETTE_DARK = Object.freeze({
  text: "#e2e6ea",
  muted: "#9aa4ae",
  dim: "#737d87",
  accent: "#a798d7",
  border: "#49525c",
  borderMuted: "#3a424b",
  success: "#68b78d",
  warning: "#d4a442",
  error: "#e5787b",
  selectedBg: "#283038",
})

export const TUI_PALETTE_LIGHT = Object.freeze({
  text: "#24292f",
  muted: "#59636e",
  dim: "#818b98",
  accent: "#6e52b5",
  border: "#c8d1da",
  borderMuted: "#d8dee4",
  success: "#287a4e",
  warning: "#9a6700",
  error: "#c8253d",
  selectedBg: "#e8edf2",
})

export function tuiFallbackPalette(isLight = false) {
  return isLight === true ? TUI_PALETTE_LIGHT : TUI_PALETTE_DARK
}

const POLICY_MODE_KEYS = Object.freeze({
  all: "purge.policy.edit.option.all",
  pick: "purge.policy.edit.option.pick",
  rules: "purge.policy.edit.option.rules",
})

// ---- Unicode sanitizing & grapheme cell-width measurement ------------------

const BIDI_RE = /[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g
const MARK_RE = /\p{M}/u

export function sanitizeText(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(BIDI_RE, "")
}

let graphemeSegmenter = null

function isExtendCp(cp) {
  return (
    cp === 0x200c ||
    cp === 0x200d ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef) ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    cp === 0x20e3 ||
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    MARK_RE.test(String.fromCodePoint(cp))
  )
}

export function splitGraphemes(value) {
  const text = String(value ?? "")
  if (!text) return []
  try {
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      if (!graphemeSegmenter) graphemeSegmenter = new Intl.Segmenter("en", { granularity: "grapheme" })
      return Array.from(graphemeSegmenter.segment(text), (entry) => entry.segment)
    }
  } catch {
    graphemeSegmenter = null
  }
  const out = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    const prev = out.length > 0 ? out[out.length - 1] : ""
    let prevLast = 0
    if (prev) {
      const prevCps = Array.from(prev)
      prevLast = prevCps[prevCps.length - 1].codePointAt(0)
    }
    if (prev && (isExtendCp(cp) || prevLast === 0x200d)) out[out.length - 1] = prev + ch
    else out.push(ch)
  }
  return out
}

function isZeroWidthCp(cp) {
  if (cp === 0) return true
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return true
  if (cp === 0x00ad || cp === 0xfeff) return true
  if (cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0x200e || cp === 0x200f) return true
  if (cp >= 0x2028 && cp <= 0x202e) return true
  if (cp >= 0x2060 && cp <= 0x206f) return true
  if (cp >= 0xfe00 && cp <= 0xfe0f) return true
  if (cp >= 0xe0100 && cp <= 0xe01ef) return true
  if (cp >= 0x1f3fb && cp <= 0x1f3ff) return true
  try {
    return MARK_RE.test(String.fromCodePoint(cp))
  } catch {
    return false
  }
}

function isRegionalIndicatorCp(cp) {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff
}

function isEmojiSymbolCp(cp) {
  return (
    (cp >= 0x2300 && cp <= 0x23ff) ||
    (cp >= 0x2600 && cp <= 0x27bf) ||
    (cp >= 0x2b00 && cp <= 0x2bff) ||
    (cp >= 0x1f000 && cp <= 0x1faff)
  )
}

function isWideCp(cp) {
  return (
    isEmojiSymbolCp(cp) ||
    isRegionalIndicatorCp(cp) ||
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
}

function cpWidth(cp) {
  if (isZeroWidthCp(cp)) return 0
  if (isWideCp(cp)) return 2
  return 1
}

export function clusterWidth(cluster) {
  const text = String(cluster ?? "")
  if (!text) return 0
  const cps = Array.from(text, (ch) => ch.codePointAt(0))
  if (cps.length === 1) return cpWidth(cps[0])
  if (cps.every((cp) => isZeroWidthCp(cp))) return 0

  let vs16 = false
  let vs15 = false
  let zwj = false
  let keycap = false
  let riCount = 0
  let emojiBase = false
  for (const cp of cps) {
    if (cp === 0xfe0f) vs16 = true
    else if (cp === 0xfe0e) vs15 = true
    else if (cp === 0x200d) zwj = true
    else if (cp === 0x20e3) keycap = true
    else if (isRegionalIndicatorCp(cp)) riCount += 1
    else if (isEmojiSymbolCp(cp)) emojiBase = true
  }
  if (keycap || riCount > 0 || zwj) return 2
  if (vs16 && emojiBase) return 2
  if (vs15 && emojiBase) return 1

  for (const cp of cps) {
    if (isZeroWidthCp(cp) || cp === 0x20e3 || cp === 0xfe0e || cp === 0xfe0f) continue
    return isWideCp(cp) ? 2 : cpWidth(cp)
  }
  return 0
}

export function visibleWidth(text) {
  let width = 0
  for (const cluster of splitGraphemes(String(text ?? ""))) width += clusterWidth(cluster)
  return width
}

// O(N) grapheme-safe truncation with ellipsis.
export function truncatePlain(text, width) {
  const limit = Math.max(1, Math.floor(Number(width) || 0))
  const clusters = splitGraphemes(sanitizeText(text))
  const kept = []
  const widths = []
  let used = 0
  for (const cluster of clusters) {
    const w = clusterWidth(cluster)
    if (used + w <= limit) {
      kept.push(cluster)
      widths.push(w)
      used += w
      continue
    }
    while (kept.length > 0 && used + 1 > limit) {
      kept.pop()
      used -= widths.pop()
    }
    if (used + 1 <= limit) kept.push("…")
    return kept.join("")
  }
  return kept.join("")
}

// ---- Layout & row models ---------------------------------------------------

export function layoutForWidth(width) {
  const raw = Number(width)
  const resolved = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 80
  const maxWidth = Math.max(1, Math.min(resolved, MAX_CARD_WIDTH))
  const framed = maxWidth >= NARROW_WIDTH
  const contentWidth = framed ? Math.max(1, maxWidth - 4) : Math.max(1, maxWidth - 2)
  return { width: maxWidth, framed, contentWidth }
}

export function cardLine(text, contentWidth) {
  return truncatePlain(`  ${String(text ?? "")}`, contentWidth)
}

function partsText(parts) {
  return (Array.isArray(parts) ? parts : []).map((seg) => String(seg?.text ?? "")).join("")
}

function seg(text, tone = "text") {
  return { text: String(text ?? ""), tone }
}

// Clips a sequence of `{ text, tone }` segments to `maxWidth` terminal cells,
// preserving grapheme clusters and appending "…" only when truncated.
export function clipParts(parts, width) {
  const limit = Math.max(1, Math.floor(Number(width) || 0))
  const list = (Array.isArray(parts) ? parts : [])
    .filter((item) => item && typeof item.text === "string" && item.text.length > 0)
    .map((item) => {
      const text = sanitizeText(item.text)
      const clusters = splitGraphemes(text)
      const widths = clusters.map(clusterWidth)
      let segWidth = 0
      for (const w of widths) segWidth += w
      return { text, tone: String(item.tone || "text"), clusters, widths, segWidth }
    })
  if (list.length === 0) return []
  let totalWidth = 0
  for (const item of list) totalWidth += item.segWidth
  if (totalWidth <= limit) return list.map(({ text, tone }) => ({ text, tone }))

  const out = []
  let used = 0
  const budget = Math.max(0, limit - 1)
  for (const item of list) {
    if (used >= budget) break
    if (used + item.segWidth <= budget) {
      out.push({ text: item.text, tone: item.tone })
      used += item.segWidth
      continue
    }
    let buf = ""
    for (let i = 0; i < item.clusters.length; i += 1) {
      const w = item.widths[i]
      if (used + w > budget) {
        if (buf) out.push({ text: buf, tone: item.tone })
        used = budget
        break
      }
      buf += item.clusters[i]
      used += w
    }
    if (used < budget && buf) out.push({ text: buf, tone: item.tone })
  }
  if (out.length > 0) {
    out.push({ text: "…", tone: out[out.length - 1].tone })
  } else {
    out.push({ text: "…", tone: list[0].tone })
  }
  return out
}

function tr(t, key, vars) {
  return typeof t === "function" ? t(key, vars ?? {}) : key
}

export function buildMainRows(view, t) {
  const defaults = view?.card?.defaults ?? {}
  const layers = defaults.layers ?? {}
  const summary = defaults.policySummary ?? { key: "purge.policy.summary.all", vars: {} }
  const rows = []

  if (view?.card?.status?.hasProjectOverride === true) {
    rows.push({
      id: "status-reset-project",
      kind: "resetProject",
      section: "status",
      tone: "warning",
      label: `[${tr(t, "purge.card.status.resetProject")}]`,
    })
  }
  const previewParts = [
    seg(tr(t, "purge.card.status.previewRow"), "text"),
    seg(" ", "muted"),
    seg(`[${tr(t, "purge.card.status.previewBtn")}]`, "accent"),
  ]
  rows.push({
    id: "status-preview",
    kind: "preview",
    section: "status",
    tone: "text",
    parts: previewParts,
    label: partsText(previewParts),
  })

  if (defaults.canReset === true) {
    rows.push({
      id: "reset-defaults",
      kind: "reset",
      section: "defaults",
      tone: "warning",
      label: `[${tr(t, "purge.card.defaults.reset")}]`,
    })
  }
  const defOn = defaults.enabled === true
  const defParts = [
    seg(defOn ? "[x]" : "[ ]", defOn ? "success" : "muted"),
    seg(` ${tr(t, "purge.card.defaults.enabled")}`, "text"),
  ]
  rows.push({
    id: "default-enabled",
    kind: "defaultEnabled",
    section: "defaults",
    tone: "text",
    parts: defParts,
    label: partsText(defParts),
  })
  for (const id of LAYER_IDS) {
    const on = layers[id] === true
    const locked = defaults.resettableLayer === id && on
    const layerParts = [
      seg(on ? "[x]" : "[ ]", on ? "success" : "muted"),
      seg(` ${tr(t, layerTitleKey(id))}`, "text"),
      seg(` · ${tr(t, layerDescKey(id))}`, "muted"),
    ]
    rows.push({
      id: `layer:${id}`,
      kind: "layer",
      layerId: id,
      section: "defaults",
      tone: locked ? "dim" : "text",
      ...(locked ? {} : { parts: layerParts }),
      label: partsText(layerParts),
      hint: locked ? tr(t, "purge.card.defaults.lastLayerHint") : "",
      locked,
    })
  }
  const policyPartsList = [
    seg(tr(t, "purge.card.defaults.policy"), "text"),
    seg(`: ${tr(t, summary.key, summary.vars)} `, "muted"),
    seg(`[${tr(t, "purge.card.defaults.policyEdit")}]`, "accent"),
  ]
  rows.push({
    id: "policy",
    kind: "policy",
    section: "defaults",
    tone: "text",
    parts: policyPartsList,
    label: partsText(policyPartsList),
  })

  const redteam = view?.card?.redteam
  if (redteam && typeof redteam === "object") {
    const rtOn = redteam.enabled === true
    const rtModeParts = [
      seg(rtOn ? "[x]" : "[ ]", rtOn ? "success" : "muted"),
      seg(` ${tr(t, "purge.redteam.mode")}`, "text"),
    ]
    rows.push({
      id: "redteam-mode",
      kind: "redteamMode",
      section: "redteam",
      tone: "text",
      parts: rtModeParts,
      label: partsText(rtModeParts),
    })
    if (rtOn) {
      const totals = redteam.totals ?? {
        rolesEnabled: 0,
        rolesTotal: 5,
        enabled: 0,
        skillsTotal: 0,
        approxTokens: 0,
      }
      const rtCfgSummary = tr(t, "purge.redteam.summary", {
        rolesOn: totals.rolesEnabled,
        rolesTotal: totals.rolesTotal,
        skillsOn: totals.enabled,
        skillsTotal: totals.skillsTotal,
        tokens: formatCount(totals.approxTokens),
      })
      const rtCfgParts = [
        seg(tr(t, "purge.redteam.configRow"), "text"),
        seg(`: ${rtCfgSummary} `, "muted"),
        seg(`[${tr(t, "purge.redteam.configure")}]`, "accent"),
      ]
      rows.push({
        id: "redteam-config",
        kind: "redteamConfig",
        section: "redteam",
        tone: "text",
        parts: rtCfgParts,
        label: partsText(rtCfgParts),
      })
    }
    rows.push({
      id: "redteam-data",
      kind: "redteamData",
      section: "redteam",
      tone: "accent",
      label: `[${tr(t, "purge.redteam.data.open")}]`,
    })
  }

  rows.push({
    id: "close",
    kind: "close",
    section: "footer",
    tone: "text",
    label: `[${tr(t, "purge.host.tui.close")}]`,
  })
  return rows
}

// Row model for the read-only prompt preview sub-screen (mirrors Desktop preview-page.js).
export function buildPreviewRows(view, expandedLayerId, t) {
  const layers = Array.isArray(view?.card?.preview?.layers) ? view.card.preview.layers : []
  const rows = [
    {
      id: "preview:back",
      kind: "previewBack",
      section: "nav",
      inlineGroup: "preview:nav",
      tone: "text",
      label: `[${tr(t, "purge.redteam.back")}]`,
    },
    {
      id: "preview:refresh",
      kind: "previewRefresh",
      section: "nav",
      inlineGroup: "preview:nav",
      tone: "text",
      label: `[${tr(t, "purge.card.preview.refresh")}]`,
    },
  ]
  for (const layer of layers) {
    const textLen = typeof layer?.text === "string" ? layer.text.length : 0
    const isExpanded = expandedLayerId === layer.id && textLen > 0
    const actionLabel = tr(t, isExpanded ? "purge.card.preview.collapse" : "purge.card.preview.expand")
    const stateKey = layer.applied
      ? "purge.card.preview.applied"
      : layer.enabled
        ? "purge.card.preview.enabledIdle"
        : "purge.card.preview.disabledLayer"
    const line = tr(t, "purge.card.preview.layerLine", {
      state: tr(t, stateKey),
      chars: formatCount(layer.chars),
      tokens: formatCount(layer.approxTokens),
    })
    const layerParts = [
      seg(layer.applied ? "●" : "○", layer.applied ? "success" : "muted"),
      seg(` ${tr(t, layerTitleKey(layer.id))}`, "text"),
      seg(` · ${line}`, "muted"),
      ...(textLen > 0 ? [seg(` [${actionLabel}]`, "accent")] : []),
    ]
    rows.push({
      id: `preview:layer:${layer.id}`,
      kind: "previewLayer",
      layerId: layer.id,
      section: "layers",
      disabled: textLen === 0,
      tone: textLen === 0 ? "dim" : "text",
      ...(textLen === 0 ? {} : { parts: layerParts }),
      label: partsText(layerParts),
    })
  }
  return rows
}

// Row model for the hierarchical red-team roles & skills sub-screen.
export function buildRedteamConfigRows(redteam, uiState, t) {
  const ui = uiState && typeof uiState === "object" ? uiState : {}
  const query = String(ui.query ?? "")
  const searching = query.trim().length > 0
  const searchEditing = ui.searchEditing === true
  const expanded = ui.expanded && typeof ui.expanded === "object" ? ui.expanded : {}
  const rows = []

  const backLabelKey = typeof ui.backLabelKey === "string" && ui.backLabelKey ? ui.backLabelKey : "purge.redteam.back"
  rows.push({
    id: "redteam-cfg:back",
    kind: "redteamConfigBack",
    section: "nav",
    tone: "text",
    label: `[${tr(t, backLabelKey)}]`,
  })

  for (const preset of REDTEAM_PRESETS) {
    rows.push({
      id: `redteam-cfg:preset:${preset.id}`,
      kind: "redteamPreset",
      presetId: preset.id,
      section: "presets",
      inlineGroup: "redteam-cfg:presets",
      tone: preset.id === "clear" ? "warning" : "text",
      label: `[${tr(t, preset.labelKey)}]`,
    })
  }

  rows.push({
    id: "redteam-cfg:search",
    kind: "redteamSkillSearch",
    section: "search",
    tone: "text",
    label: searchEditing
      ? tr(t, "purge.redteam.searchActive", { query })
      : searching
        ? `${tr(t, "purge.redteam.searchActive", { query }).replace(/▌$/, "")}  [f / Esc]`
        : tr(t, "purge.redteam.searchInactive"),
  })

  const groups = buildRedteamGroups(redteam, { query, expanded }).filter((group) => group.visible)
  if (groups.length === 0) {
    rows.push({
      id: "redteam-cfg:empty",
      kind: "redteamInfo",
      section: "groups",
      disabled: true,
      interactive: false,
      tone: "muted",
      label: tr(t, "purge.redteam.noResults"),
    })
    return rows
  }

  for (const group of groups) {
    const groupTitle = tr(t, group.labelKey)
    const statusText = !group.enabled
      ? tr(t, "purge.redteam.group.roleOff")
      : group.totalCount === 0
        ? tr(t, "purge.redteam.group.noSkills")
        : tr(t, "purge.redteam.group.count", { on: group.enabledCount, total: group.totalCount })

    if (group.isRole) {
      const roleParts = [
        seg(group.enabled ? "[x]" : "[ ]", group.enabled ? "success" : "muted"),
        seg(` ${groupTitle}`, "text"),
        seg(` · ${statusText}`, "muted"),
      ]
      rows.push({
        id: `redteam-cfg:role:${group.id}`,
        kind: "redteamRole",
        roleId: group.id,
        section: "groups",
        tone: "text",
        parts: roleParts,
        label: partsText(roleParts),
      })
    }

    if (group.enabled && group.totalCount > 0) {
      const ctrlGroup = !searching && group.expanded ? `redteam-cfg:group-ctrl:${group.id}` : ""
      if (!searching) {
        const marker = group.expanded ? "▾" : "▸"
        const actionText = tr(t, group.expanded ? "purge.redteam.group.collapse" : "purge.redteam.group.expand")
        rows.push({
          id: `redteam-cfg:expand:${group.id}`,
          kind: "redteamGroupExpand",
          groupId: group.id,
          section: "groups",
          tone: "text",
          ...(ctrlGroup ? { inlineGroup: ctrlGroup } : {}),
          label: group.isRole
            ? ctrlGroup
              ? `[${marker} ${actionText} (${group.enabledCount}/${group.totalCount})]`
              : `  ${marker} ${actionText} (${group.enabledCount}/${group.totalCount})`
            : ctrlGroup
              ? `[${marker} ${groupTitle} · ${statusText}]`
              : `${marker} ${groupTitle} · ${statusText}`,
        })
      } else if (!group.isRole) {
        rows.push({
          id: `redteam-cfg:header:${group.id}`,
          kind: "redteamInfo",
          section: "groups",
          disabled: true,
          interactive: false,
          tone: "muted",
          label: `▾ ${groupTitle} · ${statusText}`,
        })
      }

      if (group.expanded) {
        rows.push({
          id: `redteam-cfg:bulk:${group.id}`,
          kind: "redteamGroupBulk",
          groupId: group.id,
          enable: !group.allSelected,
          section: "groups",
          tone: group.allSelected ? "warning" : "accent",
          ...(ctrlGroup ? { inlineGroup: ctrlGroup } : {}),
          label: `${ctrlGroup ? "" : "    "}[${tr(t, group.allSelected ? "purge.redteam.group.clear" : "purge.redteam.group.selectAll")}]`,
        })
        for (const skill of group.matchedSkills) {
          const desc = truncatePlain(String(skill.description ?? ""), 48)
          const tokText = tr(t, "purge.redteam.skillOnDemandTokens", { tokens: formatCount(skill.approxTokens) })
          const skillParts = [
            seg("    ", "muted"),
            seg(skill.enabled ? "[x]" : "[ ]", skill.enabled ? "success" : "muted"),
            seg(` ${skill.id}`, "text"),
            ...(desc ? [seg(` · ${desc}`, "muted")] : []),
            seg(` · ${tokText}`, "dim"),
          ]
          rows.push({
            id: `redteam-cfg:skill:${skill.id}`,
            kind: "redteamSkill",
            skillId: skill.id,
            section: "groups",
            tone: "text",
            parts: skillParts,
            label: partsText(skillParts),
          })
        }
      }
    }
  }

  return rows
}

// Row model for the full-screen TUI red-team data page. Pure data; labels are
// translated through `t` so OpenCode and other shells share the same layout.
export function buildRedteamRows(model, t) {
  const view = model && typeof model === "object" ? model : {}
  const rows = []
  const tr = (key, vars) => (typeof t === "function" ? t(key, vars ?? {}) : key)
  if (view.redteam && typeof view.redteam === "object" && view.redteam.enabled === false) {
    rows.push({
      id: "redteam:enable-now",
      kind: "redteamEnableNow",
      section: "modeOff",
      inlineGroup: "redteam:modeOff",
      tone: "success",
      label: `[${tr("purge.redteam.data.enableNow")}]`,
    })
    rows.push({
      id: "redteam:back",
      kind: "redteamBack",
      section: "modeOff",
      inlineGroup: "redteam:modeOff",
      tone: "text",
      label: `[${tr("purge.redteam.data.openSettings")}]`,
    })
    return rows
  }
  const engagements = Array.isArray(view.engagements) ? view.engagements : []
  const totalEngagements = Math.max(1, engagements.length)
  const hasCustomTargets = engagements.some((item) => {
    const itemName = typeof item === "string" ? item : String(item?.name ?? "")
    return itemName && itemName.toLowerCase() !== DEFAULT_ENGAGEMENT_NAME
  })
  rows.push({
    id: "redteam:back",
    kind: "redteamBack",
    section: "nav",
    inlineGroup: "redteam:nav",
    tone: "text",
    label: `[${tr("purge.redteam.data.back")}]`,
  })
  rows.push({
    id: "redteam:engage:switch",
    kind: "redteamEngageSwitch",
    section: "nav",
    inlineGroup: "redteam:nav",
    tone: "text",
    label: `[${totalEngagements > 1 ? tr("purge.redteam.data.switchWithCount", { count: totalEngagements }) : tr("purge.redteam.data.switch")}]`,
  })
  rows.push({
    id: "redteam:engage:new",
    kind: "redteamEngageNew",
    section: "nav",
    inlineGroup: "redteam:nav",
    tone: "text",
    label: `[${tr("purge.redteam.data.new")}]`,
  })
  if (hasCustomTargets) {
    rows.push({
      id: "redteam:engage:delete",
      kind: "redteamEngageDelete",
      section: "nav",
      inlineGroup: "redteam:nav",
      tone: "warning",
      label: `[${tr("purge.redteam.data.deleteTarget")}]`,
    })
  }
  rows.push({
    id: "redteam:export",
    kind: "redteamExport",
    section: "nav",
    inlineGroup: "redteam:nav",
    tone: "accent",
    label: `[${tr("purge.redteam.data.exportBtn")}]`,
  })
  rows.push({
    id: "redteam:refresh",
    kind: "redteamRefresh",
    section: "nav",
    inlineGroup: "redteam:nav",
    tone: "text",
    label: `[${tr("purge.redteam.data.refresh")}]`,
  })

  if (needsRedteamPresetPrompt(view.redteam)) {
    for (const presetId of REDTEAM_QUICK_PRESET_IDS) {
      const preset = REDTEAM_PRESETS.find((item) => item.id === presetId)
      if (!preset) continue
      rows.push({
        id: `redteam:quick-preset:${preset.id}`,
        kind: "redteamQuickPreset",
        presetId: preset.id,
        section: "quickPresets",
        inlineGroup: "redteam:quickPresets",
        tone: "success",
        label: `[${tr(preset.labelKey)}]`,
      })
    }
  }

  for (const id of REDTEAM_OVERVIEW_KINDS) {
    const active = id === (view.kind || "assets")
    const count = Number(view.counts?.[id] ?? 0)
    rows.push({
      id: `redteam:tab:${id}`,
      kind: "redteamTab",
      tabKind: id,
      section: "tabs",
      inlineGroup: "redteam:tabs",
      tone: active ? "accent" : "text",
      label: `${active ? "●" : "○"} ${tr(REDTEAM_KIND_LABEL_KEYS[id], {})} (${count})`,
    })
  }

  const query = String(view.query ?? "")
  const hasFilter = query.trim().length > 0
  rows.push({
    id: "redteam:filter",
    kind: "redteamFilter",
    section: "filter",
    label: view.filterEditing
      ? tr("purge.redteam.data.filterActive", { query })
      : hasFilter
        ? `${tr("purge.redteam.data.filterActive", { query }).replace(/▌$/, "")}  [f / Esc]`
        : tr("purge.redteam.data.filterInactive", {}),
  })

  const list = view.list && typeof view.list === "object" ? view.list : { items: [], total: 0, limit: 20, offset: 0 }
  const page = redteamPageInfo(list)
  const items = Array.isArray(list.items) ? list.items : []
  if (items.length === 0 && view.loaded !== false) {
    const useFilterEmpty =
      hasFilter && view.totalUnfiltered !== undefined && view.totalUnfiltered !== null && Number(view.totalUnfiltered) !== 0
    const key = useFilterEmpty ? "purge.redteam.data.filterEmpty" : "purge.redteam.data.empty"
    const label = tr(key, { kind: tr(REDTEAM_KIND_LABEL_KEYS[view.kind || "assets"], {}) })
    rows.push({ id: "redteam:empty", kind: "redteamInfo", section: "items", disabled: true, interactive: false, label })
  }
  for (const item of items) {
    const id = String(item?.id ?? "")
    const title = redteamItemTitle(view.kind || "assets", item)
    const marker = view.detailId !== undefined && view.detailId !== null && String(view.detailId) === id ? "▸ " : "  "
    rows.push({
      id: `redteam:item:${id}`,
      kind: "redteamItem",
      itemId: id,
      section: "items",
      label: `${marker}${title}`,
    })
  }
  if (view.detailId !== undefined && view.detailId !== null && items.some((item) => String(item?.id ?? "") === String(view.detailId))) {
    rows.push({
      id: "redteam:detail:copy",
      kind: "redteamCopyDetail",
      section: "detail",
      tone: "accent",
      label: `[${tr("purge.redteam.data.copyItem")}]`,
    })
  }
  if (page.totalPages > 1) {
    rows.push({
      id: "redteam:page:info",
      kind: "redteamInfo",
      section: "paging",
      disabled: true,
      interactive: false,
      label: tr("purge.redteam.data.page", { page: page.pageNumber, pages: page.totalPages, total: page.total }),
    })
    rows.push({
      id: "redteam:page:prev",
      kind: "redteamPage",
      delta: -1,
      section: "paging",
      inlineGroup: "redteam:paging",
      disabled: !page.hasPrev,
      label: `[← ${tr("purge.redteam.data.prev")}]`,
    })
    rows.push({
      id: "redteam:page:next",
      kind: "redteamPage",
      delta: 1,
      section: "paging",
      inlineGroup: "redteam:paging",
      disabled: !page.hasNext,
      label: `[${tr("purge.redteam.data.next")} →]`,
    })
  }
  if (view.redteam && typeof view.redteam === "object") {
    const rolesParts = [
      seg(tr("purge.redteam.data.env.roles"), "text"),
      seg(`: ${formatRedteamRolesSummary(t, view.redteam)}  `, "muted"),
      seg(`[${tr("purge.redteam.configure")}]`, "accent"),
    ]
    rows.push({
      id: "redteam:env:roles",
      kind: "redteamConfigOpen",
      section: "envRoles",
      tone: "text",
      parts: rolesParts,
      label: partsText(rolesParts),
    })
  }
  const envMap = view.env && typeof view.env === "object" ? view.env.env : null
  if (envMap && typeof envMap === "object") {
    const showAll = view.toolsShowAll === true
    const toolsExpanded = view.toolsExpanded === true
    const envScope = scopeEnvSpecs(view.redteam, { showAll })
    const toolScope = scopeEnvCommands(view.env, view.redteam, { showAll })
    if (toolScope.missing.length > 0) {
      rows.push({
        id: "redteam:env:tools-toggle",
        kind: "redteamToolsToggle",
        section: "envScope",
        inlineGroup: "redteam:envTools",
        tone: "text",
        label: `[${tr(toolsExpanded ? "purge.redteam.data.env.hideDetails" : "purge.redteam.data.env.showDetails")}]`,
      })
    }
    const canToggleScope =
      Boolean(view.redteam && typeof view.redteam === "object") &&
      (showAll || toolScope.total < toolScope.allTotal || envScope.specs.length < envScope.allTotal)
    if (canToggleScope) {
      rows.push({
        id: "redteam:env:scope",
        kind: "redteamEnvScope",
        section: "envScope",
        inlineGroup: "redteam:envTools",
        tone: "text",
        label: `[${tr(showAll ? "purge.redteam.data.env.toolsShowSelected" : "purge.redteam.data.env.tuiShowAll")}]`,
      })
    }
    const visibleSpecs = envScope.specs
    for (const spec of visibleSpecs) {
      const entry = envMap[spec.key] && typeof envMap[spec.key] === "object" ? envMap[spec.key] : {}
      const ok = entry.configured === true
      const sourceText =
        entry.source === "ui"
          ? tr("purge.redteam.data.env.sourceUi")
          : entry.source === "env"
            ? tr("purge.redteam.data.env.sourceEnv")
            : tr("purge.redteam.data.env.notConfigured")
      const preview = ok && typeof entry.preview === "string" && entry.preview ? entry.preview : ""
      const pathMissing = ok && entry.pathExists === false
      const actionLabel = tr(ok ? "purge.redteam.data.env.editBtn" : "purge.redteam.data.env.configBtn")
      const envParts = [
        seg(pathMissing ? "!" : ok ? "●" : "○", pathMissing ? "warning" : ok ? "success" : "muted"),
        seg(` ${tr(spec.labelKey)}: `, "text"),
        seg(preview ? `${preview} (${sourceText})` : sourceText, ok ? "text" : "muted"),
        ...(pathMissing ? [seg(` · ${tr("purge.redteam.data.env.pathMissing")}`, "warning")] : []),
        seg(`  [${actionLabel}]`, "accent"),
      ]
      rows.push({
        id: `redteam:env:${spec.slug}`,
        kind: "redteamEnvItem",
        envKey: spec.key,
        secret: spec.secret === true,
        section: "env",
        tone: "text",
        parts: envParts,
        label: partsText(envParts),
      })
    }
  }
  return rows
}

export function draftQuery(draft) {
  return typeof draft?.query === "string" ? draft.query : ""
}

export function appendPickQuery(draft, text) {
  const cleaned = sanitizeText(text)
  if (!cleaned) return draft
  const current = splitGraphemes(draftQuery(draft))
  const room = MAX_PICK_QUERY - current.length
  if (room <= 0) return draft
  const added = splitGraphemes(cleaned).slice(0, room)
  if (added.length === 0) return draft
  return { ...draft, query: current.concat(added).join("") }
}

export function backspacePickQuery(draft) {
  const current = splitGraphemes(draftQuery(draft))
  if (current.length === 0) return draft
  current.pop()
  return { ...draft, query: current.join("") }
}

export function pickModelTitle(model) {
  const key = String(model?.key ?? "")
  const label = String(model?.label ?? "")
  return label && label !== key ? `${label} · ${key}` : key
}

export function buildPolicyRows(draft, pickModels, t) {
  const mode = draftModeOf(draft)
  const pick = uniquePatterns(draft?.pick)
  const rules = {
    include: uniquePatterns(draft?.rules?.include),
    exclude: uniquePatterns(draft?.rules?.exclude),
  }
  const rows = [
    {
      id: "policy:back",
      kind: "policyBack",
      section: "nav",
      tone: "text",
      label: `[${tr(t, "purge.redteam.back")}]`,
    },
  ]

  for (const id of POLICY_MODES) {
    rows.push({
      id: `policy:mode:${id}`,
      kind: "mode",
      mode: id,
      section: "modes",
      inlineGroup: "policy:modes",
      tone: mode === id ? "accent" : "text",
      label: `${mode === id ? "●" : "○"} ${tr(t, POLICY_MODE_KEYS[id])}`,
    })
  }

  if (mode === "pick") {
    const query = draftQuery(draft)
    const searchParts = [
      seg("> ", "accent"),
      seg(query || tr(t, "purge.policy.edit.searchPlaceholder"), query ? "text" : "muted"),
      seg("▌", "accent"),
    ]
    rows.push({
      id: "policy:pick:search",
      kind: "pickSearch",
      section: "pick",
      tone: "text",
      parts: searchParts,
      label: partsText(searchParts),
    })
    for (const model of filterPickModels(pickModels, query)) {
      if (!model || typeof model.key !== "string" || !model.key) continue
      const checked = isModelPicked(pick, model.key)
      const modelParts = [
        seg(checked ? "[x]" : "[ ]", checked ? "success" : "muted"),
        seg(` ${pickModelTitle(model)}`, "text"),
      ]
      rows.push({
        id: `policy:model:${model.key}`,
        kind: "model",
        modelKey: model.key,
        section: "pick",
        checked,
        tone: "text",
        parts: modelParts,
        label: partsText(modelParts),
      })
    }
  }

  if (mode === "rules") {
    for (const side of RULE_SIDES) {
      const section = tr(t, side === "include" ? "purge.policy.edit.includeTitle" : "purge.policy.edit.excludeTitle")
      const list = rules[side]
      for (let index = 0; index < list.length; index++) {
        const ruleParts = [
          seg(list[index], "text"),
          seg(`  [${tr(t, "purge.policy.edit.remove")}]`, "warning"),
        ]
        rows.push({
          id: `policy:rule:${side}:${index}`,
          kind: "rule",
          ruleSide: side,
          ruleIndex: index,
          pattern: list[index],
          section,
          tone: "text",
          parts: ruleParts,
          label: partsText(ruleParts),
        })
      }
      rows.push({
        id: `policy:rule:${side}:add`,
        kind: "ruleAdd",
        ruleSide: side,
        section,
        tone: "accent",
        label: `[+ ${tr(t, side === "include" ? "purge.policy.edit.addInclude" : "purge.policy.edit.addExclude")}]`,
      })
    }
  }

  return rows
}

export function groupPolicyRuleRows(rows) {
  const groups = []
  let current = null
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || (row.kind !== "rule" && row.kind !== "ruleAdd")) continue
    if (!current || current.section !== row.section || current.side !== row.ruleSide) {
      current = { side: row.ruleSide, section: row.section, rows: [] }
      groups.push(current)
    }
    current.rows.push(row)
  }
  return groups
}

export function pickWindow(count, selectedIndex, size = PICK_WINDOW_SIZE) {
  const total = Math.max(0, Math.floor(Number(count) || 0))
  const win = Math.max(1, Math.floor(Number(size) || PICK_WINDOW_SIZE))
  if (total === 0) return { start: 0, end: 0, range: "", size: win }
  if (total <= win) return { start: 0, end: total, range: "", size: win }
  const rawIndex = Math.floor(Number(selectedIndex))
  const index = Number.isFinite(rawIndex) && rawIndex >= 0 ? Math.min(rawIndex, total - 1) : 0
  const start = Math.max(0, Math.min(index - Math.floor(win / 2), total - win))
  const end = Math.min(total, start + win)
  return { start, end, range: `${start + 1}–${end} / ${total}`, size: win }
}

export function policyWindowFor(rows, selectedId, size = PICK_WINDOW_SIZE) {
  const modelRows = (Array.isArray(rows) ? rows : []).filter((row) => row?.kind === "model")
  const index = modelRows.findIndex((row) => row.id === selectedId)
  const win = pickWindow(modelRows.length, index < 0 ? 0 : index, size)
  const visibleIds = modelRows.slice(win.start, win.end).map((row) => row.id)
  return { ...win, modelCount: modelRows.length, visibleIds }
}

function selectableRows(rows) {
  const list = Array.isArray(rows) ? rows : []
  const interactive = list.filter((row) => row && row.interactive !== false)
  return interactive.length > 0 ? interactive : list
}

export function ensureSelection(rows, selectedId) {
  const list = selectableRows(rows)
  if (list.length === 0) return ""
  if (selectedId && list.some((row) => row?.id === selectedId)) return selectedId
  return list[0]?.id ?? ""
}

export function selectionAfterKey(rows, selectedId, action, options = {}) {
  const list = selectableRows(rows)
  if (list.length === 0) return ""
  const current = ensureSelection(list, selectedId)
  const index = Math.max(0, list.findIndex((row) => row.id === current))
  const curRow = list[index]
  const curGroup = typeof curRow?.inlineGroup === "string" ? curRow.inlineGroup : ""

  if (action === "left" || action === "right") {
    if (!curGroup) return current
    const siblings = list.filter((row) => row.inlineGroup === curGroup)
    if (siblings.length <= 1) return current
    const pos = Math.max(0, siblings.findIndex((row) => row.id === current))
    const delta = action === "left" ? -1 : 1
    const next = (((pos + delta) % siblings.length) + siblings.length) % siblings.length
    return siblings[next]?.id ?? current
  }

  const page = Math.max(1, Math.floor(Number(options.page) || PICK_WINDOW_SIZE))
  if (action === "pageup" || action === "pagedown") {
    const delta = action === "pageup" ? -page : page
    const next = (((index + delta) % list.length) + list.length) % list.length
    return list[next]?.id ?? current
  }

  if (action !== "up" && action !== "down") return current

  // Group consecutive rows sharing the same inlineGroup into one vertical stop so
  // Up/Down steps cleanly between horizontal button bars and vertical list rows.
  const stops = []
  for (const row of list) {
    const g = typeof row?.inlineGroup === "string" ? row.inlineGroup : ""
    const prev = stops[stops.length - 1]
    if (g && prev && prev.group === g) {
      prev.items.push(row)
    } else {
      stops.push({ group: g, items: [row] })
    }
  }
  const stopIndex = Math.max(
    0,
    stops.findIndex((stop) => stop.items.some((item) => item.id === current)),
  )
  const delta = action === "up" ? -1 : 1
  const nextStop = stops[(((stopIndex + delta) % stops.length) + stops.length) % stops.length]
  return nextStop?.items?.[0]?.id ?? current
}

// Normalizes catalog payloads from OpenCode client.model.list.
export function normalizeModelCatalog(payload) {
  let list = []
  if (Array.isArray(payload)) list = payload
  else if (Array.isArray(payload?.data)) list = payload.data
  else if (Array.isArray(payload?.models)) list = payload.models
  else if (Array.isArray(payload?.data?.data)) list = payload.data.data
  else if (Array.isArray(payload?.data?.models)) list = payload.data.models

  const firstString = (...values) => {
    for (const v of values) if (typeof v === "string" && v.trim()) return v.trim()
    return ""
  }

  const found = new Map()
  const seenLower = new Set()
  for (const item of list) {
    if (!item || typeof item !== "object") continue
    if (item.enabled === false) continue
    const provider = firstString(item.providerID, item.providerId, item.provider)
    const id = firstString(item.id, item.modelID, item.modelId)
    if (!id) continue
    const key = provider ? `${provider}/${id}` : id
    const lower = key.toLowerCase()
    if (seenLower.has(lower)) continue
    seenLower.add(lower)
    const name = firstString(item.name, item.label, item.alias)
    found.set(key, { key, label: name && name !== id && name !== key ? name : key, provider })
  }
  return [...found.values()].sort((a, b) => a.key.localeCompare(b.key))
}
