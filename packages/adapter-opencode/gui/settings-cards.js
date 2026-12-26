// Main settings page cards (Alerts, Status, Defaults, Red Team summary, Footer)
// for OpenCode Desktop GUI.

"use strict"

const { SETTING_VALUE_STYLE, actionButton } = require("./ui-helpers.js")
const { renderRedteamCard } = require("./redteam-views.js")

function renderAlerts({ ui, core, T, model }) {
  if (model.alerts.length === 0) return []
  const rows = model.alerts.map((alert) =>
    ui.settingsRow(
      {
        id: `opencode-purge-alert-${alert.code}`,
        title: T(core.alertKey(alert.code)) || alert.message,
        ...(alert.path ? { description: T("purge.alert.path", { path: alert.path }) } : {}),
      },
      ui.text("", SETTING_VALUE_STYLE),
    ),
  )
  return [ui.settingsList({ key: "opencode-purge-alerts", title: T("purge.alert.title") }, rows)]
}

function renderStatusCard({ ui, T, view, model, directory, settingsBusy, refresh, runRpc, openPreviewPage }) {
  const status = model.card.status
  const stateVariant =
    status.state === "on"
      ? "success"
      : status.state === "error"
        ? "danger"
        : status.state === "off" || status.state === "unmatched" || status.state === "standby"
          ? "neutral"
          : "warning"
  const dirText = typeof directory === "string" ? directory.trim() : ""
  const description = [
    T(status.subtitle.key, status.subtitle.vars),
    status.hasProjectOverride ? T("purge.card.status.scopeProject") : "",
    dirText ? T("purge.host.project", { cwd: dirText }) : "",
  ]
    .filter(Boolean)
    .join("\n")
  const previewSummary = T(status.previewSummary.key, status.previewSummary.vars)
  const controls = []
  if (status.hasProjectOverride && typeof runRpc === "function") {
    controls.push(
      actionButton(
        ui,
        "opencode-purge-project-reset",
        T("purge.card.status.resetProject"),
        view.Handler(async () => {
          if (settingsBusy) return
          await runRpc("resetProjectEnabled", {}, "purge.toast.reset", "success")
        }),
        { disabled: settingsBusy === true },
      ),
    )
  }
  if (status.state === "error" && typeof refresh === "function") {
    controls.push(
      actionButton(
        ui,
        "opencode-purge-status-retry",
        T("purge.card.status.retry"),
        view.Handler(async () => refresh()),
        { disabled: settingsBusy === true },
      ),
    )
  }
  controls.push(
    ui.badge({
      key: "opencode-purge-status-state",
      text: T(`purge.state.${status.state}`),
      variant: stateVariant,
    }),
  )
  return ui.settingsList(
    { key: "opencode-purge-card-status", title: T("purge.card.status.title") },
    [
      ui.settingsRow(
        {
          id: "opencode-purge-status-main",
          title: T(status.title.key, status.title.vars),
          description,
        },
        ui.row({ key: "opencode-purge-status-controls", gap: 8, align: "center" }, controls),
      ),
      ui.settingsRow(
        {
          id: "opencode-purge-status-preview",
          title: T("purge.card.status.previewRow"),
          description: previewSummary,
        },
        actionButton(
          ui,
          "opencode-purge-status-preview-open",
          T("purge.card.status.previewBtn"),
          view.Handler(async () => openPreviewPage()),
        ),
      ),
    ],
  )
}

function renderDefaultsCard({ ui, core, T, view, model, settingsBusy, runRpc, openPolicyEditor }) {
  const defaults = model.card.defaults
  const rows = []
  const headerControls = []
  if (defaults.canReset) {
    headerControls.push(
      actionButton(
        ui,
        "opencode-purge-defaults-reset",
        T("purge.card.defaults.reset"),
        view.Handler(async () => {
          const wasRedteamOn = model.card.redteam?.enabled === true
          await runRpc(
            "resetSettings",
            {},
            wasRedteamOn ? "purge.toast.redteamDisabled" : "purge.toast.saved",
            wasRedteamOn ? "info" : "success",
          )
        }),
        { disabled: settingsBusy },
      ),
    )
  }
  const headerDesc = defaults.shadowingConfig
    ? `${T("purge.card.defaults.subtitle")}\n${T("purge.card.defaults.shadowingConfig")}`
    : T("purge.card.defaults.subtitle")
  rows.push(
    ui.settingsRow(
      {
        id: "opencode-purge-defaults-header",
        title: T(defaults.sourceKey),
        description: headerDesc,
      },
      ui.col({ key: "opencode-purge-defaults-header-controls", gap: 4, align: "end" }, headerControls),
    ),
  )
  rows.push(
    ui.settingsRow(
      { id: "opencode-purge-defaults-enabled", title: T("purge.card.defaults.enabled") },
      ui.switch({
        key: "opencode-purge-defaults-enabled-switch",
        label: T("purge.card.defaults.enabled"),
        checked: defaults.enabled === true,
        disabled: settingsBusy,
        onChange: view.Handler(async (event) => {
          if (settingsBusy) return
          await runRpc("setSettings", { defaultEnabled: event?.checked === true }, "purge.toast.saved", "success")
        }),
      }),
    ),
  )
  for (const id of core.LAYER_IDS) {
    const isLast = defaults.resettableLayer === id && defaults.layers[id] === true
    rows.push(
      ui.settingsRow(
        {
          id: `opencode-purge-defaults-layer-${id}`,
          title: T(core.layerTitleKey(id)),
          description: isLast ? T("purge.card.defaults.lastLayerHint") : T(core.layerDescKey(id)),
        },
        ui.switch({
          key: `opencode-purge-defaults-layer-${id}-switch`,
          label: T(core.layerTitleKey(id)),
          checked: defaults.layers[id] === true,
          disabled: settingsBusy || isLast,
          onChange: view.Handler(async (event) => {
            if (settingsBusy || isLast) return
            await runRpc("setSettings", { layers: { [id]: event?.checked === true } }, "purge.toast.saved", "success")
          }),
        }),
      ),
    )
  }
  rows.push(
    ui.settingsRow(
      {
        id: "opencode-purge-defaults-policy",
        title: T("purge.card.defaults.policy"),
        description: T(defaults.policySummary.key, defaults.policySummary.vars),
      },
      actionButton(
        ui,
        "opencode-purge-defaults-policy-edit",
        T("purge.card.defaults.policyEdit"),
        view.Handler(async () => openPolicyEditor()),
        { disabled: settingsBusy },
      ),
    ),
  )
  return ui.settingsList({ key: "opencode-purge-card-defaults", title: T("purge.card.defaults.title") }, rows)
}

function renderFooter({ ui, T, model }) {
  return ui.col({ key: "opencode-purge-footer", gap: 2 }, [
    ui.text(T("purge.footer.version", { version: model.footer.version, upstream: model.footer.upstreamVersion }), {
      size: 11,
      weight: "regular",
      lineHeight: 16,
      color: "text-muted",
    }),
  ])
}

function renderMainSettingsPage({
  ui,
  core,
  T,
  view,
  model,
  directory,
  settingsBusy,
  refresh,
  runRpc,
  openPreviewPage,
  openPolicyEditor,
  redteamActions,
}) {
  const redteamCard = renderRedteamCard({ ui, core, T, view, model, settingsBusy, actions: redteamActions })
  return ui.col({ key: "opencode-purge-settings-page", w: "full", gap: 16 }, [
    ui.text(T("purge.host.panelDesc"), {
      key: "opencode-purge-panel-desc",
      size: 12.5,
      weight: "regular",
      lineHeight: 18,
      color: "text-muted",
    }),
    ...renderAlerts({ ui, core, T, model }),
    renderStatusCard({ ui, T, view, model, directory, settingsBusy, refresh, runRpc, openPreviewPage }),
    renderDefaultsCard({ ui, core, T, view, model, settingsBusy, runRpc, openPolicyEditor }),
    ...(redteamCard ? [redteamCard] : []),
    renderFooter({ ui, T, model }),
  ])
}

module.exports = {
  renderAlerts,
  renderStatusCard,
  renderDefaultsCard,
  renderFooter,
  renderMainSettingsPage,
}
