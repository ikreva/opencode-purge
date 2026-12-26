// Red-team config and data screen controller for OpenCode CLI/TUI plugin.
// Encapsulates RPC loading, debounced event refreshes, target CRUD, filter/search
// editing, and runtime environment configuration dialogs.

import fs from "node:fs"
import path from "node:path"
import { MAX_PICK_QUERY, sanitizeText, splitGraphemes } from "../../../core/tui-engine.js"
import {
  DEFAULT_ENGAGEMENT_NAME,
  REDTEAM_ENV_SPECS,
  formatEngagementName,
  formatRedteamItemMarkdown,
  formatRedteamMarkdownSummary,
  normalizeEngagementScopeText,
  normalizeRedteamEnvStatus,
  normalizeRedteamList,
  normalizeRedteamOverview,
  redteamEnablePatch,
  redteamGroupTogglePatch,
  redteamPageInfo,
  redteamPresetPatch,
  scopeEnvCommands,
  sortEngagementsForDisplay,
  validateEngagementName,
  validateRedteamEnvValue,
} from "../../../core/viewmodel.js"

function applyTextQueryEdit(currentValue: unknown, mode: "append" | "backspace" | "clear", text = "") {
  if (mode === "clear") return ""
  const clusters = splitGraphemes(String(currentValue ?? ""))
  if (mode === "backspace") {
    if (clusters.length === 0) return ""
    clusters.pop()
    return clusters.join("")
  }
  const cleaned = sanitizeText(text)
  if (!cleaned) return String(currentValue ?? "")
  const room = MAX_PICK_QUERY - clusters.length
  if (room <= 0) return String(currentValue ?? "")
  return clusters.concat(splitGraphemes(cleaned).slice(0, room)).join("")
}

export function initialRedteamConfig() {
  return { query: "", searchBefore: "", searchEditing: false, expanded: {} as Record<string, boolean> }
}

export function initialRedteamData() {
  return {
    loaded: false,
    loading: false,
    error: "",
    overview: null,
    list: null,
    env: null,
    kind: "assets",
    query: "",
    filterBefore: "",
    filterEditing: false,
    offset: 0,
    limit: 20,
    detailId: null,
    unfilteredTotal: null,
    toolsExpanded: false,
    toolsShowAll: false,
  }
}

export function createTuiRedteamController(deps: {
  context: any
  t: (key: string, vars?: Record<string, unknown>) => string
  getRpc: () => any
  isDisposed: () => boolean
  isPromptBusy: () => boolean
  setPromptBusy: (active: boolean) => void
  busy: () => string
  screen: () => string
  setScreen: (next: string) => void
  setSelectedId: (id: string) => void
  currentModel: () => any
  redteamConfig: () => any
  setRedteamConfig: (next: any) => void
  redteamConfigReturnTo: () => "main" | "redteam"
  setRedteamConfigReturnTo: (next: "main" | "redteam") => void
  redteamData: () => any
  setRedteamData: (next: any) => void
  rpcOptions: () => any
  refresh: () => Promise<void>
  runRpc: (method: string, input: any, toastDescriptor?: any) => Promise<any>
  showToast: (descriptor: any) => void
}) {
  const {
    context,
    t,
    getRpc,
    isDisposed,
    isPromptBusy,
    setPromptBusy,
    busy,
    screen,
    setScreen,
    setSelectedId,
    currentModel,
    redteamConfig,
    setRedteamConfig,
    redteamConfigReturnTo,
    setRedteamConfigReturnTo,
    redteamData,
    setRedteamData,
    rpcOptions,
    refresh,
    runRpc,
    showToast,
  } = deps

  let redteamInflight = 0
  let eventReloadTimer: any = null
  let pendingEventIncludeEnv = false

  function cancelEventReload() {
    if (eventReloadTimer !== null) {
      clearTimeout(eventReloadTimer)
      eventReloadTimer = null
    }
    pendingEventIncludeEnv = false
  }

  function dispose() {
    cancelEventReload()
  }

  async function loadRedteam({ includeEnv = false, fresh = false } = {}) {
    const rpc = getRpc()
    if (!rpc || isDisposed()) return
    if (includeEnv) cancelEventReload()
    const request = ++redteamInflight
    const current = redteamData()
    const prevEngagement = current.overview?.engagement ?? ""
    const wantEnv = includeEnv || !current.env
    setRedteamData({ ...current, loading: true, error: "" })
    try {
      const calls: Promise<any>[] = [
        rpc.redteamOverview({}, rpcOptions()),
        rpc.redteamList({ kind: current.kind, query: current.query, limit: current.limit, offset: current.offset }, rpcOptions()),
      ]
      if (wantEnv) calls.push(rpc.redteamEnvStatus(fresh ? { fresh: true } : {}, rpcOptions()))
      const results = await Promise.allSettled(calls)
      if (isDisposed() || request !== redteamInflight) return
      const [overviewResult, listResult, envResult] = results as any[]
      if (overviewResult.status !== "fulfilled" || listResult.status !== "fulfilled") {
        const reason =
          overviewResult.status === "rejected"
            ? overviewResult.reason
            : listResult.status === "rejected"
              ? listResult.reason
              : null
        const latest = redteamData()
        setRedteamData({ ...latest, loading: false, error: String(reason?.message ?? reason ?? "unavailable") })
        return
      }
      const latest = redteamData()
      const overview = normalizeRedteamOverview(overviewResult.value)
      const list = normalizeRedteamList(listResult.value, current.kind)
      const env = wantEnv
        ? envResult?.status === "fulfilled"
          ? normalizeRedteamEnvStatus(envResult.value)
          : latest.env
        : latest.env
      // If another client (e.g. Desktop GUI) switched or deleted the active
      // engagement, clear stale filter/page/detail state and refetch cleanly.
      if (prevEngagement && prevEngagement !== overview.engagement) {
        setRedteamData({
          ...latest,
          overview,
          env,
          query: "",
          filterBefore: "",
          filterEditing: false,
          offset: 0,
          detailId: null,
          unfilteredTotal: null,
          loading: true,
          error: "",
        })
        void loadRedteam({ includeEnv: false })
        return
      }
      if (list.items.length === 0 && list.total > 0 && list.offset > 0) {
        const info = redteamPageInfo(list)
        const nextOffset = Math.max(0, (info.totalPages - 1) * info.limit)
        if (nextOffset !== list.offset) {
          setRedteamData({
            ...latest,
            overview,
            list,
            env,
            kind: list.kind,
            offset: nextOffset,
            loading: true,
            error: "",
            unfilteredTotal:
              current.query === "" ? Number(overview.counts[list.kind] ?? list.total) : latest.unfilteredTotal,
          })
          void loadRedteam({ includeEnv: false })
          return
        }
      }
      const unfilteredTotal =
        current.query === ""
          ? Number(overview.counts[list.kind] ?? list.total)
          : latest.unfilteredTotal !== null
            ? latest.unfilteredTotal
            : Number(overview.counts[list.kind] ?? list.total)
      const detailId =
        latest.detailId !== null && !list.items.some((item: any) => String(item.id) === String(latest.detailId))
          ? null
          : latest.detailId
      setRedteamData({
        ...latest,
        loaded: true,
        loading: false,
        error: "",
        overview,
        list,
        env,
        kind: list.kind,
        offset: list.total === 0 ? 0 : list.offset,
        detailId,
        unfilteredTotal,
      })
    } catch (error: any) {
      if (isDisposed() || request !== redteamInflight) return
      const latest = redteamData()
      setRedteamData({ ...latest, loading: false, error: String(error?.message ?? error) })
    }
  }

  // Coalesce burst status events (e.g. AI adding multiple findings in one turn)
  // into a single overview/list reload; include env only when env changed.
  function scheduleEventReload({ includeEnv = false } = {}) {
    if (isDisposed() || screen() !== "redteam" || currentModel().card.redteam?.enabled !== true) return
    const nextIncludeEnv = pendingEventIncludeEnv || includeEnv === true
    cancelEventReload()
    pendingEventIncludeEnv = nextIncludeEnv
    eventReloadTimer = setTimeout(() => {
      const wantEnv = pendingEventIncludeEnv
      eventReloadTimer = null
      pendingEventIncludeEnv = false
      if (isDisposed() || screen() !== "redteam" || currentModel().card.redteam?.enabled !== true) return
      void loadRedteam({ includeEnv: wantEnv })
    }, 250)
    if (typeof eventReloadTimer?.unref === "function") eventReloadTimer.unref()
  }

  function openRedteamConfig(returnTo: "main" | "redteam" = "main") {
    if (busy() || isDisposed()) return
    setRedteamConfigReturnTo(returnTo)
    setRedteamConfig(initialRedteamConfig())
    setScreen("redteam-config")
    setSelectedId("redteam-cfg:back")
  }

  function closeRedteamConfig() {
    const target = redteamConfigReturnTo()
    setRedteamConfigReturnTo("main")
    setRedteamConfig(initialRedteamConfig())
    if (target === "redteam") {
      setScreen("redteam")
      setSelectedId("redteam:env:roles")
      void loadRedteam({ includeEnv: true })
      return
    }
    setScreen("main")
    setSelectedId("redteam-config")
  }

  function startRedteamSkillSearch() {
    const current = redteamConfig()
    if (screen() !== "redteam-config" || current.searchEditing) return
    setSelectedId("redteam-cfg:search")
    setRedteamConfig({ ...current, searchBefore: current.query, searchEditing: true })
  }

  function commitRedteamSkillSearch() {
    const current = redteamConfig()
    if (!current.searchEditing) return
    setRedteamConfig({ ...current, searchEditing: false })
    setSelectedId("redteam-cfg:search")
  }

  function cancelRedteamSkillSearch() {
    const current = redteamConfig()
    if (!current.searchEditing) return
    setRedteamConfig({ ...current, query: current.searchBefore ?? "", searchEditing: false })
    setSelectedId("redteam-cfg:search")
  }

  function clearRedteamSkillSearch() {
    const current = redteamConfig()
    if (!String(current.query ?? "").trim()) return false
    setRedteamConfig({ ...current, query: "", searchBefore: "", searchEditing: false })
    setSelectedId("redteam-cfg:search")
    return true
  }

  function editRedteamSkillSearch(mode: "append" | "backspace" | "clear", text = "") {
    const current = redteamConfig()
    if (!current.searchEditing) return
    const query = applyTextQueryEdit(current.query, mode, text)
    if (query !== String(current.query ?? "")) setRedteamConfig({ ...current, query })
  }

  function activateRedteamConfigRow(row: any) {
    if (!row) return
    if (row.kind === "redteamConfigBack") {
      closeRedteamConfig()
      return
    }
    if (row.kind === "redteamSkillSearch") {
      startRedteamSkillSearch()
      return
    }
    if (row.kind === "redteamGroupExpand") {
      const current = redteamConfig()
      setRedteamConfig({
        ...current,
        expanded: { ...current.expanded, [row.groupId]: !current.expanded?.[row.groupId] },
      })
      return
    }
    if (busy()) return
    const redteam = currentModel().card.redteam
    if (row.kind === "redteamPreset") {
      const patch = redteamPresetPatch(row.presetId, redteam)
      if (!patch) return
      void runRpc("setSettings", { redteam: patch }, { key: "purge.toast.saved", vars: {}, variant: "success" })
      return
    }
    if (row.kind === "redteamRole") {
      const on = redteam?.roles?.find((role: any) => role.id === row.roleId)?.enabled === true
      const next = !on
      if (!next) {
        const current = redteamConfig()
        setRedteamConfig({ ...current, expanded: { ...current.expanded, [row.roleId]: false } })
      }
      void runRpc(
        "setSettings",
        { redteam: { roles: { [row.roleId]: next } } },
        { key: "purge.toast.saved", vars: {}, variant: "success" },
      )
      return
    }
    if (row.kind === "redteamGroupBulk") {
      const patch = redteamGroupTogglePatch(row.groupId, row.enable === true, redteam)
      if (!patch || Object.keys(patch.skills).length === 0) return
      void runRpc("setSettings", { redteam: patch }, { key: "purge.toast.saved", vars: {}, variant: "success" })
      return
    }
    if (row.kind === "redteamSkill") {
      const on = redteam?.skills?.find((skill: any) => skill.id === row.skillId)?.enabled === true
      void runRpc(
        "setSettings",
        { redteam: { skills: { [row.skillId]: !on } } },
        { key: "purge.toast.saved", vars: {}, variant: "success" },
      )
    }
  }

  function openRedteam() {
    if (busy() || isDisposed()) return
    cancelEventReload()
    setRedteamData({ ...initialRedteamData(), loading: true })
    setScreen("redteam")
    setSelectedId(currentModel().card.redteam?.enabled === false ? "redteam:enable-now" : "redteam:back")
    void loadRedteam({ includeEnv: true })
  }

  function closeRedteam() {
    cancelEventReload()
    setScreen("main")
    setRedteamData({ ...redteamData(), filterEditing: false, detailId: null })
    setSelectedId("redteam-data")
    void refresh()
  }

  function startRedteamFilter() {
    const current = redteamData()
    if (screen() !== "redteam" || current.filterEditing) return
    setSelectedId("redteam:filter")
    setRedteamData({ ...current, filterBefore: current.query, filterEditing: true })
  }

  function commitRedteamFilter() {
    const current = redteamData()
    if (!current.filterEditing) return
    setRedteamData({ ...current, filterEditing: false, offset: 0, detailId: null, loading: true })
    setSelectedId("redteam:filter")
    void loadRedteam()
  }

  function cancelRedteamFilter() {
    const current = redteamData()
    if (!current.filterEditing) return
    setRedteamData({ ...current, query: current.filterBefore ?? "", filterEditing: false })
    setSelectedId("redteam:filter")
  }

  function clearRedteamFilter() {
    const current = redteamData()
    if (!String(current.query ?? "").trim()) return false
    setRedteamData({ ...current, query: "", filterBefore: "", filterEditing: false, offset: 0, detailId: null, loading: true })
    setSelectedId("redteam:filter")
    void loadRedteam()
    return true
  }

  function editRedteamQuery(mode: "append" | "backspace" | "clear", text = "") {
    const current = redteamData()
    if (!current.filterEditing) return
    const query = applyTextQueryEdit(current.query, mode, text)
    if (query !== String(current.query ?? "")) setRedteamData({ ...current, query })
  }

  async function switchRedteamEngagement() {
    const rpc = getRpc()
    if (!rpc || isPromptBusy() || isDisposed()) return
    const current = redteamData()
    const overview = current.overview
    const options = sortEngagementsForDisplay(overview?.engagements ?? []).map((item: any) => ({
      title: formatEngagementName(t, item.name),
      value: item.name,
      description: item.name === overview?.engagement ? t("purge.redteam.data.switchCurrent") : t("purge.redteam.data.switchOther"),
    }))
    if (options.length <= 1) {
      showToast({ key: "purge.redteam.data.noEngagements", vars: {}, variant: "info" })
      return
    }
    const dialog = context?.ui?.dialog
    if (!dialog || typeof dialog.select !== "function") {
      showToast({ key: "purge.error.dialogUnavailable", vars: {}, variant: "error" })
      return
    }
    setPromptBusy(true)
    try {
      const answer = await dialog.select({
        title: t("purge.redteam.data.switchTitle"),
        current: overview?.engagement,
        options,
      })
      if (isDisposed() || typeof answer !== "string" || !answer || answer === overview?.engagement) return
      await rpc.redteamEngagement({ action: "set", name: answer }, rpcOptions())
      if (isDisposed()) return
      showToast({ key: "purge.redteam.data.switched", vars: { name: formatEngagementName(t, answer) }, variant: "success" })
      setRedteamData({ ...initialRedteamData(), env: current.env, kind: current.kind, limit: current.limit, loading: true })
      setSelectedId("redteam:back")
      await loadRedteam({ includeEnv: false })
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({ key: "purge.toast.error", vars: { message: String(error?.message ?? error) }, variant: "error" })
      }
    } finally {
      setPromptBusy(false)
    }
  }

  async function createRedteamEngagement() {
    const rpc = getRpc()
    if (!rpc || isPromptBusy() || isDisposed()) return
    const current = redteamData()
    const dialog = context?.ui?.dialog
    if (!dialog || typeof dialog.prompt !== "function") {
      showToast({ key: "purge.error.dialogUnavailable", vars: {}, variant: "error" })
      return
    }
    setPromptBusy(true)
    try {
      const answer = await dialog.prompt({
        title: t("purge.redteam.data.newPromptTitle"),
        description: t("purge.redteam.data.newPromptDesc"),
        placeholder: t("purge.redteam.data.targetNamePlaceholder"),
        value: "",
      })
      if (isDisposed() || typeof answer !== "string") return
      const check = validateEngagementName(answer, current.overview?.engagements ?? [])
      if (!check.ok) {
        showToast({ key: check.key, vars: check.vars ?? {}, variant: "error" })
        return
      }
      const scopeAnswer = await dialog.prompt({
        title: t("purge.redteam.data.scopePromptTitle"),
        description: t("purge.redteam.data.scopePromptDesc"),
        placeholder: t("purge.redteam.data.scopePlaceholder"),
        value: "",
      })
      if (isDisposed()) return
      const scope = typeof scopeAnswer === "string" ? normalizeEngagementScopeText(scopeAnswer) : ""
      await rpc.redteamEngagement(
        { action: "create", name: check.name, ...(scope ? { scope } : {}) },
        rpcOptions(),
      )
      if (isDisposed()) return
      showToast({ key: "purge.redteam.data.created", vars: { name: check.name }, variant: "success" })
      setRedteamData({ ...initialRedteamData(), env: current.env, kind: current.kind, limit: current.limit, loading: true })
      setSelectedId("redteam:back")
      await loadRedteam({ includeEnv: false })
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({ key: "purge.toast.error", vars: { message: String(error?.message ?? error) }, variant: "error" })
      }
    } finally {
      setPromptBusy(false)
    }
  }

  async function deleteRedteamEngagement() {
    const rpc = getRpc()
    if (!rpc || isPromptBusy() || isDisposed()) return
    const current = redteamData()
    const overview = current.overview
    const deletable = sortEngagementsForDisplay(overview?.engagements ?? []).filter(
      (item: any) => String(item?.name ?? "").toLowerCase() !== DEFAULT_ENGAGEMENT_NAME,
    )
    if (deletable.length === 0) {
      showToast({ key: "purge.redteam.data.noDeletable", vars: {}, variant: "info" })
      return
    }
    const dialog = context?.ui?.dialog
    if (!dialog || typeof dialog.select !== "function") {
      showToast({ key: "purge.error.dialogUnavailable", vars: {}, variant: "error" })
      return
    }
    setPromptBusy(true)
    try {
      const picked = await dialog.select({
        title: t("purge.redteam.data.deleteTarget"),
        options: deletable.map((item: any) => ({
          title: item.name,
          value: item.name,
          description: item.name === overview?.engagement ? t("purge.redteam.data.switchCurrent") : "",
        })),
      })
      if (isDisposed() || typeof picked !== "string" || !picked) return
      const confirmed = await dialog.select({
        title: t("purge.redteam.data.deleteConfirmTitle", { name: picked }),
        current: "cancel",
        options: [
          { title: t("purge.policy.edit.cancel"), value: "cancel", description: "" },
          { title: t("purge.redteam.data.deleteConfirmBtn"), value: "confirm", description: t("purge.redteam.data.deleteConfirmDesc") },
        ],
      })
      if (isDisposed() || confirmed !== "confirm") return
      await rpc.redteamEngagement({ action: "delete", name: picked }, rpcOptions())
      if (isDisposed()) return
      showToast({ key: "purge.redteam.data.deleted", vars: { name: picked }, variant: "success" })
      setRedteamData({ ...initialRedteamData(), env: current.env, kind: current.kind, limit: current.limit, loading: true })
      setSelectedId("redteam:back")
      await loadRedteam({ includeEnv: false })
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({ key: "purge.toast.error", vars: { message: String(error?.message ?? error) }, variant: "error" })
      }
    } finally {
      setPromptBusy(false)
    }
  }

  async function editRedteamEnv(key: string) {
    const rpc = getRpc()
    if (!rpc || isPromptBusy() || isDisposed()) return
    const spec = REDTEAM_ENV_SPECS.find((item: any) => item.key === key)
    if (!spec) return
    const dialog = context?.ui?.dialog
    if (!dialog || typeof dialog.prompt !== "function") {
      showToast({ key: "purge.error.dialogUnavailable", vars: {}, variant: "error" })
      return
    }
    const current = redteamData()
    const existing = current.env?.env?.[key]
    const initialValue = !spec.secret && existing?.configured === true ? String(existing.preview ?? "") : ""
    setPromptBusy(true)
    try {
      const answer = await dialog.prompt({
        title: t("purge.redteam.data.env.editTitle", { name: t(spec.labelKey) }),
        description: `${t(spec.hintKey)} · ${t("purge.redteam.data.env.tuiClearHint")}`,
        placeholder: t(spec.placeholderKey),
        value: initialValue,
      })
      if (isDisposed() || typeof answer !== "string") return
      const trimmed = answer.trim()
      if (trimmed) {
        const check = validateRedteamEnvValue(key, trimmed)
        if (!check.ok) {
          showToast({ key: check.key, vars: check.vars ?? {}, variant: "error" })
          return
        }
      }
      const nextEnv = await rpc.redteamEnvSet({ key, value: trimmed }, rpcOptions())
      if (isDisposed()) return
      setRedteamData({ ...redteamData(), env: normalizeRedteamEnvStatus(nextEnv) })
      showToast({
        key: trimmed ? "purge.redteam.data.env.saved" : "purge.redteam.data.env.cleared",
        vars: { name: t(spec.labelKey) },
        variant: "success",
      })
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({ key: "purge.toast.error", vars: { message: String(error?.message ?? error) }, variant: "error" })
      }
    } finally {
      setPromptBusy(false)
    }
  }

  function tryHostClipboardCopy(text: string): boolean {
    const candidates = [
      () => typeof context?.ui?.clipboard?.copy === "function" && (context.ui.clipboard.copy(text), true),
      () => typeof context?.ui?.clipboard?.write === "function" && (context.ui.clipboard.write(text), true),
      () => typeof context?.clipboard?.copy === "function" && (context.clipboard.copy(text), true),
      () => typeof context?.clipboard?.write === "function" && (context.clipboard.write(text), true),
      () => typeof context?.system?.copyText === "function" && (context.system.copyText(text), true),
    ]
    for (const run of candidates) {
      try {
        if (run()) return true
      } catch {}
    }
    return false
  }

  function deliverMarkdown(markdown: string, slug: string, copiedKey: string) {
    if (tryHostClipboardCopy(markdown)) {
      showToast({ key: copiedKey, vars: {}, variant: "success" })
      return
    }
    try {
      const baseDir = String(context?.location?.directory ?? "").trim() || process.cwd()
      const safeSlug = String(slug || "default").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 60) || "default"
      const outDir = path.join(baseDir, "redteam", "runs")
      fs.mkdirSync(outDir, { recursive: true })
      const outFile = path.join(outDir, `${safeSlug}.md`)
      fs.writeFileSync(outFile, markdown, "utf8")
      showToast({ key: "purge.redteam.data.savedSummary", vars: { path: outFile }, variant: "success" })
    } catch (error: any) {
      showToast({
        key: "purge.toast.error",
        vars: { message: String(error?.message ?? error) },
        variant: "error",
      })
    }
  }

  async function exportRedteamSummary() {
    const rpc = getRpc()
    if (!rpc || isDisposed()) return
    try {
      const payload = await rpc.redteamExport({}, rpcOptions())
      if (isDisposed()) return
      const markdown = formatRedteamMarkdownSummary(t, payload)
      deliverMarkdown(markdown, `${payload?.engagement ?? "default"}-summary`, "purge.redteam.data.copiedSummary")
    } catch (error: any) {
      if (!isDisposed()) {
        showToast({ key: "purge.toast.error", vars: { message: String(error?.message ?? error) }, variant: "error" })
      }
    }
  }

  function copySelectedDetail() {
    const current = redteamData()
    const item = (current.list?.items ?? []).find((entry: any) => String(entry?.id) === String(current.detailId))
    if (!item) return
    const markdown = formatRedteamItemMarkdown(t, current.kind, item)
    deliverMarkdown(markdown, `${current.kind}-${item.id}`, "purge.redteam.data.copiedItem")
  }

  function activateRedteamRow(row: any) {
    if (!row) return
    if (row.kind === "redteamBack") {
      closeRedteam()
      return
    }
    if (row.kind === "redteamEnableNow") {
      void (async () => {
        const patch = redteamEnablePatch(true, currentModel().card.redteam)
        const status = await runRpc(
          "setSettings",
          { redteam: patch },
          { key: "purge.toast.redteamEnabled", vars: {}, variant: "success" },
        )
        if (status && !isDisposed()) {
          setSelectedId("redteam:back")
          void loadRedteam({ includeEnv: true })
        }
      })()
      return
    }
    if (row.kind === "redteamQuickPreset") {
      const patch = redteamPresetPatch(row.presetId, currentModel().card.redteam)
      if (!patch) return
      void runRpc("setSettings", { redteam: patch }, { key: "purge.toast.saved", vars: {}, variant: "success" })
      return
    }
    if (row.kind === "redteamExport") {
      void exportRedteamSummary()
      return
    }
    if (row.kind === "redteamCopyDetail") {
      copySelectedDetail()
      return
    }
    if (row.kind === "redteamEngageSwitch") {
      void switchRedteamEngagement()
      return
    }
    if (row.kind === "redteamEngageNew") {
      void createRedteamEngagement()
      return
    }
    if (row.kind === "redteamEngageDelete") {
      void deleteRedteamEngagement()
      return
    }
    if (row.kind === "redteamRefresh") {
      void loadRedteam({ includeEnv: true, fresh: true })
      return
    }
    if (row.kind === "redteamTab") {
      const current = redteamData()
      if (row.tabKind === current.kind) return
      setRedteamData({ ...current, kind: row.tabKind, query: "", offset: 0, detailId: null, filterEditing: false, loading: true })
      setSelectedId(`redteam:tab:${row.tabKind}`)
      void loadRedteam()
      return
    }
    if (row.kind === "redteamFilter") {
      startRedteamFilter()
      return
    }
    if (row.kind === "redteamPage") {
      if (row.disabled) return
      const current = redteamData()
      const info = redteamPageInfo(current.list ?? { items: [], total: 0, limit: current.limit, offset: current.offset })
      const nextOffset = Math.max(0, info.offset + Number(row.delta || 0) * info.limit)
      if (nextOffset === info.offset) return
      setRedteamData({ ...current, offset: nextOffset, detailId: null, loading: true })
      setSelectedId(`redteam:page:${row.delta < 0 ? "prev" : "next"}`)
      void loadRedteam()
      return
    }
    if (row.kind === "redteamItem") {
      const current = redteamData()
      setRedteamData({ ...current, detailId: String(current.detailId ?? "") === row.itemId ? null : row.itemId })
      return
    }
    if (row.kind === "redteamConfigOpen") {
      openRedteamConfig("redteam")
      return
    }
    if (row.kind === "redteamToolsToggle") {
      const current = redteamData()
      setRedteamData({ ...current, toolsExpanded: !current.toolsExpanded })
      return
    }
    if (row.kind === "redteamEnvScope") {
      const current = redteamData()
      const nextShowAll = !current.toolsShowAll
      let nextExpanded = current.toolsExpanded
      if (!nextShowAll && nextExpanded && current.env) {
        const scoped = scopeEnvCommands(current.env, currentModel().card.redteam, { showAll: false })
        if (scoped.missing.length === 0) nextExpanded = false
      }
      setRedteamData({ ...current, toolsShowAll: nextShowAll, toolsExpanded: nextExpanded })
      return
    }
    if (row.kind === "redteamEnvItem") {
      void editRedteamEnv(row.envKey)
    }
  }

  return {
    dispose,
    loadRedteam,
    scheduleEventReload,
    openRedteamConfig,
    closeRedteamConfig,
    startRedteamSkillSearch,
    commitRedteamSkillSearch,
    cancelRedteamSkillSearch,
    clearRedteamSkillSearch,
    editRedteamSkillSearch,
    activateRedteamConfigRow,
    openRedteam,
    closeRedteam,
    startRedteamFilter,
    commitRedteamFilter,
    cancelRedteamFilter,
    clearRedteamFilter,
    editRedteamQuery,
    activateRedteamRow,
  }
}
