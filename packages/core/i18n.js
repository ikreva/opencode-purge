// Pure, zero-dependency translation helpers shared across OpenCode server,
// CLI/TUI, and Desktop GUI runtimes.

export const LOCALE_IDS = Object.freeze(["zh", "en"])

export function normalizeLocale(value) {
  let text = String(value ?? "").trim()
  if (!text) return ""
  text = text.split(/[.@]/)[0].replace(/_/g, "-")
  if (!/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(text)) return ""
  return text
}

export function isChineseLocale(locale) {
  return /^zh(?:-|$)/i.test(normalizeLocale(locale))
}

export function localeIdOf(locale) {
  return isChineseLocale(locale) ? "zh" : "en"
}

// Callback replacement guarantees user values containing "$&" or "$1" are
// inserted literally instead of being interpreted as regex backreferences.
export function translateFromTable(dicts, locale, key, vars = {}) {
  const id = localeIdOf(locale)
  const table = dicts?.[id] ?? dicts?.en ?? {}
  const fallback = dicts?.en ?? {}
  const template = Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : Object.prototype.hasOwnProperty.call(fallback, key)
      ? fallback[key]
      : key
  return String(template).replace(/\{\{(\w+)\}\}/g, (_match, name) => {
    const value = vars?.[name]
    return value === undefined || value === null ? "" : String(value)
  })
}

export function createTranslator(dicts, locale) {
  const lang = localeIdOf(locale)
  return {
    locale,
    lang,
    dict: dicts?.[lang] ?? dicts?.en ?? {},
    t: (key, vars) => translateFromTable(dicts, lang, key, vars),
  }
}
