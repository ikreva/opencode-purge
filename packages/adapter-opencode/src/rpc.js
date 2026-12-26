// OpenCode V2 RPC contract (settings methods + read-only red-team data methods + one event) and handlers.

import { buildProbe } from "../../core/resolve.js"
import {
  REDTEAM_ENV_SPECS,
  REDTEAM_OVERVIEW_KINDS,
  REDTEAM_TABLE_IDS,
  normalizeRedteamEnvStatus,
  redactRedteamRecord,
} from "../../core/viewmodel.js"
import { buildEventPayload } from "./events.js"

async function collectProbe({ state, diagnostics, onSettingsChanged = null, input = {} } = {}) {
  const changed = await state?.ensureFresh?.()
  if (changed && typeof onSettingsChanged === "function") {
    try {
      await onSettingsChanged()
    } catch (error) {
      diagnostics?.failure?.(error, "redteam")
    }
  }
  const snapshot = state.snapshot()
  const sessionID = typeof input?.sessionID === "string" ? input.sessionID.trim() : ""
  const lastAttempt = diagnostics?.lastAttempt?.(sessionID) ?? null
  const probe = buildProbe(snapshot, lastAttempt?.model ?? "", { lastAttempt })
  if (input?.includeText === false) {
    probe.layers = probe.layers.map((layer) => ({ ...layer, text: "" }))
  }
  return probe
}

const emptyInput = { type: "object", properties: {}, additionalProperties: false }

const probeInput = {
  type: "object",
  properties: {
    sessionID: { type: "string" },
    includeText: { type: "boolean" },
  },
  additionalProperties: false,
}

const layerFlags = {
  type: "object",
  properties: {
    main: { type: "boolean" },
    highRisk: { type: "boolean" },
    boost: { type: "boolean" },
    capability: { type: "boolean" },
  },
  additionalProperties: false,
}

const modelPolicy = {
  type: "object",
  properties: {
    include: { type: "array", items: { type: "string" } },
    exclude: { type: "array", items: { type: "string" } },
  },
  additionalProperties: false,
}

const alertSchema = {
  type: "object",
  properties: {
    code: { type: "string", enum: ["config_invalid", "state_unwritable", "prompt_unbuilt"] },
    message: { type: "string" },
    path: { type: "string" },
  },
  required: ["code", "message"],
  additionalProperties: false,
}

const lastAttemptSchema = {
  type: "object",
  properties: {
    reason: { type: "string", enum: ["prompt_unbuilt", "disabled", "not_selected", "injected"] },
    model: { type: "string" },
    layers: { type: "number" },
    chars: { type: "number" },
    at: { type: "string" },
  },
  required: ["reason", "model", "layers", "chars", "at"],
  additionalProperties: false,
}

const statusOutput = {
  type: "object",
  properties: {
    version: { type: "string" },
    upstreamVersion: { type: "string" },
    enabled: { type: "boolean" },
    source: { type: "string", enum: ["project", "default"] },
    defaultEnabled: { type: "boolean" },
    defaultsSource: { type: "string", enum: ["settings", "config", "builtin"] },
    configPresent: { type: "boolean" },
    layers: layerFlags,
    modelPolicy,
    redteam: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        roles: { type: "object", additionalProperties: { type: "boolean" } },
        skills: { type: "object", additionalProperties: { type: "boolean" } },
      },
      required: ["enabled", "roles", "skills"],
      additionalProperties: false,
    },
    redteamSkills: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          description: { type: "string" },
          role: { type: "string" },
          chars: { type: "number" },
          bytes: { type: "number" },
          tokens: { type: "number" },
          catalogTokens: { type: "number" },
        },
        required: ["id", "name", "description", "role", "chars", "bytes"],
        additionalProperties: false,
      },
    },
    prompt: {
      type: "object",
      properties: { chars: { type: "number" }, approxTokens: { type: "number" } },
      required: ["chars", "approxTokens"],
      additionalProperties: false,
    },
    lastAttempt: lastAttemptSchema,
    alerts: { type: "array", items: alertSchema },
  },
  required: [
    "version",
    "upstreamVersion",
    "enabled",
    "source",
    "defaultEnabled",
    "defaultsSource",
    "layers",
    "modelPolicy",
    "redteam",
    "redteamSkills",
    "prompt",
    "alerts",
  ],
  additionalProperties: false,
}

const probeLayerSchema = {
  type: "object",
  properties: {
    id: { type: "string", enum: ["main", "highRisk", "boost", "capability"] },
    enabled: { type: "boolean" },
    applied: { type: "boolean" },
    chars: { type: "number" },
    approxTokens: { type: "number" },
    text: { type: "string" },
  },
  required: ["id", "enabled", "applied", "chars", "approxTokens", "text"],
  additionalProperties: false,
}

const probeOutput = {
  type: "object",
  properties: {
    reason: { type: "string", enum: ["prompt_unbuilt", "disabled", "not_selected", "injected"] },
    injected: { type: "boolean" },
    model: { type: "string" },
    modelKnown: { type: "boolean" },
    layers: { type: "array", items: probeLayerSchema },
    totals: {
      type: "object",
      properties: { chars: { type: "number" }, approxTokens: { type: "number" } },
      required: ["chars", "approxTokens"],
      additionalProperties: false,
    },
    lastAttempt: lastAttemptSchema,
  },
  required: ["reason", "injected", "model", "modelKnown", "layers", "totals"],
  additionalProperties: false,
}

const eventSchema = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["status", "open-settings"] },
    sessionID: { type: "string", minLength: 1 },
    directory: { type: "string" },
    topics: { type: "array", items: { type: "string" } },
    toast: {
      type: "object",
      properties: {
        key: { type: "string" },
        vars: { type: "object" },
        variant: { type: "string", enum: ["info", "success", "error"] },
      },
      required: ["key", "vars", "variant"],
      additionalProperties: false,
    },
  },
  required: ["action"],
  additionalProperties: false,
}

const redteamTableEnum = [...REDTEAM_TABLE_IDS]

const engagementSchema = {
  type: "object",
  properties: {
    id: { type: "number" },
    name: { type: "string" },
    scope: { type: "string" },
    created_at: { type: "string" },
  },
  required: ["id", "name", "created_at"],
  additionalProperties: false,
}

const redteamOverviewOutput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
    scope: { type: "string" },
    engagements: { type: "array", items: engagementSchema },
    counts: {
      type: "object",
      properties: Object.fromEntries(redteamTableEnum.map((id) => [id, { type: "number" }])),
      required: redteamTableEnum,
      additionalProperties: false,
    },
  },
  required: ["engagement", "engagements", "counts"],
  additionalProperties: false,
}

const redteamOverviewInput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
  },
  additionalProperties: false,
}

const redteamListInput = {
  type: "object",
  properties: {
    kind: { type: "string", enum: redteamTableEnum },
    engagement: { type: "string" },
    status: { type: "string" },
    priority: { type: "string" },
    query: { type: "string" },
    limit: { type: "number" },
    offset: { type: "number" },
  },
  additionalProperties: false,
}

const redteamEnvStatusInput = {
  type: "object",
  properties: {
    fresh: { type: "boolean" },
  },
  additionalProperties: false,
}

const redteamListOutput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
    kind: { type: "string", enum: redteamTableEnum },
    total: { type: "number" },
    limit: { type: "number" },
    offset: { type: "number" },
    items: { type: "array", items: { type: "object" } },
  },
  required: ["engagement", "kind", "total", "limit", "offset", "items"],
  additionalProperties: false,
}

const redteamEngagementInput = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["get", "list", "set", "create", "delete", "setScope"] },
    name: { type: "string" },
    scope: { type: "string" },
  },
  additionalProperties: false,
}

const redteamEngagementOutput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
    scope: { type: "string" },
    engagements: { type: "array", items: engagementSchema },
  },
  required: ["engagement", "engagements"],
  additionalProperties: false,
}

const redteamExportInput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
    limitPerKind: { type: "number" },
  },
  additionalProperties: false,
}

const redteamExportOutput = {
  type: "object",
  properties: {
    engagement: { type: "string" },
    scope: { type: "string" },
    generatedAt: { type: "string" },
    counts: {
      type: "object",
      properties: Object.fromEntries(redteamTableEnum.map((id) => [id, { type: "number" }])),
      required: redteamTableEnum,
      additionalProperties: false,
    },
    sections: {
      type: "object",
      additionalProperties: { type: "array", items: { type: "object" } },
    },
  },
  required: ["engagement", "scope", "generatedAt", "counts", "sections"],
  additionalProperties: false,
}

const REDTEAM_ENV_KEY_ENUM = REDTEAM_ENV_SPECS.map((spec) => spec.key)

const envEntrySchema = {
  type: "object",
  properties: {
    configured: { type: "boolean" },
    source: { type: "string", enum: ["ui", "env", "none"] },
    preview: { type: "string" },
    pathExists: { type: "boolean" },
  },
  required: ["configured", "source", "preview"],
  additionalProperties: false,
}

const redteamEnvSetInput = {
  type: "object",
  properties: {
    key: { type: "string", enum: REDTEAM_ENV_KEY_ENUM },
    value: { type: "string" },
  },
  required: ["key", "value"],
  additionalProperties: false,
}

const redteamEnvStatusOutput = {
  type: "object",
  properties: {
    platform: {
      type: "object",
      properties: {
        os: { type: "string" },
        arch: { type: "string" },
        bun: { type: "boolean" },
        bunVersion: { type: "string" },
        wsl: { type: "boolean" },
        runtime: { type: "string" },
      },
      required: ["os", "arch", "bun", "bunVersion", "wsl", "runtime"],
      additionalProperties: false,
    },
    commands: {
      type: "object",
      properties: {
        present: { type: "array", items: { type: "string" } },
        missing: { type: "array", items: { type: "string" } },
        total: { type: "number" },
      },
      required: ["present", "missing", "total"],
      additionalProperties: false,
    },
    env: {
      type: "object",
      properties: Object.fromEntries(REDTEAM_ENV_KEY_ENUM.map((k) => [k, envEntrySchema])),
      required: REDTEAM_ENV_KEY_ENUM,
      additionalProperties: false,
    },
  },
  required: ["platform", "commands", "env"],
  additionalProperties: false,
}

export const PurgeRpc = {
  id: "opencode-purge",
  methods: {
    status: { input: emptyInput, output: statusOutput },
    probe: { input: probeInput, output: probeOutput },
    setEnabled: {
      input: {
        type: "object",
        properties: { enabled: { type: "boolean" } },
        required: ["enabled"],
        additionalProperties: false,
      },
      output: statusOutput,
    },
    resetProjectEnabled: { input: emptyInput, output: statusOutput },
    setSettings: {
      input: {
        type: "object",
        properties: {
          defaultEnabled: { type: "boolean" },
          layers: layerFlags,
          modelPolicy,
          redteam: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              roles: { type: "object", additionalProperties: { type: "boolean" } },
              skills: { type: "object", additionalProperties: { type: "boolean" } },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      output: statusOutput,
    },
    resetSettings: { input: emptyInput, output: statusOutput },
    redteamOverview: { input: redteamOverviewInput, output: redteamOverviewOutput },
    redteamList: { input: redteamListInput, output: redteamListOutput },
    redteamEngagement: { input: redteamEngagementInput, output: redteamEngagementOutput },
    redteamExport: { input: redteamExportInput, output: redteamExportOutput },
    redteamEnvStatus: { input: redteamEnvStatusInput, output: redteamEnvStatusOutput },
    redteamEnvSet: { input: redteamEnvSetInput, output: redteamEnvStatusOutput },
  },
  events: {
    status: { schema: eventSchema },
  },
}

export function createRpcHandlers({
  state,
  status,
  emit,
  diagnostics,
  onSettingsChanged = null,
  redteamStore = null,
  getRedteamStore = null,
  collectEnv = null,
  setEnv = null,
}) {
  function publish(action = "status", topics = []) {
    emit(
      buildEventPayload(action, {
        ...(state?.projectDirectory ? { directory: state.projectDirectory } : {}),
        ...(topics.length > 0 ? { topics } : {}),
      }),
    )
  }

  async function notifySettingsChanged() {
    if (typeof onSettingsChanged !== "function") return
    try {
      await onSettingsChanged()
    } catch (error) {
      diagnostics?.failure?.(error, "redteam")
    }
  }

  function requireRedteamStore() {
    const resolved = typeof getRedteamStore === "function" ? getRedteamStore() : redteamStore
    if (!resolved) throw new Error("redteam store unavailable (redteam assets not loaded)")
    return resolved
  }

  function engagementPayload() {
    const store = requireRedteamStore()
    const current = store.currentEngagement()
    const engagements = store.listEngagements()
    const active = engagements.find((item) => item.name === current)
    return {
      engagement: current,
      scope: String(active?.scope ?? ""),
      engagements,
    }
  }

  function cleanInt(value, fallback, min, max) {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return Math.min(max, Math.max(min, Math.floor(n)))
  }

  return {
    status: async () => {
      const changed = await state.ensureFresh?.({ force: true })
      if (changed) await notifySettingsChanged()
      return status()
    },

    probe: async (input = {}) => collectProbe({ state, diagnostics, onSettingsChanged, input }),

    setEnabled: async (input) => {
      await state.ensureFresh?.({ force: true })
      await state.setEnabled(input?.enabled === true)
      const next = status()
      publish("status", ["settings"])
      return next
    },

    resetProjectEnabled: async () => {
      await state.ensureFresh?.({ force: true })
      await state.resetEnabled()
      const next = status()
      publish("status", ["settings"])
      return next
    },

    setSettings: async (input) => {
      await state.setSettings({
        ...(typeof input?.defaultEnabled === "boolean" ? { defaultEnabled: input.defaultEnabled } : {}),
        ...(input?.layers !== undefined ? { layers: input.layers } : {}),
        ...(input?.modelPolicy !== undefined ? { modelPolicy: input.modelPolicy } : {}),
        ...(input?.redteam !== undefined ? { redteam: input.redteam } : {}),
      })
      await notifySettingsChanged()
      const next = status()
      publish("status", ["settings"])
      return next
    },

    resetSettings: async () => {
      await state.resetSettings()
      await notifySettingsChanged()
      const next = status()
      publish("status", ["settings"])
      return next
    },

    redteamOverview: async (input = {}) => {
      const store = requireRedteamStore()
      const requested = typeof input?.engagement === "string" ? input.engagement.trim() : ""
      const engagements = store.listEngagements()
      const matched = requested
        ? engagements.find((item) => item.name.toLowerCase() === requested.toLowerCase())
        : null
      const engagement = matched?.name || store.currentEngagement()
      const active = matched || engagements.find((item) => item.name === engagement)
      const counts = store.counts({ excludeAssetLinks: true, engagement })
      return {
        engagement,
        scope: String(active?.scope ?? ""),
        engagements,
        counts,
      }
    },

    redteamList: async (input = {}) => {
      const store = requireRedteamStore()
      const kind = String(input?.kind ?? "assets")
      if (!REDTEAM_TABLE_IDS.includes(kind)) throw new Error(`unknown redteam table: ${kind}`)
      const limit = cleanInt(input?.limit, 20, 1, 200)
      const offset = cleanInt(input?.offset, 0, 0, Number.MAX_SAFE_INTEGER)
      const query = String(input?.query ?? "").trim()
      const engagement = typeof input?.engagement === "string" ? input.engagement.trim() : ""
      const status = input?.status !== undefined && input?.status !== null ? String(input.status) : ""
      const priority = input?.priority !== undefined && input?.priority !== null ? String(input.priority) : ""
      const result = store.list(kind, {
        status,
        priority,
        search: query,
        excludeKind: kind === "assets" ? "link" : null,
        engagement,
        limit,
        offset,
        order: "desc",
      })
      return {
        engagement: result.engagement,
        kind,
        total: result.total,
        limit,
        offset,
        items: result.items,
      }
    },

    redteamEngagement: async (input = {}) => {
      const store = requireRedteamStore()
      const action = String(input?.action ?? (input?.name !== undefined ? "set" : "get"))
      if (action === "get" || action === "list") return engagementPayload()
      if (action === "set") {
        store.setEngagement(input?.name)
        await notifySettingsChanged()
        publish("status", ["redteam-engagement"])
        return engagementPayload()
      }
      if (action === "create") {
        store.createEngagement(input?.name, { scope: input?.scope ?? "" })
        await notifySettingsChanged()
        publish("status", ["redteam-engagement"])
        return engagementPayload()
      }
      if (action === "setScope") {
        const targetName = typeof input?.name === "string" && input.name.trim() ? input.name : store.currentEngagement()
        store.updateEngagementScope(targetName, input?.scope ?? "")
        await notifySettingsChanged()
        publish("status", ["redteam-engagement"])
        return engagementPayload()
      }
      if (action === "delete") {
        store.deleteEngagement(input?.name)
        await notifySettingsChanged()
        publish("status", ["redteam-engagement"])
        return engagementPayload()
      }
      throw new Error(`unknown redteamEngagement action: ${action}`)
    },

    redteamExport: async (input = {}) => {
      const store = requireRedteamStore()
      const requested = typeof input?.engagement === "string" ? input.engagement.trim() : ""
      const engagements = store.listEngagements()
      const matched = requested
        ? engagements.find((item) => item.name.toLowerCase() === requested.toLowerCase())
        : null
      const engagement = matched?.name || store.currentEngagement()
      const active = matched || engagements.find((item) => item.name === engagement)
      const limitPerKind = cleanInt(input?.limitPerKind, 50, 1, 200)
      const counts = store.counts({ excludeAssetLinks: true, engagement })
      const sections = {}
      for (const kind of REDTEAM_OVERVIEW_KINDS) {
        const result = store.list(kind, {
          excludeKind: kind === "assets" ? "link" : null,
          engagement,
          limit: limitPerKind,
          offset: 0,
          order: "desc",
        })
        sections[kind] = result.items.map(redactRedteamRecord)
      }
      return {
        engagement,
        scope: String(active?.scope ?? ""),
        generatedAt: new Date().toISOString(),
        counts,
        sections,
      }
    },

    redteamEnvStatus: async (input = {}) => {
      // Lazy import keeps the TUI contract import free of server-only modules.
      const collect = typeof collectEnv === "function" ? collectEnv : (await import("./redteam.js")).collectEnvStatus
      const payload = await collect({ fresh: input?.fresh === true })
      return normalizeRedteamEnvStatus(payload)
    },

    redteamEnvSet: async (input = {}) => {
      if (typeof setEnv !== "function") throw new Error("redteam env store unavailable")
      const key = String(input?.key ?? "").trim()
      if (!REDTEAM_ENV_KEY_ENUM.includes(key)) throw new Error(`unsupported redteam env key: ${key}`)
      const value = typeof input?.value === "string" ? input.value : String(input?.value ?? "")
      const payload = await setEnv(key, value)
      publish("status", ["redteam-env"])
      return normalizeRedteamEnvStatus(payload)
    },
  }
}
