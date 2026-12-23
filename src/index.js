// OpenCode V2 server plugin entry.
// Runtime code imports no packages: Plugin.define is an identity helper, so the
// default export is a plain { id, setup } object.

import pkg from "../package.json" with { type: "json" }
import * as runtimePrompt from "../runtime/default-prompt.js"
import { createPlugin } from "./plugin.js"

export default createPlugin({
  version: pkg.version,
  prompt: {
    upstreamVersion: runtimePrompt.UPSTREAM_VERSION,
    capabilityVersion: runtimePrompt.CAPABILITY_VERSION,
    sha256: runtimePrompt.SHA256,
    sections: runtimePrompt.SECTIONS,
  },
})
