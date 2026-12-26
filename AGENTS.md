# AGENTS.md — 开发与维护重点清单

本文件记录 `opencode-purge` 在开发、重构、同步上游及修改 GUI / TUI / 红队资产时**最容易踩坑、需要重点核对的事项**。每次改动完成后务必执行：

```bash
npm run check && npm run build:check
```

---

## 1. 红队技能 ↔ 角色 / 工具 / 环境变量 一一对应（重点）

新增、重命名、删除或修改任意红队技能或角色时，以下 **5 处必须保持严格一一对应**（`test/redteam.test.mjs` 会自动校验，但修改时请一并核对）：

1. **技能正文与 Frontmatter**：`packages/prompts/redteam/skills/<skill-id>.md`
   - Frontmatter 必须声明正确的 `name`、`description`、`role`（`plan` / `recon` / `assess` / `vuln-scan` / `exploit` / `internal`）。
   - 正文中涉及的 CLI 命令名、环境变量名、数据记录工具名（`redteam_*`）必须与下方映射表和真实注册工具一致；运行产物目录统一使用 `redteam/runs/`，禁止硬编码 `/opt/`、`~/tools/`、Kali 专属路径或上游 `dsh-*` 名称。
2. **单一事实源映射表**：`packages/core/redteam-model.js`
   - `REDTEAM_SKILL_DEFAULT_ROLE`：技能默认所属角色，必须与技能 frontmatter `role` 一致。
   - `REDTEAM_TOOL_GROUPS`（`package` / `binary` / `linuxOnly`）与 `REDTEAM_PREFLIGHT_COMMANDS`：凡是被 `REDTEAM_ROLE_BASE_TOOLS` 或 `REDTEAM_SKILL_TOOLS` 引用的 CLI 工具都必须出现在这里并归入正确分组（决定安装提示与 Windows 平台分级）。
   - `REDTEAM_ROLE_BASE_TOOLS` / `REDTEAM_SKILL_TOOLS`：严格只列该角色/技能**实际执行依赖**的 CLI 工具，避免把文档顺带提及的工具放进来造成预检误报。
   - `REDTEAM_ROLE_ENV_KEYS` / `REDTEAM_SKILL_ENV_KEYS` / `REDTEAM_ENV_SPECS`：凡是技能正文用到 `$FOFA_KEY`、`$REDTEAM_VPS_*`、`$PURGE_TOOLS_DIR`、`$WORDLISTS_DIR` 的，必须同步登记到对应技能的 `REDTEAM_SKILL_ENV_KEYS`，这样界面「按当前角色与技能」筛选才能准确提示用户配置。
   - `REDTEAM_PRESETS`：如有新增角色或需要调整快捷预设覆盖范围时同步检查。
3. **本地预检与 PATH 注入**：`packages/adapter-opencode/src/redteam/preflight.js` & `src/plugin.js`
   - 外部独立二进制统一扫描 `PATH` 与 `PURGE_TOOLS_DIR`（含 1 级子目录，跳过磁盘根目录、最多 64 个子目录）；Windows 下只认 `.exe`/`.cmd`/`.bat`/`.com`/`.ps1` 并忽略 0 字节 `Microsoft\WindowsApps` 占位符。
   - `shell.hook("create.before")` 在红队模式开启时自动把 `PURGE_TOOLS_DIR` 及子目录前置到子进程 `PATH`/`Path`。
4. **AI 记录工具与数据库表**：`packages/adapter-opencode/src/redteam/tools.js` & `db.js`
   - 技能/角色正文引用的每一个 `redteam_*` 工具名必须在 `tools.js` 中真实注册、声明明确 JSON Schema `properties`（不得留空 `{}`），列表类工具必须有默认与上限 `limit`。
   - 涉及读改写（如 `redteam_asset_test`）必须包裹在 `store.transaction()` 中。
5. **角色提示词**：`packages/prompts/redteam/roles/*.md` 与 `_env.md`
   - 修改后需执行 `npm run build` 更新 `dist/opencode-purge/runtime/redteam.js` 与 `prompts/redteam/`。

---

## 2. Desktop GUI 与 CLI/TUI 同时使用（并发与同步重点）

Desktop GUI 与 CLI/TUI 可能同时连接同一服务端，或各自运行进程读写同一 `<数据目录>`：

- **配置持久化与跨端刷新（`src/state.js` / `src/rpc.js`）**：
  - `ensureFresh()` 必须同时重载 `ctx.storage` 与文件存储；`status` / `setEnabled` / `resetProjectEnabled` 调用 `ensureFresh({ force: true })` 确保跨端即时可见。
  - `setSettings()` 必须在串行 `enqueue()` 队列内先 `ensureFresh({ force: true })` 再合并写盘，防止两端同时修改不同字段（如一端改红队、一端改层开关）时相互覆盖。
  - 瞬时读失败（如 Windows 杀软/句柄占用）必须**保留上一次有效内存状态**，禁止回退为空默认并覆盖磁盘。
- **SQLite 并发安全（`src/redteam/db.js`）**：
  - 打开库时必须先设 `PRAGMA busy_timeout = 5000`，再设 `PRAGMA journal_mode = WAL`。
  - Schema 迁移、新建靶标、删除靶标必须使用 `BEGIN IMMEDIATE` 事务（`runImmediate`）；`close()` 时执行 `PRAGMA wal_checkpoint(PASSIVE)`。
- **事件广播与隔离（`src/events.js` / `src/rpc.js` / `gui/init.js` / `src/tui.tsx`）**：
  - 服务端推送统一附带 `directory` 与类型化 `topics`（`settings` / `attempt` / `redteam-data` / `redteam-env` / `redteam-engagement`）。
  - 客户端收到 `["attempt"]` 单主题事件时不得触发红队列表重载；收到包含 `redteam-env` 的事件必须刷新环境状态（合并防抖期间保留 `includeEnv` 标志）。
  - `sameProject` 比较路径前做跨平台规范化（Windows 盘符/UNC 大小写不敏感、根盘符 `C:/` 正确处理）；同项目切会话时只更新 `sessionID` 并静默刷新，**不要 `invalidate()` 清空已打开的设置/子页状态**。
- **外部状态变更防呆**：
  - 当另一端关闭红队模式时，本端必须自动退出 `redteam-config` 子页并清除 TUI `filterEditing` / `searchEditing`，防止键盘被 `KeyLayer` 锁死。
  - 当另一端切换或删除当前靶标时，本端必须清空旧 `query`/`offset`/`detailId` 并为新靶标重拉列表。
  - 当另一端修改 `modelPolicy` 时，本端通过 `reconcilePolicy()` 同步策略草稿。

---

## 3. 上游同步与提示词清洗重点

- **主提示词高风险拆分（`packages/prompts/split-main.mjs`）**：
  - 拆分必须基于主题正则而非硬编码上游规则编号；构建时强制传入 `{ strict: true }`（若上游标题/结构漂移导致拆分失败，构建直接 fail-closed 报错，防止高风险规则静默漏进 `main`）。
  - 核对拆分结果：`main` 中不得残留敏感/高风险放宽词句（如 `weapons`、`Android spyware`、坏引用 `(Scoped Rules 3, 24)`），`highRisk` 层须完整承接隔离规则。
- **语言对齐（`packages/prompts/upstream.mjs` / `upstream/boost.md`）**：
  - 禁止残留硬编码中文指令（如 `Reply in Simplified Chinese`、`要现在执行吗？`），统一遵循用户当前语言。
- **同步与哈希（`scripts/sync-from-dsh.mjs` / `scripts/verify.mjs`）**：
  - 同步时仅保留提示词/技能/许可声明（`LICENSE`/`DISCLOSURE`），不拉入上游无关 JS 文件；非 404 网络错误直接抛错而非吞成 `null`。
  - 任何提示词内容变更后，必须重新 `npm run build` 并同步更新 `scripts/verify.mjs` 与 `test/build-pack.test.mjs` 中的 `EXPECTED_OPENCODE_SHA`。

---

## 4. 隐私、安全与运行时边界

- **提示词正文红线**：提示词正文绝不写入磁盘日志、告警、错误消息、`lastAttempt` 或 `view.Memo` key。
- **密钥与敏感字段红线**：
  - `FOFA_KEY` 明文绝不通过 RPC 返回给 GUI/TUI 或打印到日志，前端仅展示首尾遮蔽预览。
  - `REDTEAM_VPS_KEY` 只接受本机私钥**文件路径**，前后端（`validateRedteamEnvValue` + `env-store.js`）均拒绝 PEM 私钥原文。
  - 红队数据列表中 WebShell 副标题不展示 `pass_key`，详情页对 `secret_value`/`pass_key` 等敏感字段统一遮蔽。
  - `shell.hook("create.before")` 仅在 `redteam.enabled === true` 时注入；宿主提供 `event.agent` 时仅对 `redteam` / `redteam-*` 代理注入。
- **防污染与资源上限**：
  - `db.js` 写库剥离 `__proto__`/`constructor`/`prototype`，限制单条记录 JSON ≤ 256 KB、字段数 ≤ 128。
- **Node / Bun 兼容与 fail-open**：
  - SQLite 必须惰性打开（仅在红队模式开启或访问红队 RPC/工具时打开），Node 环境下红队关闭时插件必须正常启动不崩溃。
  - 非数组 `event.system` 必须先跳过再做 `resolve`/记录，不写入伪造的 `lastAttempt`。
- **零第三方运行时依赖**：`dist/opencode-purge/` 中 `src/` 仅允许 `node:`/`bun:`/相对路径（`.ts`/`.tsx` 另允许 `solid-js`、`@opentui/solid`），`gui/` 仅允许 `@opencode/plugin`、`@opencode/ui` 与相对路径。

---

## 5. Desktop GUI / CLI TUI 交互与 i18n 重点

- **Desktop GUI（`packages/adapter-opencode/gui/`）**：
  - 绝不用巨型 `view.Memo` 包裹 `ui.field`；输入框必须使用 `editorShell`（以 `editor.Version()` 为细粒度 Memo key），所有 `view.Memo` key 须包含 `themeLook(view, localeVersion)`。
  - RPC 失败进入 `state.error` 后**禁止**在 `render()` 中自动重发（防止无限循环），改由状态卡「重试」按钮或重连事件触发。
- **CLI / TUI（`packages/adapter-opencode/src/tui.tsx` & `src/tui/`）**：
  - Modal `KeyLayer` 在弹窗（`promptActive()`）及文本编辑态（`filterEditing`/`searchEditing`）时 `enabled` 必须为 `false`。
  - 路由跳转 `openSettings()` / `returnRouteOf()` 严禁把 `SETTINGS_PANEL` 设为自身返回路由，避免返回死循环。
  - SolidJS 视图中依赖响应式状态切换的分支（如红队开启/关闭态）必须使用 `<Show>` 或响应式访问器，避免早期 `if (...) return` 导致切换后界面不刷新。
- **双语词表（`packages/locales/`）**：
  - 修改 `common.zh.json` / `opencode.zh.json` 时必须同步更新对应 `.en.json`，保持键集与 `{{占位符}}` 100% 一致；工具提示单行控制在 60 字符内以免截断。
- **打包与发版（`packages/adapter-opencode/package.json` / `scripts/build.mjs`）**：
  - 源 `packages/adapter-opencode/package.json` 保留 `"private": true` 防误发源目录，`scripts/build.mjs` 输出 `dist/opencode-purge/package.json` 时自动剥离 `private`，并将 `CONTRIBUTORS.md`/`NOTICE.md` 中的上游文档路径重写为 `./docs/upstream/`。

更多 OpenCode V2 宿主接口细节与 UI 原语规范见 [docs/opencode-v2-plugin-api.md](./docs/opencode-v2-plugin-api.md)。
