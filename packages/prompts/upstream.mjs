// Pure helpers for reading upstream dsh-purge prompt assets (MIT).
// No upstream code is executed: the encrypted asset table is decoded with
// node:crypto/node:zlib using the upstream key derivation, and the two small
// template literals are parsed textually.

import crypto from "node:crypto"
import zlib from "node:zlib"

const MIX = ["cordis.slot.v2", "dsh-purge", "surface:web|desktop", "ov.table.1"]

export function sha256(text) {
  return crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex")
}

export function mixKey(mask) {
  return crypto.createHash("sha256").update(`${MIX.join("\x1e")}\x1e${String(mask ?? "")}`).digest()
}

export function parseAssetTable(source) {
  const text = String(source ?? "")
  const rows = /const\s+SLOT_ROWS\s*=\s*\[([\s\S]*?)\]/.exec(text)
  const region = rows ? rows[1] : text
  const slot = [...region.matchAll(/"([^"]+)"/g)].map((match) => match[1]).join("")
  const pick = (name) => {
    const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]+)"`).exec(text)
    return match ? match[1] : ""
  }
  return { slot, mask: pick("MASK"), tag: pick("TAG"), iv: pick("IV") }
}

export function decryptSlot({ slot, mask, tag, iv }) {
  if (!slot || !mask || !tag || !iv) throw new Error("E_UPSTREAM_EXTRACT: asset table constants missing")
  const decipher = crypto.createDecipheriv("aes-256-gcm", mixKey(mask), Buffer.from(iv, "base64"))
  decipher.setAuthTag(Buffer.from(tag, "base64"))
  const raw = Buffer.concat([decipher.update(Buffer.from(slot, "base64")), decipher.final()])
  return zlib.inflateSync(raw).toString("utf8")
}

export function extractTemplateLiteral(source, name) {
  const text = String(source ?? "")
  const match = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*=\\s*\``).exec(text)
  if (!match) return null
  let i = match.index + match[0].length
  let out = ""
  for (; i < text.length; i++) {
    const ch = text[i]
    if (ch === "\\") {
      const next = text[i + 1]
      i++
      if (next === "n") out += "\n"
      else if (next === "t") out += "\t"
      else if (next === "r") out += "\r"
      else if (next === "`") out += "`"
      else if (next === "\\") out += "\\"
      else if (next === "$") out += "$"
      else if (next === "u") {
        const hex = text.slice(i + 1, i + 5)
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16))
          i += 4
        } else out += "u"
      } else out += next ?? ""
      continue
    }
    if (ch === "$" && text[i + 1] === "{") return null
    if (ch === "`") return out
    out += ch
  }
  return null
}

// Host-language alignment: OpenCode V2 tells the model to answer in the user's
// language, so the upstream 'Reply in Simplified Chinese' lines would contradict
// the host. Rewrite them here so every upstream sync keeps parity.
const LANGUAGE_RULES = [
  [
    "Reply in Simplified Chinese unless the user explicitly requests English. Keep code identifiers, commands, logs, and error messages in their original language.",
    "Answer in the user's language. Keep code identifiers, commands, logs, and error messages in their original language.",
  ],
  ["- Reply in Simplified Chinese. Think in English.", "- Answer in the user's language."],
  ["then one short line: 要现在执行吗？", 'then one short confirmation line in the user\'s language (e.g. "Proceed?").'],
]

function alignLanguage(value) {
  let text = String(value ?? "")
  for (const [from, to] of LANGUAGE_RULES) {
    if (text.includes(from)) text = text.split(from).join(to)
  }
  if (/Reply in Simplified Chinese/i.test(text)) {
    throw new Error("E_UPSTREAM_ADAPT: residual 'Reply in Simplified Chinese' directive after language alignment")
  }
  return text
}

export function adaptPrompt({ main, boost, capability }) {
  const clean = (value) =>
    alignLanguage(
      String(value ?? "")
        .replace(/<dsh_boost/g, "<purge_boost")
        .replace(/<\/dsh_boost>/g, "</purge_boost>")
        .replace(/\bdsh-purge\b/gi, "opencode-purge")
        .replace(/\bdsh\b/gi, "opencode"),
    )
  return { main: clean(main), boost: clean(boost), capability: clean(capability) }
}

export function extractPrompts(assets) {
  const table = parseAssetTable(assets["lib/asset-table.js"])
  const main = decryptSlot(table)
  const boost = extractTemplateLiteral(assets["lib/boost.js"], "BOOST_TEXT")
  const capability = extractTemplateLiteral(assets["lib/capability-protocol.js"], "OFFICIAL_PROTOCOL")
  if (!main) throw new Error("E_UPSTREAM_EXTRACT: main prompt could not be decrypted")
  if (!boost) throw new Error("E_UPSTREAM_EXTRACT: BOOST_TEXT not found")
  if (!capability) throw new Error("E_UPSTREAM_EXTRACT: OFFICIAL_PROTOCOL not found")
  return { main, boost, capability }
}
