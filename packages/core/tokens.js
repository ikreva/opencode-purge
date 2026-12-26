// Zero-dependency CJK/ASCII-aware token estimator aligned with modern BPE
// tokenizers (o200k / Claude / Gemini / Qwen / DeepSeek):
// - CJK ideographs, kana, hangul & fullwidth punctuation: ~0.80 tokens/char
// - ASCII (English prose, Markdown, code): ~0.27 tokens/char (~3.7 chars/tok)
// - Other Unicode code points (emoji/symbols/accented): ~1.0 token/code point

export function estimateTokens(text) {
  const s = typeof text === "string" ? text : ""
  if (s.length === 0) return 0
  let total = 0
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i)
    if (code < 0x80) {
      total += 0.27
    } else if (
      (code >= 0x3000 && code <= 0x30ff) ||
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      total += 0.8
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // Surrogate pair: count once as a single non-ASCII code point.
      total += 1.0
      if (i + 1 < s.length) {
        const next = s.charCodeAt(i + 1)
        if (next >= 0xdc00 && next <= 0xdfff) i += 1
      }
    } else {
      total += 1.0
    }
  }
  return Math.ceil(total)
}

export function approxTokens(value) {
  if (typeof value === "string") return estimateTokens(value)
  return Math.ceil(Math.max(0, Number(value) || 0) / 3)
}
