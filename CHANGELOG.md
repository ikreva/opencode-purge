# Changelog

All notable changes to `opencode-purge` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2026-12-27

### Added
- Synced upstream manifest to `dsh-purge` `v1.9.1` (`5c033b981c83`), preserving verbatim `redteam-upstream-LICENSE` (MIT, Jueze-2019) and `redteam-upstream-DISCLOSURE` (npm dual-use compliance notice) under `docs/upstream/`.
- Added Jueze-2019 (`dsh-redteam-mode`, MIT) attribution to `NOTICE.md` and `CONTRIBUTORS.md`.

### Changed
- Switched GitHub Actions release workflow to keyless npm OIDC Trusted Publishing with Sigstore provenance.

## [1.1.0] - 2026-12-27

Initial public open-source release of `opencode-purge` for OpenCode V2 (CLI/TUI + Desktop GUI).

### Highlights
- **Append-only 4-layer prompt injection**: `main`, `boost`, `capability` (enabled by default) and opt-in `highRisk` (disabled by default, fail-closed topic-based split from upstream `dsh-purge` `v1.8.27`), with zero modification to native OpenCode instructions.
- **Per-model policy engine**: Supports `All models`, `Selected models only` (searchable picker), and `Rule match` (glob `include`/`exclude` with exclude precedence), plus live read-only prompt preview with token/character counts.
- **Symmetric Desktop GUI & CLI/TUI**: Full parity across OpenCode Desktop (`@opencode/ui` Rune plugin) and OpenCode CLI/TUI (SolidJS + OpenTUI), bilingual Chinese/English i18n, and safe concurrent Desktop + CLI/TUI co-usage (serialized config merges, SQLite WAL + `busy_timeout`, typed event topics).
- **Optional Red Team workspace (off by default)**:
  - `Redteam` commander + 5 role subagents + 23 cleaned cross-platform skills + 4 quick presets + auto-enabled `redteam-setup` onboarding guide.
  - Engagement-isolated `bun:sqlite` database (schema v2) with optional **authorized scope (`scope`)** injected into commander and subagent prompts.
  - Read-only Red Team Data workspace with 9 tabs (Assets, Vulnerabilities, Credentials, WebShells, Tunnels, Attack Steps, Accounts/Access, HTTP Evidence, POCs), one-click **Copy Markdown summary** & **Copy item** (automatic secret masking).
  - Zero-restart inline runtime config (`FOFA_KEY`, `REDTEAM_VPS_*`, `PURGE_TOOLS_DIR`, `WORDLISTS_DIR`) with hot `shell.hook("create.before")` injection, local path existence checks, and cross-platform tool preflight (including Windows `winget`/`scoop` `python3` alias support and `WindowsApps` stub filtering).
- **Zero third-party runtime dependencies**: Self-contained built package `dist/opencode-purge/` verified by automated Node + Bun test suites and contract checks.
