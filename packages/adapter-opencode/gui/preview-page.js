// Read-only prompt preview sub-page for OpenCode Desktop GUI.
// Entered from the Status card's "Preview" button so the main Settings page stays compact,
// and gives expanded prompt bodies a bounded scrollable viewport (h + scrollY) with a scrollbar.

"use strict"

const {
  PREVIEW_TEXT_STYLE,
  SETTING_VALUE_STYLE,
  actionButton,
  insetBox,
  subpageHeader,
} = require("./ui-helpers.js")

const PREVIEW_BOX_MIN_H = 120
const PREVIEW_BOX_MAX_H = 360

function formatLastAttempt(core, T, last) {
  if (!last) return T("purge.card.preview.lastAttemptNone")
  return T("purge.card.preview.lastAttempt", {
    reason: T(core.reasonKey(last.reason)),
    model: last.model || "—",
    count: last.layers,
    chars: core.formatCount(last.chars),
  })
}

function previewBoxHeight(text) {
  const raw = String(text ?? "")
  const lineCount = Math.max(raw.split("\n").length, Math.ceil(raw.length / 72))
  return Math.min(PREVIEW_BOX_MAX_H, Math.max(PREVIEW_BOX_MIN_H, lineCount * 18 + 28))
}

function renderPreviewPage({ ui, core, T, view, model, expanded, canCopyText, actions }) {
  const preview = model.card.preview
  const lastText = formatLastAttempt(core, T, preview.lastAttempt)

  const header = subpageHeader(ui, {
    key: "opencode-purge-preview-page-header",
    title: T("purge.card.preview.title"),
    actions: [
      actionButton(
        ui,
        "opencode-purge-preview-refresh",
        T("purge.card.preview.refresh"),
        view.Handler(async () => actions.refreshPreview()),
      ),
      actionButton(
        ui,
        "opencode-purge-preview-back",
        T("purge.redteam.back"),
        view.Handler(async () => actions.closePreviewPage()),
      ),
    ],
  })

  const summaryCard = ui.settingsList({ key: "opencode-purge-preview-summary" }, [
    ui.settingsRow(
      {
        id: "opencode-purge-preview-conclusion",
        title: T(preview.conclusion.key, preview.conclusion.vars),
        description: lastText,
      },
      ui.text("", SETTING_VALUE_STYLE),
    ),
  ])

  const layerRows = []
  for (const layer of preview.layers) {
    const isExpanded = expanded === layer.id && layer.text.length > 0
    const controls = [
      actionButton(
        ui,
        `opencode-purge-preview-layer-${layer.id}-toggle`,
        T(isExpanded ? "purge.card.preview.collapse" : "purge.card.preview.expand"),
        view.Handler(async () => actions.toggleLayerExpanded(layer.id)),
        { disabled: layer.text.length === 0 },
      ),
    ]
    if (canCopyText() && layer.text.length > 0) {
      controls.push(
        actionButton(
          ui,
          `opencode-purge-preview-layer-${layer.id}-copy`,
          T("purge.card.preview.copy"),
          view.Handler(async () => actions.copyLayerText(layer)),
        ),
      )
    }
    layerRows.push(
      ui.settingsRow(
        {
          id: `opencode-purge-preview-layer-${layer.id}`,
          title: T(core.layerTitleKey(layer.id)),
          description: T("purge.card.preview.layerLine", {
            state: T(
              layer.applied
                ? "purge.card.preview.applied"
                : layer.enabled
                  ? "purge.card.preview.enabledIdle"
                  : "purge.card.preview.disabledLayer",
            ),
            chars: core.formatCount(layer.chars),
            tokens: core.formatCount(layer.approxTokens),
          }),
        },
        ui.row({ key: `opencode-purge-preview-layer-${layer.id}-actions`, gap: 6, align: "center" }, controls),
      ),
    )
    if (isExpanded) {
      layerRows.push(
        insetBox(
          ui,
          {
            key: `opencode-purge-preview-layer-${layer.id}-text`,
            h: previewBoxHeight(layer.text),
            label: T(core.layerTitleKey(layer.id)),
            scrollY: true,
            focusable: true,
          },
          [ui.text(layer.text, PREVIEW_TEXT_STYLE)],
        ),
      )
    }
  }

  return ui.col({ key: "opencode-purge-preview-page", w: "full", gap: 12 }, [
    header,
    summaryCard,
    ui.settingsList({ key: "opencode-purge-card-preview" }, layerRows),
  ])
}

module.exports = {
  formatLastAttempt,
  previewBoxHeight,
  renderPreviewPage,
}
