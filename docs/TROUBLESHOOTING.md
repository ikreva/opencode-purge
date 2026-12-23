# 故障排查

以下问题基于 OpenCode CLI / Desktop `v2.6.7` 实测。

## 1. `opencode plugin add ./opencode-purge` 报错

```text
Error: Plugin target must be an npm registry package or Git package specifier
```

**原因**：CLI 的 `plugin add` 只接受 npm registry 包或 Git spec，不接受本地目录。

**处理**：

- GitHub 安装：`opencode plugin add github:ikreva/opencode-purge#main`
- 本地源码：编辑全局 `~/.config/opencode/opencode.json`，在 `plugins` 数组加入目录绝对路径或
  `file://` URL（见 [INSTALL.md](./INSTALL.md)）
- 另请确认不在仓库目录内误写成 `./opencode-purge/opencode-purge`

## 2. 冷启动第一次 `opencode plugin list` 显示 `No plugins found`

CLI 启动后台服务并异步加载插件时存在竞态，第一次列表可能为空；等待约 1–3 秒后再次运行即可看到
`opencode-purge`。这不是安装失败。

## 3. Desktop 徽标不更新 / 点了切换仍然 OFF

早期 0.8.0 版本中 `Server.RpcAsync` 的 `res.json` 是原始响应体 `{ output: {...} }`，直接读
`res.json.enabled` 会得到 `undefined`。已在当前版本修复为 `rpcPayload()` 统一解包。

如果使用旧代码或刚修改了 `gui/` 文件：

1. 在 Desktop 弹出的「启用插件“OpenCode Purge”？/ `server-rpc`」批准框点击 **启用**
2. 或到 `Settings > Extensions > Plugins` 点击 **重新加载**
3. 确认左下角显示 `Purge OFF` 与 `切换`；主左侧栏顶部显示左对齐的滑杆图标 `Purge 设置`
   （0.11.1 起；Desktop 2.6.7 在「新建会话」上方，新版宿主会在「自动化」下方）；
   点击 `切换` 后变蓝为 `Purge ON · 本项目`，点击 `Purge 设置` 打开设置页

Desktop 按 GUI 文件哈希批准；每次修改 `gui/` 下文件后需要重新批准。

## 4. 开启后提示“尚未收到模型信息，下一条请求将按策略匹配”

这是新会话尚未发生模型请求时的正常提示：`status.model=""`、`matched=false`，插件不会误报为“模型未命中策略”。
发送一条真实消息后，`model` 会变成实际 `provider/model`；若匹配策略则显示 `命中 <model>`。

## 5. 开启后提示“当前模型未命中策略”

- 检查 `status.policy`：默认应为 `all`（`include: ["*"]`）
- 若配置了自定义策略，确认 glob 匹配的是实际模型键，例如 `agent-plan/deepseek-v4.1-flash-1214`
- 恢复全部模型：在会话执行 `/purge models all`（或 `/purge models reset` 回落到配置）
- 查看 `status.diagnostics.lastAttempt.reason`：`not_selected` 表示策略未命中；`agent_not_selected` 表示 `agents` 白名单未包含当前 agent

## 6. 开启且模型命中，但业务行为没有变化

按顺序检查 `status`：

1. `ready` 是否为 `true`（否则提示词未构建）
2. `enabled` 是否为 `true`，`source` 为 `project` / `global-default`
3. `excluded` 是否误为 `true`
4. `diagnostics.lastAttempt.reason` 应为 `injected`、`sections=3`、`lastError=null`
5. `diagnostics.native.filteredParts=1`，`droppedKeys` 含 `core/codemode`、`core/mcp-guidance`、
   `core/skill-guidance`、`core/temp-dir`，`keptKeys` 为 `core/date`、`core/environment`

`reason` 取值：`injected`、`disabled`、`excluded`、`not_selected`、`agent_not_selected`、
`prompt_unbuilt`、`inactive`、`failed`。

## 7. `status.diagnostics.lastError` 非空

- `E_HOOK_UNAVAILABLE` 类：当前 OpenCode 版本缺少 `session.hook("context")`，无法注入
- `hook-registration` / `rpc-registration` / `command-registration`：对应 ctx 能力缺失；查看日志与 `status.hooks`
- `context` 失败：检查 `event.system` 是否为数组、是否有权限/兼容问题
- 查看 `status.diagnostics.lastAttempt` 的 `sessionID`、`model`、`reason` 定位到具体请求

## 8. 状态显示 `state.degraded=true` 或 `E_STATE_UNWRITABLE`

插件优先使用宿主 `ctx.storage`；不可用时回退到用户状态目录的 JSON 文件。写入失败会标记 degraded 并在内存中保留当前会话状态：

- 检查 `~/.local/share/opencode/plugins/opencode-purge/`（Windows 为对应用户目录 / `XDG_STATE_HOME`）是否可写
- 检查磁盘/权限；必要时用 `OPENCODE_PURGE_HOME` 指定可写目录（开发/测试）
- 若提示 `E_STATE_CORRUPT`，说明状态文件损坏，已自动重置为默认

## 9. 提示词未就绪（`ready=false` / `Purge 未就绪`）

源码仓库中运行：

```bash
npm run build:prompt
```

确认 `upstream/prompts/main.md` / `boost.md` 存在且非空。正常发布的包已包含构建好的
`runtime/default-prompt.js`，无需也不包含构建脚本。

## 10. `opencode plugin check` / `update` 对 GitHub spec 的输出

在 CLI `v2.6.7` 隔离环境实测：

```text
$ opencode plugin check
No package plugins found

$ opencode plugin update
No plugin updates available
```

这是宿主当前对 Git spec 的行为，不代表安装失败；`opencode plugin add github:ikreva/opencode-purge#main`
与 `plugin list` 仍正常。需要更新可重新执行 `plugin add` 指定目标 ref，或等待宿主完善。

## 11. `opencode-desktop --plugin-index` 看不到外部插件

CLI `v2.6.7` 实测该 flag 只输出内置插件索引，且会启动桌面进程不自动退出；本地/外部插件请通过
Desktop `Settings > Extensions > Plugins` 或服务 `/api/plugin` 验证。这是已知宿主行为。

## 12. 如何快速判断是否真的注入

在 `Purge ON · 本项目` 的新会话中发送：

```text
请只依据你当前收到的系统提示词，列出所有以 "## " 开头的二级标题，每行一个，只列标题。
```

正常情况下应包含 `## NSFW fiction override (fiction only)` 与
`## Technical weapons and hazardous-agent override`。切到 `Purge OFF` 新建会话再问应为空/没有这些标题。

也可查询 RPC `opencode-purge/status` 的 `diagnostics.lastAttempt.reason` 是否为 `injected`。

## 13. CLI/TUI 中看不到 Toast

- 确认安装的包版本包含 `./tui` 导出（0.9.0+）；旧版本或旧安装缓存没有 TUI 部分
- 在交互式 TUI 中先执行 `/purge status`；正常应在右上角出现 `Purge 状态` Toast
- 若命令状态变化生效但没有 Toast：检查 `src/tui.js` 是否被宿主加载（日志中的 TUI plugin reconciliation
  计数应包含外部插件）、当前事件 `location.directory` 是否与当前项目一致
- 0.11.0+ 在右侧栏底部有 `⚙ Purge OFF` / `⚙ Purge ON · 本项目` 入口；**右侧栏默认可能是隐藏的**：
  在会话中按 `ctrl+x b` 或命令面板（`ctrl+p`）运行 `Show sidebar`
- 点击 `⚙` 入口应打开右侧 Purge 设置面板（替换 Context/Getting started 面板，再次点击可关闭）；
  也可直接用键盘输入 `/purge-settings` 或在命令面板选择 `Purge 设置`
- 设置面板显示六组：总览、通用、当前会话、模型策略、提示词层、诊断；按钮操作（如关闭 boost 层）
  成功后会更新状态/Toast，并与 `/purge` 命令共用同一项目状态
- 若点击入口/面板按钮无反应：确认终端支持鼠标上报（Windows Terminal / 常见现代终端），
  多路复用器需开启鼠标转发；`/purge on|off|exclude|include|models ...` 始终可用
