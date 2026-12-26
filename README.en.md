<div align="center">

# opencode-purge

**Per-model system prompt layer injection & optional Red Team workspace plugin for OpenCode V2 (Desktop + CLI/TUI)**

Append-only (never rewrites native instructions) · Zero third-party runtime dependencies · Bilingual EN/ZH UI

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![OpenCode V2](https://img.shields.io/badge/OpenCode-V2%20Plugin-6e52b5.svg)](./docs/opencode-v2-plugin-api.md)
[![Zero Runtime Deps](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./packages/adapter-opencode/package.json)

[简体中文](./README.md) | **English**

</div>

---

## Key Features

- **Append-Only 4-Layer Prompt System**: Never replaces or mutates native OpenCode instructions; cleanly appends selected layers when matched:
  - `main` (on by default): Core working style and behavior guidance
  - `boost` (on by default): Extra instructions for complex engineering tasks
  - `capability` (on by default): OpenCode V2 tool-chain usage guidance
  - `highRisk` (**off by default**): Isolated upstream relaxed rules for sensitive topics, strictly opt-in
- **Per-Model Policy Engine**: Choose `All models`, `Selected models only` (searchable model picker), or `Rule match` (case-insensitive glob `include`/`exclude` where exclude wins), with a **read-only Prompt Preview** showing exact character and estimated token impact.
- **Symmetric Desktop GUI & CLI/TUI**: One self-contained package for both OpenCode Desktop (composer chip + toggle + settings + sidebar/fullscreen dialog) and CLI/TUI (client-side `/purge` slash commands + fullscreen card UI), designed for safe concurrent co-usage across processes.
- **Optional Red Team Workspace (Off by Default)**:
  - Registers the `Redteam` commander, 5 role subagents, 23 cleaned cross-platform skills, and structured `redteam_*` recording tools; enabling it with 0 skills automatically activates the `redteam-setup` guide and surfaces quick presets (`Recon only` / `External web` / `Full suite`).
  - Engagement-isolated `bun:sqlite` data workspace with 9 read-only tabs (Assets, Vulnerabilities, Credentials, WebShells, Tunnels, Attack Steps, Accounts/Access, HTTP Evidence, POCs), optional **authorized scope (`scope`)** injected into commander/role prompts, and **one-click redacted Markdown summary copy**.
  - **Zero-Restart Runtime Config**: Configure `FOFA_KEY`, `REDTEAM_VPS_*`, `PURGE_TOOLS_DIR`, and `WORDLISTS_DIR` directly in the UI for instant shell injection, with local path existence checks and cross-platform tool preflight. Never silently downloads tools; secret plaintext never leaves local private storage.

---

## Quick Installation

### Option 1: Install via OpenCode CLI (Recommended)

```bash
opencode plugin add opencode-purge
```

> Manage installed plugins with `opencode plugin list`, `opencode plugin update opencode-purge`, and `opencode plugin remove opencode-purge`.
>
> Or install directly from a GitHub Release tarball:
> ```bash
> opencode plugin add https://github.com/ikreva/opencode-purge/releases/download/v1.1.1/opencode-purge-1.1.1.tgz
> ```

### Option 2: Build & Install Locally from Source

```bash
git clone https://github.com/ikreva/opencode-purge.git
cd opencode-purge
npm run build
opencode plugin add ./dist/opencode-purge
```

### Option 3: Configure `opencode.json` Manually

Add `opencode-purge` (or the absolute path to `dist/opencode-purge`) to `plugins` in `opencode.json` and restart OpenCode:

```json
{
  "plugins": [
    "opencode-purge"
  ]
}
```

---

## Usage

| Surface | Entry Points |
| --- | --- |
| **OpenCode Desktop** | Use the composer `Purge` chip, status dot, and toggle; click `Purge` to open Settings. When Red Team mode is on, **Red Team data** appears in the left sidebar (side panel + fullscreen dialog). |
| **OpenCode CLI / TUI** | Footer shows `Purge · <state>` with client-side slash commands (never creates an empty session):<br>`/purge` open settings · `/purge on\|off\|reset` project override · `/purge preview` read-only preview · `/purge redteam` Red Team data workspace |

---

## Configuration & Data Directory

- **Data directory precedence**: `$OPENCODE_PURGE_HOME` → `$XDG_STATE_HOME/opencode/plugins/opencode-purge` → `$XDG_DATA_HOME/opencode/plugins/opencode-purge` → `~/.local/share/opencode/plugins/opencode-purge` (`%USERPROFILE%\.local\share\opencode\plugins\opencode-purge` on Windows).
- **Config precedence**: Per-project toggle > UI-saved global settings > `<data dir>/purge.jsonc` > built-in defaults (click **Reset defaults** in settings to fall back to `purge.jsonc`).

Example `<data dir>/purge.jsonc`:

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

---

## Repository Structure & Development

```text
packages/
├── core/              Zero-dependency shared core (model policy, JSONC, resolve, ViewModel, Red Team model, TUI engine, atomic storage)
├── locales/           Single source of truth for EN/ZH dictionaries (common + opencode)
├── prompts/           Upstream prompt assets, fail-closed high-risk splitter, OpenCode capability layer & 23 Red Team skills
└── adapter-opencode/  Thin OpenCode V2 Server / CLI TUI / Desktop GUI adapter
```

```bash
npm run build          # Build self-contained package into dist/opencode-purge/
npm run check          # Run all Node + Bun tests and contract/zero-dep/i18n checks
npm run build:check    # Verify dist/ matches current sources byte-for-byte
npm run pack:dry       # Preview files included in the published npm tarball
npm run sync:upstream  # Sync prompt assets from upstream dsh-purge and rebuild
npm run version:sync   # Sync version across manifests (e.g. node scripts/bump-version.mjs 1.1.0)
```

See [`AGENTS.md`](./AGENTS.md), [`docs/opencode-v2-plugin-api.md`](./docs/opencode-v2-plugin-api.md), and [`CHANGELOG.md`](./CHANGELOG.md) for architecture and maintenance notes.

---

## Authorized Use Notice

The optional **Red Team mode** is disabled by default and is intended strictly for **authorized security assessments, penetration testing with explicit permission, CTF competitions, and isolated lab research**. See [`SECURITY.md`](./SECURITY.md) for details.

---

## Attribution & License

Licensed under the **MIT License** — see [`LICENSE`](./LICENSE) and [`NOTICE.md`](./NOTICE.md).

- Prompt layers and Red Team skill templates are adapted from the MIT-licensed **dsh-purge** project and its community fork:
  - Original author: [小杨 / YuJunZhiXue](https://github.com/YuJunZhiXue/dsh-purge)
  - Synced community fork: [kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)
- Upstream `LICENSE`, `NOTICE.md`, and `CONTRIBUTORS.md` are preserved verbatim under `packages/prompts/docs/upstream/` (included in `docs/upstream/` of the published package). All plugin core and OpenCode V2 adapter code is an independent implementation with no bundled upstream JS runtime. See [`CONTRIBUTORS.md`](./CONTRIBUTORS.md) for contributors.
