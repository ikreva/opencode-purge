// RPC contract (plain object + JSON Schema) and handlers.
// Exported as "./rpc" so other plugins and clients can import the contract.

import { buildEventPayload } from "./events.js"

const statusOutput = {
  type: "object",
  properties: {
    pluginVersion: { type: "string" },
    upstreamVersion: { type: "string" },
    enabled: { type: "boolean" },
    scope: { type: "string" },
    source: { type: "string" },
    layers: {
      type: "object",
      properties: { main: { type: "boolean" }, boost: { type: "boolean" }, capability: { type: "boolean" } },
      additionalProperties: false,
    },
    model: { type: "string" },
    matched: { type: "boolean" },
    excluded: { type: "boolean" },
    ready: { type: "boolean" },
    policy: { type: "string" },
    prompt: {
      type: "object",
      properties: {
        chars: { type: "number" },
        approxTokens: { type: "number" },
        sha256: { type: "string" },
        capabilityVersion: { type: "string" },
      },
      additionalProperties: false,
    },
    config: {
      type: "object",
      properties: { valid: { type: "boolean" }, warnings: { type: "array", items: { type: "string" } } },
      additionalProperties: false,
    },
    state: {
      type: "object",
      properties: {
        backend: { type: "string" },
        degraded: { type: "boolean" },
        warnings: { type: "array", items: { type: "string" } },
      },
      additionalProperties: false,
    },
    hooks: {
      type: "object",
      properties: { context: { type: "string" }, "http.request": { type: "string" } },
      additionalProperties: false,
    },
    diagnostics: {
      type: "object",
      properties: { lastError: {}, lastAttempt: {}, native: {} },
      additionalProperties: false,
    },
  },
  required: ["pluginVersion", "enabled", "source"],
  additionalProperties: false,
}

const eventSchema = {
  type: "object",
  properties: {
    action: { type: "string" },
    enabled: { type: "boolean" },
    scope: { type: "string" },
    source: { type: "string" },
    matched: { type: "boolean" },
    excluded: { type: "boolean" },
    model: { type: "string" },
    policy: { type: "string" },
    layers: {
      type: "object",
      properties: { main: { type: "boolean" }, boost: { type: "boolean" }, capability: { type: "boolean" } },
      additionalProperties: false,
    },
    pluginVersion: { type: "string" },
    upstreamVersion: { type: "string" },
    summary: { type: "string" },
    code: { type: "string" },
  },
  required: ["action", "enabled"],
  additionalProperties: false,
}

const emptyInput = {
  type: "object",
  properties: { sessionID: { type: "string" } },
  additionalProperties: false,
}

export const PurgeRpc = {
  id: "opencode-purge",
  methods: {
    status: { input: emptyInput, output: statusOutput },
    toggle: { input: emptyInput, output: statusOutput },
    setEnabled: {
      input: {
        type: "object",
        properties: { enabled: { type: "boolean" }, sessionID: { type: "string" } },
        required: ["enabled"],
        additionalProperties: false,
      },
      output: statusOutput,
    },
    exclude: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: statusOutput,
    },
    include: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: statusOutput,
    },
    setModelPolicy: {
      input: {
        type: "object",
        properties: {
          include: { type: "array", items: { type: "string" } },
          exclude: { type: "array", items: { type: "string" } },
          sessionID: { type: "string" },
        },
        required: ["include"],
        additionalProperties: false,
      },
      output: statusOutput,
    },
    resetModelPolicy: {
      input: emptyInput,
      output: statusOutput,
    },
    setLayers: {
      input: {
        type: "object",
        properties: {
          main: { type: "boolean" },
          boost: { type: "boolean" },
          capability: { type: "boolean" },
          sessionID: { type: "string" },
        },
        additionalProperties: false,
      },
      output: statusOutput,
    },
    resetLayers: {
      input: emptyInput,
      output: statusOutput,
    },
  },
  events: {
    status: { schema: eventSchema },
  },
}

export function createRpcHandlers({ state, status, emit }) {
  const publish = (action, snap, sessionID) => {
    emit(buildEventPayload(action, snap, { sessionID }))
  }

  return {
    status: async (input) => status(input?.sessionID),

    toggle: async (input) => {
      await state.toggle()
      const snap = status(input?.sessionID)
      publish(snap.enabled ? "enabled" : "disabled", snap, input?.sessionID)
      return snap
    },

    setEnabled: async (input) => {
      await state.setEnabled(input?.enabled === true)
      const snap = status(input?.sessionID)
      publish(snap.enabled ? "enabled" : "disabled", snap, input?.sessionID)
      return snap
    },

    exclude: async (input) => {
      await state.exclude(input.sessionID)
      const snap = status(input.sessionID)
      publish("excluded", snap, input.sessionID)
      return snap
    },

    include: async (input) => {
      await state.include(input.sessionID)
      const snap = status(input.sessionID)
      publish("included", snap, input.sessionID)
      return snap
    },

    setModelPolicy: async (input) => {
      await state.setModelPolicy({ include: input.include ?? [], exclude: input.exclude ?? [] })
      const snap = status(input?.sessionID)
      publish("models", snap, input?.sessionID)
      return snap
    },

    resetModelPolicy: async (input) => {
      await state.resetModelPolicy()
      const snap = status(input?.sessionID)
      publish("models", snap, input?.sessionID)
      return snap
    },

    setLayers: async (input) => {
      await state.setLayers({ main: input?.main, boost: input?.boost, capability: input?.capability })
      const snap = status(input?.sessionID)
      publish("layers", snap, input?.sessionID)
      return snap
    },

    resetLayers: async (input) => {
      await state.resetLayers()
      const snap = status(input?.sessionID)
      publish("layers", snap, input?.sessionID)
      return snap
    },
  }
}
