// Read-only Red Team side panel and fullscreen dialog renderer for OpenCode Desktop GUI.
// Uses OpenCode's fine-grained view.Memo slot pattern (matching builtin `file/panel.js`)
// so `ui.field` inputs stay natively interactive without rebuilding heavy lists or env cards.

"use strict"

const {
  SETTING_VALUE_STYLE,
  actionButton,
  editorShell,
  insetBox,
  mutedNote,
  rowSlug,
  segmentedOption,
  themeLook,
} = require("./ui-helpers.js")
const {
  redteamSummaryText,
  renderRedteamCard,
  renderRedteamConfigPage,
} = require("./redteam-config-page.js")
const { renderRedteamEnvCard } = require("./redteam-env-card.js")

function renderRedteamPanel({
  ui,
  core,
  T,
  view,
  props,
  localeVersion,
  fullscreen,
  wide,
  state,
  model,
  settingsBusy,
  hasRedteamDialog,
  canCopyText,
  ensureEditors,
  actions,
}) {
  const look = themeLook(view, localeVersion)
  const slotPrefix = fullscreen ? "opencode-purge-redteam-dialog" : "opencode-purge-redteam-panel"
  const rd = state.redteam
  const kind = rd.kind
  const list = rd.list ?? { items: [], total: 0, limit: rd.limit, offset: rd.offset }
  const page = core.redteamPageInfo(list)
  const overview = rd.overview
  const allEditors = ensureEditors()
  const search = fullscreen ? allEditors.redteamQueryDialog : allEditors.redteamQuery
  const children = []
  const subtleTextStyle = {
    size: 12,
    weight: "regular",
    lineHeight: 18,
    color: "text-muted",
    wrap: true,
  }

  if (state.loaded && state.status && state.status.redteam?.enabled !== true) {
    return view.Memo(
      `${slotPrefix}-mode-off`,
      `${look}:${fullscreen ? 1 : 0}:${settingsBusy ? 1 : 0}`,
      () => {
        const modeOffButtons = [
          actionButton(
            ui,
            "opencode-purge-redteam-enable-now",
            T("purge.redteam.data.enableNow"),
            view.Handler(async () => actions.setRedteamEnabled(true)),
            { disabled: settingsBusy === true },
          ),
          actionButton(
            ui,
            "opencode-purge-redteam-open-settings",
            T("purge.redteam.data.openSettings"),
            view.Handler(async () => actions.openSettingsFromData(view, props, { fullscreen })),
          ),
        ]
        if (fullscreen) {
          modeOffButtons.push(
            actionButton(
              ui,
              "opencode-purge-redteam-mode-off-close",
              T("purge.redteam.data.close"),
              view.Handler(async () => actions.closeRedteamFullscreen(view, props)),
            ),
          )
        }
        return ui.col({ key: `${slotPrefix}-body`, w: "full", gap: 10, pad: 12 }, [
          ui.settingsList({ key: "opencode-purge-redteam-mode-off" }, [
            ui.settingsRow(
              {
                id: "opencode-purge-redteam-mode-off-row",
                title: T("purge.redteam.data.modeOffTitle"),
                description: T("purge.redteam.data.modeOffDesc"),
              },
              ui.text("", SETTING_VALUE_STYLE),
            ),
            ui.row(
              { key: "opencode-purge-redteam-mode-off-actions", w: "full", px: 14, py: 8, gap: 6, align: "center" },
              modeOffButtons,
            ),
          ]),
        ])
      },
    )
  }

  // Slot 1: Header toolbar + target action buttons (memoized independently from typing/list/env).
  const needsPresetPrompt = core.needsRedteamPresetPrompt(model?.card?.redteam)
  const headMemoKey = JSON.stringify({
    look,
    fullscreen,
    wide,
    revision: rd.revision,
    loading: rd.loading,
    targetMode: rd.targetMode,
    targetBusy: rd.targetBusy,
    settingsBusy: settingsBusy === true,
    needsPresetPrompt,
    hasDialog: hasRedteamDialog,
    canCopy: canCopyText(),
  })
  children.push(
    view.Memo(`${slotPrefix}-head`, headMemoKey, () => {
      const currentTarget = overview?.engagement ?? "default"
      const currentScope = String(overview?.scope ?? "").trim()
      const engagements = core.sortEngagementsForDisplay(overview?.engagements ?? [])
      const totalEngagements = Math.max(1, engagements.length)
      const currentTargetDisplay = core.formatEngagementName(T, currentTarget)
      const isDefaultTarget = String(currentTarget).toLowerCase() === core.DEFAULT_ENGAGEMENT_NAME
      const engagementSummary = T("purge.redteam.data.engagementSummary", {
        targets: totalEngagements,
        assets: Number(overview?.counts?.assets ?? 0),
        vulns: Number(overview?.counts?.vulns ?? 0),
        creds: Number(overview?.counts?.credentials ?? 0),
      })
      const switchBtn = actionButton(
        ui,
        "opencode-purge-redteam-engage-switch",
        totalEngagements > 1
          ? T("purge.redteam.data.switchWithCount", { count: totalEngagements })
          : T("purge.redteam.data.switch"),
        view.Handler(async () => actions.toggleTargetMode("switch")),
        { disabled: rd.loading || rd.targetBusy || totalEngagements <= 1 },
      )
      const newBtn = actionButton(
        ui,
        "opencode-purge-redteam-engage-new",
        T("purge.redteam.data.new"),
        view.Handler(async () => actions.toggleTargetMode("create")),
        { disabled: rd.loading || rd.targetBusy },
      )
      const exportBtn = canCopyText()
        ? actionButton(
            ui,
            "opencode-purge-redteam-export",
            T("purge.redteam.data.exportBtn"),
            view.Handler(async () => actions.exportRedteamMarkdown()),
            { disabled: rd.loading },
          )
        : null
      const refreshBtn = actionButton(
        ui,
        "opencode-purge-redteam-refresh",
        T("purge.redteam.data.refresh"),
        view.Handler(async () => actions.refreshRedteamData()),
        { disabled: rd.loading },
      )
      const fullscreenBtn = fullscreen
        ? actionButton(
            ui,
            "opencode-purge-redteam-close",
            T("purge.redteam.data.close"),
            view.Handler(async () => actions.closeRedteamFullscreen(view, props)),
          )
        : hasRedteamDialog
          ? actionButton(
              ui,
              "opencode-purge-redteam-fullscreen",
              T("purge.redteam.data.fullscreen"),
              view.Handler(async () => actions.openRedteamFullscreen()),
            )
          : null

      const engagementBlock = ui.col(
        { key: "opencode-purge-redteam-engagement-block", w: "full", gap: 2, shrink: true, minW: 0 },
        [
          ui.text(T("purge.redteam.data.engagementLine", { name: currentTargetDisplay }), {
            size: 13.5,
            weight: "medium",
            lineHeight: 20,
            color: "text-chrome",
            noWrap: true,
            truncate: true,
            shrink: true,
            minW: 0,
            w: "full",
          }),
          ...(currentScope
            ? [
                ui.text(T("purge.redteam.data.scopeLine", { scope: currentScope }), {
                  key: "opencode-purge-redteam-engagement-scope",
                  size: 11.5,
                  weight: "regular",
                  lineHeight: 16,
                  color: "text-chrome",
                  wrap: true,
                }),
              ]
            : []),
          ui.text(engagementSummary, {
            size: 11.5,
            weight: "regular",
            lineHeight: 16,
            color: "text-muted",
            wrap: true,
          }),
          ...(isDefaultTarget
            ? [
                ui.text(T("purge.redteam.data.engagementHelp"), {
                  size: 11.5,
                  weight: "regular",
                  lineHeight: 16,
                  color: "text-muted",
                  wrap: true,
                }),
              ]
            : []),
        ],
      )

      const headRows = [
        ui.row({ key: "opencode-purge-redteam-toolbar", w: "full", gap: 8, align: "start" }, [
          engagementBlock,
          ui.row(
            { key: "opencode-purge-redteam-toolbar-actions", gap: 6, align: "center" },
            [refreshBtn, ...(fullscreenBtn ? [fullscreenBtn] : [])],
          ),
        ]),
        ui.row({ key: "opencode-purge-redteam-engagement-actions", w: "full", gap: 6, align: "center" }, [
          switchBtn,
          newBtn,
          ...(exportBtn ? [exportBtn] : []),
        ]),
      ]
      if (needsPresetPrompt) {
        headRows.push(
          insetBox(
            ui,
            { key: "opencode-purge-redteam-quick-presets", label: T("purge.redteam.presets"), gap: 6 },
            [
              mutedNote(ui, "opencode-purge-redteam-quick-presets-desc", T("purge.redteam.quickPresetBanner"), {
                size: 11.5,
                lineHeight: 16,
              }),
              ui.row(
                { key: "opencode-purge-redteam-quick-presets-row", w: "full", gap: 6, align: "center" },
                core.REDTEAM_QUICK_PRESET_IDS.map((presetId) => {
                  const preset = core.REDTEAM_PRESETS.find((item) => item.id === presetId)
                  return actionButton(
                    ui,
                    `opencode-purge-redteam-quick-preset-${presetId}`,
                    T(preset?.labelKey ?? presetId),
                    view.Handler(async () => actions.applyRedteamPreset(presetId)),
                    { disabled: settingsBusy === true },
                  )
                }),
              ),
            ],
          ),
        )
      }
      return ui.col({ key: "opencode-purge-redteam-head-col", w: "full", gap: 8 }, headRows)
    }),
  )

  // Slot 2: Inline target switcher OR target creator.
  if (rd.targetMode === "switch") {
    const switchMemoKey = JSON.stringify({
      look,
      revision: rd.revision,
      targetBusy: rd.targetBusy,
      confirmDeleteTarget: rd.confirmDeleteTarget,
    })
    children.push(
      view.Memo(`${slotPrefix}-target-switch`, switchMemoKey, () => {
        const currentTarget = overview?.engagement ?? "default"
        const engagements = core.sortEngagementsForDisplay(overview?.engagements ?? [])
        const pickerRows = engagements.map((item) => {
          const isCurrent = item.name === currentTarget
          const isDefault = String(item.name ?? "").toLowerCase() === core.DEFAULT_ENGAGEMENT_NAME
          const displayName = core.formatEngagementName(T, item.name)
          const rowActions = [
            isCurrent
              ? ui.badge({
                  key: `opencode-purge-redteam-target-cur-${rowSlug(item.name)}`,
                  text: T("purge.redteam.data.switchCurrent"),
                  variant: "success",
                })
              : actionButton(
                  ui,
                  `opencode-purge-redteam-target-pick-${rowSlug(item.name)}`,
                  T("purge.redteam.data.switchAction"),
                  view.Handler(async () => actions.selectRedteamEngagement(item.name)),
                  { disabled: rd.targetBusy },
                ),
          ]
          if (!isDefault) {
            rowActions.push(
              actionButton(
                ui,
                `opencode-purge-redteam-target-del-${rowSlug(item.name)}`,
                T("purge.redteam.data.deleteAction"),
                view.Handler(async () => actions.requestDeleteTarget(item.name)),
                { disabled: rd.targetBusy },
              ),
            )
          }
          return ui.row(
            { key: `opencode-purge-redteam-target-opt-${rowSlug(item.name)}`, w: "full", gap: 8, align: "center" },
            [
              ui.text(`${isCurrent ? "● " : "○ "}${displayName}`, {
                size: 12.5,
                weight: isCurrent ? "medium" : "regular",
                lineHeight: 18,
                color: isCurrent ? "text-chrome" : "text-muted",
                noWrap: true,
                truncate: true,
                shrink: true,
                minW: 0,
                w: "full",
              }),
              ui.row(
                { key: `opencode-purge-redteam-target-acts-${rowSlug(item.name)}`, gap: 6, align: "center" },
                rowActions,
              ),
            ],
          )
        })
        const pickerChildren = [
          ui.row({ key: "opencode-purge-redteam-target-picker-head", w: "full", gap: 8, align: "center" }, [
            ui.text(T("purge.redteam.data.switchTitle"), {
              size: 12.5,
              weight: "medium",
              lineHeight: 18,
              color: "text-chrome",
              noWrap: true,
              truncate: true,
              shrink: true,
              minW: 0,
              w: "full",
            }),
            actionButton(
              ui,
              "opencode-purge-redteam-target-picker-close",
              T("purge.redteam.data.close"),
              view.Handler(async () => actions.closeTargetMode()),
            ),
          ]),
          ...pickerRows,
        ]
        if (rd.confirmDeleteTarget) {
          pickerChildren.push(
            insetBox(
              ui,
              {
                key: "opencode-purge-redteam-target-delete-confirm",
                label: T("purge.redteam.data.deleteConfirmTitle", { name: rd.confirmDeleteTarget }),
                gap: 6,
              },
              [
                ui.text(T("purge.redteam.data.deleteConfirmTitle", { name: rd.confirmDeleteTarget }), {
                  size: 12.5,
                  weight: "medium",
                  lineHeight: 18,
                  color: "text-chrome",
                  wrap: true,
                }),
                mutedNote(ui, "opencode-purge-redteam-target-delete-desc", T("purge.redteam.data.deleteConfirmDesc"), {
                  size: 11.5,
                  lineHeight: 16,
                }),
                ui.row({ key: "opencode-purge-redteam-target-delete-actions", w: "full", gap: 6, align: "center" }, [
                  actionButton(
                    ui,
                    "opencode-purge-redteam-target-del-confirm",
                    T("purge.redteam.data.deleteConfirmBtn"),
                    view.Handler(async () => actions.confirmDeleteRedteamEngagement()),
                    { disabled: rd.targetBusy },
                  ),
                  actionButton(
                    ui,
                    "opencode-purge-redteam-target-del-cancel",
                    T("purge.policy.edit.cancel"),
                    view.Handler(async () => actions.cancelDeleteTarget()),
                    { disabled: rd.targetBusy },
                  ),
                ]),
              ],
            ),
          )
        }
        return insetBox(
          ui,
          { key: "opencode-purge-redteam-target-picker", label: T("purge.redteam.data.switchTitle"), gap: 8 },
          pickerChildren,
        )
      }),
    )
  } else if (rd.targetMode === "create") {
    const targetInput = allEditors.redteamTargetName
    const scopeInput = allEditors.redteamTargetScope
    const canSubmitTarget = !rd.targetBusy && targetInput.text.trim().length > 0
    children.push(
      insetBox(
        ui,
        { key: "opencode-purge-redteam-target-create", label: T("purge.redteam.data.newPromptTitle"), gap: 8 },
        [
          ui.text(T("purge.redteam.data.newPromptTitle"), {
            size: 12.5,
            weight: "medium",
            lineHeight: 18,
            color: "text-chrome",
          }),
          mutedNote(ui, "opencode-purge-redteam-target-create-desc", T("purge.redteam.data.newPromptDesc"), {
            size: 11.5,
            lineHeight: 16,
          }),
          editorShell(ui, view, {
            key: "opencode-purge-redteam-target-name-input",
            editor: targetInput.editor,
            placeholder: T("purge.redteam.data.targetNamePlaceholder"),
            text: targetInput.text,
            clearable: true,
            disabled: rd.targetBusy,
            keys: ["Escape"],
            onSubmit: async () => actions.submitNewRedteamEngagement(),
            look,
          }),
          mutedNote(ui, "opencode-purge-redteam-target-scope-label", T("purge.redteam.data.scopeLabel"), {
            size: 11.5,
            lineHeight: 16,
          }),
          editorShell(ui, view, {
            key: "opencode-purge-redteam-target-scope-input",
            editor: scopeInput.editor,
            placeholder: T("purge.redteam.data.scopePlaceholder"),
            text: scopeInput.text,
            clearable: true,
            disabled: rd.targetBusy,
            keys: ["Escape"],
            onSubmit: async () => actions.submitNewRedteamEngagement(),
            look,
          }),
          view.Memo(
            `${slotPrefix}-target-create-actions`,
            `${look}:${rd.targetBusy ? 1 : 0}:${canSubmitTarget ? 1 : 0}`,
            () =>
              ui.row({ key: "opencode-purge-redteam-target-create-actions", w: "full", gap: 6, align: "center" }, [
                actionButton(
                  ui,
                  "opencode-purge-redteam-target-create-submit",
                  T("purge.redteam.data.createAction"),
                  view.Handler(async () => actions.submitNewRedteamEngagement()),
                  { disabled: !canSubmitTarget },
                ),
                actionButton(
                  ui,
                  "opencode-purge-redteam-target-create-cancel",
                  T("purge.policy.edit.cancel"),
                  view.Handler(async () => actions.closeTargetMode()),
                  { disabled: rd.targetBusy },
                ),
              ]),
          ),
        ],
      ),
    )
  }

  // Slot 3: Kind tabs.
  const tabsMemoKey = JSON.stringify({
    look,
    wide,
    kind,
    loading: rd.loading,
    revision: rd.revision,
  })
  children.push(
    view.Memo(`${slotPrefix}-tabs`, tabsMemoKey, () => {
      const renderKindTab = (id) => {
        const active = id === kind
        const label = T("purge.redteam.data.tabLabel", {
          label: T(core.REDTEAM_KIND_LABEL_KEYS[id]),
          count: Number(overview?.counts?.[id] ?? 0),
        })
        return segmentedOption(ui, view, {
          id: `opencode-purge-redteam-tab-${id}`,
          key: `opencode-purge-redteam-tab-${id}`,
          label,
          active,
          disabled: rd.loading,
          bordered: false,
          onPress: async () => actions.setRedteamKind(id),
        })
      }
      const kinds = core.REDTEAM_OVERVIEW_KINDS
      const chunkSize = wide ? 5 : 3
      const tabRows = []
      for (let index = 0; index < kinds.length; index += chunkSize) {
        const chunk = kinds.slice(index, index + chunkSize)
        tabRows.push(
          ui.row(
            { key: `opencode-purge-redteam-tabs-${index}`, role: "tablist", w: "full", gap: 4, align: "center" },
            chunk.map(renderKindTab),
          ),
        )
      }
      return ui.col({ key: "opencode-purge-redteam-tabs-col", w: "full", gap: 4 }, tabRows)
    }),
  )

  // Slot 4: Native filter field (fine-grained Memo keyed on `editor.Version()` inside `editorShell`).
  children.push(
    editorShell(ui, view, {
      key: fullscreen ? "opencode-purge-redteam-filter-dialog" : "opencode-purge-redteam-filter",
      editor: search.editor,
      placeholder: T("purge.redteam.data.filterPlaceholder"),
      text: rd.query || search.text,
      clearable: true,
      keys: ["Escape"],
      onSubmit: async () => actions.flushRedteamFilter(),
      onFallbackPress: actions.canPrompt?.() ? async () => actions.promptRedteamFilter() : null,
      look,
    }),
  )

  // Slot 5: List + Paging + Selected detail (never rebuilds on caret/focus/IME moves).
  const listMemoKey = JSON.stringify({
    look,
    revision: rd.revision,
    loaded: rd.loaded,
    loading: rd.loading,
    error: rd.error,
    kind,
    query: rd.query,
    offset: rd.offset,
    detailId: rd.detailId,
  })
  children.push(
    view.Memo(`${slotPrefix}-list`, listMemoKey, () => {
      const listChildren = []
      if (rd.error) {
        listChildren.push(
          ui.settingsList({ key: "opencode-purge-redteam-error" }, [
            ui.settingsRow({ id: "opencode-purge-redteam-error-row", title: rd.error }, ui.text("", SETTING_VALUE_STYLE)),
          ]),
        )
      } else if (rd.loading && !rd.loaded) {
        listChildren.push(
          ui.settingsList({ key: "opencode-purge-redteam-loading" }, [
            ui.settingsRow(
              { id: "opencode-purge-redteam-loading-row", title: T("purge.redteam.data.loading") },
              ui.text("", SETTING_VALUE_STYLE),
            ),
          ]),
        )
      } else if (list.items.length === 0) {
        const useFilterEmpty =
          String(rd.query ?? "").trim().length > 0 &&
          rd.unfilteredTotal !== null &&
          Number(rd.unfilteredTotal) !== 0
        listChildren.push(
          ui.settingsList({ key: "opencode-purge-redteam-empty" }, [
            ui.settingsRow(
              {
                id: "opencode-purge-redteam-empty-row",
                title: useFilterEmpty
                  ? T("purge.redteam.data.filterEmpty")
                  : T("purge.redteam.data.empty", { kind: T(core.REDTEAM_KIND_LABEL_KEYS[kind]) }),
                ...(!useFilterEmpty ? { description: T("purge.redteam.data.emptyGuide") } : {}),
              },
              ui.text("", SETTING_VALUE_STYLE),
            ),
          ]),
        )
      } else {
        const rows = list.items.map((item) => {
          const id = String(item.id ?? "")
          const selected = rd.detailId !== null && String(rd.detailId) === id
          return ui.settingsRow(
            {
              id: `opencode-purge-redteam-item-${rowSlug(id)}`,
              title: `${selected ? "▸ " : ""}${core.redteamItemTitle(kind, item)}`,
              ...(core.redteamItemSubtitle(kind, item) ? { description: core.redteamItemSubtitle(kind, item) } : {}),
            },
            actionButton(
              ui,
              `opencode-purge-redteam-item-${rowSlug(id)}-detail`,
              T("purge.redteam.data.detail"),
              view.Handler(async () => actions.toggleRedteamDetail(id)),
            ),
          )
        })
        listChildren.push(
          ui.settingsList(
            { key: "opencode-purge-redteam-list", title: T(core.REDTEAM_KIND_LABEL_KEYS[kind]) },
            rows,
          ),
        )
      }

      if (list.total > 0) {
        listChildren.push(
          ui.row({ key: "opencode-purge-redteam-paging", w: "full", gap: 8, align: "center" }, [
            actionButton(
              ui,
              "opencode-purge-redteam-page-prev",
              T("purge.redteam.data.prev"),
              view.Handler(async () => actions.setRedteamPage(-1)),
              { disabled: rd.loading || !page.hasPrev },
            ),
            ui.text(
              T("purge.redteam.data.page", { page: page.pageNumber, pages: page.totalPages, total: page.total }),
              { ...subtleTextStyle, noWrap: true, wrap: undefined },
            ),
            actionButton(
              ui,
              "opencode-purge-redteam-page-next",
              T("purge.redteam.data.next"),
              view.Handler(async () => actions.setRedteamPage(1)),
              { disabled: rd.loading || !page.hasNext },
            ),
          ]),
        )
      }

      const selectedItem =
        rd.detailId !== null && rd.detailId !== undefined
          ? (list.items ?? []).find((item) => String(item.id) === String(rd.detailId)) ?? null
          : null
      if (selectedItem) {
        const detailActions = []
        if (canCopyText()) {
          detailActions.push(
            actionButton(
              ui,
              "opencode-purge-redteam-detail-copy",
              T("purge.redteam.data.copyItem"),
              view.Handler(async () => actions.copyRedteamDetail(kind, selectedItem)),
            ),
          )
        }
        detailActions.push(
          actionButton(
            ui,
            "opencode-purge-redteam-detail-close",
            T("purge.redteam.data.close"),
            view.Handler(async () => actions.toggleRedteamDetail(selectedItem.id)),
          ),
        )
        const detailRows = [
          ui.settingsRow(
            {
              id: "opencode-purge-redteam-detail-head",
              title: core.redteamItemTitle(kind, selectedItem),
              ...(core.redteamItemSubtitle(kind, selectedItem)
                ? { description: core.redteamItemSubtitle(kind, selectedItem) }
                : {}),
            },
            ui.row({ key: "opencode-purge-redteam-detail-actions", gap: 6, align: "center" }, detailActions),
          ),
        ]
        for (const line of core.redteamItemDetailLines(kind, selectedItem, { maxLines: 24, maxChars: 300 })) {
          detailRows.push(
            ui.settingsRow(
              { id: `opencode-purge-redteam-detail-${rowSlug(line.key)}`, title: line.key, description: line.value },
              ui.text("", SETTING_VALUE_STYLE),
            ),
          )
        }
        listChildren.push(
          ui.settingsList(
            { key: "opencode-purge-redteam-detail", title: T("purge.redteam.data.detail") },
            detailRows,
          ),
        )
      }

      return ui.col({ key: "opencode-purge-redteam-list-col", w: "full", gap: 10 }, listChildren)
    }),
  )

  // Slot 6: Environment status card.
  children.push(
    renderRedteamEnvCard({
      ui,
      core,
      T,
      view,
      props,
      look,
      slotPrefix,
      fullscreen,
      wide,
      state,
      model,
      settingsBusy,
      canCopyText,
      allEditors,
      actions,
    }),
  )

  return ui.col(
    {
      key: `${slotPrefix}-body`,
      w: "full",
      h: "full",
      grow: 1,
      minH: 0,
    },
    [
      ui.col(
        {
          key: `${slotPrefix}-scroll`,
          w: "full",
          grow: 1,
          minH: 0,
          scrollY: true,
          gap: 10,
          pad: 12,
        },
        children,
      ),
    ],
  )
}

module.exports = {
  redteamSummaryText,
  renderRedteamCard,
  renderRedteamConfigPage,
  renderRedteamPanel,
}
