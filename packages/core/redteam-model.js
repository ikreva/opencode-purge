// Single source of truth for Red Team domain metadata, role/skill grouping,
// read-only data overview/pagination/detail formatters, tool preflight scoping,
// and runtime environment configuration specs.
// Pure ESM, zero runtime/node dependencies; bundled into Desktop purge-core.js
// and imported directly by server, TUI, and build scripts.

import { approxTokens, estimateTokens } from "./tokens.js"

export const REDTEAM_ROLE_IDS = Object.freeze(["recon", "assess", "vuln-scan", "exploit", "internal"])
export const REDTEAM_ROLE_TITLES = Object.freeze({
  recon: "信息收集",
  assess: "资产梳理",
  "vuln-scan": "漏洞发现",
  exploit: "漏洞利用",
  internal: "内网渗透",
})
export const REDTEAM_GROUP_IDS = Object.freeze(["plan", ...REDTEAM_ROLE_IDS])

export const REDTEAM_PRESETS = Object.freeze([
  Object.freeze({
    id: "recon",
    labelKey: "purge.redteam.preset.recon",
    roles: Object.freeze({ recon: true, assess: true, "vuln-scan": false, exploit: false, internal: false }),
    skillRoles: Object.freeze(["plan", "recon"]),
  }),
  Object.freeze({
    id: "web",
    labelKey: "purge.redteam.preset.web",
    roles: Object.freeze({ recon: true, assess: true, "vuln-scan": true, exploit: false, internal: false }),
    skillRoles: Object.freeze(["plan", "recon", "vuln-scan"]),
  }),
  Object.freeze({
    id: "full",
    labelKey: "purge.redteam.preset.full",
    roles: Object.freeze({ recon: true, assess: true, "vuln-scan": true, exploit: true, internal: true }),
    skillRoles: Object.freeze(["plan", "recon", "assess", "vuln-scan", "exploit", "internal"]),
  }),
  Object.freeze({
    id: "clear",
    labelKey: "purge.redteam.preset.clear",
    roles: null,
    skillRoles: Object.freeze([]),
  }),
])

export function normalizeRedteamCard(redteam, catalog) {
  const enabled = redteam?.enabled === true
  const roles = REDTEAM_ROLE_IDS.map((id) => ({
    id,
    labelKey: `purge.redteam.role.${id}`,
    enabled: redteam?.roles?.[id] !== false,
  }))
  const roleEnabledMap = Object.fromEntries(roles.map((role) => [role.id, role.enabled]))
  const skills = (Array.isArray(catalog) ? catalog : []).map((skill) => {
    const id = String(skill?.id ?? "")
    const name = String(skill?.name ?? id)
    const description = String(skill?.description ?? "")
    const chars = Number.isFinite(Number(skill?.chars)) ? Number(skill.chars) : 0
    const bodyTokens = Number.isFinite(Number(skill?.tokens))
      ? Number(skill.tokens)
      : approxTokens(chars)
    const catalogTokens = Number.isFinite(Number(skill?.catalogTokens))
      ? Number(skill.catalogTokens)
      : estimateTokens(`- ${id}: ${description}`)
    return {
      id,
      name,
      description,
      role: String(skill?.role ?? ""),
      chars,
      bytes: Number.isFinite(Number(skill?.bytes)) ? Number(skill.bytes) : chars,
      approxTokens: bodyTokens,
      catalogTokens,
      enabled: redteam?.skills?.[skill?.id] === true,
    }
  })
  const effectiveOn = skills.filter(
    (skill) => skill.enabled && (!skill.role || skill.role === "plan" || roleEnabledMap[skill.role] !== false),
  )
  const catalogTokens = effectiveOn.reduce((sum, skill) => sum + skill.catalogTokens, 0)
  const bodyTokens = effectiveOn.reduce((sum, skill) => sum + skill.approxTokens, 0)
  return {
    enabled,
    roles,
    skills,
    totals: {
      rolesEnabled: roles.filter((role) => role.enabled).length,
      rolesTotal: roles.length,
      enabled: effectiveOn.length,
      skillsTotal: skills.length,
      chars: effectiveOn.reduce((sum, skill) => sum + skill.chars, 0),
      catalogTokens,
      bodyTokens,
      approxTokens: catalogTokens,
    },
  }
}

export function buildRedteamGroups(redteam, { query = "", expanded = {} } = {}) {
  const rt = redteam && typeof redteam === "object" ? redteam : { roles: [], skills: [] }
  const roleMap = new Map((Array.isArray(rt.roles) ? rt.roles : []).map((role) => [role.id, role]))
  const byGroup = new Map(REDTEAM_GROUP_IDS.map((id) => [id, []]))
  for (const skill of Array.isArray(rt.skills) ? rt.skills : []) {
    const groupId = REDTEAM_GROUP_IDS.includes(skill.role) ? skill.role : "plan"
    byGroup.get(groupId).push(skill)
  }
  const needle = String(query ?? "").trim().toLowerCase()
  const searching = needle.length > 0
  const groups = []
  for (const id of REDTEAM_GROUP_IDS) {
    const isRole = id !== "plan"
    const role = isRole ? roleMap.get(id) : null
    const enabled = isRole ? role?.enabled !== false : true
    const allSkills = byGroup.get(id) ?? []
    const matchedSkills = searching
      ? allSkills.filter((skill) => {
          const haystack = `${skill.id} ${skill.name} ${skill.description} ${skill.role}`.toLowerCase()
          return haystack.includes(needle)
        })
      : allSkills
    const enabledCount = allSkills.filter((skill) => skill.enabled === true).length
    const visible = searching ? matchedSkills.length > 0 : true
    const isExpanded = enabled && (searching ? matchedSkills.length > 0 : expanded?.[id] === true)
    groups.push({
      id,
      isRole,
      labelKey: isRole ? `purge.redteam.role.${id}` : "purge.redteam.group.plan",
      enabled,
      totalCount: allSkills.length,
      enabledCount,
      effectiveCount: enabled ? enabledCount : 0,
      allSelected: allSkills.length > 0 && enabledCount === allSkills.length,
      skills: allSkills,
      matchedSkills,
      visible,
      expanded: isExpanded,
    })
  }
  return groups
}

export function redteamPresetPatch(presetId, redteam) {
  const preset = REDTEAM_PRESETS.find((item) => item.id === presetId)
  if (!preset) return null
  const skillRoles = new Set(preset.skillRoles)
  const skills = {}
  for (const skill of Array.isArray(redteam?.skills) ? redteam.skills : []) {
    const groupId = REDTEAM_GROUP_IDS.includes(skill.role) ? skill.role : "plan"
    skills[skill.id] = skillRoles.has(groupId)
  }
  return {
    ...(preset.roles ? { roles: { ...preset.roles } } : {}),
    skills,
  }
}

export function redteamGroupTogglePatch(groupId, enable, redteam) {
  const skills = {}
  const desired = enable === true
  for (const skill of Array.isArray(redteam?.skills) ? redteam.skills : []) {
    const bucket = REDTEAM_GROUP_IDS.includes(skill.role) ? skill.role : "plan"
    if (bucket === groupId) skills[skill.id] = desired
  }
  return { skills }
}

// 2B: When enabling Red Team mode for the first time (0 skills enabled),
// automatically enable the `redteam-setup` onboarding guide so the AI can
// immediately inspect the environment and walk the user through prerequisites.
export function redteamEnablePatch(enabled, redteam) {
  if (enabled !== true) return { enabled: false }
  const patch = { enabled: true }
  const skills = Array.isArray(redteam?.skills) ? redteam.skills : null
  if (skills) {
    const anyOn = skills.some((skill) => skill?.enabled === true)
    const hasSetup = skills.some((skill) => skill?.id === "redteam-setup")
    if (!anyOn && hasSetup) patch.skills = { "redteam-setup": true }
  } else if (redteam?.skills && typeof redteam.skills === "object") {
    const anyOn = Object.values(redteam.skills).some((v) => v === true)
    if (!anyOn) patch.skills = { "redteam-setup": true }
  }
  return patch
}

// 2A: Show a one-click quick preset bar at the top of Red Team Data when Red
// Team mode is on but no operational skills (besides `redteam-setup`) are active.
export function needsRedteamPresetPrompt(redteam) {
  if (!redteam || redteam.enabled !== true) return false
  if (Array.isArray(redteam.skills)) {
    const roleMap = new Map((Array.isArray(redteam.roles) ? redteam.roles : []).map((r) => [r.id, r.enabled !== false]))
    return !redteam.skills.some(
      (skill) =>
        skill?.enabled === true &&
        skill.id !== "redteam-setup" &&
        (!skill.role || skill.role === "plan" || roleMap.get(skill.role) !== false),
    )
  }
  if (redteam.skills && typeof redteam.skills === "object") {
    return !Object.entries(redteam.skills).some(([id, on]) => on === true && id !== "redteam-setup")
  }
  return false
}

export const REDTEAM_QUICK_PRESET_IDS = Object.freeze(["recon", "web", "full"])

// ---- Read-only data overview & engagement helpers (shared by GUI + TUI) ----

export const REDTEAM_TABLE_IDS = Object.freeze([
  "assets",
  "vulns",
  "credentials",
  "webshells",
  "tunnels",
  "chain",
  "access",
  "evidence",
  "pocs",
  "scores",
  "attack_files",
])

export const REDTEAM_OVERVIEW_KINDS = Object.freeze([
  "assets",
  "vulns",
  "credentials",
  "webshells",
  "tunnels",
  "chain",
  "access",
  "evidence",
  "pocs",
])

export const REDTEAM_KIND_LABEL_KEYS = Object.freeze({
  assets: "purge.redteam.kind.assets",
  vulns: "purge.redteam.kind.vulns",
  credentials: "purge.redteam.kind.credentials",
  webshells: "purge.redteam.kind.webshells",
  tunnels: "purge.redteam.kind.tunnels",
  chain: "purge.redteam.kind.chain",
  access: "purge.redteam.kind.access",
  evidence: "purge.redteam.kind.evidence",
  pocs: "purge.redteam.kind.pocs",
  scores: "purge.redteam.kind.scores",
  attack_files: "purge.redteam.kind.attack_files",
})

function maxInt(value, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.floor(n)))
}

export const DEFAULT_ENGAGEMENT_NAME = "default"
export const MAX_ENGAGEMENT_NAME_LEN = 80
export const MAX_ENGAGEMENT_SCOPE_LEN = 500

export function normalizeEngagementScopeText(raw) {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, MAX_ENGAGEMENT_SCOPE_LEN)
}

export function formatEngagementName(t, name) {
  const tr = typeof t === "function" ? t : (key) => key
  const raw = typeof name === "string" ? name.trim() : ""
  if (!raw || raw.toLowerCase() === DEFAULT_ENGAGEMENT_NAME) {
    return tr("purge.redteam.data.defaultTargetName", {})
  }
  return raw
}

export function sortEngagementsForDisplay(engagements) {
  const list = Array.isArray(engagements) ? engagements.slice() : []
  const custom = []
  const defaults = []
  for (const item of list) {
    const itemName = typeof item === "string" ? item : String(item?.name ?? "")
    if (itemName.toLowerCase() === DEFAULT_ENGAGEMENT_NAME) defaults.push(item)
    else custom.push(item)
  }
  return [...custom, ...defaults]
}

export function validateEngagementName(raw, existingNames = []) {
  const text = String(raw ?? "")
  if (/[\u0000-\u001f\u007f]/.test(text)) {
    return { ok: false, key: "purge.redteam.data.nameInvalid", vars: {} }
  }
  const name = text.trim()
  if (!name) return { ok: false, key: "purge.redteam.data.nameRequired", vars: {} }
  if (name.length > MAX_ENGAGEMENT_NAME_LEN) {
    return { ok: false, key: "purge.redteam.data.nameTooLong", vars: { max: MAX_ENGAGEMENT_NAME_LEN } }
  }
  if (name.toLowerCase() === DEFAULT_ENGAGEMENT_NAME) {
    return { ok: false, key: "purge.redteam.data.nameReserved", vars: {} }
  }
  const lower = name.toLowerCase()
  for (const entry of Array.isArray(existingNames) ? existingNames : []) {
    const existing = typeof entry === "string" ? entry : String(entry?.name ?? "")
    if (existing.trim().toLowerCase() === lower) {
      return { ok: false, key: "purge.redteam.data.nameDuplicate", vars: { name } }
    }
  }
  return { ok: true, name }
}

export function normalizeRedteamOverview(raw) {
  const data = raw && typeof raw === "object" ? raw : {}
  const name = typeof data.engagement === "string" && data.engagement.trim() ? data.engagement.trim() : "default"
  const engagements = []
  const seen = new Set()
  for (const entry of Array.isArray(data.engagements) ? data.engagements : []) {
    const itemName = typeof entry === "string" ? entry : typeof entry?.name === "string" ? entry.name : ""
    if (!itemName || seen.has(itemName)) continue
    seen.add(itemName)
    engagements.push({
      id: Number.isFinite(Number(entry?.id)) ? Number(entry.id) : null,
      name: itemName,
      scope: normalizeEngagementScopeText(entry?.scope ?? ""),
      createdAt: String(entry?.created_at ?? entry?.createdAt ?? ""),
    })
  }
  if (!seen.has(name)) engagements.unshift({ id: null, name, scope: "", createdAt: "" })
  const activeEntry = engagements.find((item) => item.name === name)
  const scope = normalizeEngagementScopeText(data.scope ?? activeEntry?.scope ?? "")
  const counts = {}
  for (const id of REDTEAM_TABLE_IDS) counts[id] = maxInt(data.counts?.[id], 0)
  return { engagement: name, scope, engagements, counts }
}

export function normalizeRedteamList(raw, requestedKind = "assets") {
  const data = raw && typeof raw === "object" ? raw : {}
  const kind = REDTEAM_TABLE_IDS.includes(data.kind) ? data.kind : REDTEAM_TABLE_IDS.includes(requestedKind) ? requestedKind : "assets"
  const items = (Array.isArray(data.items) ? data.items : [])
    .filter((item) => item && typeof item === "object")
    .map((item) => ({ ...item }))
  const engagement = typeof data.engagement === "string" && data.engagement.trim() ? data.engagement.trim() : "default"
  const limit = maxInt(data.limit, 20, 1, 200)
  const offset = maxInt(data.offset, 0)
  const total = maxInt(data.total, items.length)
  return { kind, engagement, items, total, limit, offset }
}

export function redteamPageInfo(list) {
  const value = list && typeof list === "object" ? list : {}
  const total = maxInt(value.total, 0)
  const limit = maxInt(value.limit, 20, 1, 200)
  const offset = maxInt(value.offset, 0)
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const pageIndex = Math.min(totalPages - 1, Math.floor(offset / limit))
  return {
    pageIndex,
    pageNumber: pageIndex + 1,
    totalPages,
    limit,
    offset: pageIndex * limit,
    total,
    hasPrev: pageIndex > 0,
    hasNext: (pageIndex + 1) * limit < total,
    rangeStart: total === 0 ? 0 : pageIndex * limit + 1,
    rangeEnd: Math.min(total, (pageIndex + 1) * limit),
  }
}

function firstText(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue
    const text = typeof value === "string" ? value.trim() : String(value)
    if (text) return text
  }
  return ""
}

function clipDetailValue(text, max = 240) {
  const value = String(text ?? "")
  const limit = Math.max(1, Math.floor(Number.isFinite(Number(max)) ? Number(max) : 240))
  if (value.length <= limit) return value
  return `${value.slice(0, limit - 1)}…`
}

export function redteamItemTitle(kind, raw) {
  const item = raw && typeof raw === "object" ? raw : {}
  const id = firstText(item.id, "?")
  if (kind === "assets") {
    const host = firstText(item.ip, item.url, item.title, item.names, `#${id}`)
    const port = item.port !== undefined && item.port !== null && String(item.port) !== "" ? `:${item.port}` : ""
    const title = firstText(item.title, item.service, item.product)
    const priority = firstText(item.priority)
    return `${host}${port}${title && title !== host ? ` · ${title}` : ""}${priority ? ` · ${priority}` : ""}`
  }
  if (kind === "vulns") {
    const title = firstText(item.title, item.cve, item.target, `#${id}`)
    return `${title}${item.severity ? ` · ${item.severity}` : ""}${item.status ? ` · ${item.status}` : ""}`
  }
  if (kind === "credentials") {
    const who = firstText(item.username, item.account, item.name, `#${id}`)
    const where = firstText(item.target, item.url, item.host)
    return `${who}${where ? ` @ ${where}` : ""}${item.status ? ` · ${item.status}` : ""}`
  }
  if (kind === "webshells") {
    const url = firstText(item.url, item.target, `#${id}`)
    return `${url}${item.shell_type ? ` · ${item.shell_type}` : ""}${item.status ? ` · ${item.status}` : ""}`
  }
  if (kind === "tunnels") {
    const name = firstText(item.kind, item.name, `tunnel #${id}`)
    const listen = firstText(item.listen, item.listen_addr, item.port)
    const reach = firstText(item.reach, item.reach_networks)
    return `${name}${listen ? ` · ${listen}` : ""}${reach ? ` → ${reach}` : ""}${item.status ? ` · ${item.status}` : ""}`
  }
  if (kind === "chain") {
    const stage = firstText(item.stage_code, item.stage, "step")
    const tool = firstText(item.tool, item.title, item.name, `#${id}`)
    const result = firstText(item.result)
    return `${stage} · ${tool}${result ? ` · ${result}` : ""}`
  }
  if (kind === "access") {
    const account = firstText(item.account, item.username, `#${id}`)
    const target = firstText(item.target, item.host)
    const priv = firstText(item.privilege)
    return `${account}${target ? ` @ ${target}` : ""}${priv ? ` · ${priv}` : ""}${item.status ? ` · ${item.status}` : ""}`
  }
  if (kind === "evidence") {
    const title = firstText(item.title, item.target, item.url, `#${id}`)
    const status = firstText(item.status_code, item.status)
    return `${title}${status ? ` · ${status}` : ""}`
  }
  if (kind === "pocs") {
    const title = firstText(item.title, item.name, item.target, `#${id}`)
    return `${title}${item.target && item.target !== title ? ` · ${item.target}` : ""}`
  }
  return firstText(item.title, item.name, item.url, item.ip, `#${id}`)
}

export function redteamItemSubtitle(kind, raw) {
  const item = raw && typeof raw === "object" ? raw : {}
  if (kind === "assets") return firstText(item.service, item.product, item.names, item.test_status, item.scope)
  if (kind === "vulns") return firstText(item.target, item.cve, item.confidence)
  if (kind === "credentials") return firstText(item.source, item.tool, item.privilege)
  // Never expose webshell pass_key in main list row subtitles.
  if (kind === "webshells") return firstText(item.privilege, item.secret_ref)
  if (kind === "tunnels") return firstText(item.entry, item.command)
  if (kind === "chain") return firstText(item.at, item.created_at)
  if (kind === "access") return firstText(item.method, item.note)
  if (kind === "evidence") return firstText(item.method, item.url, item.target)
  if (kind === "pocs") return firstText(item.description, item.note, item.vuln_id ? `vuln #${item.vuln_id}` : "")
  return firstText(item.status, item.target, item.description)
}

const SENSITIVE_DETAIL_FIELDS = new Set([
  "secret_value",
  "pass_key",
  "password",
  "passwd",
  "token",
  "private_key",
  "api_key",
])

export function redactRedteamRecord(raw) {
  if (!raw || typeof raw !== "object") return {}
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_DETAIL_FIELDS.has(key.toLowerCase()) && value !== undefined && value !== null && String(value) !== "") {
      out[key] = maskRedteamSecret(String(value))
    } else {
      out[key] = value
    }
  }
  return out
}

export function formatRedteamItemMarkdown(t, kind, raw) {
  const tr = typeof t === "function" ? t : (key) => key
  const kindLabel = tr(REDTEAM_KIND_LABEL_KEYS[kind] ?? kind, {})
  const lines = [`### [${kindLabel}] ${redteamItemTitle(kind, raw)}`, ""]
  for (const line of redteamItemDetailLines(kind, raw, { maxLines: 40, maxChars: 600, maskSecrets: true })) {
    lines.push(`- **${line.key}**: ${line.value}`)
  }
  return `${lines.join("\n")}\n`
}

export function formatRedteamMarkdownSummary(t, payload) {
  const tr = typeof t === "function" ? t : (key) => key
  const data = payload && typeof payload === "object" ? payload : {}
  const targetName = formatEngagementName(tr, data.engagement ?? DEFAULT_ENGAGEMENT_NAME)
  const scope = normalizeEngagementScopeText(data.scope ?? "")
  const counts = data.counts && typeof data.counts === "object" ? data.counts : {}
  const sections = data.sections && typeof data.sections === "object" ? data.sections : {}
  const generatedAt = String(data.generatedAt ?? new Date().toISOString())

  const out = [
    `# ${tr("purge.redteam.data.exportTitle", { name: targetName })}`,
    "",
    `- ${tr("purge.redteam.data.engagementLine", { name: targetName })}`,
  ]
  if (scope) out.push(`- ${tr("purge.redteam.data.scopeLine", { scope })}`)
  out.push(`- ${tr("purge.redteam.data.exportGeneratedAt", { time: generatedAt })}`)
  out.push("")

  const summaryParts = REDTEAM_OVERVIEW_KINDS.map((kind) => {
    const label = tr(REDTEAM_KIND_LABEL_KEYS[kind], {})
    return `${label}: ${maxInt(counts[kind], 0)}`
  })
  out.push(`> ${summaryParts.join(" · ")}`)
  out.push("")

  let anySection = false
  for (const kind of REDTEAM_OVERVIEW_KINDS) {
    const items = Array.isArray(sections[kind]) ? sections[kind] : []
    const total = maxInt(counts[kind], items.length)
    if (total === 0 && items.length === 0) continue
    anySection = true
    const label = tr(REDTEAM_KIND_LABEL_KEYS[kind], {})
    out.push(`## ${label} (${total})`)
    out.push("")
    for (const item of items) {
      const safe = redactRedteamRecord(item)
      const title = redteamItemTitle(kind, safe)
      const sub = redteamItemSubtitle(kind, safe)
      out.push(`- ${title}${sub ? ` — ${sub}` : ""}`)
    }
    if (total > items.length) {
      out.push(`- … (+${total - items.length})`)
    }
    out.push("")
  }

  if (!anySection) {
    out.push(`_${tr("purge.redteam.data.exportEmpty", {})}_`)
    out.push("")
  }
  return out.join("\n")
}

export function redteamItemDetailLines(kind, raw, { maxLines = 40, maxChars = 240, maskSecrets = true } = {}) {
  void kind
  const item = raw && typeof raw === "object" ? raw : {}
  const keys = Object.keys(item)
  const lead = ["id", "engagement", "created_at", "updated_at"]
  const ordered = [
    ...lead.filter((key) => key in item),
    ...keys.filter((key) => !lead.includes(key)).sort(),
  ]
  const out = []
  for (const key of ordered) {
    if (out.length >= maxLines) break
    const value = item[key]
    let text = typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)
    if (maskSecrets && text && SENSITIVE_DETAIL_FIELDS.has(key.toLowerCase())) {
      text = maskRedteamSecret(text)
    }
    out.push({ key, value: clipDetailValue(text, maxChars) })
  }
  return out
}

// ---- Tool & environment single source of truth ------------------------------

export const REDTEAM_TOOL_GROUPS = Object.freeze({
  package: Object.freeze([
    "python3",
    "java",
    "nmap",
    "nuclei",
    "subfinder",
    "dnsx",
    "naabu",
    "httpx",
    "ffuf",
    "feroxbuster",
    "dirsearch",
    "gobuster",
    "sqlmap",
    "hashcat",
  ]),
  binary: Object.freeze(["fscan", "gogo", "frpc", "chisel"]),
  linuxOnly: Object.freeze(["hydra", "proxychains4", "enum4linux", "impacket-wmiexec"]),
})

export const REDTEAM_PREFLIGHT_COMMANDS = Object.freeze([
  ...REDTEAM_TOOL_GROUPS.package,
  ...REDTEAM_TOOL_GROUPS.binary,
  ...REDTEAM_TOOL_GROUPS.linuxOnly,
])

export const REDTEAM_LINUX_ONLY_COMMANDS = REDTEAM_TOOL_GROUPS.linuxOnly
export const REDTEAM_PREFLIGHT_ENV_KEYS = Object.freeze(["FOFA_KEY", "REDTEAM_VPS_HOST", "REDTEAM_VPS_KEY"])

// Minimal base CLI tools required by each enabled red-team role.
export const REDTEAM_ROLE_BASE_TOOLS = Object.freeze({
  recon: Object.freeze(["nmap", "httpx"]),
  assess: Object.freeze([]),
  "vuln-scan": Object.freeze(["nuclei"]),
  exploit: Object.freeze(["sqlmap"]),
  internal: Object.freeze(["fscan", "gogo"]),
})

// Explicit CLI tools required by each red-team skill (avoids false positives from
// prose mentions in onboarding or cross-reference docs).
export const REDTEAM_SKILL_TOOLS = Object.freeze({
  "redteam-setup": Object.freeze([]),
  "active-scan": Object.freeze(["nmap", "naabu"]),
  "asset-correlation": Object.freeze([]),
  "browser-automation": Object.freeze(["python3"]),
  "fofa-recon": Object.freeze(["python3"]),
  "kimi-webbridge": Object.freeze(["python3"]),
  "passive-recon": Object.freeze([]),
  "recon-pipeline": Object.freeze(["nmap", "subfinder", "dnsx", "naabu", "httpx", "python3"]),
  "web-fingerprint": Object.freeze(["httpx", "nuclei"]),
  "cn-proxy-pool": Object.freeze(["python3", "proxychains4"]),
  "dir-bruteforce": Object.freeze(["ffuf", "feroxbuster", "dirsearch", "gobuster"]),
  "nuclei-scan": Object.freeze(["nuclei", "httpx"]),
  "credential-attack": Object.freeze(["hydra", "hashcat"]),
  "shell-handler": Object.freeze(["python3"]),
  "unauth-exploit": Object.freeze(["proxychains4", "impacket-wmiexec"]),
  "vps-reverse-shell": Object.freeze(["python3"]),
  "webshell-toolkit": Object.freeze(["java"]),
  "chisel-tunnel": Object.freeze(["chisel", "proxychains4"]),
  "frp-tunnel": Object.freeze(["frpc", "proxychains4"]),
  "fscan-intranet": Object.freeze(["fscan"]),
  "gogo-intranet": Object.freeze(["gogo", "python3"]),
  "lateral-movement": Object.freeze(["hashcat", "proxychains4", "enum4linux", "impacket-wmiexec"]),
  "suo5-tunnel": Object.freeze(["proxychains4", "nmap"]),
})

export const REDTEAM_SKILL_DEFAULT_ROLE = Object.freeze({
  "redteam-setup": "plan",
  "active-scan": "recon",
  "asset-correlation": "recon",
  "browser-automation": "recon",
  "fofa-recon": "recon",
  "kimi-webbridge": "recon",
  "passive-recon": "recon",
  "recon-pipeline": "recon",
  "web-fingerprint": "recon",
  "cn-proxy-pool": "vuln-scan",
  "dir-bruteforce": "vuln-scan",
  "nuclei-scan": "vuln-scan",
  "credential-attack": "exploit",
  "shell-handler": "exploit",
  "unauth-exploit": "exploit",
  "vps-reverse-shell": "exploit",
  "webshell-toolkit": "exploit",
  "chisel-tunnel": "internal",
  "frp-tunnel": "internal",
  "fscan-intranet": "internal",
  "gogo-intranet": "internal",
  "lateral-movement": "internal",
  "suo5-tunnel": "internal",
})

// Collects enabled role ids and effective enabled skill ids from either raw
// `status.redteam` or normalized `model.card.redteam`.
function collectEnabledRedteam(redteam) {
  if (!redteam || typeof redteam !== "object") return null
  const enabledRoles = new Set()
  if (Array.isArray(redteam.roles)) {
    for (const role of redteam.roles) {
      if (role?.id && role.enabled === true) enabledRoles.add(role.id)
    }
  } else {
    const map = redteam.roles && typeof redteam.roles === "object" ? redteam.roles : {}
    for (const id of REDTEAM_ROLE_IDS) {
      if (map[id] !== false) enabledRoles.add(id)
    }
  }
  const enabledSkills = []
  const addSkill = (id, role) => {
    const effectiveRole = role || REDTEAM_SKILL_DEFAULT_ROLE[id] || ""
    if (effectiveRole && effectiveRole !== "plan" && !enabledRoles.has(effectiveRole)) return
    enabledSkills.push(id)
  }
  if (Array.isArray(redteam.skills)) {
    for (const skill of redteam.skills) {
      if (skill?.id && skill.enabled === true) addSkill(skill.id, skill.role)
    }
  } else if (redteam.skills && typeof redteam.skills === "object") {
    for (const [id, enabled] of Object.entries(redteam.skills)) {
      if (enabled === true) addSkill(id, "")
    }
  }
  return { enabledRoles, enabledSkills }
}

// Computes the deduplicated list of CLI tools required by the currently enabled
// red-team roles and skills. Accepts either raw `status.redteam` or normalized
// `model.card.redteam`. Returns `null` when redteam settings are unavailable.
export function requiredRedteamCommands(redteam) {
  const active = collectEnabledRedteam(redteam)
  if (!active) return null
  const required = new Set()
  for (const roleId of active.enabledRoles) {
    for (const tool of REDTEAM_ROLE_BASE_TOOLS[roleId] ?? []) required.add(tool)
  }
  for (const skillId of active.enabledSkills) {
    for (const tool of REDTEAM_SKILL_TOOLS[skillId] ?? []) required.add(tool)
  }
  return [...required]
}

// Filters full preflight command scan results to only the tools required by the
// user's active red-team roles & skills (unless `showAll` is true).
export function scopeEnvCommands(env, redteam, { showAll = false } = {}) {
  const commands =
    env?.commands && typeof env.commands === "object" ? env.commands : { present: [], missing: [], total: 0 }
  const allPresent = Array.isArray(commands.present) ? commands.present : []
  const allMissing = Array.isArray(commands.missing) ? commands.missing : []
  const allTotal = Math.max(Number(commands.total ?? 0), allPresent.length + allMissing.length)
  const required = showAll ? null : requiredRedteamCommands(redteam)
  if (required === null) {
    return {
      scoped: false,
      allTotal,
      allMissingCount: allMissing.length,
      present: allPresent,
      missing: allMissing,
      total: allTotal,
      scopedEnv: env,
    }
  }
  const reqSet = new Set(required)
  const present = allPresent.filter((name) => reqSet.has(name))
  const missing = allMissing.filter((name) => reqSet.has(name))
  const total = present.length + missing.length
  return {
    scoped: true,
    allTotal,
    allMissingCount: allMissing.length,
    present,
    missing,
    total,
    scopedEnv: {
      ...(env && typeof env === "object" ? env : {}),
      commands: { present, missing, total },
    },
  }
}

const BINARY_TOOL_SET = new Set(REDTEAM_TOOL_GROUPS.binary)
const LINUX_ONLY_TOOL_SET = new Set(REDTEAM_TOOL_GROUPS.linuxOnly)

export function groupMissingTools(missing) {
  const list = Array.isArray(missing) ? missing.map(String).filter(Boolean) : []
  const out = { package: [], binary: [], linuxOnly: [] }
  for (const name of list) {
    if (LINUX_ONLY_TOOL_SET.has(name)) out.linuxOnly.push(name)
    else if (BINARY_TOOL_SET.has(name)) out.binary.push(name)
    else out.package.push(name)
  }
  return out
}

export function platformRuntimeLabel(t, runtime, osFallback = "") {
  const tr = typeof t === "function" ? t : (key) => key
  const key =
    runtime === "windows"
      ? "purge.redteam.data.env.runtime.windows"
      : runtime === "macos"
        ? "purge.redteam.data.env.runtime.macos"
        : runtime === "wsl"
          ? "purge.redteam.data.env.runtime.wsl"
          : runtime === "linux"
            ? "purge.redteam.data.env.runtime.linux"
            : ""
  if (key) return tr(key, {})
  return String(osFallback || "—")
}

export function formatRedteamRolesSummary(t, redteam) {
  const tr = typeof t === "function" ? t : (key) => key
  const rt = redteam && typeof redteam === "object" ? redteam : {}
  const enabledRoleIds = []
  if (Array.isArray(rt.roles)) {
    for (const role of rt.roles) {
      if (role?.id && role.enabled === true) enabledRoleIds.push(role.id)
    }
  } else {
    const map = rt.roles && typeof rt.roles === "object" ? rt.roles : {}
    for (const id of REDTEAM_ROLE_IDS) {
      if (map[id] !== false) enabledRoleIds.push(id)
    }
  }
  const enabledRoleSet = new Set(enabledRoleIds)
  let skillsOn = 0
  let skillsTotal = Object.keys(REDTEAM_SKILL_DEFAULT_ROLE).length
  if (rt.totals && Number.isFinite(Number(rt.totals.skillsTotal))) {
    skillsOn = Number(rt.totals.enabled ?? 0)
    skillsTotal = Number(rt.totals.skillsTotal)
  } else if (Array.isArray(rt.skills)) {
    skillsTotal = rt.skills.length
    skillsOn = rt.skills.filter(
      (skill) => skill?.enabled === true && (!skill.role || skill.role === "plan" || enabledRoleSet.has(skill.role)),
    ).length
  } else if (rt.skills && typeof rt.skills === "object") {
    for (const [id, on] of Object.entries(rt.skills)) {
      if (on !== true) continue
      const role = REDTEAM_SKILL_DEFAULT_ROLE[id] || ""
      if (!role || role === "plan" || enabledRoleSet.has(role)) skillsOn += 1
    }
  }
  const rolesOn = enabledRoleIds.length
  const rolesTotal = REDTEAM_ROLE_IDS.length
  if (rolesOn === 0) {
    return tr("purge.redteam.data.env.rolesNone", { skillsOn, skillsTotal })
  }
  if (rolesOn === rolesTotal) {
    return tr("purge.redteam.data.env.rolesAll", { rolesTotal, skillsOn, skillsTotal })
  }
  const sep = tr("purge.redteam.data.env.roleSep", {})
  const roles = enabledRoleIds.map((id) => tr(`purge.redteam.role.${id}`, {})).join(sep)
  return tr("purge.redteam.data.env.rolesSome", { roles, rolesOn, rolesTotal, skillsOn, skillsTotal })
}

export function formatPlatformSummary(t, platform) {
  const tr = typeof t === "function" ? t : (key) => key
  const p = platform && typeof platform === "object" ? platform : {}
  const runtime = platformRuntimeLabel(tr, p.runtime, p.os)
  const arch = String(p.arch || "—")
  const bunState = tr(
    p.bun === true ? "purge.redteam.data.env.bunReady" : "purge.redteam.data.env.bunMissing",
    {},
  )
  return tr("purge.redteam.data.env.platformSummary", { runtime, arch, bun: bunState })
}

export function formatMissingToolsSummary(t, missing) {
  const tr = typeof t === "function" ? t : (key) => key
  const groups = groupMissingTools(missing)
  const parts = []
  if (groups.package.length > 0) {
    parts.push(tr("purge.redteam.data.env.summaryPackage", { count: groups.package.length }))
  }
  if (groups.binary.length > 0) {
    parts.push(tr("purge.redteam.data.env.summaryBinary", { count: groups.binary.length }))
  }
  if (groups.linuxOnly.length > 0) {
    parts.push(tr("purge.redteam.data.env.summaryLinuxOnly", { count: groups.linuxOnly.length }))
  }
  return parts.length > 0 ? parts.join(" · ") : tr("purge.redteam.data.env.missingNone", {})
}

export function buildMissingToolSections(env) {
  const missing = env?.commands?.missing ?? []
  const groups = groupMissingTools(missing)
  const runtime = String(env?.platform?.runtime ?? "")
  const sections = []

  if (groups.package.length > 0) {
    const guideKey =
      runtime === "windows"
        ? "purge.redteam.data.env.guidePackage.windows"
        : runtime === "macos"
          ? "purge.redteam.data.env.guidePackage.macos"
          : runtime === "wsl"
            ? "purge.redteam.data.env.guidePackage.wsl"
            : "purge.redteam.data.env.guidePackage.linux"
    sections.push({
      id: "package",
      titleKey: "purge.redteam.data.env.groupPackage",
      guideKey,
      tools: groups.package,
    })
  }

  if (groups.binary.length > 0) {
    sections.push({
      id: "binary",
      titleKey: "purge.redteam.data.env.groupBinary",
      guideKey: "purge.redteam.data.env.guideBinary",
      tools: groups.binary,
    })
  }

  if (groups.linuxOnly.length > 0) {
    sections.push({
      id: "linuxOnly",
      titleKey: "purge.redteam.data.env.groupLinuxOnly",
      guideKey:
        runtime === "windows"
          ? "purge.redteam.data.env.guideLinuxOnly.windows"
          : "purge.redteam.data.env.guideLinuxOnly.posix",
      tools: groups.linuxOnly,
    })
  }

  return sections
}

export function formatMissingToolsReport(t, env) {
  const tr = typeof t === "function" ? t : (key) => key
  const sections = buildMissingToolSections(env)
  if (sections.length === 0) return tr("purge.redteam.data.env.missingNone", {})
  return sections
    .map((sec) =>
      [
        `[${tr(sec.titleKey, { count: sec.tools.length })}]`,
        sec.tools.join(", "),
        `→ ${tr(sec.guideKey, {})}`,
      ].join("\n"),
    )
    .join("\n\n")
}

export const REDTEAM_ENV_SPECS = Object.freeze([
  Object.freeze({
    key: "FOFA_KEY",
    slug: "fofa",
    labelKey: "purge.redteam.data.env.fofa",
    placeholderKey: "purge.redteam.data.env.placeholder.fofa",
    hintKey: "purge.redteam.data.env.help.fofa",
    secret: true,
  }),
  Object.freeze({
    key: "REDTEAM_VPS_HOST",
    slug: "vps-host",
    labelKey: "purge.redteam.data.env.vpsHost",
    placeholderKey: "purge.redteam.data.env.placeholder.vpsHost",
    hintKey: "purge.redteam.data.env.help.vpsHost",
    secret: false,
  }),
  Object.freeze({
    key: "REDTEAM_VPS_USER",
    slug: "vps-user",
    labelKey: "purge.redteam.data.env.vpsUser",
    placeholderKey: "purge.redteam.data.env.placeholder.vpsUser",
    hintKey: "purge.redteam.data.env.help.vpsUser",
    secret: false,
  }),
  Object.freeze({
    key: "REDTEAM_VPS_KEY",
    slug: "vps-key",
    labelKey: "purge.redteam.data.env.vpsKey",
    placeholderKey: "purge.redteam.data.env.placeholder.vpsKey",
    hintKey: "purge.redteam.data.env.help.vpsKey",
    secret: false,
  }),
  Object.freeze({
    key: "PURGE_TOOLS_DIR",
    slug: "tools-dir",
    labelKey: "purge.redteam.data.env.toolsDir",
    placeholderKey: "purge.redteam.data.env.placeholder.toolsDir",
    hintKey: "purge.redteam.data.env.help.toolsDir",
    secret: false,
  }),
  Object.freeze({
    key: "WORDLISTS_DIR",
    slug: "wordlists-dir",
    labelKey: "purge.redteam.data.env.wordlistsDir",
    placeholderKey: "purge.redteam.data.env.placeholder.wordlistsDir",
    hintKey: "purge.redteam.data.env.help.wordlistsDir",
    secret: false,
  }),
])

export const REDTEAM_ENV_KEYS = Object.freeze(REDTEAM_ENV_SPECS.map((spec) => spec.key))
export const REDTEAM_SECRET_ENV_KEYS = Object.freeze(
  new Set(REDTEAM_ENV_SPECS.filter((spec) => spec.secret === true).map((spec) => spec.key)),
)

export const REDTEAM_ROLE_ENV_KEYS = Object.freeze({
  recon: Object.freeze(["PURGE_TOOLS_DIR"]),
  assess: Object.freeze([]),
  "vuln-scan": Object.freeze(["PURGE_TOOLS_DIR"]),
  exploit: Object.freeze(["REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY"]),
  internal: Object.freeze(["PURGE_TOOLS_DIR", "REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY"]),
})

export const REDTEAM_SKILL_ENV_KEYS = Object.freeze({
  "redteam-setup": Object.freeze([]),
  "active-scan": Object.freeze(["PURGE_TOOLS_DIR"]),
  "asset-correlation": Object.freeze([]),
  "browser-automation": Object.freeze([]),
  "fofa-recon": Object.freeze(["FOFA_KEY"]),
  "kimi-webbridge": Object.freeze([]),
  "passive-recon": Object.freeze([]),
  "recon-pipeline": Object.freeze(["PURGE_TOOLS_DIR", "WORDLISTS_DIR"]),
  "web-fingerprint": Object.freeze(["PURGE_TOOLS_DIR"]),
  "cn-proxy-pool": Object.freeze([]),
  "dir-bruteforce": Object.freeze(["PURGE_TOOLS_DIR", "WORDLISTS_DIR"]),
  "nuclei-scan": Object.freeze(["PURGE_TOOLS_DIR"]),
  "credential-attack": Object.freeze(["WORDLISTS_DIR"]),
  "shell-handler": Object.freeze(["REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY", "PURGE_TOOLS_DIR"]),
  "unauth-exploit": Object.freeze([]),
  "vps-reverse-shell": Object.freeze(["REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY", "PURGE_TOOLS_DIR"]),
  "webshell-toolkit": Object.freeze(["PURGE_TOOLS_DIR"]),
  "chisel-tunnel": Object.freeze(["REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY", "PURGE_TOOLS_DIR"]),
  "frp-tunnel": Object.freeze(["REDTEAM_VPS_HOST", "REDTEAM_VPS_USER", "REDTEAM_VPS_KEY", "PURGE_TOOLS_DIR"]),
  "fscan-intranet": Object.freeze(["PURGE_TOOLS_DIR", "REDTEAM_VPS_HOST", "REDTEAM_VPS_USER"]),
  "gogo-intranet": Object.freeze(["PURGE_TOOLS_DIR", "REDTEAM_VPS_HOST"]),
  "lateral-movement": Object.freeze(["WORDLISTS_DIR"]),
  "suo5-tunnel": Object.freeze(["PURGE_TOOLS_DIR"]),
})

// Computes the ordered list of runtime config keys required by active red-team roles & skills.
export function requiredRedteamEnvKeys(redteam) {
  const active = collectEnabledRedteam(redteam)
  if (!active) return null
  const required = new Set()
  for (const roleId of active.enabledRoles) {
    for (const key of REDTEAM_ROLE_ENV_KEYS[roleId] ?? []) required.add(key)
  }
  for (const skillId of active.enabledSkills) {
    for (const key of REDTEAM_SKILL_ENV_KEYS[skillId] ?? []) required.add(key)
  }
  return REDTEAM_ENV_KEYS.filter((k) => required.has(k))
}

export function scopeEnvSpecs(redteam, { showAll = false } = {}) {
  const allTotal = REDTEAM_ENV_SPECS.length
  const keys = showAll ? null : requiredRedteamEnvKeys(redteam)
  if (keys === null) {
    return { scoped: false, specs: [...REDTEAM_ENV_SPECS], allTotal }
  }
  const keySet = new Set(keys)
  return {
    scoped: true,
    specs: REDTEAM_ENV_SPECS.filter((spec) => keySet.has(spec.key)),
    allTotal,
  }
}

export const MAX_REDTEAM_ENV_VALUE_LEN = 1024
const PEM_PRIVATE_KEY_RE = /-----\s*BEGIN[\sA-Z]*PRIVATE KEY\s*-----/i

export function validateRedteamEnvValue(key, raw) {
  const text = String(raw ?? "")
  if (/[\r\n\u0000-\u001f\u007f]/.test(text)) {
    return { ok: false, key: "purge.redteam.data.env.errorControlChars", vars: {} }
  }
  const trimmed = text.trim()
  if (trimmed.length > MAX_REDTEAM_ENV_VALUE_LEN) {
    return { ok: false, key: "purge.redteam.data.env.errorTooLong", vars: { max: MAX_REDTEAM_ENV_VALUE_LEN } }
  }
  if (key === "REDTEAM_VPS_KEY" && PEM_PRIVATE_KEY_RE.test(trimmed)) {
    return { ok: false, key: "purge.redteam.data.env.errorPemContent", vars: {} }
  }
  return { ok: true, value: trimmed }
}

export function maskRedteamSecret(value) {
  const text = String(value ?? "").trim()
  if (!text) return ""
  if (text.includes("••••")) return text
  if (text.length <= 6) return "••••••"
  if (text.length <= 10) return `${text.slice(0, 2)}••••${text.slice(-2)}`
  return `${text.slice(0, 4)}••••${text.slice(-4)}`
}

export function formatEnvTemplate(platform, specs = REDTEAM_ENV_SPECS) {
  const isWin = String(platform?.runtime ?? "") === "windows" || String(platform?.os ?? "") === "win32"
  const list = Array.isArray(specs) && specs.length > 0 ? specs : REDTEAM_ENV_SPECS
  const keys = list.map((spec) => (typeof spec === "string" ? spec : spec.key))
  if (isWin) return keys.map((k) => `$env:${k} = ""`).join("\n")
  return keys.map((k) => `export ${k}=""`).join("\n")
}

// Whitelist-only env status for UI: never copy raw secret values or unknown fields.
export function normalizeRedteamEnvStatus(raw) {
  const data = raw && typeof raw === "object" ? raw : {}
  const platform = data.platform && typeof data.platform === "object" ? data.platform : {}
  const commands = data.commands && typeof data.commands === "object" ? data.commands : {}
  const rawEnv = data.env && typeof data.env === "object" ? data.env : {}
  const normalizeEntry = (spec) => {
    const item = rawEnv[spec.key] && typeof rawEnv[spec.key] === "object" ? rawEnv[spec.key] : {}
    const configured = item.configured === true
    const rawSource = String(item.source ?? "")
    const source = rawSource === "ui" || rawSource === "env" ? rawSource : configured ? "env" : "none"
    const rawPreview = configured && typeof item.preview === "string" ? item.preview.trim().slice(0, MAX_REDTEAM_ENV_VALUE_LEN) : ""
    const preview = configured ? (spec.secret ? maskRedteamSecret(rawPreview) : rawPreview) : ""
    const entry = { configured, source, preview }
    if (typeof item.pathExists === "boolean") entry.pathExists = item.pathExists
    return entry
  }
  const env = {}
  for (const spec of REDTEAM_ENV_SPECS) env[spec.key] = normalizeEntry(spec)
  return {
    platform: {
      os: String(platform.os ?? ""),
      arch: String(platform.arch ?? ""),
      bun: platform.bun === true,
      bunVersion: String(platform.bunVersion ?? ""),
      wsl: platform.wsl === true,
      runtime: String(platform.runtime ?? ""),
    },
    commands: {
      present: (Array.isArray(commands.present) ? commands.present : []).map(String),
      missing: (Array.isArray(commands.missing) ? commands.missing : []).map(String),
      total: maxInt(commands.total, 0),
    },
    env,
  }
}
