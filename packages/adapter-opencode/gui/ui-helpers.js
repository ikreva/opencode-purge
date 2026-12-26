// Shared UI primitives, styles, Memo/Editor helpers and RPC helpers for OpenCode Desktop GUI.

"use strict"

const RPC_TIMEOUT_MS = 5000

const DOT_FILL = Object.freeze({
  green: "status-success",
  amber: "status-warning",
  red: "status-danger",
  gray: "border-strong",
})

const SETTING_VALUE_STYLE = Object.freeze({
  size: 13,
  weight: "regular",
  lineHeight: 18,
  color: "text-muted",
  wrap: true,
})

const PREVIEW_TEXT_STYLE = Object.freeze({
  size: 12,
  weight: "regular",
  lineHeight: 18,
  mono: true,
  color: "text-chrome",
  wrap: true,
  selectable: true,
  w: "full",
})

function withTimeout(promise) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("RPC timeout")), RPC_TIMEOUT_MS)
    if (typeof timer?.unref === "function") timer.unref()
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

function rpcPayload(res) {
  if (!res || res.ok !== true) return null
  let data = res.json ?? res.output ?? res.data ?? res.body
  if (typeof data === "string") {
    try {
      data = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!data || typeof data !== "object") return null
  if (data.output && typeof data.output === "object") data = data.output
  return data
}

// Lightweight status digest for view.Memo excluding the static 23-skill
// catalog (`redteamSkills`) so main settings renders stay O(1).
function statusMemoSignature(status) {
  if (!status || typeof status !== "object") return null
  return {
    version: status.version,
    upstreamVersion: status.upstreamVersion,
    enabled: status.enabled,
    source: status.source,
    defaultEnabled: status.defaultEnabled,
    defaultsSource: status.defaultsSource,
    configPresent: status.configPresent === true,
    layers: status.layers,
    modelPolicy: status.modelPolicy,
    redteam: status.redteam,
    skillCount: Array.isArray(status.redteamSkills) ? status.redteamSkills.length : 0,
    prompt: status.prompt,
    lastAttempt: status.lastAttempt ?? null,
    alerts: status.alerts,
  }
}

// Lightweight probe digest for view.Memo so 40 KB prompt bodies are never
// JSON.stringified on every keystroke or focus change.
function probeMemoSignature(probe) {
  if (!probe || typeof probe !== "object") return null
  return {
    reason: probe.reason,
    injected: probe.injected,
    model: probe.model,
    modelKnown: probe.modelKnown,
    totals: probe.totals,
    lastAttempt: probe.lastAttempt ?? null,
    layers: Array.isArray(probe.layers)
      ? probe.layers.map((l) => `${l.id}:${l.enabled ? 1 : 0}:${l.applied ? 1 : 0}:${l.chars}`)
      : [],
  }
}

function rowSlug(value) {
  return String(value ?? "").replace(/[^A-Za-z0-9_-]+/g, "-")
}

// Tracks locale + dark/light theme in every view.Memo key (matches OpenCode's builtin plugins).
function themeLook(view, localeVersion = 0) {
  return `${localeVersion}:${Boolean(view?.dark)}`
}

// Reads the host Editor's monotonic version (changes on focus, caret, selection, IME, and text).
function editorVersion(editor) {
  if (!editor || typeof editor !== "object") return "none"
  try {
    if (typeof editor.Version === "function") return String(editor.Version())
  } catch {}
  try {
    const text = typeof editor.Text === "function" ? String(editor.Text() ?? "") : ""
    const focused = typeof editor.Focused === "function" && editor.Focused() === true ? "1" : "0"
    return `${focused}:${text}`
  } catch {
    return "fallback"
  }
}

// Releases a contribution handle returned by ctx.Add* (`Withdraw()` in OpenCode Rune; `dispose()` in mocks).
function withdrawHandle(handle) {
  if (!handle) return
  try {
    if (typeof handle.Withdraw === "function") {
      handle.Withdraw()
      return
    }
    if (typeof handle.dispose === "function") handle.dispose()
  } catch {}
}

function actionButton(ui, key, text, onPress, { disabled = false, variant = "neutral" } = {}) {
  return ui.button({
    key,
    text,
    size: "small",
    variant,
    disabled,
    onPress,
  })
}

function subpageHeader(ui, { key, title, actions = [] }) {
  const right =
    actions.length <= 1
      ? actions
      : [ui.row({ key: `${key}-actions`, gap: 6, align: "center" }, actions)]
  return ui.row({ key, w: "full", gap: 8, align: "center" }, [
    ui.text(title, {
      size: 14,
      weight: "medium",
      lineHeight: 20,
      color: "text-chrome",
      truncate: true,
      shrink: true,
      minW: 0,
      w: "full",
    }),
    ...right,
  ])
}

function mutedNote(ui, key, text, { size = 12, lineHeight = 18 } = {}) {
  return ui.text(text, {
    key,
    size,
    weight: "regular",
    lineHeight,
    color: "text-muted",
    wrap: true,
  })
}

function segmentedOption(ui, view, { id, key, label, active, disabled = false, bordered = false, onPress }) {
  return ui.row(
    {
      ...(id ? { id } : {}),
      key,
      role: "tab",
      label,
      selected: active === true,
      h: 28,
      px: 10,
      radius: 6,
      align: "center",
      justify: "center",
      fill: active ? "surface-active" : bordered ? "bg-base" : undefined,
      ...(bordered ? { shadow: "raised" } : {}),
      hover: "surface-hover",
      hoverTransition: "instant",
      disabled,
      onPress: view.Handler(onPress),
    },
    [
      ui.text(label, {
        size: 12.5,
        weight: active ? "medium" : "regular",
        lineHeight: 18,
        color: active ? "text-chrome" : "text-muted",
        noWrap: true,
      }),
    ],
  )
}

function insetBox(ui, { key, label, h, gap = 0, scrollY = false, focusable = false }, children) {
  return ui.col(
    {
      key,
      w: "full",
      ...(typeof h === "number" ? { h } : {}),
      ...(label ? { label } : {}),
      px: 12,
      py: 10,
      ...(gap ? { gap } : {}),
      radius: 8,
      fill: "bg-base",
      shadow: "raised",
      ...(scrollY ? { scrollY: true } : {}),
      role: "region",
      ...(focusable ? { focusable: true } : {}),
    },
    children,
  )
}

// Fine-grained Memo slot for a native `ui.field` (OpenCode Rune pattern: `plugins/file/panel.js`).
// Keying this tiny slot on `editor.Version()` guarantees focus, caret, selection, IME preedit,
// and text updates repaint immediately without rebuilding surrounding lists or cards.
function editorShell(
  ui,
  view,
  {
    key,
    editor,
    placeholder,
    text,
    clearable,
    disabled = false,
    secure = false,
    keys = null,
    onSubmit = null,
    onFallbackPress = null,
    look = "",
  },
) {
  const build = () => {
    if (editor && typeof ui.field === "function") {
      return ui.field({
        key: `${key}-control`,
        editor,
        placeholder,
        dir: secure === true ? "ltr" : "auto",
        clearable: clearable === true,
        disabled: disabled === true,
        ...(secure === true ? { secure: true } : {}),
        w: "full",
        ...(Array.isArray(keys) && keys.length > 0 ? { keys } : {}),
        ...(typeof onSubmit === "function" ? { onSubmit: view.Handler(onSubmit) } : {}),
      })
    }
    const interactive = typeof onFallbackPress === "function"
    return ui.row(
      {
        key,
        ...(interactive
          ? {
              role: "button",
              label: placeholder,
              hover: "surface-hover",
              hoverTransition: "instant",
              onPress: view.Handler(onFallbackPress),
            }
          : {}),
        w: "full",
        h: 28,
        pl: 8,
        pr: 8,
        gap: 6,
        radius: 8,
        align: "center",
        fill: "bg-base",
        shadow: "raised",
      },
      [
        ui.text(text || placeholder, {
          size: 13,
          weight: "regular",
          lineHeight: 20,
          color: text ? "text-chrome" : "text-muted",
          noWrap: true,
          truncate: true,
          shrink: true,
          minW: 0,
        }),
      ],
    )
  }
  if (typeof view?.Memo === "function") {
    const memoKey = `${editorVersion(editor)}:${look}:${placeholder ?? ""}:${clearable === true ? 1 : 0}:${disabled === true ? 1 : 0}:${secure === true ? 1 : 0}:${editor ? "" : String(text ?? "")}`
    return view.Memo(`${key}-slot`, memoKey, build)
  }
  return build()
}

module.exports = {
  RPC_TIMEOUT_MS,
  DOT_FILL,
  SETTING_VALUE_STYLE,
  PREVIEW_TEXT_STYLE,
  withTimeout,
  rpcPayload,
  statusMemoSignature,
  probeMemoSignature,
  rowSlug,
  themeLook,
  editorVersion,
  withdrawHandle,
  actionButton,
  subpageHeader,
  mutedNote,
  segmentedOption,
  insetBox,
  editorShell,
}
