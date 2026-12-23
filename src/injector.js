// Prompt injection into the outgoing model request via the V2 `context` hook.
// The hook only touches the per-request system array; persisted history is never
// rewritten, so turning Purge off restores native behavior on the next request.

import { matchesModel, modelKey } from "./model.js"
import { applySystemSections } from "./native-prompt.js"

export function createInjector({ state, diagnostics, active = () => true }) {
  return {
    async apply(event) {
      if (!active()) return "inactive"
      try {
        await state.ensureFresh()
        const snap = state.snapshot()
        const key = modelKey(event?.model)
        const matched = matchesModel(snap.policy, event?.model)
        const base = { sessionID: event?.sessionID, model: key, matched }

        if (!snap.ready) {
          diagnostics.attempt({ ...base, reason: "prompt_unbuilt" })
          return "prompt_unbuilt"
        }
        if (!event?.sessionID || snap.excluded.has(event.sessionID)) {
          diagnostics.attempt({ ...base, reason: "excluded" })
          return "excluded"
        }
        if (!snap.enabled) {
          diagnostics.attempt({ ...base, reason: "disabled" })
          return "disabled"
        }
        if (!matched) {
          diagnostics.attempt({ ...base, reason: "not_selected" })
          return "not_selected"
        }
        const agents = snap.config.agents ?? []
        if (agents.length > 0 && !agents.includes(String(event.agent ?? ""))) {
          diagnostics.attempt({ ...base, reason: "agent_not_selected" })
          return "agent_not_selected"
        }

        const sections = []
        if (snap.layers.main) sections.push(snap.prompt.sections.main)
        if (snap.layers.boost) sections.push(snap.prompt.sections.boost)
        if (snap.layers.capability) sections.push(snap.prompt.sections.capability)
        const nativeReport = {}
        applySystemSections(event.system, sections, nativeReport)
        diagnostics.native({ ...nativeReport, model: key, sessionID: event?.sessionID })

        diagnostics.attempt({
          ...base,
          reason: "injected",
          sections: sections.filter((text) => typeof text === "string" && text.length > 0).length,
          sha256: snap.prompt.sha256,
        })
        diagnostics.recover()
        return "injected"
      } catch (error) {
        diagnostics.failure(error, "context")
        return "failed"
      }
    },
  }
}
