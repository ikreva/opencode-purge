// Preview and model-policy sub-page controller for OpenCode Desktop GUI.
// Encapsulates model catalog merging, instant-save policy draft actions, and
// read-only prompt preview state transitions.

"use strict"

function createPolicyController({
  core,
  state,
  changed,
  Models,
  ensureEditors,
  fetchProbe,
  refresh,
  getInflight,
  runRpc,
  toastKey,
  copyLayerText,
  currentModel,
  isSettingsBusy,
}) {
  let lastServerPolicyJson = ""

  function policyJson(policy) {
    try {
      return JSON.stringify(core.policyParts(policy))
    } catch {
      return ""
    }
  }

  function reconcilePolicy(nextPolicy) {
    const nextJson = policyJson(nextPolicy)
    if (!nextJson || nextJson === lastServerPolicyJson) return
    lastServerPolicyJson = nextJson
    if (!state.policyOpen || !state.policyDraft) return
    const nextDraft = core.policyDraft(nextPolicy)
    state.policyDraft = nextDraft
  }

  function modelCatalog(currentModelKey) {
    let list = []
    try {
      if (Models && typeof Models.List === "function") list = Models.List()
    } catch {
      list = []
    }
    const raw = (Array.isArray(list) ? list : [])
      .filter((item) => item && typeof item === "object" && item.enabled !== false)
      .map((item) => {
        const providerId = String(item.providerId ?? item.providerID ?? "")
        const modelId = String(item.modelId ?? item.modelID ?? item.id ?? "")
        if (!modelId) return null
        const key = providerId ? `${providerId}/${modelId}` : modelId
        return {
          key,
          providerId,
          label: String(item.name || modelId || key),
          providerName: String(item.providerName ?? ""),
        }
      })
      .filter(Boolean)
    return core.mergePickModels(raw, state.policyDraft?.pick ?? [], currentModelKey ? [currentModelKey] : [])
  }

  function resetPolicyEditorInputs() {
    const allEditors = ensureEditors()
    if (!allEditors) return
    for (const key of ["search", "include", "exclude"]) {
      const entry = allEditors[key]
      if (!entry) continue
      entry.text = ""
      try {
        entry.editor?.SetText?.("")
      } catch {}
    }
  }

  function openPreviewPage() {
    state.policyOpen = false
    state.redteamConfigOpen = false
    state.previewOpen = true
    state.expanded = ""
    changed.Fire()
    const request = getInflight()
    void fetchProbe().then((probe) => {
      if (!probe || request !== getInflight()) return
      state.probe = probe
      state.error = false
      changed.Fire()
    })
  }

  function closePreviewPage() {
    state.previewOpen = false
    state.expanded = ""
    changed.Fire()
  }

  function openPolicyEditor() {
    resetPolicyEditorInputs()
    state.previewOpen = false
    state.redteamConfigOpen = false
    const serverPolicy = currentModel().card.defaults.modelPolicy
    lastServerPolicyJson = policyJson(serverPolicy)
    state.policyDraft = core.policyDraft(serverPolicy)
    state.policyOpen = true
    changed.Fire()
  }

  function closePolicyEditor() {
    resetPolicyEditorInputs()
    state.policyOpen = false
    state.policyDraft = null
    changed.Fire()
  }

  function currentDraft() {
    if (!state.policyDraft) state.policyDraft = core.policyDraft(currentModel().card.defaults.modelPolicy)
    return state.policyDraft
  }

  async function savePolicyIfValid(next) {
    state.policyDraft = next
    changed.Fire()
    if (!core.policyDraftValid(next)) return
    const policy = core.policyDraftToPolicy(next)
    if (!policy) return
    await runRpc("setSettings", { modelPolicy: policy }, "purge.toast.saved", "success")
  }

  const policyActions = {
    async setDraftMode(mode) {
      if (isSettingsBusy()) return
      const draft = currentDraft()
      if (draft.mode === mode) return
      await savePolicyIfValid(core.draftWithMode(draft, mode))
    },
    async togglePick(key, checked) {
      if (isSettingsBusy()) return
      const before = currentDraft()
      const next = core.togglePick(before, key, checked)
      if (next === before && checked === true) {
        toastKey("purge.policy.edit.pickLimit", { max: core.MAX_RULES_PER_SIDE }, "error")
        changed.Fire()
        return
      }
      await savePolicyIfValid(next)
    },
    async addPolicyRule(kind) {
      if (isSettingsBusy()) return
      const input = ensureEditors()[kind]
      const result = core.draftAddRule(currentDraft(), kind, input?.text ?? "")
      if (!result.ok) {
        toastKey(result.key || "purge.policy.edit.errorInvalid", {}, "error")
        return
      }
      try {
        input?.editor?.SetText?.("")
      } catch {}
      input.text = ""
      await savePolicyIfValid(result.draft)
    },
    async removePolicyRule(kind, pattern) {
      if (isSettingsBusy()) return
      await savePolicyIfValid(core.draftRemoveRule(currentDraft(), kind, pattern))
    },
    closePolicyEditor,
  }

  const previewActions = {
    closePreviewPage,
    async refreshPreview() {
      if (typeof refresh === "function") {
        await refresh()
        return
      }
      const request = getInflight()
      const probe = await fetchProbe()
      if (request !== getInflight()) return
      state.probe = probe
      state.error = false
      changed.Fire()
    },
    toggleLayerExpanded(layerId) {
      state.expanded = state.expanded === layerId ? "" : layerId
      changed.Fire()
    },
    copyLayerText,
  }

  return {
    modelCatalog,
    currentDraft,
    reconcilePolicy,
    openPreviewPage,
    openPolicyEditor,
    policyActions,
    previewActions,
  }
}

module.exports = { createPolicyController }
