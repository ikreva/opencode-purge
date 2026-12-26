// Shared, zero-dependency policy editor state machine, validation, and model
// catalog merger. Consumed by OpenCode Desktop and OpenCode TUI so both
// surfaces enforce identical rules.

export const POLICY_MODES = Object.freeze(["all", "pick", "rules"])
export const RULE_SIDES = Object.freeze(["include", "exclude"])
export const MAX_RULE_LENGTH = 256
export const MAX_RULES_PER_SIDE = 64

export function uniquePatterns(value) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item !== "string") continue
    const pattern = item.trim()
    if (!pattern) continue
    const lower = pattern.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(pattern)
  }
  return out
}

export function policyParts(policy) {
  const include = uniquePatterns(policy?.include)
  const exclude = uniquePatterns(policy?.exclude)
  return { include: include.length > 0 ? include : ["*"], exclude }
}

export function policyOptionOf(policy) {
  const parts = policyParts(policy)
  if (parts.include.length === 1 && parts.include[0] === "*" && parts.exclude.length === 0) return "all"
  if (parts.exclude.length === 0 && parts.include.length > 0 && parts.include.every((rule) => !/[*?]/.test(rule))) {
    return "pick"
  }
  return "rules"
}

export function policySummary(policy) {
  const option = policyOptionOf(policy)
  const parts = policyParts(policy)
  if (option === "all") return { key: "purge.policy.summary.all", vars: {} }
  if (option === "pick") return { key: "purge.policy.summary.pick", vars: { count: parts.include.length } }
  return { key: "purge.policy.summary.rules", vars: { count: parts.include.length + parts.exclude.length } }
}

export function policyEditorView(policy) {
  const option = policyOptionOf(policy)
  return {
    title: { key: "purge.policy.edit.title", vars: {} },
    option,
    options: [
      { id: "all", labelKey: "purge.policy.edit.option.all", checked: option === "all" },
      { id: "pick", labelKey: "purge.policy.edit.option.pick", checked: option === "pick" },
      { id: "rules", labelKey: "purge.policy.edit.option.rules", checked: option === "rules" },
    ],
    policy: policyParts(policy),
    summary: policySummary(policy),
  }
}

export function policyDraft(policy) {
  const option = policyOptionOf(policy)
  const parts = policyParts(policy)
  return {
    mode: option,
    pick: option === "pick" ? [...parts.include] : [],
    rules: option === "rules" ? { include: [...parts.include], exclude: [...parts.exclude] } : { include: [], exclude: [] },
    query: "",
  }
}

export function policyDraftValid(draft) {
  const mode = draft?.mode
  if (mode === "all") return true
  if (mode === "pick") return uniquePatterns(draft?.pick).length > 0
  if (mode === "rules") return uniquePatterns(draft?.rules?.include).length > 0
  return false
}

export function policyDraftToPolicy(draft) {
  if (!policyDraftValid(draft)) return null
  if (draft.mode === "all") return { include: ["*"], exclude: [] }
  if (draft.mode === "pick") return { include: uniquePatterns(draft.pick), exclude: [] }
  return { include: uniquePatterns(draft.rules.include), exclude: uniquePatterns(draft.rules.exclude) }
}

export function validateRule(pattern, existing = []) {
  if (typeof pattern !== "string") return { ok: false, key: "purge.policy.edit.errorInvalid" }
  if (/[\u0000-\u001f\u007f-\u009f]/.test(pattern)) return { ok: false, key: "purge.policy.edit.errorInvalid" }
  const value = pattern.trim()
  if (value.length === 0) return { ok: false, key: "purge.policy.edit.errorInvalid" }
  if (/\s/.test(value)) return { ok: false, key: "purge.policy.edit.errorWhitespace" }
  if (value.length > MAX_RULE_LENGTH) return { ok: false, key: "purge.policy.edit.errorInvalid" }
  const current = uniquePatterns(existing)
  if (current.length >= MAX_RULES_PER_SIDE) return { ok: false, key: "purge.policy.edit.errorInvalid" }
  const lower = value.toLowerCase()
  if (current.some((item) => item.toLowerCase() === lower)) {
    return { ok: false, key: "purge.policy.edit.errorDuplicate" }
  }
  return { ok: true, pattern: value, key: "" }
}

export function addRule(policy, kind, pattern) {
  if (kind !== "include" && kind !== "exclude") return { ok: false, key: "purge.policy.edit.errorInvalid" }
  const include = uniquePatterns(policy?.include)
  const exclude = uniquePatterns(policy?.exclude)
  const target = kind === "include" ? include : exclude
  const checked = validateRule(pattern, target)
  if (!checked.ok) return checked
  const next = {
    include: kind === "include" ? [...include, checked.pattern] : include,
    exclude: kind === "exclude" ? [...exclude, checked.pattern] : exclude,
  }
  return { ok: true, pattern: checked.pattern, policy: next, key: "" }
}

export function removeRule(policy, kind, pattern) {
  const include = uniquePatterns(policy?.include)
  const exclude = uniquePatterns(policy?.exclude)
  if (kind !== "include" && kind !== "exclude") return { include, exclude }
  const lower = String(pattern ?? "").toLowerCase()
  return {
    include: kind === "include" ? include.filter((item) => item.toLowerCase() !== lower) : include,
    exclude: kind === "exclude" ? exclude.filter((item) => item.toLowerCase() !== lower) : exclude,
  }
}

export function draftModeOf(draft) {
  return draft?.mode === "pick" || draft?.mode === "rules" ? draft.mode : "all"
}

function cloneDraft(draft) {
  const rules = draft?.rules && typeof draft.rules === "object" ? draft.rules : {}
  return {
    mode: draftModeOf(draft),
    pick: uniquePatterns(draft?.pick),
    rules: {
      include: uniquePatterns(rules.include),
      exclude: uniquePatterns(rules.exclude),
    },
    query: typeof draft?.query === "string" ? draft.query : "",
  }
}

export function draftWithMode(draft, mode) {
  const next = cloneDraft(draft)
  next.mode = mode === "pick" || mode === "rules" ? mode : "all"
  next.query = ""
  return next
}

export function togglePick(draft, key, forced) {
  const value = typeof key === "string" ? key.trim() : ""
  if (!value) return draft
  const next = cloneDraft(draft)
  const lower = value.toLowerCase()
  const exists = next.pick.some((item) => item.toLowerCase() === lower)
  const shouldInclude = typeof forced === "boolean" ? forced : !exists
  if (shouldInclude) {
    if (!exists) {
      if (next.pick.length >= MAX_RULES_PER_SIDE) return draft
      next.pick.push(value)
    }
  } else {
    next.pick = next.pick.filter((item) => item.toLowerCase() !== lower)
  }
  return next
}

export function isModelPicked(pick, key) {
  const lower = String(key ?? "").trim().toLowerCase()
  if (!lower || !Array.isArray(pick)) return false
  return pick.some((item) => typeof item === "string" && item.trim().toLowerCase() === lower)
}

export function draftAddRule(draft, side, pattern) {
  if (side !== "include" && side !== "exclude") {
    return { ok: false, key: "purge.policy.edit.errorInvalid", draft }
  }
  const next = cloneDraft(draft)
  const added = addRule(next.rules, side, pattern)
  if (!added.ok) return { ok: false, key: added.key, draft }
  next.rules = added.policy
  return { ok: true, key: "", draft: next }
}

export function draftRemoveRule(draft, side, pattern) {
  const next = cloneDraft(draft)
  next.rules = removeRule(next.rules, side, pattern)
  return next
}

export function draftRemoveRuleAt(draft, side, index) {
  const next = cloneDraft(draft)
  if (side !== "include" && side !== "exclude") return next
  if (index >= 0 && index < next.rules[side].length) next.rules[side].splice(index, 1)
  return next
}

// Merge live model catalog with saved selection keys (case-insensitive dedup)
// so saved models that are currently absent from the catalog stay visible and
// can still be unchecked across all four UIs.
export function mergePickModels(catalog, pick = [], extraKeys = []) {
  const found = new Map()
  const seenLower = new Set()
  for (const model of Array.isArray(catalog) ? catalog : []) {
    if (!model || typeof model.key !== "string" || !model.key.trim()) continue
    const key = model.key.trim()
    const lower = key.toLowerCase()
    if (seenLower.has(lower)) continue
    seenLower.add(lower)
    const slash = key.indexOf("/")
    const providerId = model.providerId || model.provider || (slash > 0 ? key.slice(0, slash) : "")
    found.set(key, {
      key,
      label: String(model.label || model.name || key),
      provider: String(model.providerName || providerId || ""),
      providerId: String(providerId || ""),
      providerName: String(model.providerName || ""),
      ...(model.saved ? { saved: true } : {}),
    })
  }
  for (const raw of [...(Array.isArray(extraKeys) ? extraKeys : []), ...(Array.isArray(pick) ? pick : [])]) {
    const key = typeof raw === "string" ? raw.trim() : ""
    if (!key) continue
    const lower = key.toLowerCase()
    if (seenLower.has(lower)) continue
    seenLower.add(lower)
    const slash = key.indexOf("/")
    const providerId = slash > 0 ? key.slice(0, slash) : ""
    const modelId = slash > 0 ? key.slice(slash + 1) : key
    found.set(key, {
      key,
      label: modelId || key,
      provider: providerId,
      providerId,
      providerName: "",
      saved: true,
    })
  }
  return [...found.values()].sort((a, b) => a.key.localeCompare(b.key))
}

export function filterPickModels(models, query) {
  const needle = String(query ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim()
    .toLowerCase()
  const list = Array.isArray(models) ? models : []
  if (!needle) return [...list]
  return list.filter((model) => {
    if (!model || typeof model.key !== "string") return false
    const haystack = [model.key, model.label, model.provider, model.providerId, model.providerName]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
    return haystack.includes(needle)
  })
}
