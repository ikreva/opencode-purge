// Preview and model-policy sub-screen controller for OpenCode CLI/TUI plugin.
// Encapsulates model catalog loading, rule prompt dialogs, instant-save policy
// edits, and read-only prompt preview navigation.

import {
  MAX_RULES_PER_SIDE,
  draftAddRule,
  draftRemoveRuleAt,
  draftWithMode,
  mergePickModels,
  policyDraft,
  policyDraftToPolicy,
  policyDraftValid,
  policyParts,
  togglePick,
} from "../../../core/policy-editor.js"
import { buildPolicyRows, normalizeModelCatalog } from "../../../core/tui-engine.js"

export function createTuiPolicyController(deps: {
  context: any
  t: (key: string, vars?: Record<string, unknown>) => string
  isDisposed: () => boolean
  isPromptBusy: () => boolean
  setPromptBusy: (active: boolean) => void
  busy: () => string
  screen: () => string
  setScreen: (next: string) => void
  setSelectedId: (id: string) => void
  currentDir: () => string
  currentModel: () => any
  currentRows: () => any[]
  draft: () => any
  setDraft: (next: any) => void
  setRuleErrorKey: (key: string) => void
  catalog: () => any
  setCatalog: (next: any) => void
  setPreviewExpanded: (updater: string | ((prev: string) => string)) => void
  refresh: () => Promise<void>
  runRpc: (method: string, input: any, toastDescriptor?: any) => Promise<any>
  showToast: (descriptor: any) => void
}) {
  const {
    context,
    t,
    isDisposed,
    isPromptBusy,
    setPromptBusy,
    busy,
    screen,
    setScreen,
    setSelectedId,
    currentDir,
    currentModel,
    currentRows,
    draft,
    setDraft,
    setRuleErrorKey,
    catalog,
    setCatalog,
    setPreviewExpanded,
    refresh,
    runRpc,
    showToast,
  } = deps

  let modelsInflight = false
  let lastServerPolicyJson = ""

  function policyJson(policy: any) {
    try {
      return JSON.stringify(policyParts(policy))
    } catch {
      return ""
    }
  }

  function reconcilePolicy(nextPolicy: any) {
    const nextJson = policyJson(nextPolicy)
    if (!nextJson || nextJson === lastServerPolicyJson) return
    lastServerPolicyJson = nextJson
    if (screen() !== "policy") return
    const current = draft()
    if (!current) return
    const rebuilt = policyDraft(nextPolicy)
    setDraft(current.mode === "pick" && rebuilt.mode === "pick" ? { ...rebuilt, query: current.query ?? "" } : rebuilt)
  }

  async function loadModels() {
    const dir = currentDir()
    const cached = catalog()
    if (modelsInflight) return
    if (cached.dir === dir && (cached.state === "ready" || cached.state === "loading")) return
    modelsInflight = true
    setCatalog({ dir, state: "loading", models: [] })
    try {
      const modelApi = context?.client?.model
      if (!modelApi || typeof modelApi.list !== "function") throw new Error("model.list unavailable")
      const payload = await modelApi.list(dir ? { location: { directory: dir } } : {})
      if (isDisposed()) return
      const models = normalizeModelCatalog(payload)
      setCatalog({ dir, state: models.length > 0 ? "ready" : "unavailable", models })
    } catch {
      if (isDisposed()) return
      setCatalog({ dir, state: "unavailable", models: [] })
    } finally {
      modelsInflight = false
    }
  }

  function mergedPickModels(currentDraft: any) {
    const activeModel = currentModel().card.status.model
    return mergePickModels(catalog().models, currentDraft?.pick, activeModel ? [activeModel] : [])
  }

  function syncPickSelection(nextDraft: any) {
    try {
      const rows = buildPolicyRows(nextDraft, mergedPickModels(nextDraft), t)
      const first = rows.find((row: any) => row.kind === "model")
      setSelectedId(first ? first.id : "policy:pick:search")
    } catch {
      setSelectedId("policy:pick:search")
    }
  }

  function openPreview() {
    if (busy() || screen() === "preview") return
    setPreviewExpanded("")
    setSelectedId("preview:back")
    setScreen("preview")
    void refresh()
  }

  function closePreview() {
    setScreen("main")
    setPreviewExpanded("")
    setSelectedId("status-preview")
  }

  function activatePreviewRow(row: any) {
    if (!row) return
    if (row.kind === "previewBack") {
      closePreview()
      return
    }
    if (row.kind === "previewRefresh") {
      void refresh()
      return
    }
    if (row.kind === "previewLayer") {
      if (row.disabled) return
      setPreviewExpanded((prev) => (prev === row.layerId ? "" : row.layerId))
    }
  }

  function openPolicyEditor() {
    if (busy() || screen() === "policy") return
    const serverPolicy = currentModel().card.defaults.modelPolicy
    lastServerPolicyJson = policyJson(serverPolicy)
    const next = policyDraft(serverPolicy)
    setDraft(next)
    setRuleErrorKey("")
    setSelectedId(`policy:mode:${next.mode}`)
    setScreen("policy")
    void loadModels()
  }

  function closePolicyEditor() {
    setScreen("main")
    setDraft(null)
    setRuleErrorKey("")
    setSelectedId("policy")
  }

  async function savePolicyIfValid(next: any) {
    setDraft(next)
    if (!policyDraftValid(next) || busy() || isDisposed()) return
    const policy = policyDraftToPolicy(next)
    if (!policy) return
    await runRpc(
      "setSettings",
      { modelPolicy: policy },
      { key: "purge.toast.saved", vars: {}, variant: "success" },
    )
  }

  async function openRulePrompt(side: string) {
    if (busy() || isPromptBusy() || isDisposed()) return
    if (side !== "include" && side !== "exclude") return
    const dialog = context?.ui?.dialog
    if (!dialog || typeof dialog.prompt !== "function") {
      showToast({ key: "purge.error.dialogUnavailable", vars: {}, variant: "error" })
      return
    }
    setPromptBusy(true)
    setRuleErrorKey("")
    try {
      const placeholderKey =
        side === "include" ? "purge.policy.edit.includePlaceholder" : "purge.policy.edit.excludePlaceholder"
      const titleKey = side === "include" ? "purge.policy.edit.includeTitle" : "purge.policy.edit.excludeTitle"
      const answer = await dialog.prompt({
        title: t("purge.policy.edit.title"),
        description: `${t(titleKey)} · ${t("purge.host.tui.editHint")}`,
        placeholder: t(placeholderKey),
        value: "",
      })
      if (isDisposed() || typeof answer !== "string") return
      const current = draft()
      if (!current || current.mode !== "rules") return
      const result = draftAddRule(current, side, answer)
      if (!result.ok) {
        setRuleErrorKey(result.key)
        return
      }
      setRuleErrorKey("")
      setSelectedId(`policy:rule:${side}:add`)
      await savePolicyIfValid(result.draft)
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({
          key: "purge.toast.error",
          vars: { message: String(error?.message ?? error) },
          variant: "error",
        })
      }
    } finally {
      setPromptBusy(false)
    }
  }

  function activatePolicyRow(row: any) {
    const current = draft()
    if (!current || !row) return
    if (row.kind === "policyBack") {
      closePolicyEditor()
      return
    }
    if (busy()) return
    if (row.kind === "mode") {
      if (row.mode === current.mode) return
      setRuleErrorKey("")
      void savePolicyIfValid(draftWithMode(current, row.mode))
      return
    }
    if (row.kind === "pickSearch") {
      const first = currentRows().find((item: any) => item.kind === "model")
      if (first) setSelectedId(first.id)
      return
    }
    if (row.kind === "model") {
      const next = togglePick(current, row.modelKey)
      if (next === current) {
        showToast({ key: "purge.policy.edit.pickLimit", vars: { max: MAX_RULES_PER_SIDE }, variant: "error" })
        return
      }
      void savePolicyIfValid(next)
      return
    }
    if (row.kind === "rule") {
      setRuleErrorKey("")
      setSelectedId(`policy:rule:${row.ruleSide}:add`)
      void savePolicyIfValid(draftRemoveRuleAt(current, row.ruleSide, row.ruleIndex))
      return
    }
    if (row.kind === "ruleAdd") {
      void openRulePrompt(row.ruleSide)
    }
  }

  return {
    mergedPickModels,
    reconcilePolicy,
    syncPickSelection,
    openPreview,
    closePreview,
    activatePreviewRow,
    openPolicyEditor,
    closePolicyEditor,
    activatePolicyRow,
  }
}
