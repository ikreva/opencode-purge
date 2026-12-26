// OpenCode CLI/TUI view renderers (Main, Preview, Policy Editor, Red-team Config, Red-team Data).
// Pure presentation functions over SolidJS accessors and native OpenCode theme tokens.

import { Show } from "solid-js"
import { MAX_RULES_PER_SIDE, policyDraft, policyDraftValid } from "../../../core/policy-editor.js"
import {
  cardLine,
  clipParts,
  groupPolicyRuleRows,
  layoutForWidth,
  policyWindowFor,
  truncatePlain,
  visibleWidth,
} from "../../../core/tui-engine.js"
import {
  DEFAULT_ENGAGEMENT_NAME,
  alertKey,
  formatCount,
  formatEngagementName,
  formatMissingToolsReport,
  formatMissingToolsSummary,
  formatPlatformSummary,
  layerTitleKey,
  reasonKey,
  redteamItemDetailLines,
  redteamItemSubtitle,
  redteamItemTitle,
  scopeEnvCommands,
  scopeEnvSpecs,
} from "../../../core/viewmodel.js"

const PREVIEW_MAX_LINES = 240

export function createTuiViews(deps: any) {
  const {
    t,
    theme,
    currentWidth,
    currentDir,
    currentModel,
    currentRows,
    mainRows,
    previewRows,
    previewExpanded,
    redteamConfigRows,
    redteamRows,
    draft,
    catalog,
    ruleErrorKey,
    redteamConfig,
    redteamData,
    selected,
    clickRow,
  } = deps

  const {
    baseColor,
    mutedColor,
    dimColor,
    accentColor,
    borderColor,
    activeBorderColor,
    dividerColor,
    selectedBg,
    subtleSelectedBg,
    selectedFg,
    toneColor,
    dotTone,
  } = theme

  const currentLayout = () => layoutForWidth(currentWidth())
  const spacer = () => <box height={1} flexShrink={0} />
  const divider = () =>
    currentLayout().framed ? <box height={1} flexShrink={0} border={["bottom"]} borderColor={dividerColor()} /> : null
  const textLine = (content: string, tone = "text") => (
    <text fg={toneColor(tone)} wrapMode="none" truncate>
      {truncatePlain(`  ${content}`, currentLayout().contentWidth)}
    </text>
  )

  function CardBox(props: any) {
    return (
      <box
        id={props.id}
        width="100%"
        flexDirection="column"
        flexShrink={0}
        border={currentLayout().framed}
        borderStyle="rounded"
        borderColor={props.borderColor ?? borderColor()}
        paddingLeft={1}
        paddingRight={1}
      >
        {props.children}
      </box>
    )
  }

  function projectHeader() {
    const dir = currentDir()
    if (!dir) return ""
    try {
      const layout = currentLayout()
      const titleWidth = visibleWidth(` ${t("purge.app.label")}`) + 2
      const room = Math.max(1, layout.width - titleWidth)
      return `  ${truncatePlain(t("purge.host.project", { cwd: dir }), room)}`
    } catch {
      return ""
    }
  }

  function lastAttemptText() {
    const last = currentModel().card.preview.lastAttempt
    if (!last) return t("purge.card.preview.lastAttemptNone")
    return t("purge.card.preview.lastAttempt", {
      reason: t(reasonKey(last.reason)),
      model: last.model || "—",
      count: last.layers,
      chars: formatCount(last.chars),
    })
  }

  function renderHeading(title: string, tone = "text") {
    return (
      <box flexDirection="row" flexShrink={0} height={1} width="100%">
        <text fg={toneColor(tone)} wrapMode="none" truncate>
          <b>{truncatePlain(` ${title}`, Math.max(1, currentLayout().width))}</b>
        </text>
      </box>
    )
  }

  function renderSubpageTitle(title: string) {
    return (
      <text fg={accentColor()} wrapMode="none" truncate>
        <b>{truncatePlain(` ${t("purge.app.label")} · ${title}`, currentLayout().width)}</b>
      </text>
    )
  }

  function renderRow(row: any, opts: any = {}) {
    const isSelected = () => selected() === row.id
    const rowDisabled = () => opts.disabled === true || row.disabled === true
    const useParts = () => !isSelected() && !rowDisabled() && Array.isArray(row.parts) && row.parts.length > 0
    const clipped = () => clipParts([{ text: "  ", tone: "text" }, ...(row.parts ?? [])], currentLayout().contentWidth)
    const label = () => truncatePlain(`${isSelected() ? "› " : "  "}${row.label}`, currentLayout().contentWidth)
    const color = () => {
      if (rowDisabled()) return dimColor()
      if (isSelected()) return currentLayout().framed ? selectedFg() : accentColor()
      return toneColor(opts.tone ?? row.tone ?? "text")
    }
    return (
      <box
        flexDirection="row"
        width="100%"
        flexShrink={0}
        height={1}
        backgroundColor={isSelected() && currentLayout().framed ? (rowDisabled() ? subtleSelectedBg() : selectedBg()) : undefined}
        onMouseUp={() => clickRow(row)}
      >
        {useParts() ? (
          clipped().map((seg: any) => (
            <text fg={toneColor(seg.tone)} wrapMode="none">
              {seg.text}
            </text>
          ))
        ) : (
          <text fg={color()} wrapMode="none" truncate>
            {isSelected() && !rowDisabled() ? <b>{label()}</b> : label()}
          </text>
        )}
      </box>
    )
  }

  function renderInlineGroup(groupRows: any[]) {
    if (!Array.isArray(groupRows) || groupRows.length === 0) return null
    return (
      <box
        flexDirection="row"
        flexWrap="wrap"
        width="100%"
        flexShrink={0}
        paddingLeft={2}
        gap={1}
      >
        {groupRows.map((row: any) => {
          const isSelected = () => selected() === row.id
          const rowDisabled = () => row.disabled === true
          const bg = () =>
            isSelected() && currentLayout().framed ? (rowDisabled() ? subtleSelectedBg() : selectedBg()) : undefined
          const color = () => {
            if (rowDisabled()) return dimColor()
            if (isSelected()) return currentLayout().framed ? selectedFg() : accentColor()
            return toneColor(row.tone ?? "text")
          }
          const label = () => `${isSelected() && !rowDisabled() ? "› " : ""}${String(row.label ?? "")}`
          return (
            <box
              id={`row-${row.id}`}
              flexDirection="row"
              flexShrink={0}
              height={1}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={bg()}
              onMouseUp={() => {
                if (!rowDisabled()) clickRow(row)
              }}
            >
              <text fg={color()} wrapMode="none">
                {isSelected() && !rowDisabled() ? <b>{label()}</b> : label()}
              </text>
            </box>
          )
        })}
      </box>
    )
  }

  function renderMixedRows(list: any[]) {
    const out: any[] = []
    let i = 0
    while (i < list.length) {
      const row = list[i]
      const g = typeof row?.inlineGroup === "string" ? row.inlineGroup : ""
      if (g) {
        const batch = [row]
        while (i + 1 < list.length && list[i + 1]?.inlineGroup === g) {
          i += 1
          batch.push(list[i])
        }
        out.push(renderInlineGroup(batch))
      } else {
        out.push(renderRow(row))
      }
      i += 1
    }
    return out
  }

  function renderPreviewView() {
    const rows = () => previewRows()
    const preview = () => currentModel().card.preview
    const expandedLayer = () => {
      const id = previewExpanded()
      if (!id) return null
      return (preview().layers ?? []).find((layer: any) => layer.id === id && layer.text?.length > 0) ?? null
    }
    const expandedRawLines = () => {
      const layer = expandedLayer()
      if (!layer) return []
      return String(layer.text ?? "").split(/\r?\n/)
    }
    const expandedLines = () => expandedRawLines().slice(0, PREVIEW_MAX_LINES)
    return (
      <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
        {renderSubpageTitle(t("purge.card.preview.title"))}
        {spacer()}
        <CardBox id="opencode-purge-preview-page">
          {renderInlineGroup(rows().filter((row: any) => row.section === "nav"))}
          {divider()}
          <text fg={baseColor()} wrapMode="none" truncate>
            {cardLine(t(preview().conclusion.key, preview().conclusion.vars), currentLayout().contentWidth)}
          </text>
          <text fg={mutedColor()} wrapMode="none" truncate>
            {cardLine(lastAttemptText(), currentLayout().contentWidth)}
          </text>
          {divider()}
          {rows()
            .filter((row: any) => row.section === "layers")
            .map((row: any) => renderRow(row))}
        </CardBox>
        {expandedLayer()
          ? [
              spacer(),
              <CardBox id="opencode-purge-preview-body" borderColor={activeBorderColor()}>
                <text fg={accentColor()} wrapMode="none" truncate>
                  <b>{cardLine(t(layerTitleKey(expandedLayer().id)), currentLayout().contentWidth)}</b>
                </text>
                {divider()}
                {expandedLines().map((line: string) => (
                  <text fg={baseColor()} wrapMode="word">
                    {`  ${line}`}
                  </text>
                ))}
                {expandedRawLines().length > PREVIEW_MAX_LINES
                  ? textLine(
                      t("purge.card.preview.truncated", {
                        shown: PREVIEW_MAX_LINES,
                        total: expandedRawLines().length,
                      }),
                      "muted",
                    )
                  : null}
              </CardBox>,
            ]
          : null}
        {spacer()}
        <text fg={dimColor()} wrapMode="none" truncate>
          {truncatePlain(` ${t("purge.host.tui.backHint")}`, currentLayout().width)}
        </text>
      </box>
    )
  }

  function renderPolicyView() {
    const rows = () => currentRows()
    const current = () => draft() ?? policyDraft(currentModel().card.defaults.modelPolicy)
    const summary = () => currentModel().card.defaults.policySummary
    const win = () => policyWindowFor(rows(), selected())
    const visibleModels = () => {
      const ids = new Set(win().visibleIds)
      return rows().filter((row: any) => row.kind === "model" && ids.has(row.id))
    }
    const searchRow = () => rows().find((row: any) => row.kind === "pickSearch")
    const ruleGroups = () => groupPolicyRuleRows(rows())
    const draftValid = () => policyDraftValid(current())
    const unsavedReason = () =>
      current().mode === "pick" ? t("purge.policy.edit.pickEmpty") : t("purge.policy.edit.emptyInclude")
    return (
      <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
        {renderSubpageTitle(t("purge.policy.edit.title"))}
        {spacer()}
        <CardBox id="opencode-purge-policy">
          {textLine(
            draftValid()
              ? t("purge.policy.edit.currentSummary", { summary: t(summary().key, summary().vars) })
              : t("purge.policy.edit.unsavedDraft", {
                  reason: unsavedReason(),
                  summary: t(summary().key, summary().vars),
                }),
            draftValid() ? "muted" : "warning",
          )}
          {rows()
            .filter((row: any) => row.section === "nav")
            .map((row: any) => renderRow(row))}
          {divider()}
          {textLine(t("purge.policy.edit.modeLabel"), "muted")}
          {renderInlineGroup(rows().filter((row: any) => row.section === "modes"))}
          {current().mode === "pick"
            ? [
                divider(),
                searchRow() ? renderRow(searchRow()) : null,
                win().range ? textLine(win().range, "dim") : null,
                visibleModels().map((row: any) => renderRow(row)),
                catalog().state === "unavailable"
                  ? textLine(t("purge.policy.edit.modelsUnavailable"), "warning")
                  : null,
                String(current().query ?? "").trim() && win().modelCount === 0
                  ? textLine(t("purge.policy.edit.noResults"), "warning")
                  : null,
                (current().pick?.length ?? 0) === 0 ? textLine(t("purge.policy.edit.pickEmpty"), "warning") : null,
                (current().pick?.length ?? 0) >= MAX_RULES_PER_SIDE
                  ? textLine(t("purge.policy.edit.pickLimit", { max: MAX_RULES_PER_SIDE }), "warning")
                  : null,
                textLine(t("purge.host.tui.pickHint"), "muted"),
              ]
            : null}
          {current().mode === "rules"
            ? [
                divider(),
                textLine(t("purge.policy.edit.rulesSyntaxHint"), "muted"),
                ruleGroups().map((group: any) => [
                  textLine(group.section, "muted"),
                  group.rows.map((row: any) => renderRow(row)),
                ]),
                (current().rules?.include?.length ?? 0) === 0
                  ? textLine(t("purge.policy.edit.emptyInclude"), "warning")
                  : null,
                ruleErrorKey() ? textLine(t(ruleErrorKey()), "error") : null,
                textLine(t("purge.host.tui.rulesHint"), "muted"),
              ]
            : null}
        </CardBox>
        {spacer()}
        <text fg={dimColor()} wrapMode="none" truncate>
          {truncatePlain(` ${t("purge.host.tui.backHint")}`, currentLayout().width)}
        </text>
      </box>
    )
  }

  function renderRedteamConfigView() {
    const rows = () => redteamConfigRows()
    const cfg = () => redteamConfig()
    const totals = () =>
      currentModel().card.redteam?.totals ?? { rolesEnabled: 0, rolesTotal: 5, enabled: 0, skillsTotal: 0, approxTokens: 0 }
    return (
      <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
        {renderSubpageTitle(t("purge.redteam.configTitle"))}
        {spacer()}
        <CardBox id="opencode-purge-redteam-config">
          {textLine(
            t("purge.redteam.summary", {
              rolesOn: totals().rolesEnabled,
              rolesTotal: totals().rolesTotal,
              skillsOn: totals().enabled,
              skillsTotal: totals().skillsTotal,
              tokens: formatCount(totals().approxTokens),
            }),
            "muted",
          )}
          {rows()
            .filter((row: any) => row.section === "nav")
            .map((row: any) => renderRow(row))}
          {divider()}
          {textLine(t("purge.redteam.presets"), "muted")}
          {renderInlineGroup(rows().filter((row: any) => row.section === "presets"))}
          {divider()}
          {rows()
            .filter((row: any) => row.section === "search")
            .map((row: any) => renderRow(row))}
          {cfg().searchEditing ? textLine(t("purge.redteam.data.searchHint"), "muted") : null}
          {divider()}
          {renderMixedRows(rows().filter((row: any) => row.section === "groups"))}
        </CardBox>
        {spacer()}
        <text fg={dimColor()} wrapMode="none" truncate>
          {truncatePlain(
            ` ${t(cfg().searchEditing ? "purge.host.tui.redteamFilterHint" : "purge.host.tui.redteamConfigHint")}`,
            currentLayout().width,
          )}
        </text>
      </box>
    )
  }

  function renderRedteamView() {
    const data = () => redteamData()
    const rows = () => redteamRows()
    const overview = () => data().overview
    const isDefaultTarget = () =>
      String(overview()?.engagement ?? DEFAULT_ENGAGEMENT_NAME).toLowerCase() === DEFAULT_ENGAGEMENT_NAME
    const engagementSummary = () =>
      t("purge.redteam.data.engagementSummary", {
        targets: Math.max(1, (overview()?.engagements ?? []).length),
        assets: Number(overview()?.counts?.assets ?? 0),
        vulns: Number(overview()?.counts?.vulns ?? 0),
        creds: Number(overview()?.counts?.credentials ?? 0),
      })
    const list = () => data().list ?? { items: [], total: 0, limit: data().limit, offset: data().offset }
    const selectedItem = () => {
      const id = data().detailId
      if (id === undefined || id === null) return null
      return (list().items ?? []).find((item: any) => String(item.id) === String(id)) ?? null
    }
    const showEmptyGuide = () =>
      data().loaded &&
      !data().error &&
      (list().items ?? []).length === 0 &&
      String(data().query ?? "").trim().length === 0
    const renderDetail = () => {
      const item = selectedItem()
      if (!item) return null
      const kind = data().kind
      const lines = redteamItemDetailLines(kind, item, { maxLines: 16, maxChars: 120 })
      const detailRows = rows().filter((row: any) => row.section === "detail")
      return (
        <CardBox id="opencode-purge-redteam-detail" borderColor={activeBorderColor()}>
          <text fg={accentColor()} wrapMode="none" truncate>
            <b>{truncatePlain(`  ${redteamItemTitle(kind, item)}`, currentLayout().contentWidth)}</b>
          </text>
          {redteamItemSubtitle(kind, item) ? textLine(redteamItemSubtitle(kind, item), "muted") : null}
          {detailRows.map((row: any) => renderRow(row))}
          {lines.map((line: any) => textLine(`${line.key}: ${line.value}`))}
        </CardBox>
      )
    }
    const renderEnv = () => {
      const env = data().env
      const roleRows = rows().filter((row: any) => row.section === "envRoles")
      if (!env) {
        return [
          ...roleRows.map((row: any) => renderRow(row)),
          ...(roleRows.length > 0 ? [divider()] : []),
          textLine(t("purge.redteam.data.env.unavailable"), "warning"),
        ]
      }
      const toolScope = scopeEnvCommands(env, currentModel().card.redteam, { showAll: data().toolsShowAll === true })
      const missing = toolScope.missing
      const scopeTag = toolScope.scoped
        ? t("purge.redteam.data.env.toolsScopeSelected")
        : t("purge.redteam.data.env.toolsScopeAll")
      const missingSummary =
        toolScope.total === 0
          ? t("purge.redteam.data.env.missingNoneNeeded")
          : formatMissingToolsSummary(t, missing)
      const reportLines =
        data().toolsExpanded === true && missing.length > 0
          ? formatMissingToolsReport(t, toolScope.scopedEnv).split("\n").filter(Boolean)
          : []
      const envScope = scopeEnvSpecs(currentModel().card.redteam, { showAll: data().toolsShowAll === true })
      const visibleSpecs = envScope.specs
      const configuredCount = visibleSpecs.filter((spec: any) => env.env?.[spec.key]?.configured === true).length
      const envSummary =
        visibleSpecs.length === 0
          ? t("purge.redteam.data.env.keysStatusNoneNeeded")
          : configuredCount === visibleSpecs.length
            ? t("purge.redteam.data.env.keysStatusOk")
            : t("purge.redteam.data.env.keysStatusPartial", {
                configured: configuredCount,
                total: visibleSpecs.length,
              })
      const scopeRows = rows().filter((row: any) => row.section === "envScope")
      const envRows = rows().filter((row: any) => row.section === "env")
      return [
        ...roleRows.map((row: any) => renderRow(row)),
        ...(roleRows.length > 0 ? [divider()] : []),
        textLine(`${t("purge.redteam.data.env.platform")}: ${formatPlatformSummary(t, env.platform)}`),
        textLine(
          `${t("purge.redteam.data.env.missing")} (${scopeTag} · ${missing.length}/${toolScope.total}): ${missingSummary}`,
          missing.length > 0 ? "warning" : "success",
        ),
        ...(scopeRows.length > 0 ? [renderInlineGroup(scopeRows)] : []),
        ...reportLines.map((line: string) => textLine(line, line.startsWith("[") ? "accent" : "muted")),
        divider(),
        textLine(
          `${t("purge.redteam.data.env.keys")} · ${envSummary}`,
          visibleSpecs.length === 0 || configuredCount === visibleSpecs.length ? "success" : "muted",
        ),
        ...(envRows.length > 0
          ? envRows.map((row: any) => renderRow(row))
          : [textLine(t("purge.redteam.data.env.keysNoneNeeded"), "muted")]),
        textLine(t("purge.redteam.data.env.hint"), "muted"),
      ]
    }
    return (
      <Show
        when={currentModel().card.redteam?.enabled !== false}
        fallback={
          <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
            {renderSubpageTitle(t("purge.redteam.data.title"))}
            {spacer()}
            <CardBox id="opencode-purge-redteam-mode-off">
              <text fg={toneColor("warning")} wrapMode="none" truncate>
                <b>{truncatePlain(`  ${t("purge.redteam.data.modeOffTitle")}`, currentLayout().contentWidth)}</b>
              </text>
              {textLine(t("purge.redteam.data.modeOffDesc"), "muted")}
              {divider()}
              {renderInlineGroup(rows().filter((row: any) => row.section === "modeOff"))}
            </CardBox>
            {spacer()}
            <text fg={dimColor()} wrapMode="none" truncate>
              {truncatePlain(` ${t("purge.host.tui.backHint")}`, currentLayout().width)}
            </text>
          </box>
        }
      >
        <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
          {renderSubpageTitle(t("purge.redteam.data.title"))}
          {spacer()}
          <CardBox id="opencode-purge-redteam">
            <text fg={baseColor()} wrapMode="none" truncate>
              <b>
                {truncatePlain(
                  `  ${t("purge.redteam.data.engagementLine", {
                    name: formatEngagementName(t, overview()?.engagement ?? DEFAULT_ENGAGEMENT_NAME),
                  })}`,
                  currentLayout().contentWidth,
                )}
              </b>
            </text>
            {overview()?.scope ? textLine(t("purge.redteam.data.scopeLine", { scope: overview().scope }), "text") : null}
            {overview() ? textLine(engagementSummary(), "muted") : null}
            {overview() && isDefaultTarget() ? textLine(t("purge.redteam.data.engagementHelp"), "muted") : null}
            {renderInlineGroup(rows().filter((row: any) => row.section === "nav"))}
            {rows().some((row: any) => row.section === "quickPresets")
              ? [
                  divider(),
                  textLine(t("purge.redteam.quickPresetBanner"), "warning"),
                  renderInlineGroup(rows().filter((row: any) => row.section === "quickPresets")),
                ]
              : null}
            {divider()}
            {renderInlineGroup(rows().filter((row: any) => row.section === "tabs"))}
            {divider()}
            {rows()
              .filter((row: any) => row.kind === "redteamFilter")
              .map((row: any) => renderRow(row))}
            {data().filterEditing ? textLine(t("purge.redteam.data.filterHint"), "muted") : null}
            {data().error ? textLine(t("purge.redteam.data.loadError", { message: data().error }), "error") : null}
            {!data().loaded && data().loading && !data().error ? textLine(t("purge.redteam.data.loading"), "muted") : null}
            {rows()
              .filter((row: any) => row.section === "items")
              .map((row: any) => renderRow(row))}
            {showEmptyGuide() ? textLine(t("purge.redteam.data.emptyGuide"), "muted") : null}
            {rows()
              .filter((row: any) => row.section === "paging" && !row.inlineGroup)
              .map((row: any) => renderRow(row))}
            {renderInlineGroup(rows().filter((row: any) => row.section === "paging" && row.inlineGroup))}
          </CardBox>
          {selectedItem() ? [spacer(), renderDetail()] : null}
          {spacer()}
          {textLine(t("purge.redteam.data.env.title"), "muted")}
          <CardBox id="opencode-purge-redteam-env">{renderEnv()}</CardBox>
          {spacer()}
          <text fg={dimColor()} wrapMode="none" truncate>
            {truncatePlain(
              ` ${t(data().filterEditing ? "purge.host.tui.redteamFilterHint" : "purge.host.tui.redteamHint")}`,
              currentLayout().width,
            )}
          </text>
        </box>
      </Show>
    )
  }

  function renderMainView() {
    const rows = mainRows
    const model = currentModel
    const previewSummary = () => {
      const spec = model().card.status.previewSummary
      return t(spec.key, spec.vars)
    }
    return (
      <box flexDirection="column" width="100%" flexShrink={0} gap={0}>
        <box flexDirection="row" flexShrink={0} height={1} width="100%">
          <text fg={accentColor()} wrapMode="none">
            <b>{` ${t("purge.app.label")}`}</b>
          </text>
          <text fg={mutedColor()} wrapMode="none" truncate>
            {projectHeader()}
          </text>
        </box>

        {model().alerts.length > 0
          ? [
              renderHeading(t("purge.alert.title"), "warning"),
              <CardBox id="opencode-purge-alerts" borderColor={toneColor("warning")}>
                {model().alerts.map((alert: any) => [
                  textLine(t(alertKey(alert.code)), "warning"),
                  alert.path ? textLine(t("purge.alert.path", { path: alert.path }), "muted") : null,
                ])}
              </CardBox>,
              spacer(),
            ]
          : null}

        {renderHeading(t("purge.card.status.title"))}
        <CardBox id="opencode-purge-status-card">
          <text fg={toneColor(dotTone(model().card.status.dot))} wrapMode="none" truncate>
            <b>{cardLine(t(model().card.status.title.key, model().card.status.title.vars), currentLayout().contentWidth)}</b>
          </text>
          <text fg={mutedColor()} wrapMode="none" truncate>
            {cardLine(t(model().card.status.subtitle.key, model().card.status.subtitle.vars), currentLayout().contentWidth)}
          </text>
          {model().card.status.hasProjectOverride ? (
            <text fg={mutedColor()} wrapMode="none" truncate>
              {cardLine(t("purge.card.status.scopeProject"), currentLayout().contentWidth)}
            </text>
          ) : null}
          {divider()}
          <text fg={mutedColor()} wrapMode="none" truncate>
            {cardLine(previewSummary(), currentLayout().contentWidth)}
          </text>
          {rows()
            .filter((row: any) => row.section === "status")
            .map((row: any) => renderRow(row))}
        </CardBox>

        {spacer()}
        {renderHeading(t("purge.card.defaults.title"))}
        <CardBox id="opencode-purge-defaults-card">
          <text fg={mutedColor()} wrapMode="none" truncate>
            {cardLine(
              `${t(model().card.defaults.sourceKey)} · ${t("purge.card.defaults.subtitle")}`,
              currentLayout().contentWidth,
            )}
          </text>
          {model().card.defaults.shadowingConfig ? (
            <text fg={toneColor("warning")} wrapMode="none" truncate>
              {cardLine(t("purge.card.defaults.shadowingConfig"), currentLayout().contentWidth)}
            </text>
          ) : null}
          {rows()
            .filter((row: any) => row.id === "reset-defaults")
            .map((row: any) => renderRow(row))}
          {divider()}
          {rows()
            .filter((row: any) => row.section === "defaults" && row.id !== "reset-defaults")
            .map((row: any) => (
              <box flexDirection="column" flexShrink={0} width="100%">
                {renderRow(row)}
                {row.hint ? (
                  <text fg={dimColor()} wrapMode="none" truncate>
                    {truncatePlain(`    ${row.hint}`, currentLayout().contentWidth)}
                  </text>
                ) : null}
              </box>
            ))}
        </CardBox>

        {spacer()}
        {rows().some((row: any) => row.section === "redteam")
          ? [
              renderHeading(t("purge.redteam.title")),
              <CardBox id="opencode-purge-redteam-card">
                <text fg={mutedColor()} wrapMode="none" truncate>
                  {cardLine(
                    t(model().card.redteam?.enabled ? "purge.redteam.modeDescOn" : "purge.redteam.modeDescOff"),
                    currentLayout().contentWidth,
                  )}
                </text>
                {rows()
                  .filter((row: any) => row.section === "redteam")
                  .map((row: any) => renderRow(row))}
              </CardBox>,
              spacer(),
            ]
          : null}

        <text fg={dimColor()} wrapMode="none" truncate>
          {truncatePlain(
            ` ${t("purge.footer.version", {
              version: model().footer.version,
              upstream: model().footer.upstreamVersion,
            })}`,
            currentLayout().width,
          )}
        </text>
        {rows()
          .filter((row: any) => row.section === "footer")
          .map((row: any) => renderRow(row))}
        <text fg={dimColor()} wrapMode="none" truncate>
          {truncatePlain(` ${t("purge.host.tui.hint")}`, currentLayout().width)}
        </text>
      </box>
    )
  }

  return {
    renderHeading,
    renderRow,
    renderPreviewView,
    renderPolicyView,
    renderRedteamConfigView,
    renderRedteamView,
    renderMainView,
  }
}
