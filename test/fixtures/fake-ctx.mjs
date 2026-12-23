// Minimal fake of the OpenCode V2 plugin context used by offline tests.
// Only the surfaces the plugin touches are implemented.

import path from "node:path"

export function createFakeCtx(overrides = {}) {
  const directory = overrides.directory ?? path.resolve(process.cwd(), ".tmp-opencode-purge-test")
  const store = new Map()
  const model = overrides.model ?? { providerID: "deepseek", id: "deepseek-chat" }

  const ctx = {
    app: { version: "2.6.7" },
    location: {
      directory,
      workspaceID: undefined,
      project: { id: overrides.projectID ?? "prj_test", directory, canonical: directory },
    },
    options: overrides.options ?? {},
    storage: {
      async get(key) {
        return store.get(key)
      },
      async set(key, value) {
        store.set(key, structuredClone(value))
      },
      async remove(key) {
        store.delete(key)
      },
      async scan() {
        return { entries: [...store].map(([key, value]) => ({ key, value })) }
      },
    },
    session: {
      _hooks: new Map(),
      async hook(name, callback) {
        this._hooks.set(name, callback)
        return {
          dispose: async () => {
            this._hooks.delete(name)
          },
        }
      },
      async get({ sessionID }) {
        return { id: sessionID, location: ctx.location, model }
      },
    },
    command: {
      _list: overrides.commands ?? [],
      _added: [],
      async list() {
        return { data: [...this._list, ...this._added] }
      },
      async transform(callback) {
        callback({
          add: (definition) => {
            this._added.push(definition)
          },
        })
        return { dispose: async () => {} }
      },
    },
    rpc: {
      _def: null,
      _handlers: null,
      events: [],
      async register(definition, handlers) {
        this._def = definition
        this._handlers = handlers
        return {
          dispose: async () => {},
          events: {
            emit: async (name, data) => {
              this.events.push({ name, data })
            },
          },
        }
      },
    },
    permission: {
      async assert() {},
    },
  }

  return { ctx, store, directory, model }
}

export async function fireContext(ctx, event = {}) {
  const hook = ctx.session._hooks.get("context")
  if (!hook) throw new Error("context hook was not registered")
  const full = {
    sessionID: "ses_1234567890abcdef",
    agent: "build",
    model: { providerID: "deepseek", id: "deepseek-chat" },
    system: [{ type: "text", text: "native" }],
    messages: [],
    tools: {},
    options: {},
    ...event,
  }
  await hook(full)
  return full
}

export async function runCommand(ctx, text, sessionID = "ses_1234567890abcdef") {
  const command = ctx.command._added[0]
  if (!command) throw new Error("command was not registered")
  await command.execute({ sessionID, prompt: { text }, delivery: "steer" })
  return command
}

export async function callRpc(ctx, method, input = {}) {
  const handler = ctx.rpc._handlers?.[method]
  if (!handler) throw new Error(`rpc method not registered: ${method}`)
  return handler(input, {
    signal: new AbortController().signal,
    error: (type, message, data) => ({ type, message, data }),
  })
}
