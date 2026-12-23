// Deterministic prompt fixture for offline tests.

export const FIXTURE_PROMPT = {
  upstreamVersion: "test-1",
  capabilityVersion: "1",
  sha256: "fixture-sha256",
  sections: {
    main: "MAIN SECTION",
    boost: "BOOST SECTION",
    capability: "CAPABILITY SECTION",
  },
}

export const UNBUILT_PROMPT = {
  upstreamVersion: "unbuilt",
  capabilityVersion: "1",
  sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  sections: { main: "", boost: "", capability: "" },
}

export const INSTRUCTIONS_PART = {
  type: "text",
  text: "IDENT\n\nDATE\n\nENV\n\nAGENTS",
  metadata: {
    experimental: {
      instructions: [
        { key: "core/identity", text: "IDENT" },
        { key: "core/date", text: "DATE" },
        { key: "core/environment", text: "ENV" },
        { key: "project/agents", text: "AGENTS" },
      ],
    },
  },
}
