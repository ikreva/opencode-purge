// Red-team data, target management, runtime env, and settings sub-page controller
// for OpenCode Desktop GUI. Keeps gui/init.js focused on window lifecycle and top-level slots.

"use strict"

function initialRedteamState(revision = 0, envRevision = 0) {
  return {
    revision,
    envRevision,
    loaded: false,
    loading: false,
    error: "",
    overview: null,
    list: null,
    env: null,
    kind: "assets",
    query: "",
    offset: 0,
    limit: 20,
    detailId: null,
    unfilteredTotal: null,
    toolsExpanded: false,
    toolsShowAll: false,
    envShowAll: false,
    targetMode: "",
    targetBusy: false,
    confirmDeleteTarget: "",
    envEditKey: "",
    envBusy: false,
  }
}

function createRedteamController({
  core,
  T,
  state,
  changed,
  Server,
  Dialog,
  Layout,
  RPC_ID,
  REDTEAM_PANEL_ID,
  REDTEAM_DIALOG_ID,
  rpcOptions,
  withTimeout,
  rpcPayload,
  ensureEditors,
  toastKey,
  copyPlainText,
  runRpc,
  openSettings,
  currentModel,
  isSettingsBusy,
  getLastSession,
}) {
  let redteamAttempt = 0
  let redteamTimer = null
  let eventReloadTimer = null
  let pendingEventIncludeEnv = false

  function cancelRedteamTimer() {
    if (redteamTimer !== null) {
      clearTimeout(redteamTimer)
      redteamTimer = null
    }
  }

  function cancelEventReloadTimer() {
    if (eventReloadTimer !== null) {
      clearTimeout(eventReloadTimer)
      eventReloadTimer = null
    }
    pendingEventIncludeEnv = false
  }

  function cancelTimers() {
    cancelRedteamTimer()
    cancelEventReloadTimer()
  }

  function invalidate() {
    redteamAttempt += 1
    cancelTimers()
  }

  async function redteamRpcResult(method, input) {
    try {
      const res = await withTimeout(Server.RpcAsync(RPC_ID, method, input ?? {}, rpcOptions()))
      const data = rpcPayload(res)
      if (data) return { ok: true, data }
      const message =
        typeof res?.error === "string" && res.error.trim()
          ? res.error.trim()
          : typeof res?.message === "string" && res.message.trim()
            ? res.message.trim()
            : method
      return { ok: false, error: message }
    } catch (error) {
      const msg = String(error?.message ?? error ?? method)
      return { ok: false, error: msg === "RPC timeout" ? T("purge.error.rpcTimeout") : msg }
    }
  }

  async function loadRedteamData({ silent = false, includeEnv = false, fresh = false } = {}) {
    const rd = state.redteam
    if (!silent) {
      rd.loading = true
      rd.error = ""
      changed.Fire()
    }
    const wantEnv = includeEnv || !rd.env
    const attempt = ++redteamAttempt
    const prevEngagement = rd.overview?.engagement ?? ""
    const [overviewRes, listRes, envRes] = await Promise.all([
      redteamRpcResult("redteamOverview", {}),
      redteamRpcResult("redteamList", { kind: rd.kind, query: rd.query, limit: rd.limit, offset: rd.offset }),
      wantEnv ? redteamRpcResult("redteamEnvStatus", fresh ? { fresh: true } : {}) : Promise.resolve({ ok: true, data: null }),
    ])
    if (attempt !== redteamAttempt || rd !== state.redteam) return false
    if (!overviewRes.ok || !listRes.ok) {
      rd.loading = false
      const detail = !overviewRes.ok ? overviewRes.error : listRes.error
      rd.error = T("purge.redteam.data.loadError", { message: detail || "RPC" })
      rd.revision += 1
      changed.Fire()
      return false
    }
    const overview = core.normalizeRedteamOverview(overviewRes.data)
    const list = core.normalizeRedteamList(listRes.data, rd.kind)
    const envRaw = envRes.ok ? envRes.data : null
    const env = wantEnv ? (envRaw ? core.normalizeRedteamEnvStatus(envRaw) : rd.env) : rd.env

    // If another client (e.g. TUI) switched or deleted the active engagement,
    // clear stale filter/page/detail state and refetch for the new target.
    if (prevEngagement && prevEngagement !== overview.engagement) {
      rd.overview = overview
      rd.env = env
      if (wantEnv && envRaw) rd.envRevision = (rd.envRevision ?? 0) + 1
      rd.query = ""
      rd.offset = 0
      rd.unfilteredTotal = null
      rd.detailId = null
      rd.confirmDeleteTarget = ""
      if (rd.targetMode === "switch" && (overview.engagements?.length ?? 0) <= 1) rd.targetMode = ""
      resetRedteamEditor()
      rd.loading = true
      rd.revision += 1
      changed.Fire()
      void loadRedteamData({ silent: true, includeEnv: false })
      return true
    }

    if (list.items.length === 0 && list.total > 0 && list.offset > 0) {
      const info = core.redteamPageInfo(list)
      const nextOffset = Math.max(0, (info.totalPages - 1) * info.limit)
      if (nextOffset !== rd.offset) {
        rd.offset = nextOffset
        rd.loading = true
        rd.revision += 1
        changed.Fire()
        void loadRedteamData({ silent: true, includeEnv: false })
        return true
      }
    }
    if (list.total === 0 && rd.offset > 0) {
      rd.offset = 0
    }
    rd.loaded = true
    rd.loading = false
    rd.error = ""
    rd.overview = overview
    rd.list = list
    rd.kind = list.kind
    rd.offset = list.total === 0 ? 0 : list.offset
    rd.env = env
    if (wantEnv && envRaw) rd.envRevision = (rd.envRevision ?? 0) + 1
    if (rd.query === "" || rd.unfilteredTotal === null) {
      rd.unfilteredTotal = Number(overview.counts[list.kind] ?? list.total)
    }
    if (rd.detailId !== null && !list.items.some((item) => String(item.id) === String(rd.detailId))) {
      rd.detailId = null
    }
    rd.revision += 1
    changed.Fire()
    return true
  }

  function ensureRedteamLoaded() {
    const rd = state.redteam
    if (rd.loaded || rd.loading || rd.error) return
    rd.loading = true
    rd.error = ""
    void loadRedteamData({ silent: true, includeEnv: true })
  }

  // Coalesce burst status events (e.g. AI adding multiple findings in one turn)
  // into a single silent overview/list reload; include env only when env changed.
  function scheduleEventReload({ includeEnv = false } = {}) {
    if (state.status?.redteam?.enabled !== true) return
    const rd = state.redteam
    if (!(rd.loaded || rd.loading || rd.error)) return
    const nextIncludeEnv = pendingEventIncludeEnv || includeEnv === true
    cancelEventReloadTimer()
    pendingEventIncludeEnv = nextIncludeEnv
    eventReloadTimer = setTimeout(() => {
      const wantEnv = pendingEventIncludeEnv
      eventReloadTimer = null
      pendingEventIncludeEnv = false
      const cur = state.redteam
      if (state.status?.redteam?.enabled !== true) return
      if (!(cur.loaded || cur.loading || cur.error)) return
      void loadRedteamData({ silent: true, includeEnv: wantEnv })
    }, 250)
    if (typeof eventReloadTimer?.unref === "function") eventReloadTimer.unref()
  }

  function refreshRedteamData() {
    cancelTimers()
    const rd = state.redteam
    rd.loading = true
    rd.error = ""
    changed.Fire()
    void loadRedteamData({ silent: true, includeEnv: true, fresh: true })
  }

  function resetRedteamEditor() {
    for (const key of ["redteamQuery", "redteamQueryDialog"]) {
      const entry = ensureEditors()[key]
      if (!entry) continue
      entry.text = ""
      try {
        entry.editor?.SetText?.("")
      } catch {}
    }
  }

  function resetRedteamSkillSearch() {
    const entry = ensureEditors()?.redteamSkillSearch
    if (!entry) return
    entry.text = ""
    try {
      entry.editor?.SetText?.("")
    } catch {}
  }

  function openRedteamConfig() {
    resetRedteamSkillSearch()
    state.previewOpen = false
    state.policyOpen = false
    state.redteamConfigOpen = true
    state.redteamExpanded = {}
    changed.Fire()
  }

  function closeRedteamConfig() {
    resetRedteamSkillSearch()
    state.redteamConfigOpen = false
    state.redteamExpanded = {}
    changed.Fire()
  }

  function scheduleRedteamReload() {
    cancelRedteamTimer()
    redteamTimer = setTimeout(() => {
      redteamTimer = null
      const rd = state.redteam
      rd.loading = true
      rd.error = ""
      changed.Fire()
      void loadRedteamData({ silent: true, includeEnv: false })
    }, 250)
    if (typeof redteamTimer?.unref === "function") redteamTimer.unref()
  }

  function applyRedteamQueryText(nextRaw) {
    const next = String(nextRaw ?? "")
    const rd = state.redteam
    for (const key of ["redteamQuery", "redteamQueryDialog"]) {
      const entry = ensureEditors()[key]
      if (!entry) continue
      entry.text = next
      try {
        if (entry.editor && typeof entry.editor.Text === "function" && String(entry.editor.Text() ?? "") !== next) {
          entry.editor.SetText?.(next)
        }
      } catch {}
    }
    if (next === rd.query) return
    rd.query = next
    rd.offset = 0
    rd.detailId = null
    rd.revision += 1
    changed.Fire()
    scheduleRedteamReload()
  }

  async function promptRedteamFilter() {
    if (!Dialog || typeof Dialog.PromptAsync !== "function") return
    try {
      const answer = await Dialog.PromptAsync({
        title: T("purge.redteam.data.filterBtn"),
        description: T("purge.redteam.data.filterPlaceholder"),
        placeholder: T("purge.redteam.data.filterPlaceholder"),
        value: state.redteam.query ?? "",
      })
      if (typeof answer !== "string") return
      applyRedteamQueryText(answer.trim())
    } catch {}
  }

  function clearRedteamFilter() {
    applyRedteamQueryText("")
  }

  function flushRedteamFilter() {
    cancelRedteamTimer()
    const rd = state.redteam
    rd.offset = 0
    rd.detailId = null
    rd.loading = true
    rd.error = ""
    changed.Fire()
    void loadRedteamData({ silent: true, includeEnv: false })
  }

  function setRedteamKind(kind) {
    const rd = state.redteam
    if (kind === rd.kind) return
    cancelRedteamTimer()
    rd.kind = kind
    rd.query = ""
    rd.offset = 0
    rd.detailId = null
    rd.unfilteredTotal = null
    rd.loading = true
    rd.error = ""
    rd.revision += 1
    resetRedteamEditor()
    changed.Fire()
    void loadRedteamData({ silent: true, includeEnv: false })
  }

  function setRedteamPage(delta) {
    const rd = state.redteam
    const info = core.redteamPageInfo(rd.list ?? { items: [], total: 0, limit: rd.limit, offset: rd.offset })
    const nextOffset = Math.max(0, info.offset + Number(delta || 0) * info.limit)
    if (nextOffset === info.offset) return
    cancelRedteamTimer()
    rd.offset = nextOffset
    rd.detailId = null
    rd.loading = true
    rd.error = ""
    rd.revision += 1
    changed.Fire()
    void loadRedteamData({ silent: true, includeEnv: false })
  }

  function toggleRedteamDetail(id) {
    const rd = state.redteam
    rd.detailId = rd.detailId !== null && String(rd.detailId) === String(id) ? null : String(id)
    changed.Fire()
  }

  function resetRedteamTargetEditor() {
    for (const key of ["redteamTargetName", "redteamTargetScope"]) {
      const entry = ensureEditors()[key]
      if (!entry) continue
      entry.text = ""
      try {
        entry.editor?.SetText?.("")
      } catch {}
    }
  }

  function toggleTargetMode(mode) {
    const rd = state.redteam
    if (rd.targetBusy) return
    if (mode === "switch") {
      const count = rd.overview?.engagements?.length ?? 0
      if (count <= 1) {
        toastKey("purge.redteam.data.noEngagements", {}, "info")
        return
      }
    }
    const next = rd.targetMode === mode ? "" : mode
    rd.targetMode = next
    rd.confirmDeleteTarget = ""
    if (next === "create") {
      try {
        ensureEditors().redteamTargetName?.editor?.Focus?.()
      } catch {}
    } else {
      resetRedteamTargetEditor()
    }
    rd.revision += 1
    changed.Fire()
  }

  function closeTargetMode() {
    const rd = state.redteam
    if (!rd.targetMode && !rd.confirmDeleteTarget) return
    rd.targetMode = ""
    rd.confirmDeleteTarget = ""
    resetRedteamTargetEditor()
    rd.revision += 1
    changed.Fire()
  }

  function requestDeleteTarget(name) {
    const rd = state.redteam
    if (rd.targetBusy) return
    const target = String(name ?? "").trim()
    if (!target || target.toLowerCase() === core.DEFAULT_ENGAGEMENT_NAME) return
    rd.confirmDeleteTarget = target
    rd.revision += 1
    changed.Fire()
  }

  function cancelDeleteTarget() {
    const rd = state.redteam
    if (!rd.confirmDeleteTarget) return
    rd.confirmDeleteTarget = ""
    rd.revision += 1
    changed.Fire()
  }

  function applyEngagementChange(payload, previous) {
    const nextName = typeof payload?.engagement === "string" && payload.engagement ? payload.engagement : "default"
    const nextOverview = core.normalizeRedteamOverview({
      engagement: nextName,
      engagements: Array.isArray(payload?.engagements) ? payload.engagements : previous.overview?.engagements ?? [],
      counts: {},
    })
    cancelTimers()
    state.redteam = {
      ...initialRedteamState(previous.revision + 1, previous.envRevision ?? 0),
      overview: nextOverview,
      env: previous.env,
      kind: previous.kind,
      limit: previous.limit,
      loading: true,
    }
    resetRedteamEditor()
    resetRedteamTargetEditor()
    changed.Fire()
    void loadRedteamData({ silent: true, includeEnv: false })
  }

  async function confirmDeleteRedteamEngagement() {
    const rd = state.redteam
    if (rd.targetBusy) return
    const target = String(rd.confirmDeleteTarget ?? "").trim()
    if (!target || target.toLowerCase() === core.DEFAULT_ENGAGEMENT_NAME) {
      cancelDeleteTarget()
      return
    }
    rd.targetBusy = true
    rd.revision += 1
    changed.Fire()
    const res = await redteamRpcResult("redteamEngagement", { action: "delete", name: target })
    if (rd !== state.redteam) return
    if (!res.ok) {
      state.redteam.targetBusy = false
      state.redteam.revision += 1
      toastKey("purge.toast.error", { message: res.error }, "error")
      changed.Fire()
      return
    }
    toastKey("purge.redteam.data.deleted", { name: target }, "success")
    applyEngagementChange(res.data, state.redteam)
  }

  async function selectRedteamEngagement(targetName) {
    const rd = state.redteam
    if (rd.targetBusy) return
    const target = String(targetName ?? "").trim()
    const current = rd.overview?.engagement ?? "default"
    if (!target || target === current) {
      closeTargetMode()
      return
    }
    rd.targetBusy = true
    rd.revision += 1
    changed.Fire()
    const res = await redteamRpcResult("redteamEngagement", { action: "set", name: target })
    if (rd !== state.redteam) return
    if (!res.ok) {
      state.redteam.targetBusy = false
      state.redteam.revision += 1
      toastKey("purge.toast.error", { message: res.error }, "error")
      changed.Fire()
      return
    }
    toastKey("purge.redteam.data.switched", { name: core.formatEngagementName(T, target) }, "success")
    applyEngagementChange(res.data, state.redteam)
  }

  async function submitNewRedteamEngagement() {
    const rd = state.redteam
    if (rd.targetBusy) return
    const raw = String(ensureEditors().redteamTargetName?.text ?? "")
    const check = core.validateEngagementName(raw, rd.overview?.engagements ?? [])
    if (!check.ok) {
      toastKey(check.key, check.vars ?? {}, "error")
      return
    }
    const name = check.name
    const scope = core.normalizeEngagementScopeText(ensureEditors().redteamTargetScope?.text ?? "")
    rd.targetBusy = true
    rd.revision += 1
    changed.Fire()
    const res = await redteamRpcResult("redteamEngagement", {
      action: "create",
      name,
      ...(scope ? { scope } : {}),
    })
    if (rd !== state.redteam) return
    if (!res.ok) {
      state.redteam.targetBusy = false
      state.redteam.revision += 1
      toastKey("purge.toast.error", { message: res.error }, "error")
      changed.Fire()
      return
    }
    toastKey("purge.redteam.data.created", { name }, "success")
    applyEngagementChange(res.data, state.redteam)
  }

  function resetRedteamEnvEditor(initial = "") {
    const entry = ensureEditors().redteamEnvValue
    entry.text = String(initial ?? "")
    try {
      entry.editor?.SetText?.(entry.text)
    } catch {}
  }

  function openEnvEdit(key) {
    const rd = state.redteam
    if (rd.envBusy) return
    const spec = core.REDTEAM_ENV_SPECS.find((item) => item.key === key)
    if (!spec) return
    if (rd.envEditKey === key) {
      closeEnvEdit()
      return
    }
    const current = rd.env?.env?.[key]
    const initial = !spec.secret && current?.configured === true ? String(current.preview ?? "") : ""
    rd.envEditKey = key
    resetRedteamEnvEditor(initial)
    try {
      ensureEditors().redteamEnvValue?.editor?.Focus?.()
    } catch {}
    rd.envRevision = (rd.envRevision ?? 0) + 1
    changed.Fire()
  }

  function closeEnvEdit() {
    const rd = state.redteam
    if (!rd.envEditKey) return
    rd.envEditKey = ""
    resetRedteamEnvEditor("")
    rd.envRevision = (rd.envRevision ?? 0) + 1
    changed.Fire()
  }

  async function saveRedteamEnv(key, overrideValue = null) {
    const rd = state.redteam
    if (rd.envBusy) return
    const spec = core.REDTEAM_ENV_SPECS.find((item) => item.key === key)
    if (!spec) return
    const rawValue = overrideValue !== null ? String(overrideValue) : String(ensureEditors().redteamEnvValue?.text ?? "")
    const trimmed = rawValue.trim()
    if (overrideValue === null && spec.secret && !trimmed) return
    if (trimmed) {
      const check = core.validateRedteamEnvValue(key, trimmed)
      if (!check.ok) {
        toastKey(check.key, check.vars ?? {}, "error")
        return
      }
    }
    rd.envBusy = true
    rd.envRevision = (rd.envRevision ?? 0) + 1
    changed.Fire()
    const res = await redteamRpcResult("redteamEnvSet", { key, value: trimmed })
    if (rd !== state.redteam) return
    state.redteam.envBusy = false
    if (!res.ok) {
      state.redteam.envRevision = (state.redteam.envRevision ?? 0) + 1
      toastKey("purge.toast.error", { message: res.error }, "error")
      changed.Fire()
      return
    }
    state.redteam.env = core.normalizeRedteamEnvStatus(res.data)
    state.redteam.envEditKey = ""
    resetRedteamEnvEditor("")
    state.redteam.envRevision = (state.redteam.envRevision ?? 0) + 1
    state.redteam.revision += 1
    toastKey(
      trimmed ? "purge.redteam.data.env.saved" : "purge.redteam.data.env.cleared",
      { name: T(spec.labelKey) },
      "success",
    )
    changed.Fire()
  }

  async function clearRedteamEnv(key) {
    await saveRedteamEnv(key, "")
  }

  async function exportRedteamMarkdown() {
    const rd = state.redteam
    if (rd.loading) return
    const res = await redteamRpcResult("redteamExport", {})
    if (!res.ok) {
      toastKey("purge.toast.error", { message: res.error }, "error")
      return
    }
    const markdown = core.formatRedteamMarkdownSummary(T, res.data)
    copyPlainText(markdown, "purge.redteam.data.copiedSummary")
  }

  function copyRedteamDetail(kind, item) {
    if (!item) return
    const markdown = core.formatRedteamItemMarkdown(T, kind, item)
    copyPlainText(markdown, "purge.redteam.data.copiedItem")
  }

  function openRedteamFullscreen() {
    try {
      if (Dialog && typeof Dialog.Open === "function") {
        Dialog.Open(REDTEAM_DIALOG_ID, { triggerId: "opencode-purge-redteam-fullscreen" })
        return true
      }
    } catch {}
    return false
  }

  function openRedteamData({ preferDialog = false } = {}) {
    if (!preferDialog && getLastSession() !== "" && Layout && typeof Layout.OpenPanel === "function") {
      try {
        const opened = Layout.OpenPanel(REDTEAM_PANEL_ID)
        if (opened !== false) return
      } catch {}
    }
    openRedteamFullscreen()
  }

  function closeRedteamFullscreen(view, props) {
    const attempts = [
      () => typeof props?.close === "function" && (props.close(), true),
      () => typeof props?.onClose === "function" && (props.onClose(), true),
      () => typeof props?.dismiss === "function" && (props.dismiss(), true),
      () => typeof view?.Close === "function" && (view.Close(), true),
      () => typeof Dialog?.Close === "function" && (Dialog.Close(REDTEAM_DIALOG_ID), true),
      () => typeof Dialog?.Dismiss === "function" && (Dialog.Dismiss(REDTEAM_DIALOG_ID), true),
    ]
    for (const run of attempts) {
      try {
        if (run()) return
      } catch {}
    }
    try {
      Dialog?.Close?.()
    } catch {}
  }

  function openSettingsFromData(view, props, { fullscreen = false } = {}) {
    if (fullscreen) closeRedteamFullscreen(view, props)
    state.previewOpen = false
    state.policyOpen = false
    state.redteamConfigOpen = false
    changed.Fire()
    openSettings()
  }

  function openRedteamConfigFromData(view, props, { fullscreen = false } = {}) {
    if (fullscreen) closeRedteamFullscreen(view, props)
    openRedteamConfig()
    openSettings()
  }

  const actions = {
    openSettings,
    openSettingsFromData,
    openRedteamConfig,
    openRedteamConfigFromData,
    closeRedteamConfig,
    openRedteamData,
    openRedteamFullscreen,
    closeRedteamFullscreen,
    refreshRedteamData,
    exportRedteamMarkdown,
    copyRedteamDetail,
    setRedteamKind,
    setRedteamPage,
    toggleRedteamDetail,
    toggleTargetMode,
    closeTargetMode,
    selectRedteamEngagement,
    submitNewRedteamEngagement,
    requestDeleteTarget,
    cancelDeleteTarget,
    confirmDeleteRedteamEngagement,
    promptRedteamFilter,
    clearRedteamFilter,
    flushRedteamFilter,
    openEnvEdit,
    closeEnvEdit,
    saveRedteamEnv,
    clearRedteamEnv,
    canPrompt: () => Boolean(Dialog && typeof Dialog.PromptAsync === "function"),
    copyPlainText,
    toggleRedteamToolsExpanded() {
      state.redteam.toolsExpanded = !state.redteam.toolsExpanded
      changed.Fire()
    },
    toggleRedteamToolsShowAll() {
      state.redteam.toolsShowAll = !state.redteam.toolsShowAll
      if (state.redteam.toolsShowAll === false && state.redteam.toolsExpanded) {
        const scoped = core.scopeEnvCommands(state.redteam.env, state.status?.redteam, { showAll: false })
        if (scoped.missing.length === 0) state.redteam.toolsExpanded = false
      }
      state.redteam.envRevision = (state.redteam.envRevision ?? 0) + 1
      changed.Fire()
    },
    toggleRedteamEnvShowAll() {
      state.redteam.envShowAll = !state.redteam.envShowAll
      if (state.redteam.envShowAll === false && state.redteam.envEditKey) {
        const scoped = core.scopeEnvSpecs(state.status?.redteam, { showAll: false })
        if (!scoped.specs.some((s) => s.key === state.redteam.envEditKey)) {
          state.redteam.envEditKey = ""
          resetRedteamEnvEditor("")
        }
      }
      state.redteam.envRevision = (state.redteam.envRevision ?? 0) + 1
      changed.Fire()
    },
    toggleRedteamGroupExpanded(groupId) {
      state.redteamExpanded = { ...state.redteamExpanded, [groupId]: !state.redteamExpanded[groupId] }
      changed.Fire()
    },
    async setRedteamEnabled(enabled) {
      if (!enabled) state.redteamConfigOpen = false
      const patch = core.redteamEnablePatch(enabled, currentModel().card.redteam)
      const payload = await runRpc(
        "setSettings",
        { redteam: patch },
        enabled ? "purge.toast.redteamEnabled" : "purge.toast.redteamDisabled",
        enabled ? "success" : "info",
      )
      if (enabled && payload) void loadRedteamData({ silent: true, includeEnv: true })
    },
    async applyRedteamPreset(presetId) {
      if (isSettingsBusy()) return
      const patch = core.redteamPresetPatch(presetId, currentModel().card.redteam)
      if (!patch) return
      const payload = await runRpc("setSettings", { redteam: patch }, "purge.toast.saved", "success")
      if (payload) {
        state.redteam.envRevision = (state.redteam.envRevision ?? 0) + 1
        state.redteam.revision += 1
        changed.Fire()
      }
    },
    async toggleRedteamGroupAll(groupId, enable) {
      if (isSettingsBusy()) return
      const patch = core.redteamGroupTogglePatch(groupId, enable, currentModel().card.redteam)
      if (!patch || Object.keys(patch.skills).length === 0) return
      await runRpc("setSettings", { redteam: patch }, "purge.toast.saved", "success")
    },
    async setRedteamRole(roleId, enabled) {
      if (!enabled && state.redteamExpanded[roleId]) {
        state.redteamExpanded = { ...state.redteamExpanded, [roleId]: false }
      }
      await runRpc("setSettings", { redteam: { roles: { [roleId]: enabled } } }, "purge.toast.saved", "success")
    },
    async setRedteamSkill(skillId, enabled) {
      await runRpc("setSettings", { redteam: { skills: { [skillId]: enabled } } }, "purge.toast.saved", "success")
    },
  }

  return {
    actions,
    cancelTimers,
    invalidate,
    loadRedteamData,
    ensureRedteamLoaded,
    scheduleEventReload,
    scheduleRedteamReload,
    clearRedteamFilter,
    closeTargetMode,
    closeEnvEdit,
    openRedteamData,
  }
}

module.exports = {
  initialRedteamState,
  createRedteamController,
}
