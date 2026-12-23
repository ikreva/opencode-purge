# opencode-purge — 行为规格（SPEC）

本文件是 clean-room 实现依据：只描述本插件自身的行为，引用 OpenCode V2 公开 API 与
`kingcharleslzy-ai/dsh-purge`（MIT）提示词资产。

## 1. 目标

在 OpenCode 中按 `provider/model` 精确接管系统提示词，状态可见、可逆、按项目与会话隔离，
运行时零第三方依赖。

## 2. 作用域与状态解析

```text
effective(project) =
  projectState.enabled        // /purge on|off、Desktop 切换按钮、设置页总开关
  ?? options.defaultEnabled   // 全局默认（opencode.jsonc options / purge.jsonc），默认 false
  ?? false
```

- `source` 取值：`project`（项目显式设置）、`global-default`（配置显式设置了 `defaultEnabled`）、`default`。
- 状态按项目（`ctx.location.project.id` / `canonical`）存储：优先 `ctx.storage`，
  键 `project.<sha256(projectId) 前 16 位>.state`；否则写 OpenCode state 目录下的 JSON 文件。
- 不向项目工作区写任何文件。
- 状态文件损坏时重置为默认并记录 `E_STATE_CORRUPT`；不可写时退化为内存态并记录 `E_STATE_UNWRITABLE`。
- 项目状态还包含 `excludeSessions`、可选 `modelPolicy` 与可选 `layers`（`main`/`boost`/`capability`
  布尔覆盖）。有效层为 `{ ...config.layers, ...project.layers }`；非布尔层值忽略并记 `E_STATE_CORRUPT`。

## 3. 注入判定（优先级从高到低）

1. 插件已卸载 → 不注入
2. 提示词未构建（`ready=false`）→ 不注入
3. 会话在 `excludeSessions` → 不注入
4. `effective=false` → 不注入
5. 模型不命中 `modelPolicy` → 不注入
6. `agents` 非空且 `event.agent` 不在其中 → 不注入
7. 否则按 `layers` 注入 `main`、`boost`、`capability`

判定只作用于 `ctx.session.hook("context")`（主循环）。`title`、`compaction`、`generate`
请求不注入。每次请求重建，不写持久历史；`off` 后下一次请求即恢复原生行为。

## 4. 注入规则

- `event.system` 中带 `metadata.experimental.instructions`（`{key, text}` 列表）的指令段：
  - 删除 `core/*` 中除 `core/date`、`core/environment` 之外的来源；
  - 保留非 `core/*` 来源（如 AGENTS.md、技能）；
  - 用保留来源的 `text` 重新拼接该段文本。
- 无指令元数据时不猜测，原生段保持不动。
- 依次追加非空的 `main`、`boost`、`capability` 文本段（`{ type: "text", text }`）。
- 钩子内任何异常都被捕获并记录，不阻断模型请求。
- OpenCode 2.6.7 实测：`event.system` 为 4 个 text parts，仅第 3 个带
  `metadata.experimental.instructions`，其 key 为 `core/codemode`、`core/mcp-guidance`、
  `core/skill-guidance`、`core/date`、`core/environment`、`core/temp-dir`；过滤后仅保留
  `core/date`、`core/environment`（该段 11,373 → 265 字符），其余 3 个 parts 原样保留，随后追加
  3 个 Purge 段（33,391 + 1,189 + 1,051 字符）。诊断经 RPC `status.diagnostics.native` 暴露，
  仅记录 part 结构、key 与长度，不记录提示词正文。

## 5. 命令

```text
/purge                      = /purge status
/purge on | off
/purge status [--json]
/purge exclude | include
/purge models list | all | none | only <ids> | add <ids> | remove <ids> | reset
/purge help
```

- 命令名优先 `purge`；若已被占用则回退 `opencode-purge`。
- 未知命令 → 事件 `action=error, code=E_BAD_COMMAND`；参数缺失 → `E_BAD_ARGUMENT`。
- 跨项目会话 → `E_SESSION_LOCATION`。
- `--json` 将状态快照写入服务端日志（`status-json`）。
- 每次命令执行后发布 RPC 事件 `rpc.opencode-purge.status`。

## 6. RPC 契约

`id = "opencode-purge"`；方法：`status`、`toggle`、`setEnabled`、`exclude`、`include`；
事件：`status`。输入输出均为 JSON Schema（`src/rpc.js` 为唯一来源）。

事件字段（语义化，客户端自行本地化）：

```json
{
  "action": "enabled | disabled | excluded | included | status | models | error",
  "enabled": true,
  "scope": "project",
  "source": "project | global-default | default",
  "matched": true,
  "excluded": false,
  "model": "deepseek/deepseek-chat",
  "policy": "all",
  "pluginVersion": "0.8.0",
  "upstreamVersion": "1.8.22",
  "summary": "enabled enabled=true source=project",
  "code": "OK"
}
```

## 7. 状态快照

`/purge status`、RPC `status` 与日志共享同一结构：`pluginVersion`、`upstreamVersion`、
`enabled`、`scope`、`source`、`layers`、`model`、`matched`、`excluded`、`ready`、`policy`、
`prompt{chars,approxTokens,sha256,capabilityVersion}`、`config{valid,warnings}`、
`state{backend,degraded,warnings}`、`hooks{context,"http.request"}`、
`diagnostics{lastError,lastAttempt,native}`。`lastAttempt` 在带 `sessionID` 查询时返回该会话最近一次尝试；
`native` 只记录 `event.system` 的结构、key 与长度，不记录正文。

## 8. 配置

优先级：`ctx.options`（opencode.jsonc 对象形式）> `~/.config/opencode/purge.jsonc` > 默认值。
`purge.jsonc` 支持 `//`、`/* */` 注释与尾随逗号。字段与校验见 `schema/purge.schema.json`。
校验失败或未知键：回退默认并在 `config.warnings` 中记录，不阻断启动。

| 字段 | 默认 | 说明 |
|---|---|---|
| `defaultEnabled` | `false` | 全局默认 |
| `layers.main/boost/capability` | `true` | 分层开关 |
| `modelPolicy` | `all` | glob 数组、`all`/`none`、`{include,exclude}` |
| `excludeSessions` | `[]` | 会话排除 |
| `agents` | `[]` | agent 白名单（空=全部） |
| `debug` | `false` | 详细日志 |
| `home` | — | 保留 |
| `experimental.lateGuard` | `false` | 实验性 `http.request` 守卫（未启用） |

`/purge models ...` 写入项目状态里的策略覆盖；`reset` 清除覆盖，回落到配置值。

## 9. 错误码

`E_CONFIG_INVALID`、`E_STATE_CORRUPT`、`E_STATE_UNWRITABLE`、`E_HOOK_UNAVAILABLE`、
`E_MODEL_UNMATCHED`、`E_SESSION_LOCATION`、`E_RPC_UNAVAILABLE`、`E_PROMPT_UNBUILT`、
`E_BAD_COMMAND`、`E_BAD_ARGUMENT`、`E_INTERNAL`（文案见 `src/copy.js`）。

## 10. 权限与隐私

- 开关、排除、模型策略只写插件自有状态，不触发 `permission.assert`。
- 运行时不发起网络请求、无遥测。
- 日志只写结构化键值；不写提示词正文、用户消息、模型回复。

## 11. 上游同步与提示词打包

- `scripts/sync-from-dsh.mjs`：解析 `kingcharleslzy-ai/dsh-purge` 的最新 Release tag 与 master commit；
  按 commit 下载资产、记录 SHA-256、解码提示词（`lib/asset-table.js` 加密槽 + `BOOST_TEXT` +
  `OFFICIAL_PROTOCOL`）、适配 OpenCode 术语、完整写入 `upstream/prompts/`、更新
  `upstream-manifest.json` / `prompt-manifest.json`、重建 `runtime/default-prompt.js`。
- 幂等：tag、commit 与全部资产哈希不变时直接返回 `changed=false`。
- `--from <dir>`：离线 fixture 模式；`--root <dir>`：测试用输出根目录；`--dry-run` 不落盘。
- `main`、`boost`、`capability` 三个 section 解码、适配后原样写入 `upstream/prompts/` 并打包进运行时。
- 构建脚本：手工放入的 `upstream/prompts/*.md` 全部原样进入运行时；仅当 `main` 与 `boost` 均为空时
  才 `ready=false`（`UPSTREAM_VERSION = "unbuilt"`）。
- GitHub Actions：`ci.yml` 跑全部测试与打包校验；`sync-upstream.yml` 每 6 小时与手动触发，
  `changed=true && publish=true` 时才 MINOR 升版、提交、打 tag、发 Release；失败自动开 issue。

## 12. Desktop GUI

- `gui/plugin.toml`：`id = "opencode-purge"`、`contract = "1.22"`、`entry = "init.js"`、
  `capabilities = ["server-rpc"]`（不申请 `network` / `process` / `server-write`）。
- `gui/init.js` 为 CommonJS（`require("@opencode/plugin")`、`require("@opencode/ui")`，由宿主解析）。
- 挂载 `ctx.AddSlot({ id: "status", at: "sidebar.footer" })`，`view.Memo` 的版本键包含全部被读状态与
  `props.directory` 等；`render` 保持同步。footer 包含徽标与 `切换` 按钮；另注册
  `ctx.AddSlot({ id:"navigation", at:"sidebar.section", order:100, ... })`，渲染
  `ui.button({ key:"opencode-purge-sidebar-entry", text:"Purge 设置", icon:"sliders", variant:"ghost",
  w:"full", px:12, justify:"start" })`，图标与内置导航图标列左对齐、整行可点击。
- 徽标状态：`badge.on`（项目）/ `badge.onGlobal`（全局默认）/ `badge.off` / `badge.excluded` /
  `badge.unmatched`（仅当已知模型且未命中）/ `badge.unready`（提示词未构建）/ `badge.error`（离线）。
- 数据来源：`Server.RpcAsync("opencode-purge", "status", {}, { directory, server })`；
  `toggle` 按钮调用 `toggle`；左侧栏 `Purge 设置` 入口调用 `Layout.OpenSettings("opencode-purge")`；
  `Server.OnEvent("rpc.opencode-purge.", { allServers: true })` 触发刷新与 Toast，
  仅对 `location.directory` 与当前窗口一致的目录弹 Toast；`Server.Connected` 重连后刷新。
- `Server.RpcAsync` 的 `json` 是原始 HTTP 响应体：真实返回 `{ output: { ...status } }`，GUI 统一解包
  `json.output`（同时兼容未包装对象）。
- 点击切换时在 `SUPPRESS_MS` 内抑制事件 Toast，避免与按钮自身 Toast 重复。
- Toast 映射：成功 `Toast.Success`；中性 `Toast.Show({ variant: "default", duration: 5 })`；
  错误 `Toast.Error`（`ERROR_KEYS` 将错误码映射到本地化文案）。
- 设置页：`ctx.AddSettingsPage({ id:"opencode-purge", icon:"sliders", title, description, entries, render })`；
  `render(view)` 使用 `view.Memo("opencode-purge-settings-page", key, ...)` 并在 `ui.col` 中渲染 6 个
  `ui.settingsList`。内容来自共享 `buildSettingsView(state,{t:T,sessionID:lastSessionID})`；
  动作按钮 `onPress` 经共享 `actionRequest` 调 RPC，成功后 `apply` 并 `toastFor({action: settingsToastAction(...)})`。
  `state` 快照字段增加 `layers/prompt/diagnostics`；`apply` 同步更新。
- 文案：`gui/locales/zh.json`、`gui/locales/en.json`，键集合必须一致，且覆盖 `init.js` 中出现的
  全部 `badge.*` / `action.*` / `toast.*` / `error.*` / `settings.*` 键；TUI 与 Desktop 共用这份文件。
- 首次启用由 Desktop 弹窗批准（按文件 SHA-256 记账，发版后重新询问）。

## 13. 兼容性

- OpenCode V2 插件 API（`@opencode/plugin` 2.6.x）；Server 端零 import。
- 缺失 `session.hook` / `rpc.register` / `command.transform` 时逐项降级并记录，不崩溃。
- Desktop GUI 部分声明 `contract = "1.22"`、能力 `server-rpc`；宿主 dev 契约为 1.23。

## 14. CLI/TUI 插件部分

- `package.json` 导出 `"./tui": "./src/tui.tsx"`（宿主用 OpenTUI Solid 转换 TSX）；默认导出
  `{ id: "opencode-purge-tui", setup(context) }`。共享纯逻辑在 `src/settings-core.js`（ESM；提供
  `translate` / `badgeForState` / `toastSpecForEvent` / `sameLocation` / `formatEnabledLayers` /
  `buildSettingsView` / `actionRequest` / `settingsToastAction`）；`src/tui.js` 兼容导出并保留 toast-only fallback。
- 常驻入口：`context.ui.slot({ append: "sidebar.footer", render })`；`render` 为同步 Solid 组件，
  读取 `createSignal` 状态，渲染 `⚙ <badge>`。文案/颜色映射与 Desktop `badgeState` 一致：
  `badge.error`(error) → `badge.excluded`(muted) → `badge.off`(muted) → `badge.unready`(warning) →
  `badge.unmatched`(warning，仅 `model` 非空且 `!matched`) → `badge.on`(success，source=project) /
  `badge.onGlobal`(success)。
- 入口点击：`onMouseUp` 调用 `openSettings()`；会话中 `context.ui.panel.open("opencode-purge-settings",
  {presentation:"panel"})`，已开则关闭；无 panel 时 `router.navigate({type:"plugin",name,data:{sessionID,returnRoute}})`。
  `session.panel` slot 只在 `props.name === "opencode-purge-settings"` 时渲染；`router.register` 提供独立路由兜底；
  `slot("app")` + `keymap.layer` 注册全局命令 `/purge-settings`（命令面板 `Purge 设置`）。`/purge` 命令不在此注册、保持原样。
- 设置面板：`buildSettingsView(state(), {t: translateTui(locale), sessionID})` → 六组（overview/general/session/
  models/layers/diagnostics）；按钮 `onMouseUp` 调用 `runSettingsAction(actionId)`，经共享 `actionRequest`
  得到 `{method,input}` 与 `rpcOptions()`，成功后 `apply(out)` + 本地 Toast；`busyAction` 防连点，2500ms 抑制事件 Toast。
  面板采用紧凑无空行布局以适配终端右侧栏高度；`/purge on` 等命令事件同步刷新同一 `state`。
- 状态刷新：setup 尝试 `rpc.status(...)`；订阅 `rpc.events.on("status", ...)` 与 `context.data.on("server.connected", ...)`；
  事件和 Toast 按 `location.directory` 过滤（大小写/斜杠归一化）；`inflight` 保护过期响应；RPC 失败 `live=false`。
- Toast 变体：`enabled`（无模型→`info` / 未命中→`warning` / 命中→`success`）、`disabled/excluded/status`→`info`、
  `included/models/layers`→`success`、`error`→`error`；`duration = 4000`（毫秒）。`layers` Toast 正文
  使用事件载荷的 `layers` 生成启用层列表（空为 `—`）。
- 容错：缺失 `context.client.rpc` / `context.ui.slot` / `context.ui.toast` 或渲染/Toast 异常时静默降级；
  `setup` 返回清理函数释放 slot 与监听。
- 不注册 `/purge` 命令、不直接读写 Server 状态，所有状态变更经 Server RPC。

## 15. 统一设置中心 RPC / state 补充

- `PurgeRpc` 方法新增（输出均为 status 快照）：
  - `setModelPolicy({include:string[], exclude?:string[], sessionID?:string})` → 写项目 `modelPolicy`，事件 action=`models`
  - `resetModelPolicy({sessionID?:string})` → 清项目 `modelPolicy`，事件 `models`
  - `setLayers({main?:boolean, boost?:boolean, capability?:boolean, sessionID?:string})` → 合并项目层覆盖，事件 `layers`
  - `resetLayers({sessionID?:string})` → 清除项目层覆盖，事件 `layers`
- 事件 schema 的 data 增加 `layers` 对象；所有事件继续带 `sessionID` 以返回对应会话的 `excluded/model/matched/diagnostics.lastAttempt`。
- 共享设置 view model 输出 `{ id,title,description,badge,sections:[{id,title,rows:[{id,label,value,tone}],actions:[{id,label,variant,disabled}]}] }`；
  `actionRequest` 是 UI 到 RPC 的唯一动作映射（含无会话时禁用 `session-toggle`），TUI 与 Desktop 不得各自复制映射。
- 版本 0.11.0 起 TUI footer 点击行为由直接 toggle 改为打开设置；开关控件在设置页「通用」组。
- 版本 0.11.1 起 Desktop 设置入口移出 footer 到 `sidebar.section` 并左对齐。Desktop 2.6.7 实测该 slot
  渲染在内置导航（新建会话等）之前；上游最新布局放在内置导航 actions 之后，升级宿主后自动落到自动化下方。
