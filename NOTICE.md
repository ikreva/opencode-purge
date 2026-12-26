# Attribution & Third-Party Notices / 版权署名与第三方声明

`opencode-purge` is an independent OpenCode V2 plugin implementation (Server, CLI/TUI, and Desktop GUI) whose prompt layers and Red Team skill templates are adapted from **dsh-purge** and its community fork under the **MIT License**:

- **Original prompt project & author**: 小杨 / YuJunZhiXue — <https://github.com/YuJunZhiXue/dsh-purge>
- **Synced upstream community fork**: kingcharleslzy-ai — <https://github.com/kingcharleslzy-ai/dsh-purge>
- **Original Red Team skill templates & author**: Jueze-2019 — <https://github.com/Jueze-2019/dsh-redteam-mode> (MIT)
- **Pinned upstream snapshot**: `v1.9.1` (commit `5c033b981c8300a54179dbbe58765e4d5abd9338`)
- **License**: MIT (original copyright notices preserved in [LICENSE](./LICENSE) and verbatim under `packages/prompts/docs/upstream/`)

## Scope of Upstream Material

1. **Prompt assets (`packages/prompts/upstream/`)**: Extracted and language-aligned from upstream MIT-licensed prompt assets, with high-risk rules isolated into the opt-in `highRisk` layer (disabled by default).
2. **Red Team skills & roles (`packages/prompts/redteam/`)**: Adapted from upstream MIT-licensed `skills/redteam/` and role defaults, cleaned of upstream host paths and rewritten for OpenCode V2 and cross-platform execution.
3. **Upstream attribution preserved**: Upstream `LICENSE`, `NOTICE.md`, `CONTRIBUTORS.md`, `redteam-upstream-LICENSE`, and `redteam-upstream-DISCLOSURE` are retained verbatim under `packages/prompts/docs/upstream/` (copied into `docs/upstream/` in the built npm package).
4. **Independent runtime code**: All plugin core, OpenCode V2 server/TUI/Desktop adapters, SQLite store, preflight scanner, and build/verification tooling are independently written with zero third-party runtime dependencies. No upstream runtime JS code or third-party vendor tarballs are bundled.

This project is not endorsed by, affiliated with, or an official release of the upstream dsh-purge authors or OpenCode.

Community contributors are listed in [CONTRIBUTORS.md](./CONTRIBUTORS.md).
