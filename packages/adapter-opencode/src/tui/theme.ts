// OpenCode CLI/TUI theme helper.
// Prefers native OpenCode context.theme tokens (supports nested semantic tokens,
// flat OpenCode TUI theme tokens, OpenTUI RGBA objects, and CSS hex/rgb strings)
// and enforces readable foreground/background contrast on selected rows.

import { tuiFallbackPalette } from "../../../core/tui-engine.js"

const DOT_TOKEN_PATHS: Record<string, string[][]> = {
  green: [["text", "feedback", "success", "base"], ["success"]],
  amber: [["text", "feedback", "warning", "base"], ["warning"]],
  red: [["text", "feedback", "error", "base"], ["error"]],
  gray: [["text", "muted"], ["textMuted"]],
}

export function createTuiTheme(context: any) {
  function isColorValue(value: unknown) {
    if (typeof value === "string") return value.trim().length > 0
    if (value && typeof value === "object") {
      const v = value as any
      return (
        (typeof v.r === "number" && typeof v.g === "number" && typeof v.b === "number") ||
        typeof v.toInts === "function"
      )
    }
    return false
  }

  function token(pathKeys: string[]) {
    try {
      let node: any = context?.theme
      for (const key of pathKeys) {
        if (node === null || node === undefined || typeof node !== "object") return undefined
        node = node[key]
      }
      return isColorValue(node) ? node : undefined
    } catch {
      return undefined
    }
  }

  function firstToken(paths: string[][]) {
    for (const pathKeys of paths) {
      const value = token(pathKeys)
      if (value !== undefined) return value
    }
    return undefined
  }

  function channelLinear(c: number) {
    const s = Math.max(0, Math.min(1, c))
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }

  function colorLuminance(value: unknown) {
    if (value && typeof value === "object") {
      const v = value as any
      if (typeof v.toInts === "function") {
        try {
          const [r, g, b] = v.toInts()
          return 0.2126 * channelLinear(r / 255) + 0.7152 * channelLinear(g / 255) + 0.0722 * channelLinear(b / 255)
        } catch {}
      }
      if (typeof v.r === "number" && typeof v.g === "number" && typeof v.b === "number") {
        const scale = v.r <= 1 && v.g <= 1 && v.b <= 1 ? 1 : 1 / 255
        return (
          0.2126 * channelLinear(v.r * scale) +
          0.7152 * channelLinear(v.g * scale) +
          0.0722 * channelLinear(v.b * scale)
        )
      }
      return null
    }
    if (typeof value !== "string") return null
    const text = value.trim()
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
    if (hex) {
      let raw = hex[1]
      if (raw.length === 3) raw = raw.split("").map((c) => c + c).join("")
      const r = parseInt(raw.slice(0, 2), 16) / 255
      const g = parseInt(raw.slice(2, 4), 16) / 255
      const b = parseInt(raw.slice(4, 6), 16) / 255
      return 0.2126 * channelLinear(r) + 0.7152 * channelLinear(g) + 0.0722 * channelLinear(b)
    }
    const rgb = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/i.exec(text)
    if (rgb) {
      return (
        0.2126 * channelLinear(Number(rgb[1]) / 255) +
        0.7152 * channelLinear(Number(rgb[2]) / 255) +
        0.0722 * channelLinear(Number(rgb[3]) / 255)
      )
    }
    return null
  }

  function contrastRatio(a: unknown, b: unknown) {
    const la = colorLuminance(a)
    const lb = colorLuminance(b)
    if (la === null || lb === null) return null
    const lighter = Math.max(la, lb)
    const darker = Math.min(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
  }

  function themeIsLight() {
    try {
      const raw = context?.themeMode
      const mode = typeof raw === "function" ? raw() : raw
      const str = typeof mode === "string" ? mode : typeof mode?.mode === "string" ? mode.mode : ""
      if (/light/i.test(str)) return true
      if (/dark/i.test(str)) return false
    } catch {}
    try {
      const appearance = context?.theme?.appearance
      const value = typeof appearance === "function" ? appearance() : appearance
      if (typeof value === "string") {
        if (/light/i.test(value)) return true
        if (/dark/i.test(value)) return false
      }
    } catch {}
    try {
      const bg =
        token(["background", "base"]) ??
        token(["background"]) ??
        token(["background", "raised", "base"]) ??
        token(["backgroundPanel"]) ??
        token(["background", "primary", "base"])
      const lum = colorLuminance(bg)
      if (lum !== null) return lum > 0.45
    } catch {}
    return false
  }

  // Prefer OpenCode's reactive theme tokens (supports nested semantic paths, flat
  // theme.json tokens, RGBA objects, and CSS strings); fall back to tuiFallbackPalette()
  // only when the host omits a token.
  function themeColor(paths: string[][], fallbackKey: string) {
    const native = firstToken(paths)
    if (native !== undefined) return native
    try {
      const value = (tuiFallbackPalette(themeIsLight()) as any)[fallbackKey]
      if (typeof value === "string" && value) return value
    } catch {}
    return undefined
  }

  const baseColor = () => themeColor([["text", "base"], ["text", "default"], ["text"]], "text")
  const mutedColor = () =>
    themeColor([["text", "muted"], ["textMuted"], ["text", "base"], ["text", "default"], ["text"]], "muted")
  const dimColor = () =>
    themeColor([["text", "faint"], ["text", "muted"], ["textMuted"], ["text", "base"], ["text"]], "dim")
  const accentColor = () =>
    themeColor(
      [
        ["text", "action", "primary", "selected"],
        ["text", "formfield", "focused"],
        ["text", "feedback", "info", "base"],
        ["accent"],
        ["primary"],
        ["info"],
        ["text", "action", "primary", "base"],
        ["text", "base"],
        ["text"],
      ],
      "accent",
    )
  // Soft subtle border for card frames so boxes blend cleanly into any TUI theme.
  const borderColor = () =>
    themeColor(
      [["border", "subtle"], ["borderSubtle"], ["border", "base"], ["border"], ["text", "muted"], ["textMuted"]],
      "border",
    )
  const activeBorderColor = () =>
    themeColor(
      [["border", "active"], ["borderActive"], ["border", "base"], ["border"], ["text", "muted"], ["textMuted"]],
      "border",
    )
  const dividerColor = () =>
    themeColor(
      [["border", "subtle"], ["borderSubtle"], ["border", "muted"], ["border", "base"], ["border"]],
      "borderMuted",
    )
  // Gentle raised surface highlight (never harsh solid primary fill) so selected rows
  // stay harmonious in both light and dark themes.
  const selectedBg = () =>
    themeColor(
      [
        ["background", "raised", "high"],
        ["background", "element"],
        ["backgroundElement"],
        ["background", "raised", "base"],
        ["backgroundPanel"],
      ],
      "selectedBg",
    )
  const subtleSelectedBg = () =>
    themeColor(
      [["background", "raised", "base"], ["backgroundPanel"], ["background", "element"], ["backgroundElement"]],
      "selectedBg",
    )
  const selectedFg = () => {
    const bg = selectedBg()
    const light = themeIsLight()
    const candidates = [
      firstToken([["selectedListItemText"], ["text", "base"], ["text"]]),
      baseColor(),
      accentColor(),
      light ? "#1f2328" : "#f0f3f6",
    ].filter((c) => c !== undefined)
    let best = candidates[0]
    let bestRatio = -1
    for (const candidate of candidates) {
      const ratio = contrastRatio(candidate, bg)
      if (ratio !== null && ratio >= 3.0) return candidate
      if (ratio !== null && ratio > bestRatio) {
        bestRatio = ratio
        best = candidate
      }
    }
    return best
  }

  function toneColor(tone: string) {
    if (tone === "green" || tone === "success") {
      return themeColor([["text", "feedback", "success", "base"], ["success"], ["text", "base"], ["text"]], "success")
    }
    if (tone === "amber" || tone === "warning") {
      return themeColor([["text", "feedback", "warning", "base"], ["warning"], ["text", "base"], ["text"]], "warning")
    }
    if (tone === "red" || tone === "error") {
      return themeColor([["text", "feedback", "error", "base"], ["error"], ["text", "base"], ["text"]], "error")
    }
    if (tone === "info") {
      return themeColor([["text", "feedback", "info", "base"], ["info"], ["accent"], ["primary"], ["text", "base"], ["text"]], "accent")
    }
    if (tone === "accent") return accentColor()
    if (tone === "muted" || tone === "gray") return mutedColor()
    if (tone === "dim") return dimColor()
    return baseColor()
  }

  function dotTone(dot: string) {
    if (dot === "green") return "success"
    if (dot === "amber") return "warning"
    if (dot === "red") return "error"
    return "muted"
  }

  function statusDotColor(dot: string) {
    const tok = firstToken(DOT_TOKEN_PATHS[dot] ?? [])
    return tok !== undefined ? tok : toneColor(dotTone(dot))
  }

  return {
    isColorValue,
    token,
    firstToken,
    colorLuminance,
    contrastRatio,
    themeIsLight,
    themeColor,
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
    statusDotColor,
  }
}
