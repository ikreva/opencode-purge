# 命令参考

OpenCode 会话内可直接输入 `/purge` 命令。命令优先注册为 `purge`；
如果该名称已被其他命令占用，则自动回退为 `opencode-purge`。

## 语法

```text
/purge                              等同 /purge status
/purge on | apply
/purge off | revert
/purge status [--json]
/purge exclude | include
/purge models [list | all | none | reset | only <id...> | set <id...> | add <id...> | remove <id...>]
/purge help | -h | --help
```

参数以空白或逗号分隔；`<id>` 为模型策略中的 glob 字符串（例如 `deepseek/*`）。

## 命令说明

| 命令 | 行为 |
|---|---|
| `/purge` / `/purge status` | 发布当前状态事件；Desktop 显示状态 Toast |
| `/purge status --json` | 额外把状态快照 JSON 写入服务端日志（`status-json`），**不是**把 JSON 发到聊天内容 |
| `/purge on` / `apply` | 当前项目写入显式 `enabled=true`，`source=project` |
| `/purge off` / `revert` | 当前项目写入显式 `enabled=false`；下一条请求恢复原生提示词 |
| `/purge exclude` | 把当前会话加入 `excludeSessions`，不再向该会话注入 |
| `/purge include` | 把当前会话从 `excludeSessions` 移除 |
| `/purge models` / `list` | 报告当前策略（等价于 status 事件） |
| `/purge models all` | 项目策略覆盖为 `{ include: ["*"], exclude: [] }` |
| `/purge models none` | 项目策略覆盖为 `{ include: [], exclude: [] }` |
| `/purge models only <id...>` / `set` | 用给定的包含 glob 列表**替换** `include` |
| `/purge models add <id...>` | 向现有 `include` 追加 glob（去重） |
| `/purge models remove <id...>` | 从 `include` 移除完全相同字符串的 glob |
| `/purge models reset` | 清除项目级策略覆盖，回落到配置值 |
| `/purge help` | 在日志写入帮助文本并发布 status 事件 |

未知操作 → `E_BAD_COMMAND`；`models only/add/remove` 缺少参数 → `E_BAD_ARGUMENT`；
会话不属于当前项目 → `E_SESSION_LOCATION`。

## 模型策略示例

```text
/purge models only agent-plan/deepseek-v4.1-flash-1214
/purge models add openai/* deepseek/*
/purge models remove openai/*
/purge models none
/purge models all
/purge models reset
```

`/purge models ...` 只覆盖当前项目的状态；`reset` 清除覆盖后使用 `purge.jsonc` / `ctx.options`
中的 `modelPolicy`。通配符 `*` 匹配任意字符（包括 `/`），`?` 匹配单个字符，匹配不区分大小写。

## 事件与反馈

- 每次命令执行后发布 RPC 事件 `rpc.opencode-purge.status`，Action 包括：
  `enabled`、`disabled`、`excluded`、`included`、`models`、`layers`、`status`、`error`
- Desktop 根据事件里的语义字段本地化 Toast，不依赖服务端文案
- CLI/TUI 由 `./tui` 插件部分订阅同一 RPC 事件并用 `context.ui.toast.show` 显示原生 Toast；
  右侧栏底部显示 `⚙` 状态入口，**点击打开 Purge 设置面板**；`/purge-settings`（或命令面板
  `Purge 设置`）是键盘入口。Desktop 主左侧栏提供左对齐的盾牌图标入口 `Purge 设置`（`sidebar.section`），
  footer 保留 `切换` 快速按钮；点击左侧入口或设置侧栏 Purge 页打开设置
- TUI/Desktop 设置页里可操作：开/关项目、排除/恢复会话、模型策略预设（全部/不命中/恢复默认）、
  `main`/`boost`/`capability` 提示词层开关与恢复默认；底层调用 Server RPC
  `setEnabled` / `exclude` / `include` / `setModelPolicy` / `resetModelPolicy` / `setLayers` /
  `resetLayers`，与 `/purge` 共用同一项目状态。界面说明见 [SETTINGS-PLAN.md](./SETTINGS-PLAN.md)
- 状态由项目决定：项目显式值优先；未设置时回落到 `defaultEnabled`
- 所有命令只影响当前项目，不修改原生 system 提示词文件

## 相关文档

- [配置说明](./CONFIGURATION.md)
- [模型策略](./MODELS.md)
- [故障排查](./TROUBLESHOOTING.md)
- [完整行为规格](./SPEC.md)
