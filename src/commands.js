// /purge command handling. Commands are registered through ctx.command.transform
// and always publish a semantic RPC event so Desktop and TUI clients can show
// feedback. The server only writes structured log lines.

import path from "node:path"
import { buildEventPayload } from "./events.js"
import { errorMessage } from "./copy.js"
import { log } from "./diagnostics.js"

export const HELP = "Purge: /purge [on|off|status|exclude|include|models|help]"
export const DESCRIPTION = "Purge: on | off | status | exclude | include | models | help"

export function createCommands({ ctx, state, diagnostics, status, emit }) {
  async function resolveName() {
    try {
      const list = await ctx.command.list()
      const items = Array.isArray(list) ? list : (list?.data ?? [])
      const names = new Set(items.map((item) => item?.name).filter(Boolean))
      return names.has("purge") ? "opencode-purge" : "purge"
    } catch {
      return "purge"
    }
  }

  async function sameLocation(sessionID) {
    try {
      const session = await ctx.session.get({ sessionID })
      const directory = session?.location?.directory
      if (!directory || !ctx.location?.directory) return true
      return path.resolve(directory) === path.resolve(ctx.location.directory)
    } catch {
      return true
    }
  }

  function finish(action, sessionID, extra = {}) {
    const snap = status(sessionID)
    const payload = buildEventPayload(action, snap, { sessionID, ...extra })
    emit(payload)
    log("command", { action, code: payload.code, summary: payload.summary })
    return payload
  }

  async function runModels(args, sessionID) {
    const op = (args[0] ?? "list").toLowerCase()
    const ids = args
      .slice(1)
      .flatMap((word) => word.split(","))
      .map((word) => word.trim())
      .filter(Boolean)

    if (op === "list") {
      finish("status", sessionID)
      return
    }
    if (op === "all") {
      await state.setModelPolicy({ include: ["*"], exclude: [] })
      finish("models", sessionID)
      return
    }
    if (op === "none") {
      await state.setModelPolicy({ include: [], exclude: [] })
      finish("models", sessionID)
      return
    }
    if (op === "reset") {
      await state.resetModelPolicy()
      finish("models", sessionID)
      return
    }
    if (op === "only" || op === "set") {
      if (ids.length === 0) {
        finish("error", sessionID, { code: "E_BAD_ARGUMENT" })
        return
      }
      await state.setModelPolicy({ include: ids, exclude: [] })
      finish("models", sessionID)
      return
    }
    if (op === "add") {
      if (ids.length === 0) {
        finish("error", sessionID, { code: "E_BAD_ARGUMENT" })
        return
      }
      const current = state.snapshot().policy
      await state.setModelPolicy({
        include: [...new Set([...(current.include ?? []), ...ids])],
        exclude: current.exclude ?? [],
      })
      finish("models", sessionID)
      return
    }
    if (op === "remove") {
      if (ids.length === 0) {
        finish("error", sessionID, { code: "E_BAD_ARGUMENT" })
        return
      }
      const current = state.snapshot().policy
      const remove = new Set(ids)
      await state.setModelPolicy({
        include: (current.include ?? []).filter((glob) => !remove.has(glob)),
        exclude: current.exclude ?? [],
      })
      finish("models", sessionID)
      return
    }
    finish("error", sessionID, { code: "E_BAD_ARGUMENT" })
  }

  async function execute(invocation) {
    const sessionID = invocation?.sessionID
    const words = String(invocation?.prompt?.text ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    const action = (words[0] ?? "status").toLowerCase()

    try {
      if (action === "help" || action === "-h" || action === "--help") {
        log("help", { text: HELP })
        finish("status", sessionID)
        return
      }
      if (!(await sameLocation(sessionID))) {
        finish("error", sessionID, { code: "E_SESSION_LOCATION" })
        return
      }
      if (action === "on" || action === "apply") {
        await state.setEnabled(true)
        finish("enabled", sessionID)
        return
      }
      if (action === "off" || action === "revert") {
        await state.setEnabled(false)
        finish("disabled", sessionID)
        return
      }
      if (action === "status") {
        if (words.includes("--json")) log("status-json", { json: JSON.stringify(status(sessionID)) })
        finish("status", sessionID)
        return
      }
      if (action === "exclude") {
        await state.exclude(sessionID)
        finish("excluded", sessionID)
        return
      }
      if (action === "include") {
        await state.include(sessionID)
        finish("included", sessionID)
        return
      }
      if (action === "models") {
        await runModels(words.slice(1), sessionID)
        return
      }
      finish("error", sessionID, { code: "E_BAD_COMMAND" })
    } catch (error) {
      diagnostics.failure(error, "command")
      log("command-error", { message: errorMessage(error?.code ?? "E_INTERNAL") })
      finish("error", sessionID, { code: error?.code ?? "E_INTERNAL" })
    }
  }

  return { description: DESCRIPTION, resolveName, execute }
}
