// Node-side locale resolution: explicit preference -> env vars -> optional
// ui-locale.json cache -> OS Intl locale -> "en".

import fs from "node:fs"
import path from "node:path"
import { normalizeLocale } from "./i18n.js"

export const UI_LOCALE_FILE = "ui-locale.json"

export function readUiLocale(home) {
  if (!home) return ""
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(home, UI_LOCALE_FILE), "utf8"))
    return normalizeLocale(parsed?.locale)
  } catch {
    return ""
  }
}

export function detectLocale({
  preference = "",
  home = "",
  env = process.env,
  intl = Intl,
  envKeys = ["PURGE_LOCALE", "OPENCODE_PURGE_LOCALE", "LC_ALL", "LC_MESSAGES", "LANG"],
} = {}) {
  const explicit = normalizeLocale(preference)
  if (explicit) return explicit
  // Explicit Purge env overrides take priority over cached UI locale.
  for (const key of envKeys.filter((k) => k.includes("PURGE"))) {
    const candidate = normalizeLocale(env?.[key])
    if (candidate) return candidate
  }
  const cached = readUiLocale(home)
  if (cached) return cached
  for (const key of envKeys.filter((k) => !k.includes("PURGE"))) {
    const candidate = normalizeLocale(env?.[key])
    if (candidate) return candidate
  }
  try {
    const candidate = normalizeLocale(intl?.DateTimeFormat?.().resolvedOptions?.().locale)
    if (candidate) return candidate
  } catch {
    // fall through
  }
  return "en"
}
