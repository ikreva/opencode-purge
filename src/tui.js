// Shared TUI helpers and the toast-only fallback plugin.
// The actual `./tui` export (src/tui.tsx) adds the persistent sidebar entry and
// settings panel; both shells consume src/settings-core.js (Desktop via the
// generated gui/settings-core.js CJS copy) for copy/view state.

import { PurgeRpc } from "./rpc.js"
import core from "./settings-core.js"

export const TUI_PLUGIN_ID = core.TUI_PLUGIN_ID
export const TOAST_DURATION_MS = core.TOAST_DURATION_MS
export const SETTINGS_PAGE_ID = core.SETTINGS_PAGE_ID
export const SETTINGS_PANEL = core.SETTINGS_PANEL
export const LAYER_IDS = core.LAYER_IDS

export const resolveLocale = core.resolveLocale
export const translateTui = core.translate
export const badgeForState = core.badgeForState
export const toastSpecForEvent = core.toastSpecForEvent
export const sameLocation = core.sameLocation
export const buildSettingsView = core.buildSettingsView
export const actionRequest = core.actionRequest
export const settingsToastAction = core.settingsToastAction

// Toast-only plugin used as a small fallback/test seam. The packaged `./tui`
// entry is src/tui.tsx.
export function createTuiPlugin({ definition = PurgeRpc, locale = "auto" } = {}) {
  return {
    id: TUI_PLUGIN_ID,
    setup(context) {
      let unsubscribe = null
      let disposed = false
      try {
        const rpc = context?.client?.rpc?.(definition)
        const events = rpc?.events
        if (!events || typeof events.on !== "function") return () => {}
        const chosenLocale = resolveLocale(locale)
        const currentDirectory = context?.location?.directory
        const off = events.on("status", (event) => {
          if (disposed) return
          try {
            if (!sameLocation(event, currentDirectory)) return
            const data = event?.data && typeof event.data === "object" ? event.data : (event ?? {})
            const toast = context?.ui?.toast
            if (toast && typeof toast.show === "function") toast.show(toastSpecForEvent(chosenLocale, data))
          } catch {
            // A toast failure must never break the TUI or the plugin.
          }
        })
        if (typeof off === "function") unsubscribe = off
      } catch {
        return () => {}
      }
      return () => {
        disposed = true
        try {
          unsubscribe?.()
        } catch {
          // best-effort cleanup
        }
      }
    },
  }
}

export default createTuiPlugin()
