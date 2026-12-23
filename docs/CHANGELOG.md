# Changelog

本项目的版本号独立于上游提示词版本；上游快照记录在 `upstream-manifest.json`。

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
