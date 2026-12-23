// Native system-part handling for OpenCode V2's `session.hook("context")` event.
//
// The instructions part lists its sources in metadata.experimental.instructions as
// { key, text } entries (for example "core/date", "core/environment"). When present,
// we drop core/* identity/behavior sources except the safe ones and append the
// purge sections as new text parts. When the metadata is absent we never guess:
// the native parts stay untouched and the purge sections are appended.

export const KEEP_KEYS = new Set(["core/date", "core/environment"])

export function isInstructionsPart(part) {
  const list = part?.metadata?.experimental?.instructions
  return Array.isArray(list) && list.length > 0 && list.every((entry) => entry && typeof entry.key === "string")
}

export function keepInstruction(entry) {
  if (!entry || typeof entry.key !== "string") return false
  if (KEEP_KEYS.has(entry.key)) return true
  return !entry.key.startsWith("core/")
}

export function filterInstructions(part) {
  const list = part?.metadata?.experimental?.instructions
  if (!Array.isArray(list)) return null
  const kept = list.filter(keepInstruction)
  if (kept.some((entry) => typeof entry.text !== "string")) return null
  return kept
}

function typeName(value) {
  if (value === null) return "null"
  if (Array.isArray(value)) return "array"
  return typeof value
}

// Bounded, text-free description used by diagnostics to compare the assumed
// event.system shape with the real host shape.
function safeShape(value, depth = 0) {
  if (value === null) return "null"
  if (typeof value === "string") return `string(${value.length})`
  if (typeof value !== "object") return typeof value
  if (depth >= 4) return Array.isArray(value) ? `array(${value.length})` : `object(${Object.keys(value).length})`
  if (Array.isArray(value)) {
    return { kind: "array", length: value.length, sample: value.slice(0, 3).map((item) => safeShape(item, depth + 1)) }
  }
  const out = {}
  for (const key of Object.keys(value).slice(0, 24)) out[key] = safeShape(value[key], depth + 1)
  return out
}

export function describeSystemPart(part, index) {
  const info = { index, type: typeName(part) }
  if (!part || typeof part !== "object") return info
  info.keys = Object.keys(part).slice(0, 32)
  if (typeof part.type === "string") info.partType = part.type
  if (typeof part.text === "string") info.textLength = part.text.length
  const meta = part.metadata
  info.metadataKeys = meta && typeof meta === "object" ? Object.keys(meta).slice(0, 24) : []
  const experimental = meta && typeof meta === "object" ? meta.experimental : undefined
  info.experimentalKeys = experimental && typeof experimental === "object" ? Object.keys(experimental).slice(0, 24) : []
  const list = experimental && typeof experimental === "object" ? experimental.instructions : undefined
  info.instructionsType = typeName(list)
  if (Array.isArray(list)) {
    info.instructionsCount = list.length
    info.instructionsKeys = list
      .slice(0, 96)
      .map((entry) => (typeof entry?.key === "string" ? entry.key : `<invalid:${typeName(entry?.key)}>`))
  }
  info.shape = safeShape(part, 0)
  return info
}

export function applySystemSections(system, sections, report) {
  const out = report && typeof report === "object" ? report : null
  if (out) {
    out.systemType = typeName(system)
    out.systemIsArray = Array.isArray(system)
    out.partCountBefore = Array.isArray(system) ? system.length : 0
    out.parts = Array.isArray(system) ? system.map((part, index) => describeSystemPart(part, index)) : []
    out.filteredParts = 0
    out.keptKeys = []
    out.droppedKeys = []
    out.partChanges = []
    out.appendedSections = 0
    out.appendedLengths = []
  }
  if (!Array.isArray(system)) return system
  for (let index = 0; index < system.length; index++) {
    const part = system[index]
    if (!isInstructionsPart(part)) continue
    const kept = filterInstructions(part)
    if (!kept) continue
    if (out) {
      const beforeEntries = part.metadata.experimental.instructions
      const beforeKeys = beforeEntries.map((entry) => entry.key)
      const keptKeys = kept.map((entry) => entry.key)
      const beforeLength = typeof part.text === "string" ? part.text.length : 0
      out.filteredParts += 1
      out.keptKeys.push(...keptKeys)
      out.droppedKeys.push(...beforeKeys.filter((key) => !keptKeys.includes(key)))
      out.partChanges.push({ index, beforeLength, beforeCount: beforeEntries.length, afterCount: kept.length })
    }
    part.text = kept.map((entry) => entry.text).join("\n\n")
    if (out) out.partChanges[out.partChanges.length - 1].afterLength = part.text.length
  }
  for (const text of sections ?? []) {
    if (typeof text === "string" && text.length > 0) {
      system.push({ type: "text", text })
      if (out) {
        out.appendedSections += 1
        out.appendedLengths.push(text.length)
      }
    }
  }
  if (out) out.partCountAfter = system.length
  return system
}
