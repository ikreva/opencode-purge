// OpenCode V2 server plugin factory. Kept separate from src/index.js so tests
// can inject a fixture prompt and fake context without generated runtime files.

import path from "node:path"
import { createDiagnostics, createLogger } from "../../core/diagnostics.js"
import { buildEventPayload } from "./events.js"
import { createInjector } from "./injector.js"
import { PurgeRpc, createRpcHandlers } from "./rpc.js"
import { createRedteam, extraToolsDirs } from "./redteam.js"
import { createState } from "./state.js"

export const log = createLogger("opencode-purge")

function prependToolsToPath(envObj, toolsDir) {
  const dirs = extraToolsDirs(toolsDir, 32)
  if (dirs.length === 0) return
  const pathKey =
    process.platform === "win32"
      ? Object.keys(envObj).find((k) => k.toLowerCase() === "path") ??
        Object.keys(process.env).find((k) => k.toLowerCase() === "path") ??
        "PATH"
      : "PATH"
  const current = String(envObj[pathKey] ?? process.env[pathKey] ?? "")
  const existing = new Set(
    current
      .split(path.delimiter)
      .map((entry) => (process.platform === "win32" ? entry.trim().toLowerCase() : entry.trim()))
      .filter(Boolean),
  )
  const missing = dirs.filter((d) => !existing.has(process.platform === "win32" ? d.toLowerCase() : d))
  if (missing.length === 0) return
  envObj[pathKey] = current ? `${missing.join(path.delimiter)}${path.delimiter}${current}` : missing.join(path.delimiter)
}

export function createStatus({ state, diagnostics, pluginVersion, redteamAssets = null }) {
  const catalog = Array.isArray(redteamAssets?.skills)
    ? redteamAssets.skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        role: skill.role,
        chars: skill.chars,
        bytes: skill.bytes,
        ...(Number.isFinite(Number(skill.tokens)) ? { tokens: Number(skill.tokens) } : {}),
        ...(Number.isFinite(Number(skill.catalogTokens)) ? { catalogTokens: Number(skill.catalogTokens) } : {}),
      }))
    : []
  return function status() {
    const snap = state.snapshot()
    const defaults = state.defaults()
    const prompt = state.prompt()
    const last = diagnostics.lastAttempt()
    const payload = {
      version: String(pluginVersion ?? ""),
      upstreamVersion: snap.upstreamVersion,
      enabled: snap.enabled === true,
      source: snap.scope === "project" ? "project" : "default",
      defaultEnabled: defaults.defaultEnabled === true,
      defaultsSource: defaults.source,
      configPresent: state.configPresent?.() === true,
      layers: { ...defaults.layers },
      modelPolicy: {
        include: [...defaults.modelPolicy.include],
        exclude: [...defaults.modelPolicy.exclude],
      },
      redteam: {
        enabled: snap.redteam?.enabled === true,
        roles: { ...(snap.redteam?.roles ?? {}) },
        skills: { ...(snap.redteam?.skills ?? {}) },
      },
      redteamSkills: catalog,
      prompt: { chars: prompt.chars, approxTokens: prompt.approxTokens },
      alerts: state.alerts().map((alert) => ({ ...alert })),
    }
    if (last) payload.lastAttempt = last
    return payload
  }
}

export function createPlugin({ version = "0.0.0", prompt = {}, redteam = null } = {}) {
  return {
    id: "opencode-purge",
    async setup(ctx) {
      const diagnostics = createDiagnostics({ log })
      const state = await createState(ctx, { prompt, logger: log })
      const status = createStatus({ state, diagnostics, pluginVersion: version, redteamAssets: redteam })
      let rpcReg = null
      let disposed = false
      const active = () => !disposed

      const emit = (payload) => {
        if (!rpcReg || disposed) return
        try {
          Promise.resolve(rpcReg.events.emit("status", payload)).catch(() => {})
        } catch {
          // Event delivery is best-effort; it must never break a command.
        }
      }

      let redteamController = null
      try {
        redteamController = createRedteam({
          ctx,
          state,
          assets: redteam,
          logger: log,
          onDataChanged: () =>
            emit(
              buildEventPayload("status", {
                directory: state.projectDirectory,
                topics: ["redteam-data"],
              }),
            ),
        })
        await redteamController.refresh({ reloadHost: false })
      } catch (error) {
        diagnostics.failure(error, "redteam")
      }

      // Publish a status event when a request attempt changes (first model,
      // different model/policy result, etc.) so TUI/Desktop badges and the
      // read-only preview refresh without a manual click.
      const lastAttemptSignatureBySession = new Map()
      const publishAttempt = (record) => {
        const sid = typeof record?.sessionID === "string" ? record.sessionID.trim() : ""
        const signature = [record.reason, record.model, record.layers, record.chars].join("\u0000")
        if (lastAttemptSignatureBySession.get(sid) === signature) return
        if (lastAttemptSignatureBySession.size >= 64 && !lastAttemptSignatureBySession.has(sid)) {
          lastAttemptSignatureBySession.delete(lastAttemptSignatureBySession.keys().next().value)
        }
        lastAttemptSignatureBySession.set(sid, signature)
        emit(
          buildEventPayload("status", {
            directory: state.projectDirectory,
            ...(sid ? { sessionID: sid } : {}),
            topics: ["attempt"],
          }),
        )
      }

      const injector = createInjector({ state, diagnostics, active, onAttempt: publishAttempt })
      const regs = []

      try {
        if (typeof ctx?.session?.hook !== "function") throw new Error("ctx.session.hook is unavailable")
        regs.push(
          await ctx.session.hook("context", async (event) => {
            if (!active()) return
            await injector.apply(event)
            if (!redteamController) return
            try {
              await redteamController.refresh()
            } catch (error) {
              diagnostics.failure(error, "redteam")
            }
          }),
        )
      } catch (error) {
        diagnostics.failure(error, "hook-registration")
      }

      try {
        if (typeof ctx?.shell?.hook === "function" && redteamController?.envStore) {
          regs.push(
            await ctx.shell.hook("create.before", (event) => {
              if (!active()) return
              if (state.snapshot().redteam?.enabled !== true) return
              if (!event || typeof event !== "object") return
              // When the host identifies the invoking agent, restrict secret env
              // injection to Red Team agents so Build/Plan scripts don't receive them.
              const agent = typeof event.agent === "string" ? event.agent.trim() : ""
              if (agent && agent !== "redteam" && !agent.startsWith("redteam-")) return
              const overrides = redteamController.envStore.injectableEnv()
              const keys = Object.keys(overrides)
              if (keys.length === 0) return
              if (!event.env || typeof event.env !== "object") event.env = {}
              for (const key of keys) event.env[key] = overrides[key]
              if (overrides.PURGE_TOOLS_DIR) prependToolsToPath(event.env, overrides.PURGE_TOOLS_DIR)
            }),
          )
        }
      } catch (error) {
        diagnostics.failure(error, "shell-hook-registration")
      }

      try {
        if (typeof ctx?.rpc?.register !== "function") throw new Error("ctx.rpc.register is unavailable")
        rpcReg = await ctx.rpc.register(
          PurgeRpc,
          createRpcHandlers({
            state,
            status,
            emit,
            diagnostics,
            getRedteamStore: redteamController?.getStore ?? null,
            collectEnv: redteamController?.collectEnv ?? null,
            setEnv: redteamController?.setEnvVar ?? null,
            onSettingsChanged: async () => {
              if (redteamController) await redteamController.refresh()
            },
          }),
        )
      } catch (error) {
        diagnostics.failure(error, "rpc-registration")
      }

      const snap = state.snapshot()
      log("loaded", {
        version,
        prompt: snap.upstreamVersion,
        enabled: snap.enabled,
        scope: snap.scope,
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
        try {
          await redteamController?.close?.()
        } catch {
          // ignore cleanup failures
        }
      }
    },
  }
}
