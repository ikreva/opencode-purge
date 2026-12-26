// Model policy sub-page renderer for OpenCode Desktop GUI.
// Uses fine-grained view.Memo slots so ui.field inputs stay responsive on every
// focus/caret/IME change (editor.Version()) without rebuilding model/rule lists.

"use strict"

const {
  SETTING_VALUE_STYLE,
  actionButton,
  editorShell,
  mutedNote,
  rowSlug,
  segmentedOption,
  subpageHeader,
  themeLook,
} = require("./ui-helpers.js")

function renderPolicyEditorPage({
  ui,
  core,
  T,
  view,
  localeVersion,
  model,
  draft,
  settingsBusy,
  modelCatalog,
  ensureEditors,
  actions,
}) {
  const look = themeLook(view, localeVersion)
  const editor = core.policyEditorView(model.card.defaults.modelPolicy)
  const summary = model.card.defaults.policySummary
  const children = []

  const draftValid = core.policyDraftValid(draft)
  const unsavedReason = !draftValid
    ? draft.mode === "pick"
      ? T("purge.policy.edit.pickEmpty")
      : T("purge.policy.edit.emptyInclude")
    : ""
  const headMemoKey = JSON.stringify({
    look,
    busy: settingsBusy,
    mode: draft.mode,
    draftValid,
    summary,
  })
  children.push(
    view.Memo("opencode-purge-policy-head", headMemoKey, () =>
      ui.col({ key: "opencode-purge-policy-head-col", w: "full", gap: 12 }, [
        subpageHeader(ui, {
          key: "opencode-purge-policy-header",
          title: T(editor.title.key),
          actions: [
            actionButton(
              ui,
              "opencode-purge-policy-back",
              T("purge.redteam.back"),
              view.Handler(async () => actions.closePolicyEditor()),
            ),
          ],
        }),
        mutedNote(
          ui,
          "opencode-purge-policy-summary",
          draftValid
            ? T("purge.policy.edit.currentSummary", { summary: T(summary.key, summary.vars) })
            : T("purge.policy.edit.unsavedDraft", {
                reason: unsavedReason,
                summary: T(summary.key, summary.vars),
              }),
        ),
        ui.row(
          { key: "opencode-purge-policy-tabs", role: "tablist", w: "full", gap: 6, align: "center" },
          [
            ui.text(T("purge.policy.edit.modeLabel"), {
              size: 12,
              weight: "medium",
              lineHeight: 18,
              color: "text-muted",
              noWrap: true,
            }),
            ...editor.options.map((option) =>
              segmentedOption(ui, view, {
                id: `opencode-purge-policy-option-${option.id}`,
                key: `opencode-purge-policy-tab-${option.id}`,
                label: T(option.labelKey),
                active: option.id === draft.mode,
                disabled: settingsBusy,
                bordered: true,
                onPress: async () => actions.setDraftMode(option.id),
              }),
            ),
          ],
        ),
      ]),
    ),
  )

  if (draft.mode === "pick") {
    const entries = modelCatalog(model.card.status.model)
    if (entries.length === 0) {
      children.push(
        view.Memo("opencode-purge-policy-pick-empty-slot", look, () =>
          ui.settingsList({ key: "opencode-purge-policy-pick-empty" }, [
            ui.settingsRow(
              { id: "opencode-purge-policy-pick-empty", title: T("purge.policy.edit.modelsUnavailable") },
              ui.text("", SETTING_VALUE_STYLE),
            ),
          ]),
        ),
      )
    } else {
      const search = ensureEditors().search
      children.push(
        editorShell(ui, view, {
          key: "opencode-purge-policy-search",
          editor: search.editor,
          placeholder: T("purge.policy.edit.searchPlaceholder"),
          text: search.text,
          clearable: true,
          keys: ["Escape"],
          look,
        }),
      )
      const pickListMemoKey = JSON.stringify({
        look,
        busy: settingsBusy,
        query: search.text,
        pick: draft.pick,
        count: entries.length,
        keys: entries.map((e) => e.key),
      })
      children.push(
        view.Memo("opencode-purge-policy-pick-list", pickListMemoKey, () => {
          const listChildren = []
          const visible = core.filterPickModels(entries, search.text)
          if (visible.length === 0) {
            listChildren.push(
              ui.settingsList({ key: "opencode-purge-policy-no-results" }, [
                ui.settingsRow(
                  { id: "opencode-purge-policy-no-results", title: T("purge.policy.edit.noResults") },
                  ui.text("", SETTING_VALUE_STYLE),
                ),
              ]),
            )
          } else {
            const groups = new Map()
            for (const entry of visible) {
              const id = entry.providerId || "__other__"
              if (!groups.has(id))
                groups.set(id, { id, title: entry.providerName || entry.providerId || "", entries: [] })
              groups.get(id).entries.push(entry)
            }
            for (const group of groups.values()) {
              listChildren.push(
                ui.settingsList(
                  {
                    key: `opencode-purge-policy-group-${rowSlug(group.id)}`,
                    title: group.title || T("purge.policy.edit.otherProvider"),
                  },
                  group.entries.map((entry) => {
                    const picked = core.isModelPicked(draft.pick, entry.key)
                    return ui.settingsRow(
                      { id: `opencode-purge-policy-model-${rowSlug(entry.key)}`, title: entry.label },
                      ui.switch({
                        key: `opencode-purge-policy-model-switch-${entry.key}`,
                        label: entry.key,
                        checked: picked,
                        disabled:
                          settingsBusy || (!picked && draft.pick.length >= core.MAX_RULES_PER_SIDE),
                        onChange: view.Handler(async (event) => {
                          if (settingsBusy) return
                          await actions.togglePick(entry.key, event?.checked === true)
                        }),
                      }),
                    )
                  }),
                ),
              )
            }
          }
          if (draft.pick.length === 0) {
            listChildren.push(
              ui.settingsList({ key: "opencode-purge-policy-pick-hint" }, [
                ui.settingsRow(
                  { id: "opencode-purge-policy-pick-hint", title: T("purge.policy.edit.pickEmpty") },
                  ui.text("", SETTING_VALUE_STYLE),
                ),
              ]),
            )
          }
          return ui.col({ key: "opencode-purge-policy-pick-body", w: "full", gap: 12 }, listChildren)
        }),
      )
    }
  }

  if (draft.mode === "rules") {
    children.push(
      view.Memo("opencode-purge-policy-rules-hint-slot", look, () =>
        mutedNote(ui, "opencode-purge-policy-rules-hint", T("purge.policy.edit.rulesSyntaxHint")),
      ),
    )
    for (const kind of ["include", "exclude"]) {
      const patterns = Array.isArray(draft.rules[kind]) ? draft.rules[kind] : []
      const titleKey = kind === "include" ? "purge.policy.edit.includeTitle" : "purge.policy.edit.excludeTitle"
      const placeholderKey =
        kind === "include" ? "purge.policy.edit.includePlaceholder" : "purge.policy.edit.excludePlaceholder"
      const addKey = kind === "include" ? "purge.policy.edit.addInclude" : "purge.policy.edit.addExclude"
      const rulesMemoKey = JSON.stringify({ look, busy: settingsBusy, patterns })
      children.push(
        view.Memo(`opencode-purge-policy-rules-${kind}-list`, rulesMemoKey, () => {
          const rows = patterns.map((pattern) =>
            ui.settingsRow(
              { id: `opencode-purge-policy-rule-${kind}-${rowSlug(pattern)}`, title: pattern },
              actionButton(
                ui,
                `opencode-purge-policy-rule-${kind}-${rowSlug(pattern)}-remove`,
                T("purge.policy.edit.remove"),
                view.Handler(async () => {
                  if (settingsBusy) return
                  await actions.removePolicyRule(kind, pattern)
                }),
                { disabled: settingsBusy },
              ),
            ),
          )
          if (patterns.length === 0 && kind === "include") {
            rows.push(
              ui.settingsRow(
                {
                  id: `opencode-purge-policy-rule-${kind}-empty`,
                  title: T("purge.policy.edit.emptyInclude"),
                },
                ui.text("", SETTING_VALUE_STYLE),
              ),
            )
          }
          return ui.settingsList({ key: `opencode-purge-policy-rules-${kind}`, title: T(titleKey) }, rows)
        }),
      )
      const input = ensureEditors()[kind]
      children.push(
        editorShell(ui, view, {
          key: `opencode-purge-policy-rule-${kind}-input`,
          editor: input.editor,
          placeholder: T(placeholderKey),
          text: input.text,
          clearable: true,
          disabled: settingsBusy,
          keys: ["Escape"],
          onSubmit: async () => {
            if (settingsBusy) return
            await actions.addPolicyRule(kind)
          },
          look,
        }),
      )
      const canAdd = !settingsBusy && input.text.trim().length > 0
      children.push(
        view.Memo(`opencode-purge-policy-rule-${kind}-add-slot`, `${look}:${canAdd ? 1 : 0}`, () =>
          actionButton(
            ui,
            `opencode-purge-policy-rule-${kind}-add`,
            T(addKey),
            view.Handler(async () => {
              if (settingsBusy) return
              await actions.addPolicyRule(kind)
            }),
            { disabled: !canAdd },
          ),
        ),
      )
    }
  }

  return ui.col({ key: "opencode-purge-policy-page", w: "full", gap: 12 }, children)
}

module.exports = { renderPolicyEditorPage }
