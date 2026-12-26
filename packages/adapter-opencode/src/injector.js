// OpenCode V2 `context` hook injector. Only appends to the per-request system
// array; native instructions and persisted history are never modified.

import { modelKey } from "../../core/model.js"
import { injectedText, resolve } from "../../core/resolve.js"

export function createInjector({ state, diagnostics, active = () => true, onAttempt = null }) {
  let warned = false

  function warnOnce(error) {
    if (warned) return
    warned = true
    diagnostics.failure(error, "context")
  }

  function recordAttempt(record) {
    diagnostics.attempt(record)
    if (typeof onAttempt === "function") {
      try {
        onAttempt(record)
      } catch {
        // Observer failures must never break prompt injection.
      }
    }
  }

  return {
    async apply(event) {
      if (!active()) return "inactive"
      try {
        // Validate the host target BEFORE recording any attempt so malformed
        // context events never overwrite diagnostics or lastAttempt.
        if (!Array.isArray(event?.system)) {
          warnOnce(new Error("context system is not an array; skipped"))
          return "skipped"
        }
        await state.ensureFresh()
        const snapshot = state.snapshot()
        const result = resolve(snapshot, event?.model)
        const model = modelKey(event?.model)
        const sessionID =
          typeof event?.sessionID === "string"
            ? event.sessionID.trim()
            : typeof event?.sessionId === "string"
              ? event.sessionId.trim()
              : ""
        const at = new Date().toISOString()

        if (result.injected !== true) {
          recordAttempt({ reason: result.reason, model, layers: 0, chars: 0, at, sessionID })
          return result.reason
        }
        const text = injectedText(snapshot, result.layers)
        if (!text) {
          recordAttempt({ reason: "prompt_unbuilt", model, layers: 0, chars: 0, at, sessionID })
          return "prompt_unbuilt"
        }
        event.system.push({ type: "text", text })
        recordAttempt({ reason: result.reason, model, layers: result.layers.length, chars: result.chars, at, sessionID })
        return "injected"
      } catch (error) {
        // Fail open: the host request continues untouched.
        warnOnce(error)
        return "failed"
      }
    },
  }
}
