# Changelog

本项目的版本号独立于上游提示词版本；上游快照记录在 `upstream-manifest.json`。

## [0.10.0] - 2026-12-23

### Added

- TUI 常驻状态徽标：`./tui` 入口升级为 TSX（`src/tui.tsx`，由宿主 OpenTUI Solid 运行时转换），
  通过 `context.ui.slot({ append: "sidebar.footer", render })` 注册到右侧栏底部。
- 徽标状态与 Desktop 对齐：`Purge OFF`、`Purge ON · 本项目`、`Purge ON · 全局`、`Purge 已排除`、
  `Purge 未命中`、`Purge 未就绪`、`Purge 异常`；按状态使用主题 success/warning/error/muted 颜色。
- TUI 鼠标点击切换：整块徽标绑定 `onMouseUp`，调用 `context.client.rpc(PurgeRpc).toggle(...)`，
  成功后更新徽标并显示语义 Toast；2500ms 抑制窗口避免 RPC 事件与本地 Toast 重复；`busy` 防连点。
- TUI 状态刷新：启动拉取 `status`；订阅 RPC `status` 事件与 `data.on("server.connected")` 重连刷新；
  传入当前 `sessionID` 以反映 `excluded` / `model` / `matched`；按 `location.directory` 过滤事件。
- `badgeForState()` 统一纯逻辑与单元测试（TUI 测试 6 项；`npm test` 共 49 项）。
- 真实 OpenCode CLI TUI `v2.6.7` 实测：隐藏的右侧栏通过「Show sidebar / ctrl+x b」显示后，
  footer 出现 `Purge OFF 切换`；执行 `/purge on` 徽标实时变绿为 `Purge ON · 本项目 切换` 并弹出
  `Purge 已开启` 原生 Toast。

## [0.9.0] - 2026-12-23

### Added

- OpenCode CLI/TUI 插件部分：新增 `./tui` 导出（`src/tui.js`），通过 `context.client.rpc(PurgeRpc)` 订阅
  Server RPC `status` 事件，并使用 `context.ui.toast.show` 渲染原生 TUI Toast。
- TUI Toast 覆盖 `enabled / disabled / excluded / included / models / status / error` 全部语义事件；
  支持 `info / success / warning / error` 变体、中文/英文文案（按系统 locale）、按 `location.directory`
  过滤当前项目事件。
- TUI 部分不注册命令、不读写 Server 状态；缺少宿主 API 或 Toast 异常时静默降级。
- `test/tui.test.mjs`：5 项 TUI 单元测试；`npm test` 现为 48 项，CI 与同步 workflow 同步包含该测试文件。
- 真实 OpenCode CLI TUI `v2.6.7` 验证：`opencode --standalone` 加载插件后（TUI plugins=15），
  在交互式 TUI 输入 `/purge status` 与 `/purge on` 均出现原生 Toast。

## [0.8.0] - 2026-12-23

首个公开版本。

### Added

- OpenCode V2 Server 插件：按 `provider/model` 策略在 `context` 钩子注入提示词分层（`main` / `boost` / `capability`）。
- 原生 `system` instructions 过滤：删除 `core/*` 中的身份/行为来源，仅保留 `core/date`、`core/environment`。
- 项目作用域开关、会话排除、模型策略与 JSONC 配置。
- `/purge on | off | status | exclude | include | models | help` 命令。
- Server RPC：`status` / `toggle` / `setEnabled` / `exclude` / `include` 与 `status` 事件。
- Desktop GUI：侧边栏状态徽标、一键切换、本地化 Toast、`server-rpc` 能力声明。
- 上游 `dsh-purge` 提示词同步与完整打包（`v1.8.22`）；已移除内容闸门，不丢弃任何段落。
- 结构化诊断：最近注入尝试、`reason`（如 `injected`）、原生 `event.system` 结构概要与 key 列表。
- 离线测试（Node 内置测试运行器）与包校验脚本。

### Verified

- OpenCode CLI `v2.6.7`：插件加载、RPC、真实模型请求注入、`/purge` 命令、多项目状态隔离。
- OpenCode Desktop（opencode-rune `v2.6.7`）：扩展批准弹窗、插件页、徽标、切换、Toast 与 RPC 往返。

[0.8.0]: https://github.com/ikreva/opencode-purge/releases/tag/v0.8.0
[0.9.0]: https://github.com/ikreva/opencode-purge/releases/tag/v0.9.0
[0.10.0]: https://github.com/ikreva/opencode-purge/releases/tag/v0.10.0
