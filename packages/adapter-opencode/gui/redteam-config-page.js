// Red-team settings card and hierarchical roles/skills sub-page renderer
// for OpenCode Desktop GUI.

"use strict"

const {
  SETTING_VALUE_STYLE,
  actionButton,
  editorShell,
  mutedNote,
  subpageHeader,
  themeLook,
} = require("./ui-helpers.js")

function redteamSummaryText(core, T, redteam) {
  return T("purge.redteam.summary", {
    rolesOn: redteam.totals.rolesEnabled,
    rolesTotal: redteam.totals.rolesTotal,
    skillsOn: redteam.totals.enabled,
    skillsTotal: redteam.totals.skillsTotal,
    tokens: core.formatCount(redteam.totals.approxTokens),
  })
}

function renderRedteamCard({ ui, core, T, view, model, settingsBusy, actions }) {
  const redteam = model.card.redteam
  if (!redteam || typeof redteam !== "object") return null
  const rows = [
    ui.settingsRow(
      {
        id: "opencode-purge-redteam-enabled",
        title: T("purge.redteam.mode"),
        description: redteam.enabled ? T("purge.redteam.modeDescOn") : T("purge.redteam.modeDescOff"),
      },
      ui.switch({
        key: "opencode-purge-redteam-enabled-switch",
        label: T("purge.redteam.mode"),
        checked: redteam.enabled === true,
        disabled: settingsBusy,
        onChange: view.Handler(async (event) => {
          if (settingsBusy) return
          await actions.setRedteamEnabled(event?.checked === true)
        }),
      }),
    ),
  ]
  if (redteam.enabled) {
    rows.push(
      ui.settingsRow(
        {
          id: "opencode-purge-redteam-configure-row",
          title: T("purge.redteam.configRow"),
          description: redteamSummaryText(core, T, redteam),
        },
        actionButton(
          ui,
          "opencode-purge-redteam-configure",
          T("purge.redteam.configure"),
          view.Handler(async () => actions.openRedteamConfig()),
          { disabled: settingsBusy },
        ),
      ),
    )
  }
  rows.push(
    ui.settingsRow(
      {
        id: "opencode-purge-redteam-data-row",
        title: T("purge.redteam.data.title"),
        description: T("purge.redteam.data.cardDesc"),
      },
      actionButton(
        ui,
        "opencode-purge-redteam-open-data",
        T("purge.redteam.data.openShort"),
        view.Handler(async () => actions.openRedteamData({ preferDialog: true })),
      ),
    ),
  )
  return ui.settingsList({ key: "opencode-purge-card-redteam", title: T("purge.redteam.title") }, rows)
}

function renderRedteamConfigPage({
  ui,
  core,
  T,
  view,
  localeVersion,
  model,
  redteamExpanded,
  settingsBusy,
  ensureEditors,
  actions,
}) {
  const look = themeLook(view, localeVersion)
  const redteam = model.card.redteam
  const search = ensureEditors().redteamSkillSearch
  const searching = search.text.trim().length > 0
  const children = []

  const headMemoKey = JSON.stringify({
    look,
    busy: settingsBusy,
    totals: redteam.totals,
  })
  children.push(
    view.Memo("opencode-purge-redteam-config-head", headMemoKey, () =>
      ui.col({ key: "opencode-purge-redteam-config-head-col", w: "full", gap: 12 }, [
        subpageHeader(ui, {
          key: "opencode-purge-redteam-config-header",
          title: T("purge.redteam.configTitle"),
          actions: [
            actionButton(
              ui,
              "opencode-purge-redteam-config-back",
              T("purge.redteam.back"),
              view.Handler(async () => actions.closeRedteamConfig()),
            ),
          ],
        }),
        mutedNote(ui, "opencode-purge-redteam-config-summary", redteamSummaryText(core, T, redteam)),
        ui.row(
          { key: "opencode-purge-redteam-presets", w: "full", gap: 6, align: "center" },
          [
            ui.text(T("purge.redteam.presets"), {
              size: 12,
              weight: "medium",
              lineHeight: 18,
              color: "text-muted",
              noWrap: true,
            }),
            ...core.REDTEAM_PRESETS.map((preset) =>
              actionButton(
                ui,
                `opencode-purge-redteam-preset-${preset.id}`,
                T(preset.labelKey),
                view.Handler(async () => actions.applyRedteamPreset(preset.id)),
                { disabled: settingsBusy },
              ),
            ),
          ],
        ),
      ]),
    ),
  )

  children.push(
    editorShell(ui, view, {
      key: "opencode-purge-redteam-skill-search",
      editor: search.editor,
      placeholder: T("purge.redteam.searchPlaceholder"),
      text: search.text,
      clearable: true,
      keys: ["Escape"],
      look,
    }),
  )

  const groupsMemoKey = JSON.stringify({
    look,
    busy: settingsBusy,
    query: search.text,
    expanded: redteamExpanded,
    roles: redteam.roles.map((r) => `${r.id}:${r.enabled ? 1 : 0}`),
    skills: redteam.skills.map((s) => `${s.id}:${s.enabled ? 1 : 0}`),
  })
  children.push(
    view.Memo("opencode-purge-redteam-config-groups", groupsMemoKey, () => {
      const groups = core.buildRedteamGroups(redteam, {
        query: search.text,
        expanded: redteamExpanded,
      })
      const visibleGroups = groups.filter((group) => group.visible)
      const listChildren = []
      if (visibleGroups.length === 0) {
        listChildren.push(
          ui.settingsList({ key: "opencode-purge-redteam-no-results" }, [
            ui.settingsRow(
              { id: "opencode-purge-redteam-no-results-row", title: T("purge.redteam.noResults") },
              ui.text("", SETTING_VALUE_STYLE),
            ),
          ]),
        )
      } else {
        for (const group of visibleGroups) {
          const description = !group.enabled
            ? T("purge.redteam.group.roleOff")
            : group.totalCount === 0
              ? T("purge.redteam.group.noSkills")
              : T("purge.redteam.group.count", { on: group.enabledCount, total: group.totalCount })

          const controls = []
          if (group.enabled && group.totalCount > 0) {
            if (!searching) {
              controls.push(
                actionButton(
                  ui,
                  `opencode-purge-redteam-group-${group.id}-toggle`,
                  T(group.expanded ? "purge.redteam.group.collapse" : "purge.redteam.group.expand"),
                  view.Handler(async () => actions.toggleRedteamGroupExpanded(group.id)),
                ),
              )
            }
            controls.push(
              actionButton(
                ui,
                `opencode-purge-redteam-group-${group.id}-bulk`,
                T(group.allSelected ? "purge.redteam.group.clear" : "purge.redteam.group.selectAll"),
                view.Handler(async () => actions.toggleRedteamGroupAll(group.id, !group.allSelected)),
                { disabled: settingsBusy },
              ),
            )
          }
          if (group.isRole) {
            controls.push(
              ui.switch({
                key: `opencode-purge-redteam-role-${group.id}-switch`,
                label: T(group.labelKey),
                checked: group.enabled === true,
                disabled: settingsBusy,
                onChange: view.Handler(async (event) => {
                  if (settingsBusy) return
                  await actions.setRedteamRole(group.id, event?.checked === true)
                }),
              }),
            )
          }

          const groupRows = [
            ui.settingsRow(
              {
                id: `opencode-purge-redteam-group-head-${group.id}`,
                title: T(group.labelKey),
                description,
              },
              ui.row({ key: `opencode-purge-redteam-group-${group.id}-controls`, gap: 6, align: "center" }, controls),
            ),
          ]

          if (group.expanded && group.enabled) {
            for (const skill of group.matchedSkills) {
              groupRows.push(
                ui.settingsRow(
                  {
                    id: `opencode-purge-redteam-skill-${skill.id}`,
                    title: `↳ ${skill.id}`,
                    description: `${skill.description}\n${T("purge.redteam.skillOnDemandTokens", { tokens: core.formatCount(skill.approxTokens) })}`,
                  },
                  ui.switch({
                    key: `opencode-purge-redteam-skill-${skill.id}-switch`,
                    label: skill.id,
                    checked: skill.enabled === true,
                    disabled: settingsBusy,
                    onChange: view.Handler(async (event) => {
                      if (settingsBusy) return
                      await actions.setRedteamSkill(skill.id, event?.checked === true)
                    }),
                  }),
                ),
              )
            }
          }

          listChildren.push(ui.settingsList({ key: `opencode-purge-redteam-group-${group.id}` }, groupRows))
        }
      }
      return ui.col({ key: "opencode-purge-redteam-config-groups-col", w: "full", gap: 12 }, listChildren)
    }),
  )

  return ui.col({ key: "opencode-purge-redteam-config-page", w: "full", gap: 12 }, children)
}

module.exports = {
  redteamSummaryText,
  renderRedteamCard,
  renderRedteamConfigPage,
}
