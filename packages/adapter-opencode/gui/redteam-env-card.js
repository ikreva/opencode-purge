// Red-team Environment Status card renderer for OpenCode Desktop GUI.
// Renders roles/skills summary, platform status, scoped missing-tool chips,
// and runtime config key rows with inline editing.

"use strict"

const {
  SETTING_VALUE_STYLE,
  actionButton,
  editorShell,
  insetBox,
  mutedNote,
  rowSlug,
} = require("./ui-helpers.js")

// Pack tool-name chips into rows using a character budget so long command names
// (such as "impacket-wmiexec") never clip past the panel's right edge.
function chunkToolNames(names, budget) {
  const rows = []
  let current = []
  let used = 0
  for (const name of names) {
    const cost = Math.max(4, String(name).length) + 4
    if (current.length > 0 && used + cost > budget) {
      rows.push(current)
      current = [name]
      used = cost
    } else {
      current.push(name)
      used += cost
    }
  }
  if (current.length > 0) rows.push(current)
  return rows
}

function renderRedteamEnvCard({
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
}) {
  const rd = state.redteam
  const editingSpec = rd.envEditKey ? core.REDTEAM_ENV_SPECS.find((s) => s.key === rd.envEditKey) ?? null : null
  const redteamScopeSig = state.status?.redteam
    ? JSON.stringify({
        roles: state.status.redteam.roles ?? {},
        skills: state.status.redteam.skills ?? {},
      })
    : ""
  const envMemoKey = JSON.stringify({
    look,
    fullscreen,
    wide,
    envRevision: rd.envRevision ?? rd.revision,
    toolsExpanded: rd.toolsExpanded,
    toolsShowAll: rd.toolsShowAll === true,
    envShowAll: rd.envShowAll === true,
    redteamScopeSig,
    settingsBusy: settingsBusy === true,
    envEditKey: rd.envEditKey ?? "",
    envBusy: rd.envBusy === true,
    hasEnv: Boolean(rd.env),
  })

  const buildInlineEnvEditor = (spec, entry) => {
    const envInput = allEditors.redteamEnvValue
    const canSave = !rd.envBusy && (!spec.secret || envInput.text.trim().length > 0)
    const actionButtons = [
      actionButton(
        ui,
        "opencode-purge-redteam-env-save",
        T("purge.redteam.data.env.saveBtn"),
        view.Handler(async () => actions.saveRedteamEnv(spec.key)),
        { disabled: !canSave },
      ),
    ]
    if (entry.source === "ui") {
      actionButtons.push(
        actionButton(
          ui,
          "opencode-purge-redteam-env-clear",
          T("purge.redteam.data.env.clearBtn"),
          view.Handler(async () => actions.clearRedteamEnv(spec.key)),
          { disabled: rd.envBusy === true },
        ),
      )
    }
    actionButtons.push(
      actionButton(
        ui,
        "opencode-purge-redteam-env-cancel",
        T("purge.policy.edit.cancel"),
        view.Handler(async () => actions.closeEnvEdit()),
        { disabled: rd.envBusy === true },
      ),
    )
    return insetBox(
      ui,
      {
        key: "opencode-purge-redteam-env-editor",
        label: T("purge.redteam.data.env.editTitle", { name: T(spec.labelKey) }),
        gap: 8,
      },
      [
        mutedNote(ui, "opencode-purge-redteam-env-editor-hint", T(spec.hintKey), {
          size: 11.5,
          lineHeight: 16,
        }),
        editorShell(ui, view, {
          key: `opencode-purge-redteam-env-input-${spec.slug}`,
          editor: envInput.editor,
          placeholder: T(spec.placeholderKey),
          text: envInput.text,
          clearable: true,
          secure: spec.secret === true,
          disabled: rd.envBusy === true,
          keys: ["Escape"],
          onSubmit: async () => actions.saveRedteamEnv(spec.key),
          look,
        }),
        view.Memo(
          `${slotPrefix}-env-editor-actions`,
          `${look}:${spec.key}:${entry.source}:${rd.envBusy ? 1 : 0}:${canSave ? 1 : 0}`,
          () =>
            ui.row(
              { key: "opencode-purge-redteam-env-editor-actions", w: "full", gap: 6, align: "center" },
              actionButtons,
            ),
        ),
      ],
    )
  }

  const buildEnvCard = () => {
    const env = rd.env
    const envRows = []
    const redteamCard = model?.card?.redteam ?? state.status?.redteam
    if (redteamCard) {
      envRows.push(
        ui.settingsRow(
          {
            id: "opencode-purge-redteam-env-roles",
            title: T("purge.redteam.data.env.roles"),
            description: core.formatRedteamRolesSummary(T, redteamCard),
          },
          actionButton(
            ui,
            "opencode-purge-redteam-env-roles-configure",
            T("purge.redteam.configure"),
            view.Handler(async () => actions.openRedteamConfigFromData(view, props, { fullscreen })),
            { disabled: settingsBusy === true },
          ),
        ),
      )
    }
    if (env) {
      const toolScope = core.scopeEnvCommands(env, state.status?.redteam, { showAll: rd.toolsShowAll === true })
      const missing = toolScope.missing
      const totalCmds = toolScope.total
      const scopedEnv = toolScope.scopedEnv
      const runtimeLabel = core.platformRuntimeLabel(T, env.platform?.runtime, env.platform?.os)
      envRows.push(
        ui.settingsRow(
          {
            id: "opencode-purge-redteam-env-platform",
            title: T("purge.redteam.data.env.platform"),
            description: core.formatPlatformSummary(T, env.platform),
          },
          ui.badge({
            key: "opencode-purge-redteam-env-runtime-badge",
            text: runtimeLabel,
            variant: env.platform?.bun === true ? "success" : "warning",
          }),
        ),
      )

      const toolsBadge = ui.badge({
        key: "opencode-purge-redteam-env-tools-badge",
        text:
          totalCmds === 0
            ? T("purge.redteam.data.env.toolsStatusNoneNeeded")
            : missing.length > 0
              ? T("purge.redteam.data.env.toolsStatusMissing", { missing: missing.length, total: totalCmds })
              : T("purge.redteam.data.env.toolsStatusOk"),
        variant: missing.length > 0 ? "warning" : "success",
      })
      const toolButtons = []
      if (missing.length > 0) {
        toolButtons.push(
          actionButton(
            ui,
            "opencode-purge-redteam-env-tools-toggle",
            T(rd.toolsExpanded ? "purge.redteam.data.env.hideDetails" : "purge.redteam.data.env.showDetails"),
            view.Handler(async () => actions.toggleRedteamToolsExpanded()),
          ),
        )
        if (canCopyText()) {
          toolButtons.push(
            actionButton(
              ui,
              "opencode-purge-redteam-env-tools-copy",
              T("purge.redteam.data.env.copyTools"),
              view.Handler(async () => {
                actions.copyPlainText(core.formatMissingToolsReport(T, scopedEnv), "purge.redteam.data.env.copiedTools")
              }),
            ),
          )
        }
      }
      if (
        state.status?.redteam &&
        toolScope.allTotal > 0 &&
        (rd.toolsShowAll === true || toolScope.total < toolScope.allTotal)
      ) {
        toolButtons.push(
          actionButton(
            ui,
            "opencode-purge-redteam-env-tools-scope",
            rd.toolsShowAll === true
              ? T("purge.redteam.data.env.toolsShowSelected")
              : T("purge.redteam.data.env.toolsShowAll", { total: toolScope.allTotal }),
            view.Handler(async () => actions.toggleRedteamToolsShowAll()),
          ),
        )
      }
      const scopePrefix = toolScope.scoped
        ? T("purge.redteam.data.env.toolsScopeSelected")
        : T("purge.redteam.data.env.toolsScopeAll")
      const missingSummary =
        totalCmds === 0
          ? T("purge.redteam.data.env.missingNoneNeeded")
          : core.formatMissingToolsSummary(T, missing)
      envRows.push(
        ui.settingsRow(
          {
            id: "opencode-purge-redteam-env-missing",
            title: T("purge.redteam.data.env.missing"),
            description: `${scopePrefix} · ${missingSummary}`,
          },
          toolsBadge,
        ),
      )
      if (toolButtons.length > 0) {
        const toolsBody = [
          ui.row({ key: "opencode-purge-redteam-env-tools-controls", w: "full", gap: 6, align: "center" }, toolButtons),
        ]
        if (rd.toolsExpanded && missing.length > 0) {
          const sections = core.buildMissingToolSections(scopedEnv)
          const chipBudget = wide ? 68 : 30
          const detailChildren = []
          if (canCopyText()) {
            detailChildren.push(
              ui.text(T("purge.redteam.data.env.clickToCopyHint"), {
                key: "opencode-purge-redteam-env-tools-copy-hint",
                size: 11.5,
                weight: "regular",
                lineHeight: 16,
                color: "text-muted",
                wrap: true,
              }),
            )
          }
          for (const sec of sections) {
            const secRows = chunkToolNames(sec.tools, chipBudget)
            const secHeader = [
              ui.text(T(sec.titleKey, { count: sec.tools.length }), {
                size: 12,
                weight: "medium",
                lineHeight: 18,
                color: "text-chrome",
                wrap: true,
                shrink: true,
                minW: 0,
                w: "full",
              }),
            ]
            if (canCopyText()) {
              secHeader.push(
                actionButton(
                  ui,
                  `opencode-purge-redteam-env-tools-group-${sec.id}-copy`,
                  T("purge.redteam.data.env.copyGroup"),
                  view.Handler(async () => {
                    actions.copyPlainText(sec.tools.join(" "), "purge.redteam.data.env.copiedGroup", {
                      count: sec.tools.length,
                    })
                  }),
                ),
              )
            }
            detailChildren.push(
              ui.col(
                {
                  key: `opencode-purge-redteam-env-tools-group-${sec.id}`,
                  w: "full",
                  gap: 6,
                },
                [
                  ui.row(
                    { key: `opencode-purge-redteam-env-tools-group-${sec.id}-head`, w: "full", gap: 8, align: "center" },
                    secHeader,
                  ),
                  ui.text(T(sec.guideKey), {
                    key: `opencode-purge-redteam-env-tools-group-${sec.id}-guide`,
                    size: 11.5,
                    weight: "regular",
                    lineHeight: 16,
                    color: "text-muted",
                    wrap: true,
                  }),
                  ...secRows.map((rowNames, rowIndex) =>
                    ui.row(
                      {
                        key: `opencode-purge-redteam-env-tools-group-${sec.id}-row-${rowIndex}`,
                        w: "full",
                        gap: 6,
                        align: "center",
                      },
                      rowNames.map((toolName) =>
                        canCopyText()
                          ? actionButton(
                              ui,
                              `opencode-purge-redteam-env-tool-${rowSlug(toolName)}`,
                              toolName,
                              view.Handler(async () => {
                                actions.copyPlainText(toolName, "purge.redteam.data.env.copiedTool", {
                                  name: toolName,
                                })
                              }),
                            )
                          : ui.badge({
                              key: `opencode-purge-redteam-env-tool-${rowSlug(toolName)}`,
                              text: toolName,
                              variant: "neutral",
                            }),
                      ),
                    ),
                  ),
                ],
              ),
            )
          }
          toolsBody.push(
            insetBox(
              ui,
              {
                key: "opencode-purge-redteam-env-tools-details",
                label: T("purge.redteam.data.env.missing"),
                gap: 12,
              },
              detailChildren,
            ),
          )
        }
        envRows.push(
          ui.col(
            { key: "opencode-purge-redteam-env-tools-body", w: "full", px: 14, py: 8, gap: 8 },
            toolsBody,
          ),
        )
      }

      const envScope = core.scopeEnvSpecs(state.status?.redteam, { showAll: rd.envShowAll === true })
      const envSpecs = envScope.specs
      const configuredKeys = envSpecs.filter((spec) => env.env?.[spec.key]?.configured === true).length
      const envKeysBadge = ui.badge({
        key: "opencode-purge-redteam-env-keys-badge",
        text:
          envSpecs.length === 0
            ? T("purge.redteam.data.env.keysStatusNoneNeeded")
            : configuredKeys === envSpecs.length
              ? T("purge.redteam.data.env.keysStatusOk")
              : T("purge.redteam.data.env.keysStatusPartial", {
                  configured: configuredKeys,
                  total: envSpecs.length,
                }),
        variant: envSpecs.length === 0 || configuredKeys === envSpecs.length ? "success" : "neutral",
      })
      const envScopeNote = envScope.scoped
        ? T("purge.redteam.data.env.toolsScopeSelected")
        : T("purge.redteam.data.env.keysScopeAll")
      envRows.push(
        ui.settingsRow(
          {
            id: "opencode-purge-redteam-env-keys",
            title: T("purge.redteam.data.env.keys"),
            description: `${envScopeNote} · ${T("purge.redteam.data.env.hint")}`,
          },
          envKeysBadge,
        ),
      )
      const envControls = []
      if (canCopyText() && envSpecs.length > 0) {
        envControls.push(
          actionButton(
            ui,
            "opencode-purge-redteam-env-copy-template",
            T("purge.redteam.data.env.copyTemplate"),
            view.Handler(async () => {
              actions.copyPlainText(core.formatEnvTemplate(env.platform, envSpecs), "purge.redteam.data.env.copiedTemplate")
            }),
          ),
        )
      }
      if (state.status?.redteam && (rd.envShowAll === true || envSpecs.length < envScope.allTotal)) {
        envControls.push(
          actionButton(
            ui,
            "opencode-purge-redteam-env-keys-scope",
            rd.envShowAll === true
              ? T("purge.redteam.data.env.toolsShowSelected")
              : T("purge.redteam.data.env.toolsShowAll", { total: envScope.allTotal }),
            view.Handler(async () => actions.toggleRedteamEnvShowAll()),
          ),
        )
      }
      if (envControls.length > 0) {
        envRows.push(
          ui.row(
            { key: "opencode-purge-redteam-env-keys-controls", w: "full", px: 14, py: 8, gap: 6, align: "center" },
            envControls,
          ),
        )
      }
      envRows.push(
        ui.col(
          { key: "opencode-purge-redteam-env-key-badges", w: "full", px: 14, py: 8, gap: 8 },
          envSpecs.length === 0
            ? [mutedNote(ui, "opencode-purge-redteam-env-keys-empty", T("purge.redteam.data.env.keysNoneNeeded"))]
            : envSpecs.map((spec) => {
                const entry = env.env?.[spec.key] ?? { configured: false, source: "none", preview: "" }
                const ok = entry.configured === true
                const pathMissing = ok && entry.pathExists === false
                const editing = rd.envEditKey === spec.key
                const sourceLabel =
                  entry.source === "ui"
                    ? T("purge.redteam.data.env.sourceUi")
                    : entry.source === "env"
                      ? T("purge.redteam.data.env.sourceEnv")
                      : T("purge.redteam.data.env.notConfigured")
                const valuePreview = ok && entry.preview ? entry.preview : ""
                return ui.col({ key: `opencode-purge-redteam-env-${spec.slug}-item`, w: "full", gap: editing ? 6 : 2 }, [
                  ui.row(
                    { key: `opencode-purge-redteam-env-${spec.slug}-row`, w: "full", gap: 6, align: "center" },
                    [
                      ui.text(T(spec.labelKey), {
                        size: 12.5,
                        weight: editing ? "medium" : "regular",
                        lineHeight: 18,
                        color: "text-chrome",
                        noWrap: true,
                        truncate: true,
                        shrink: true,
                        minW: 0,
                        w: "full",
                      }),
                      ui.badge({
                        key: `opencode-purge-redteam-env-${spec.slug}`,
                        text: pathMissing ? T("purge.redteam.data.env.pathMissing") : sourceLabel,
                        variant: pathMissing ? "warning" : ok ? "success" : "neutral",
                      }),
                      actionButton(
                        ui,
                        `opencode-purge-redteam-env-${spec.slug}-edit`,
                        T(editing ? "purge.policy.edit.cancel" : ok ? "purge.redteam.data.env.editBtn" : "purge.redteam.data.env.configBtn"),
                        view.Handler(async () => actions.openEnvEdit(spec.key)),
                        { disabled: rd.envBusy === true },
                      ),
                    ],
                  ),
                  ...(valuePreview
                    ? [
                        ui.text(valuePreview, {
                          key: `opencode-purge-redteam-env-${spec.slug}-preview`,
                          size: 11.5,
                          weight: "regular",
                          lineHeight: 16,
                          mono: true,
                          color: "text-muted",
                          noWrap: true,
                          truncate: true,
                        }),
                      ]
                    : []),
                  ...(editing ? [buildInlineEnvEditor(spec, entry)] : []),
                ])
              }),
        ),
      )
    } else {
      envRows.push(
        ui.settingsRow(
          { id: "opencode-purge-redteam-env-unavailable", title: T("purge.redteam.data.env.unavailable") },
          ui.text("", SETTING_VALUE_STYLE),
        ),
      )
    }
    return ui.settingsList(
      { key: "opencode-purge-redteam-env", title: T("purge.redteam.data.env.title") },
      envRows,
    )
  }

  return editingSpec ? buildEnvCard() : view.Memo(`${slotPrefix}-env`, envMemoKey, buildEnvCard)
}

module.exports = {
  chunkToolNames,
  renderRedteamEnvCard,
}
