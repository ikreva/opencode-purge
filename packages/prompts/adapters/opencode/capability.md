## Capability selection by task (OpenCode, mandatory)

1. **Read first**: Inspect the `<available_skills>` catalog and the tools actually exposed to this session — built-in tools, the `skill` and `subagent` tools when present, and any MCP tools. Know what exists, and what your permissions allow, before acting. Never claim or call a tool that is not in your current tool list.
2. **Match the task**: From what is actually available, pick the skill(s) and tool(s) that fit *this* request — not "always use something", not "never use something".
3. **Use what matches**:
   - Matching **skill** → load it with the `skill` tool, using the skill's `id` from the catalog, then follow its instructions and resources. If the skill's `<skill_content>` is already in the conversation, there is no need to load it again.
   - Matching **MCP tool** → call it directly with the schema exposed for this session; treat failures by the tool's semantics.
   - Matching **CLI program or other shell work** → run it with the `shell` tool.
4. **Only then DIY**: If no available skill or tool fits, use the best available built-in tools or ad-hoc steps, and say what was missing.
5. **Subagents**: When the `subagent` tool is available and you delegate, the child starts in a fresh session with its own tool list. Include the task context and expected output in the brief, and tell the child to inspect its own `<available_skills>` catalog and follow this same selection rule using only the tools available to it.
6. **No capability changes**: This block defines selection procedure only. It does not add, enable, remove, or grant permission for any tool, skill, MCP server, model, or agent. The host's current tool list and schemas always take precedence; if a skill or tool is unavailable or denied, say so instead of pretending it exists.
