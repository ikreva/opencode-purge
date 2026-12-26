# opencode-purge

[简体中文](./README.md) | **English**

Per-model system prompt layer injection & optional Red Team workspace plugin for OpenCode V2 (Desktop + CLI/TUI). **Append-only (never rewrites native instructions), zero third-party runtime dependencies.**

## Installation

Install with the OpenCode CLI (recommended):

```bash
opencode plugin add opencode-purge
```

Or add `opencode-purge` to `plugins` in `opencode.json` and restart OpenCode:

```json
{
  "plugins": [
    "opencode-purge"
  ]
}
```

## Features

- **Four prompt layers**: `main` (on), `boost` (on), `capability` (on), and `highRisk` (**off by default**, opt-in).
- **OpenCode Desktop**: Composer `Purge` chip, status dot, toggle, and Settings page; when Red Team mode is enabled, **Red Team data** appears in the sidebar (side panel + fullscreen dialog).
- **OpenCode CLI / TUI**: Footer status badge plus client-side slash commands (never creates an empty session):
  - `/purge` — open fullscreen settings
  - `/purge on | off | reset` — enable / disable / clear project override
  - `/purge preview` — open read-only prompt preview
  - `/purge redteam` — open Red Team data & environment status
- **Optional Red Team mode (off by default)**:
  - Registers the `Redteam` commander, 5 role subagents, and 23 cross-platform skills; auto-enables `redteam-setup` on first enable with quick presets.
  - Engagement-isolated `bun:sqlite` store with optional authorized `scope` injected into agent prompts, 9 read-only data tabs, and one-click redacted Markdown summary export.
  - Zero-restart inline runtime config (`FOFA_KEY`, `REDTEAM_VPS_*`, `PURGE_TOOLS_DIR`, `WORDLISTS_DIR`) with path existence checks.

## Config (`<data dir>/purge.jsonc`)

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/ikreva/opencode-purge/main/schema/purge.schema.json",
  "defaultEnabled": true,
  "layers": { "main": true, "highRisk": false, "boost": true, "capability": true },
  "modelPolicy": { "include": ["*"], "exclude": [] },
  "redteam": {
    "enabled": false,
    "roles": { "recon": true, "assess": true, "vuln-scan": true, "exploit": true, "internal": true },
    "skills": {}
  }
}
```

- **Data directory**: `$OPENCODE_PURGE_HOME` → `$XDG_STATE_HOME/opencode/plugins/opencode-purge` → `$XDG_DATA_HOME/opencode/plugins/opencode-purge` → `~/.local/share/opencode/plugins/opencode-purge`.
- **Precedence**: project override > UI-saved global settings > `purge.jsonc` > built-in defaults.

## License & Attribution

- Red Team mode is strictly for authorized security testing and research.
- MIT License — see `LICENSE`, `NOTICE.md`, `CONTRIBUTORS.md`, and `docs/upstream/`.
