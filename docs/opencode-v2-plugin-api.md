# OpenCode V2 插件对接规范与源码接口参考

> 维护基准：OpenCode V2（Server Plugin API / CLI-TUI Solid-OpenTUI / Desktop Rune-Psychoscript GUI `contract = "1.22"`）  
> 用途：作为 `opencode-purge` 后续功能开发、Bug 排查、重构与代码审查的唯一接口契约参考。  
> 原则：**零第三方运行时依赖、不保留 V1 兼容代码、以实测与最新 V2 契约为准。**

---

## 1. 插件包结构与导出契约

OpenCode V2 支持单个包同时提供 Server、CLI/TUI、Desktop GUI 三端入口与共享 RPC 契约：

| 入口 | 路径（构建产物 `dist/opencode-purge/`） | 职责 |
| --- | --- | --- |
| `.`（Server） | `src/index.js` → `src/plugin.js` | Prompt 注入 Hook、RPC 服务端、红队 Agent/Skill/Tool 注册、SQLite 存储 |
| `./tui`（CLI/TUI） | `src/tui.tsx` + `src/tui/theme.ts` + `src/tui/views.tsx` | SolidJS / OpenTUI 终端界面、客户端 `/purge` 斜杠命令 |
| `./rpc`（契约） | `src/rpc.js` | 服务端与 TUI 共享的 `PurgeRpc` 方法与事件 Schema |
| `./gui-experimental`（Desktop） | `gui/plugin.toml` + `gui/init.js` + `gui/ui-helpers.js` + `gui/policy-page.js` + `gui/preview-page.js` + `gui/redteam-views.js` + `gui/purge-core.js` | OpenCode Desktop（Rune / Psychoscript）输入框开关、设置页、侧边面板、全屏 Dialog |

### 源码后缀约定（为什么混用 `.js` / `.ts` / `.tsx`）

- **`packages/core/*.js` 与 `src/*.js`**：纯 ESM JavaScript，零构建转译依赖，可同时被 Bun 服务端、Node.js 单元测试以及 `scripts/build.mjs`（拼接进 Desktop CJS 沙箱 `gui/purge-core.js`）直接消费。
- **`gui/*.js`**：OpenCode Desktop 的 Rune / Psychoscript 沙箱仅支持原生 CommonJS `.js`（无 TS 编译器，无 JSX，UI 通过 `@opencode/ui` 函数调用描述）。
- **`src/tui.tsx` / `src/tui/views.tsx` / `src/tui/theme.ts`**：OpenCode CLI 宿主基于 Bun + SolidJS + `@opentui/solid`，加载时编译 JSX 视图（含 JSX 标签的文件用 `.tsx`，纯主题工具用 `.ts`）。

### `gui/plugin.toml` 规范

```toml
id = "opencode-purge"
name = "OpenCode Purge"
version = "1.0.1"
contract = "1.22"
entry = "init.js"
capabilities = ["server-rpc"]
```

- `capabilities = ["server-rpc"]`：允许 GUI 调用 `Server.RpcAsync(...)`。`AddSlot` / `AddSettingsPage` / `AddPanel` / `AddDialog` 均无需额外 capability；若将来使用 `AddWindow`（独立浮动窗口）才需增加 `"windows"`。
- **实测注意事项**：`plugin.toml` 中的 `description` 会被 Desktop 面板选择器（`+` 菜单）当作面板说明直接拼在面板名右侧并截断，导致与内置面板（审查/浏览器/终端）风格不协调。因此本插件刻意**省略 `plugin.toml` 的 `description`**，并在 `AddPanel` 中传 `description: ""`。

---

## 2. Server Plugin API

对应项目文件：[src/index.js](../packages/adapter-opencode/src/index.js)、[src/plugin.js](../packages/adapter-opencode/src/plugin.js)、[src/injector.js](../packages/adapter-opencode/src/injector.js)、[src/state.js](../packages/adapter-opencode/src/state.js)、[src/rpc.js](../packages/adapter-opencode/src/rpc.js)。

### 2.1 插件导出与生命周期

```js
export default {
  id: "opencode-purge",
  async setup(ctx) {
    // 1. 注册 hook / rpc / transform
    // 2. 返回 dispose()，释放全部句柄与数据库连接
    return async () => {
      await reg?.dispose?.()
      await rpcReg?.dispose?.()
      store?.close?.()
    }
  },
}
```

- 无需导入 `@opencode/plugin` 的 `Plugin.define`（它仅为类型恒等辅助函数），直接导出 `{ id, setup }` 普通对象即可保持零依赖。
- 常用上下文属性：
  - `ctx.location`: `{ directory, project?: { id, canonical } }`，用于计算项目维度覆盖键。
  - `ctx.storage`: `{ get(key), set(key, value), remove?(key) }`；不可用时退回数据目录原子 JSON 写入。

### 2.2 Session Context Hook（提示词注入）

```js
const reg = await ctx.session.hook("context", async (event) => {
  if (!Array.isArray(event?.system)) return
  event.system.push({ type: "text", text })
})
```

- OpenCode V2 的 `context` hook 接收单个 `event` 对象（不再使用 V1 的 `experimental.chat.system.transform` 双参数 `(input, output)`）。
- **硬约束**：只允许向 `event.system` 追加 `{ type: "text", text }`，禁止修改原生系统指令或持久化会话历史；先校验 `Array.isArray(event?.system)` 再记录 `lastAttempt`，异常时 fail-open 放行原请求。
- 若检测到 `state.ensureFresh()` 刷新了外部修改的 `purge.jsonc`，应同步触发 `redteamController.refresh()` 热同步 Agent/Skill/Tool；`state.ensureFresh()` 内部通过 `freshInflight` 合并并发调用，避免高并发场景重复读盘解析。

### 2.3 RPC 与事件广播

```js
const rpcReg = await ctx.rpc.register(PurgeRpc, handlers)
rpcReg.events.emit("status", { action: "status" })
```

- 契约格式：`{ id, methods: { [name]: { input, output } }, events: { [name]: { schema } } }`，输入输出使用标准 JSON Schema（推荐 `additionalProperties: false`）。
- 客户端事件订阅：
  - Desktop GUI 通过 `Server.OnEvent("rpc.opencode-purge.", { allServers: true })` 接收；
  - CLI TUI 通过 `context.client.rpc(PurgeRpc).events.on("status", cb)` 接收。
- 红队数据变更（无论来自 RPC `redteamEngagement` 还是 AI 调用写库工具 `redteam_*`）都应发射 `status` 事件，驱动侧边面板 / TUI 自动刷新。
- **安全与国际化红线**：
  - `FOFA_KEY` 等高敏凭据绝不以明文返回给 UI 或 LLM：`redteamEnvStatus` / `redteamEnvSet` 仅返回白名单 `{ configured, source: "ui" | "env" | "none", preview }`，其中 `FOFA_KEY` 仅返回首尾遮蔽预览（如 `ab12••••ef90`），`redteam_preflight` 工具甚至不向模型回传 `preview`；
  - 界面录入的红队运行配置（`FOFA_KEY`、`REDTEAM_VPS_HOST`、`REDTEAM_VPS_USER`、`REDTEAM_VPS_KEY`、`PURGE_TOOLS_DIR`、`WORDLISTS_DIR`）独立存于 `<数据目录>/redteam/env.json`（POSIX `0600`），通过 V2 原生 **`ctx.shell.hook("create.before", event)`** 仅在红队模式开启时实时注入到 `event.env`，无需重启 OpenCode；
  - 不向 UI 传输硬编码单语 `hint`（面向用户的多语提示由 UI 端通过 [viewmodel.js](../packages/core/viewmodel.js) 格式化；仅面向 AI 的 `redteam_preflight` 工具保留 `hint`）。

---

## 3. 三大 Transform Editor 规范与差异（重点）

对应项目文件：[src/redteam.js](../packages/adapter-opencode/src/redteam.js)。

### 3.1 通用生命周期规则

- `ctx.agent.transform(cb)`、`ctx.skill.transform(cb)`、`ctx.tool.transform(cb)` 的回调在 OpenCode V2 中是**同步、确定性、可重放**的。
- **正确模式：一次注册 + 变更时 `reload()`**：
  1. 在插件初始化时各调用一次 `ctx.*.transform(cb)`，保存返回的 `{ dispose }` 句柄；
  2. 回调内动态读取最新的 `state.snapshot().redteam` 决定保留/更新/移除哪些条目；
  3. 后续配置变更只需调用 `await ctx.agent.reload()` / `ctx.skill.reload()` / `ctx.tool.reload()` 触发宿主重放，**不要**每次改开关都 `dispose()` 再重新注册 `transform`；
  4. 插件卸载时统一调用各句柄的 `dispose()`。

### 3.2 三类 Editor 接口对比

| 维度 | `AgentEditor`（`ctx.agent.transform`） | `SkillEditor`（`ctx.skill.transform`） | `ToolEditor`（`ctx.tool.transform`） |
| --- | --- | --- | --- |
| 查询 | `list()`, `get(id)` | `list()`, `get(id)` | `list()`, `get(name)` |
| 新增条目 | **`update(id, fn)`**（ID 不存在时由宿主 `Agent.Info.default(id)` 自动初始化） | `add(info)` | `add(tool)` |
| 更新条目 | `update(id, fn)` | `update(id, fn)` | `update(name, fn)` |
| 移除条目 | `remove(id)` | `remove(id)` | `remove(name)` |
| 其它方法 | `default(id)` | — | `namespace({ name, description })` |
| 重载方法 | `ctx.agent.reload()` | `ctx.skill.reload()` | `ctx.tool.reload()` |

### 3.3 `AgentEditor` 详细规范与避坑

```js
editor.update("redteam", (agent) => {
  agent.name = "Redteam"
  agent.description = "..."
  agent.mode = "primary"   // "primary" | "subagent" | "all"
  agent.hidden = false     // 仅对 subagent 生效；primary 必须为 false
  agent.system = prompt    // V2 系统提示词字段为 system
})
```

- **坑点 1：不要假设 `editor.add` 存在**  
  真实 OpenCode V2 的 `AgentEditor` 通过 `editor.update(id, fn)` 统一处理「新建 + 更新」；直接调 `editor.add(info)` 会抛错并被静默吞掉，导致所有红队 Agent 消失。
- **坑点 2：系统提示词字段是 `agent.system`，且在默认对象上可能是可选未填键**  
  `Agent.Info.default(id)` 初始化的默认对象可能**不包含** `"system"` 自有键。切勿用 `"system" in agent` 为假就回退写入 `agent.instructions`，否则下拉框虽然看得到 Agent，但运行时系统提示词为空。本项目 `resolvePromptKey()` 检测宿主键并默认兜底到 `"system"`。
- **坑点 3：UI 显示名与 `id` 规则**  
  OpenCode Desktop 下拉框会直接将 `id` 首字母大写展示（如 `build` → `Build`、`plan` → `Plan`、`redteam` → `Redteam`）。因此主 Agent ID 应简短清晰（使用 `"redteam"` 而非 `"purge-redteam"`）。
- **权限格式（`permissions`）**：V2 为有序规则数组 `[{ action, resource, effect: "allow" | "ask" | "deny" }]`，遵循 **last-matching-rule-wins**；action 名已从 V1 的 `bash`/`task` 升级为 `shell`/`subagent`/`read`/`edit`/`skill`。新建 Agent 优先保留 `Agent.Info.default(id)` 生成的默认权限，避免覆盖宿主规则结构。
- **子代理调用（V2 原生工具）**：主 Agent 派发子代理使用 `subagent({ agent: "redteam-recon", description, prompt })`，默认后台异步执行并返回 `sessionID`，子代理完成后通过 `<background-result>` 自动回报，**禁止**在提示词中指导模型 sleep/轮询或使用 V1 的 `task`/`subagent_type`。

### 3.4 `SkillEditor` 详细规范

```js
editor.add({
  id: skill.id,
  name: skill.name,
  description: skill.description,
  path: skillPathFor(skill.id), // 指向磁盘 .md 文件
  content: skill.content,       // Markdown 正文
})
```

- 更新已存在技能时在 `editor.update(id, (skill) => ...)` 中**只定向赋值** `name` / `description` / `path` / `content`，不要 `Object.assign` 覆盖宿主内部属性。

### 3.5 `ToolEditor` 详细规范

```js
editor.add({
  name: "redteam_vuln_add",
  description: "新增漏洞记录。",
  input: {
    type: "object",
    properties: {
      title: { type: "string" },
      target: { type: "string" },
      severity: { type: "string" },
      asset_id: { type: "number" },
    },
    additionalProperties: true,
  },
  execute: async (input) => ({
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
  }),
})
```

- `input` 使用标准 JSON Schema；**所有写库工具都必须声明清晰的 `properties`**（允许搭配 `additionalProperties: true` 扩展字段），禁止留空 `{}` 让模型和 Code Mode 盲猜参数名。
- `execute` 统一返回 `{ content: [{ type: "text", text }] }`（匹配 `Tool.TextContent`），内部异常转为 `{ ok: false, error }` 文本返回，避免未捕获异常中断模型回合。
- 更新已存在工具时在 `editor.update(id, (existing) => ...)` 中只更新 `description` / `input` / `execute`。
- 所有面向 AI 的列表/查询类工具（`redteam_asset_query`、`redteam_vuln_query`、`redteam_*_list`、`redteam_attack_chain`、`redteam_score_list`、`redteam_sessions`）统一施加默认与上限 `limit` 保护，防止大库结果撑爆上下文窗口。

---

## 4. Desktop GUI Plugin API（Rune / Psychoscript）

对应项目文件：[gui/init.js](../packages/adapter-opencode/gui/init.js)、[gui/ui-helpers.js](../packages/adapter-opencode/gui/ui-helpers.js)、[gui/policy-page.js](../packages/adapter-opencode/gui/policy-page.js)、[gui/preview-page.js](../packages/adapter-opencode/gui/preview-page.js)、[gui/redteam-views.js](../packages/adapter-opencode/gui/redteam-views.js)、[gui/plugin.toml](../packages/adapter-opencode/gui/plugin.toml)。

### 4.1 运行环境与模块约定

- CommonJS 入口（`"use strict"`），宿主内置模块：`require("@opencode/plugin")`、`require("@opencode/ui")`；零 Node 内置模块依赖。
- 共享核心逻辑（`i18n.js` / `policy-editor.js` / `viewmodel.js` + 合并词表）由 `scripts/build.mjs` 打包为纯 CJS `gui/purge-core.js`。
- 入口包裹：`module.exports = plugin.defineWindow((ctx) => { ... })`，每个窗口执行一次。

### 4.2 宿主服务（`ctx.GetService(name)`）

获取可选服务时一律包 `try/catch` 做特性探测：

| 服务名 | 使用方法 | 说明 |
| --- | --- | --- |
| `Server` | `RpcAsync(pluginId, method, input, opts)`、`OnEvent(prefix, { allServers: true })`、`Connected` | `opts` 传 `{ directory, server }`；所有 RPC 加超时保护；`Connected` 重连时同步刷新已打开/错误态的红队数据与环境状态 |
| `Toast` | `Success(title, msg)`、`Error(title, msg)`、`Show({ title, description, variant, duration })` | 非致命提示 |
| `I18n` | `T(key, vars)`、`Changed.Connect(fn)` | 切换语言时递增 `localeVersion`（写入全部 `view.Memo` key）并重新注册设置页与面板标题 |
| `Layout` | `OpenSettings(pageId)`、`OpenPanel(panelId)` | 跳转到插件设置页，或在会话内打开已注册侧边面板 |
| `Models` | `List()` | 获取模型目录用于策略选择器 |
| `System` | `CopyText(text)` | 剪贴板复制（用于预览正文、缺失工具清单、环境变量模板） |
| `Dialog` | `Open(id, props)`、`Close(id)`、`SelectAsync({ title, options })`、`PromptAsync({ title, description, placeholder })` | 弹窗与交互选择 |

### 4.3 窗口贡献点与状态原语

- `ctx.CreateSignal()` → `changed.Fire()` 触发重绘。
- `ctx.CreateEditor(initial)` → 返回 `{ Text(), Version(), SetText(v), Focused(), Focus(), Blur(), SelectAll(), Selection(), SetSelection(a, b), Changed, Submitted, FocusChanged, KeyPressed }`（`Version()` 随聚焦、光标、选区、IME 预编辑与文本变化单调更新）。
- `ctx.AddSlot` / `ctx.AddCommand` / `ctx.AddSettingsPage` / `ctx.AddPanel` / `ctx.AddDialog` 返回贡献句柄 `{ Refresh(), Withdraw() }`（重注册前调用 `Withdraw()` 释放旧句柄，对应 `bridge/ctx.rs`）。
- `ctx.AddSlot({ id, at: "composer.toolbar", render(view, props) })`：输入框工具栏开关。
- `ctx.AddSlot({ id, at: "sidebar.section", render(view, props) })`：左侧导航栏入口（仅红队模式开启时显示，在空白新会话页也可一键进入红队数据）。
- `ctx.AddCommand({ id, title, run })`：注册命令面板入口（`Ctrl+K` 搜索「红队数据」即可打开）。
- `ctx.AddSettingsPage({ id, icon, title, entries, render(view, props) })`：设置页（内部通过状态切换二级页，保持主设置页精简）。
- `ctx.AddPanel({ id, title, description: "", icon, width, render(view, props) })`：会话右侧面板。
- `ctx.AddDialog({ id, title, size: "fullscreen", render(view, props) })`：全屏弹窗（空白页或设置页无右侧栏时自动回退弹出）。

### 4.4 Desktop UI 实测避坑清单

1. **`view.Memo(id, key, fn)` 粒度与性能红线（对照 `field.rs` + `plugins/file/panel.js`）**：
   - `key` 必须是 O(1) 轻量摘要（如 `localeVersion` + `Boolean(view.dark)` + 标量 `revision` / `envRevision`），**禁止**将 40 KB 提示词正文或红队列表/环境记录本体序列化进 Memo key；
   - **所有 `view.Memo` key 必须包含 `Boolean(view.dark)`**，确保明暗主题切换立即刷新缓存节点；
   - **禁止用整页巨型 `view.Memo` 包住 `ui.field`**：`ui.field` 在渲染时快照 `TextEdit`（聚焦态、光标、选区、IME 预编辑与文本）。一旦外层 `view.Memo` key 缺少 `editor.Version()`，点击输入框修改 `edit.focused` 后外层 Memo 命中旧缓存，输入框会永久停在未聚焦旧快照而无法打字！正确做法是按 `plugins/file/panel.js` 拆分为细粒度 `view.Memo` 槽位：仅包含 `ui.field` 的小槽位以 `editor.Version()` 为 key，周围的列表/环境/设置卡片各自独立 Memo，既保证输入、选区与中文 IME 丝滑响应，又避免敲键时重绘整页。
2. **全屏 Dialog 关闭按钮**：`size: "fullscreen"` 弹窗需要插件自行在工具栏渲染关闭按钮；`Dialog.Open(id, { triggerId })` 传入触发元素 ID，关闭时按顺序尝试 `props.close?.()` → `props.onClose?.()` → `props.dismiss?.()` → `view.Close?.()` → `Dialog.Close(id)` → 回退无参 `Dialog.Close()`。
3. **可复制文本**：Rune/Psychoscript 插件面板中的 `ui.settingsRow` 与普通 `ui.text` 不支持鼠标拖选划词；需要用户**选择性复制**条目（如单个工具名、单组工具清单）时，应渲染为可点击的芯片按钮（`ui.button`）+ 按组复制按钮，统一通过 `System.CopyText` 写入剪贴板并弹 Toast 反馈。
4. **原生 Tab 样式**：用 `ui.row({ role: "tablist" })` + `ui.row({ role: "tab", fill: active ? "surface-active" : undefined, hover: "surface-hover" })` 实现轻量标签栏，不要用黑底 `ui.button(variant: "primary")` 充当 Tab。
5. **图标名陷阱**：`ui.icon("search")` 在桌面端会回退成文件图标，搜索框不传无效图标名。
6. **多窗口/多项目事件隔离**：`Server.OnEvent` 必须校验 `sameProject(event)`（Windows 盘符大小写不敏感）与 `sameSession(event)`，防止跨会话误弹设置页或 Toast。
7. **窄侧栏 `ui.settingsRow` 宽度保护**：`ui.settingsRow(meta, rightControl)` 的右侧控件不会自动换行；在窄面板（如 420 px 侧栏）中右侧最多放 1 个短徽章或 1 个按钮，多个操作按钮或状态清单应独立放到下一行 `ui.row` / `ui.col`，否则会把左侧标题/说明挤压成单字竖排并裁切右侧按钮。
8. **局部、侧栏与全屏弹窗滚动容器规范**：
   - 在已自带外层滚动的设置页中，`ui.col({ scrollY: true })` 必须同时提供固定上限 `h`（如 `h: 360`），否则容器随长文本无限撑高而无滚动条；
   - 在 `ctx.AddPanel` 侧栏与 `ctx.AddDialog({ size: "fullscreen" })` 全屏弹窗中，宿主外框均**不自动滚动、超出即裁剪**，根节点必须用 `ui.col({ w: "full", h: "full", grow: 1, minH: 0 }, [ui.col({ w: "full", grow: 1, minH: 0, scrollY: true }, children)])` 才会有纵向滚动与滚动条。
9. **主题契合与共享设计原语**：所有桌面端视图禁止硬编码十六进制色值，只使用语义 token（`text-chrome` / `text-muted` / `bg-base` / `surface-active` / `surface-hover` / `shadow: "raised"` / `status-*`），并通过 [ui-helpers.js](../packages/adapter-opencode/gui/ui-helpers.js) 复用 `subpageHeader`、`mutedNote`、`segmentedOption`、`insetBox` 与 `actionButton`；选中态用柔和 `surface-active` 代替刺眼的 `variant: "primary"`。
10. **避免嵌套弹窗交互**：在面板或全屏 Dialog 内部进行选择/输入（如切换靶标、新建靶标）时，优先使用内联展开面板（`insetBox` + `editorShell` + `actionButton`），不要嵌套调用 `Dialog.SelectAsync` / `Dialog.PromptAsync`，避免单弹窗宿主限制或跨版本返回值差异导致按钮点击无反应。
11. **`ui.field` 真实契约（对照 `plugin_host/ui/nodes/field.rs`）**：
    - `ui.field` 必须直接挂载在以 `editor.Version()` 为 key 的细粒度 `view.Memo` 槽位中，不要用假按钮懒切换，也不要传无效的 `h` 高度；
    - 善用原生属性：`dir: "auto"`、`clearable: true`（Rust 侧原生根据文本非空自动显示清除叉号）、`keys: ["Escape"]`（触发 `editor.KeyPressed` 实现一键清空/取消）、`onSubmit: view.Handler(...)`（回车直接提交新建靶标或添加规则）。

---

## 5. CLI / TUI Plugin API（SolidJS / OpenTUI）

对应项目文件：[src/tui.tsx](../packages/adapter-opencode/src/tui.tsx)、[src/tui/theme.ts](../packages/adapter-opencode/src/tui/theme.ts)、[src/tui/views.tsx](../packages/adapter-opencode/src/tui/views.tsx)、[packages/core/tui-engine.js](../packages/core/tui-engine.js)。

### 5.1 入口与宿主机能力探测

```tsx
export default {
  id: "opencode-purge-tui",
  setup(context) {
    // 所有宿主 API 均做 feature-detect + try/catch，绝不向宿主抛错
    return () => { /* dispose 全部订阅、插槽、路由与 keymap layer */ }
  },
}
```

- **RPC 与模型列表**：
  - `const rpc = context.client.rpc(PurgeRpc)`，调用时透传 `directory ? { location: { directory } } : undefined`；
  - `rpc.events.on("status", cb)` 监听服务端推送；
  - `context.client.model.list(dir ? { location: { directory: dir } } : {})` 读取模型目录；
  - `context.data.on("server.connected", cb)` 在重连后刷新状态；若当前处于红队界面（`screen() === "redteam"`）同步调用 `loadRedteam({ includeEnv: true })`。

### 5.2 命令注册与页面挂载

- **客户端斜杠命令**：通过 `context.keymap.layer(() => ({ mode: "global", commands: [{ id, title, description, group, palette: true, slash: { name: "purge", arguments: true }, run }] }))` 注册。**绝不在服务端注册 `/purge` 会话命令**，避免无会话时触发服务端创建空会话。
- **插槽与路由**：
  - `context.ui.slot({ append: "sidebar.footer", render })`：侧边栏页脚状态入口；
  - `context.ui.slot({ append: "session.panel", render })`：会话内全屏/面板挂载；
  - `context.ui.router.register({ name: "opencode-purge-settings", render })`：无会话时的独立路由挂载。

### 5.3 键盘与弹窗交互避坑清单

1. **Modal `KeyLayer` 必须对文本输入态让路**：
   - `context.keymap.mode.push("modal")` + `context.keymap.layer(() => ({ mode: "modal", enabled, commands }))` 会优先截获 `escape` / `return` / `space` / 方向键；
   - 进入过滤/搜索输入态（如 `redteamData().filterEditing`、`redteamConfig().searchEditing`）或打开宿主弹窗（`promptActive()`）时，**必须让 `enabled` 为 `false`**，否则 `useKeyboard` 收不到 `Esc` / `Enter` / `Space`，用户会被锁死在编辑态。
2. **弹窗期间同步置位 `promptBusy` 与 `setPromptActive(true)`**：
   - 调用 `await context.ui.dialog.prompt(...)` 或 `await context.ui.dialog.select(...)` 前后必须用 `try/finally` 维护 `promptBusy` 和 `promptActive`，防止底层 `KeyLayer` 和 `useKeyboard`（如快捷键 `f`）拦截弹窗输入。
3. **`dialog.select` 参数**：
   - 传 `{ title, current, options: [{ title, value, description }] }`，Promise 返回选中的 `value`（取消返回 `undefined`）；务必传 `current` 让列表默认定位到当前选中项。
4. **主题契合与对比度保护**：
   - [src/tui/theme.ts](../packages/adapter-opencode/src/tui/theme.ts) 同时兼容 OpenCode V2 嵌套语义 token（`text.base` / `text.muted` / `border.subtle` / `border.active` / `background.raised.high` / `background.element` / `text.feedback.*.base`）与扁平主题 token（`text` / `textMuted` / `borderSubtle` / `borderActive` / `backgroundElement` / `backgroundPanel` / `selectedListItemText` / `success` / `warning` / `error`），支持 OpenTUI RGBA 对象（`toInts()` / `{ r, g, b }`）与 hex/rgb 字符串，缺失时回退中性低饱和的 `tuiFallbackPalette(themeIsLight())`；
   - 选中行背景优先使用柔和抬升表面（`background.raised.high` / `background.element`），**禁止**使用高饱和 `background.action.primary.focused`；前景色通过 WCAG 相对亮度对比度校验（`contrastRatio >= 3.0`）在明暗主题下始终保证清晰可读；
   - **5 级语义配色铁律与分段着色**：`muted`/`dim` 仅用于只读说明与禁用/锁定项，**禁止**将可交互按钮或可切换开关设为 `muted`；普通按钮与开关标题用主题主前景色 `text`、导航入口与激活 Tab 用 `accent`、勾选符号 `[x]` 与主启用按钮用 `success`、重置/删除类操作（如 `[恢复默认设置]`、`[删除靶标]`、`[清空技能]`）用 `warning`；行内通过 `parts` 分段着色并用 `clipParts` 按字素单元格宽度安全截断；
   - 中文宽字符与 Emoji 截断统一走 `packages/core/tui-engine.js` 的 grapheme cell-width 算法（`visibleWidth` / `truncatePlain` / `clipParts`）。
5. **GUI ↔ TUI 界面结构对齐**：
   - 两端主设置页均为 3 张精简卡片：**状态**（含注入结论摘要与「预览」入口）、**全局设置**、**红队模式**；
   - 两端共享 4 个对称二级页：**只读预览**（可展开正文）、**模型策略**（即时自动保存 + 顶部「返回设置」，无底部确认/取消按钮）、**红队角色与技能**（预设 + 搜索 + 分组折叠）、**红队数据**（靶标切换/新建 + 6 类只读列表 + 环境状态与 `已配 x/3` 汇总）。

---

## 6. 运行时与存储约束

对应项目文件：[src/redteam/db.js](../packages/adapter-opencode/src/redteam/db.js)。

- **Bun 优先**：OpenCode 服务端运行于 Bun，红队库直接使用 `bun:sqlite`（`<数据目录>/redteam/redteam.db`），设置 `PRAGMA journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`、`user_version` 迁移版本。
- **Node 单元测试友好**：使用 `createRequire(import.meta.url)("bun:sqlite")` 延迟加载，使 Node 单测可以导入依赖 `db.js` 的模块并注入内存 store；非 Bun 环境实际调用 `createStore()` 时明确抛错，不做 JSON/Node 回退。
- **SQL-first 性能规范**：过滤、搜索（`INSTR(LOWER(data), ?)`）、分页（`ORDER BY id DESC LIMIT ? OFFSET ?`）、资产优先级/待评估排序（`queryAssets` 的 SQL `CASE priority` 与 `LIMIT`）、去重（`upsertAsset`）与统计（`assetStats`）全部下推 SQL 与复合索引，避免全表 `JSON.parse`。
- **Preflight 零子进程探测**：通过单次遍历 `PATH` 目录检查命令存在性（Windows 结合 `PATHEXT`，POSIX 结合 `X_OK`），禁止同步 `spawnSync("where"/"which")` 循环阻塞服务端事件循环。

---

## 7. 变更与重构自检清单

每次修改适配层、新增接口或重构后，逐项核对：

1. **零第三方运行时依赖**：`dist/opencode-purge/src/`（`.js/.mjs/.ts/.tsx`）与 `gui/`（`.js`）只允许相对路径、`node:*`、`bun:*` 以及对应宿主内置模块（TUI：`solid-js`/`@opentui/solid`；Desktop：`@opencode/plugin`/`@opencode/ui`），由 [verify.mjs](../scripts/verify.mjs) 自动门禁校验。
2. **中英文词表严格对齐**：`common.zh.json` / `common.en.json`、`opencode.zh.json` / `opencode.en.json` 键集与 `{{placeholder}}` 完全一致，后端不向 UI 输出硬编码单语提示。
3. **Transform 一次注册 + `reload()` 重放**：`AgentEditor` 用 `update(id, fn)` 且写 `agent.system`；所有工具声明完整 JSON Schema `properties`。
4. **外部配置热同步**：`state.ensureFresh()` 返回变更时同步刷新红队注册态。
5. **秘密零泄露**：任何 RPC、日志、Toast、复制模板中均不包含环境变量密钥明文。
6. **构建与验证全绿**：执行 `npm run check && npm run build:check`，确认 Node 测试、Bun DB/RPC 测试、`verify.mjs` 与 `dist/` 一致性全部通过。
