// OpenCode V2 server plugin entry.
// Runtime code imports no third-party packages: Plugin.define is an identity
// helper, so the default export is a plain { id, setup } object.

import pkg from "../package.json" with { type: "json" }
import * as runtimePrompt from "../runtime/default-prompt.js"
import * as runtimeRedteam from "../runtime/redteam.js"
import { createPlugin } from "./plugin.js"

export default createPlugin({
  version: pkg.version,
  prompt: {
    upstreamVersion: runtimePrompt.UPSTREAM_VERSION,
    sections: runtimePrompt.SECTIONS,
  },
  redteam: {
    skills: runtimeRedteam.SKILLS,
    rolePrompts: runtimeRedteam.ROLE_PROMPTS,
  },
})
