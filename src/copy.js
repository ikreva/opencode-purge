// Stable error codes shared by the server, the GUI and the docs.

export const ERRORS = Object.freeze({
  E_CONFIG_INVALID: "Configuration is invalid; defaults were used.",
  E_STATE_CORRUPT: "State was corrupted and has been reset.",
  E_STATE_UNWRITABLE: "State directory is not writable; running in memory only.",
  E_HOOK_UNAVAILABLE: "This OpenCode version does not support the required hook.",
  E_MODEL_UNMATCHED: "The current model is not matched by the model policy; nothing was injected.",
  E_SESSION_LOCATION: "The session belongs to another project.",
  E_RPC_UNAVAILABLE: "The server RPC is unavailable; badge data cannot be loaded.",
  E_PROMPT_UNBUILT: "The upstream prompt has not been built yet. Run npm run build:prompt.",
  E_BAD_COMMAND: "Unknown command.",
  E_BAD_ARGUMENT: "Invalid arguments.",
  E_INTERNAL: "Internal error.",
})

export function errorMessage(code) {
  return ERRORS[code] ?? ERRORS.E_INTERNAL
}
