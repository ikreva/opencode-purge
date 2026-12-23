// Plugin factory. Kept separate from src/index.js so tests can inject a fixture
// prompt and a fake context without importing the generated runtime module.

import { createState } from "./state.js"
import { createDiagnostics, createStatus, log } from "./diagnostics.js"
import { createInjector } from "./injector.js"
import { createCommands } from "./commands.js"
import { PurgeRpc, createRpcHandlers } from "./rpc.js"

export function createPlugin({ version = "0.0.0", prompt = {} } = {}) {
  return {
    id: "opencode-purge",
    async setup(ctx) {
      const state = await createState(ctx, { prompt })
      const diagnostics = createDiagnostics({ pluginVersion: version })
      const hooks = { context: "pending", "http.request": "disabled" }
      const status = createStatus({ state, diagnostics, pluginVersion: version, hooks })

      let rpcReg = null
      let disposed = false
      const active = () => !disposed

      const emit = (payload) => {
        if (!rpcReg) return
        try {
          Promise.resolve(rpcReg.events.emit("status", payload)).catch(() => {})
        } catch {
          // Event delivery is best-effort; it must never break a command.
        }
      }

      const injector = createInjector({ state, diagnostics, active })
      const regs = []

      try {
        if (typeof ctx?.session?.hook !== "function") throw new Error("ctx.session.hook is unavailable")
        regs.push(
          await ctx.session.hook("context", async (event) => {
            if (!active()) return
            await injector.apply(event)
          }),
        )
        hooks.context = "ok"
      } catch (error) {
        hooks.context = "unavailable"
        diagnostics.failure(error, "hook-registration")
      }

      try {
        if (typeof ctx?.rpc?.register !== "function") throw new Error("ctx.rpc.register is unavailable")
        rpcReg = await ctx.rpc.register(PurgeRpc, createRpcHandlers({ state, status, emit }))
      } catch (error) {
        diagnostics.failure(error, "rpc-registration")
      }

      const commands = createCommands({ ctx, state, diagnostics, status, emit })
      try {
        if (typeof ctx?.command?.transform !== "function") throw new Error("ctx.command.transform is unavailable")
        const name = await commands.resolveName()
        regs.push(
          await ctx.command.transform((editor) =>
            editor.add({ name, description: commands.description, execute: commands.execute }),
          ),
        )
        commands.name = name
      } catch (error) {
        diagnostics.failure(error, "command-registration")
      }

      const snap = state.snapshot()
      log("loaded", {
        version,
        command: commands.name ?? "unavailable",
        prompt: snap.prompt.upstreamVersion,
        ready: snap.ready,
        hooks: `${hooks.context}/${hooks["http.request"]}`,
      })

      return async () => {
        disposed = true
        for (const reg of regs.reverse()) {
          try {
            await reg?.dispose?.()
          } catch {
            // ignore cleanup failures
          }
        }
        try {
          await rpcReg?.dispose?.()
        } catch {
          // ignore cleanup failures
        }
      }
    },
  }
}
