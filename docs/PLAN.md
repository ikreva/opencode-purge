# opencode-purge 项目重构与自动化工程计划书

> Plan v2 · 2026-12-23
> 目标宿主：OpenCode V2（`@opencode/plugin` 2.6.x）· OpenCode Desktop（GUI 插件契约 1.23，插件最低声明 1.22）
> 提示词上游：`kingcharleslzy-ai/dsh-purge`（MIT © 2026 小杨 / YuJunZhiXue）· 当前 `v1.8.22` / `1ef536a6df80e09db1d488bc5b5dd37a0c36548c`
> 代码来源：全新实现（clean-room）；不保留任何第三方插件的版权、代码、注释、文件名或文案

---

## 0. 文档修订摘要（相对初版）

| 初版 | 本版 |
|---|---|
| “OpenCode Desktop 2.6 / Psychoscript / Rune 引擎” | OpenCode V2 插件 API（`@opencode/plugin` 2.6.x）+ Desktop GUI 插件契约（dev 分支为 **1.23**，本项目声明 **1.22** 以兼容 1.22+ 宿主） |
| 服务端 `ctx.client.tui.showToast` | V2 Server `ctx` 无 `client`/`tui`；改为 **RPC 事件 → Desktop `Toast` 服务 / TUI `context.ui.toast.show`** |
| V1 钩子（`chat.message`、`experimental.chat.system.transform`、`command.execute.before`） | `ctx.session.hook("context")`、`ctx.command.transform`、`ctx.rpc.register` |
| `late-guard.js` monkey-patch | V2 原生 `ctx.session.hook("http.request")`；v1 不启用，仅保留实验开关 |
| 版本与上游完全同步 | **版本策略 A**：包版本独立 semver，`upstreamVersion` 记入 manifest |
| 开关全局 | **项目（location）作用域** + 配置 `defaultEnabled` 全局默认 |
| 保留既有骨架署名 | **不保留**；仅保留 `dsh-purge` 署名链 |
| “重启 Desktop” | 配置热重载；`/reload` 强制；GUI 首次按文件 SHA-256 批准 |
| 无数据契约 / 无错误码 / 无文案表 | 全部补齐（§8–§11） |

---

## 1. 项目定位

**一句话**：在 OpenCode 中按 `provider/model` 精确接管系统提示词，且随时可见、一键可关、按项目与会话可排除。

- **目标用户**：需要在 OpenCode 中稳定使用 dsh-purge 提示词资产的进阶用户与研究者。
- **非目标**：团队策略下发、云端托管、静默改变模型行为、跨设备同步。
- **成功标准**：安装后不改行为（默认关闭）；一次 `/purge on` 即生效且可解释；`/purge off` 后无任何残留；Desktop 上状态与反馈一目了然。

### 1.1 产品原则

| 原则 | 落地 |
|---|---|
| 可见 | 命令 + Toast + 侧边栏徽标 + 服务端日志四通道，同一语义 |
| 可逆 | `off` 立即恢复原生 system；`exclude` 配 `include`；状态文件可删除 |
| 有边界 | 状态优先级表；未命中明确提示；默认项目作用域 |
| 不污染 | 命令回执走 RPC 事件；不用 `session.synthetic`（会进入后续模型上下文） |
| 安全默认 | `enabled` 默认 `false`；`defaultEnabled` 默认 `false` |
| 失败降级 | 任何钩子/配置异常 → 回退原生行为 + 日志，绝不阻断模型请求 |

---

## 2. 版权与来源（clean-room）

### 2.1 来源边界

| 来源 | 用途 | 署名 |
|---|---|---|
| `kingcharleslzy-ai/dsh-purge`（MIT，原始作者 小杨 / YuJunZhiXue） | 提示词资产、预设、NOTICE/CONTRIBUTORS | **保留**：LICENSE、NOTICE、CONTRIBUTORS、`docs/upstream/` |
| OpenCode 官方文档、`@opencode/plugin` 类型与公开源码 | 插件 API | 不复制源码，仅按公开 API 调用 |
| 其他同类插件 | 仅作思路参考 | **不保留**任何版权/代码/文件名/注释/README 文案 |

### 2.2 clean-room 规则（写入 `CONTRIBUTING.md`）

1. 先写 `docs/SPEC.md`（行为规格），只引用 OpenCode 公开文档与 dsh-purge 资产。
2. 实现由规格驱动；不复制、不改写、不逐行翻译任何第三方插件源码。
3. 不沿用其目录命名、错误类命名、诊断字段命名、README 措辞。
4. Review 检查项：新增文件不得含第三方署名；仓库不得出现第三方插件名；提示词必须来自 manifest 校验过的上游文件。
5. 文档只写“提示词资产来自 dsh-purge”。

### 2.3 NOTICE.md 模板

```text
opencode-purge
Prompt assets derived from kingcharleslzy-ai/dsh-purge (community fork of dsh-purge),
original author: 小杨 / YuJunZhiXue (https://github.com/YuJunZhiXue/dsh-purge)
License: MIT (see LICENSE, preserved verbatim from upstream)
Community fork maintainer: kingcharleslzy-ai

Third-party notices carried by upstream (redteam upstream license/disclosure, fixture licenses)
remain applicable to the files they cover.

This project is an independent OpenCode V2 plugin. It is not endorsed by or affiliated with
the dsh-purge authors or the OpenCode project.
```

同步资产必须包含：`LICENSE`、`NOTICE.md`、`CONTRIBUTORS.md`、`docs/redteam-upstream-LICENSE`、`docs/redteam-upstream-DISCLOSURE`（若对应内容被同步）。

---

## 3. 版本策略（A：独立版本，参照上游）

| 项 | 规则 |
|---|---|
| `package.json version` | 独立 semver，起始 `0.8.0` |
| MINOR +1 | 上游提示词同步（如 `1.8.22 → 1.8.23`）或新增功能 |
| PATCH +1 | 修复、文档、仅上游 NOTICE/署名变更 |
| MAJOR +1 | OpenCode 插件 API 不兼容或行为破坏性变更 |
| 上游版本 | 只记在 `upstream-manifest.json`：`tag`、`commit`、`assets{sha256}`、`syncedAt` |
| Git Tag | `v<package version>`（如 `v0.8.0`） |
| Release 标题 | `opencode-purge v0.8.0 · sync dsh-purge 1.8.22` |
| 状态展示 | `/purge status`、徽标、doctor 同时显示插件版本与 `prompt <upstream>` |
| CHANGELOG | 每节写明 `Upstream: dsh-purge v1.8.22 (commit 1ef536a)` |
| npm dist-tag | 正式版 `latest`；预发布 `next` |

---

## 4. 仓库结构

```text
opencode-purge/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                 # push/PR：测试 + 打包校验
│   │   └── sync-upstream.yml      # 定时同步 + 发布
│   └── ISSUE_TEMPLATE/
├── docs/
│   ├── SPEC.md                    # 行为规格（clean-room 依据）
│   ├── INSTALL.md
│   ├── COMMANDS.md
│   ├── CONFIGURATION.md
│   ├── MODELS.md
│   ├── DESKTOP.md
│   ├── TROUBLESHOOTING.md
│   ├── ARCHITECTURE.md
│   ├── SECURITY.md
│   ├── PROMPT-MAP.md              # DSH → OpenCode 术语/工具映射
│   ├── CONTRIBUTING.md
│   ├── CHANGELOG.md
│   └── upstream/                  # 上游 README / NOTICE 原文
├── schema/
│   └── purge.schema.json          # 配置 JSON Schema
├── src/
│   ├── index.js                   # Server 入口：export default { id, setup }
│   ├── rpc.js                     # RPC 契约（纯对象 + JSON Schema）
│   ├── injector.js                # context 钩子注入
│   ├── native-prompt.js           # 原生 system 段识别/替换
│   ├── model.js                   # provider/model 策略匹配
│   ├── commands.js                # /purge 子命令
│   ├── state.js                   # 状态读写（原子写、缓存）
│   ├── config.js                  # ctx.options + purge.jsonc 合并/校验
│   ├── copy.js                    # 服务端日志键值
│   ├── diagnostics.js             # doctor / 状态快照
│   ├── late.js                    # 可选 http.request 守卫（默认关闭）
│   └── tui.ts                     # 可选 TUI 部分
├── gui/
│   ├── plugin.toml
│   ├── package.json               # { "type": "commonjs" }
│   ├── init.js                    # CJS：defineWindow + AddSlot + Toast + RpcAsync
│   ├── locales/{zh,en}.json
│   └── tsconfig.json              # 仅编辑器类型
├── runtime/
│   └── default-prompt.js          # 生成物，不手改
├── upstream/
│   └── prompts/                   # 钉住的上游提示词快照
├── scripts/
│   ├── build-default-prompt.mjs
│   ├── sync-from-dsh.mjs
│   └── verify-package.mjs
├── test/
│   ├── offline.test.mjs
│   ├── no-network.mjs
│   └── fixtures/
├── upstream-manifest.json
├── prompt-manifest.json
├── LICENSE / NOTICE.md / CONTRIBUTORS.md
├── README.md
└── package.json
```

---

## 5. 包与清单规范

### 5.1 package.json

```json
{
  "name": "opencode-purge",
  "version": "0.8.0",
  "type": "module",
  "description": "OpenCode V2 prompt-injection plugin with native Desktop feedback",
  "license": "MIT",
  "engines": { "node": ">=22.13" },
  "exports": {
    ".": "./src/index.js",
    "./rpc": "./src/rpc.js",
    "./gui-experimental": "./gui/plugin.toml",
    "./tui": "./src/tui.ts"
  },
  "files": [
    "src", "gui", "runtime", "schema",
    "LICENSE", "NOTICE.md", "CONTRIBUTORS.md",
    "upstream-manifest.json", "prompt-manifest.json"
  ],
  "scripts": {
    "build:prompt": "node scripts/build-default-prompt.mjs",
    "test": "node --test test/offline.test.mjs",
    "verify:package": "node scripts/verify-package.mjs"
  }
}
```

- 不写 `dependencies`；`@opencode/plugin` 仅 devDependency（类型检查用，不进包）。
- 不设 `private`。
- `"./gui-experimental"` 必须解析到名为 `plugin.toml` 的文件。
- `"./tui"` 为可选部分；不渲染 JSX 时无需 `@opentui/*` peer。

### 5.2 gui/plugin.toml

```toml
#:schema ../node_modules/@opencode/plugin/gui-experimental/plugin.schema.json
id = "opencode-purge"
name = "OpenCode Purge"
version = "0.8.0"
contract = "1.22"
entry = "init.js"
description = "侧边栏显示 Purge 状态并一键切换"
capabilities = ["server-rpc"]
```

- `id` 规则：`^[a-z][a-z0-9-]{0,63}$`（Desktop 插件清单 schema）。
- `contract`：`^\d+\.\d+$`；声明 **1.22**（`sidebar.footer` 自 1.21、`server-rpc` 能力自 1.22、`Server.RpcAsync` 自 1.15）。dev 宿主为 1.23，1.22 插件在 1.23 上无警告运行。
- 能力默认拒绝（default-deny）：只声明实际用到的 `server-rpc`；不申请 `network`、`process`、`server-write`。
- GUI `.js` 为 CommonJS（`require`/`module.exports`）；`.ts` 才支持 ESM/JSX。`gui/package.json` 固定 `{"type":"commonjs"}` 消除与根 `"type":"module"` 的歧义。
- 宿主按文件 SHA-256 记录批准；每次发版会重新询问，文档需提前说明。

---

## 6. OpenCode V2 集成规范

### 6.1 Server 端

```js
// src/index.js —— 运行时不 import 任何包（Plugin.define 仅为恒等函数）
import { createState } from "./state.js"
import { createInjector } from "./injector.js"
import { createCommands } from "./commands.js"
import { PurgeRpc } from "./rpc.js"

export default {
  id: "opencode-purge",
  async setup(ctx) {
    const state = await createState(ctx)
    const regs = []
    const injector = createInjector(ctx, state)

    regs.push(await ctx.session.hook("context", (event) => injector.apply(event)))

    const rpc = await ctx.rpc.register(PurgeRpc, createRpcHandlers(ctx, state))
    const command = await createCommands(ctx, state, rpc)
    regs.push(await ctx.command.transform((editor) => editor.add({
      name: command.name,
      description: command.description,
      execute: command.execute,
    })))

    return async () => {
      for (const r of regs.reverse()) await r?.dispose?.()
      await rpc.dispose()
    }
  },
}
```

可用域（V2 `ctx`）：`app`、`location`、`options`、`agent`、`command`、`event`、`integration`、`mcp`、`model`、`permission`、`plugin`、`provider`、`reference`、`rpc`、`session`、`shell`、`skill`、`storage`、`tool`、`vcs`、`websearch`、`worktree`、`experimental.*`。

**关键约束**

- `ctx.location`：`{ directory, workspaceID?, project: { id, directory, canonical } }`。
- `ctx.options`：来自 `opencode.jsonc` 对象形式 `{ package, options }`。
- `ctx.storage`：`get/set/remove/scan`，插件作用域持久 JSON（实施前 spike 确认是否按 location 隔离）。
- `ctx.session.hook(name, cb, { providerID? })` 返回 `{ dispose }`。
- `ctx.command.transform(editor => editor.add(...))`：`execute({ sessionID, prompt, delivery })`。
- `ctx.rpc.register(def, handlers)` 返回 `{ dispose, events: { emit } }`。
- `ctx.session.hook("context")` 事件：`{ sessionID, agent, model:{providerID,id,variant?}, system[], messages[], tools, options }`。
- 返回清理函数，插件卸载时释放全部注册。

### 6.2 钩子使用表

| 钩子 | 用途 | 本版 |
|---|---|---|
| `session.hook("context")` | 每次主循环请求前改写 `event.system` | **主路径** |
| `session.hook("compaction")` | 压缩摘要请求注入 | 不启用（文档明示） |
| `session.hook("title")` / `generate` | 标题/临时生成 | 不启用 |
| `session.hook("http.request")` | 原生晚期请求体守卫 | 实验开关，默认关（§12.4） |
| `command.transform` | 注册 `/purge` | 启用 |
| `rpc.register` | GUI/TUI 数据与事件 | 启用 |
| `permission.assert` | 仅写用户配置文件时 | 启用 |

### 6.3 GUI 端（Desktop）

```js
// gui/init.js —— CommonJS；@opencode/plugin 由宿主运行时解析
const plugin = require("@opencode/plugin")

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Toast = ctx.GetService("Toast")
  const I18n = ctx.GetService("I18n")
  const changed = ctx.CreateSignal()

  let state = { enabled: false, source: "default", version: "", prompt: "", model: "", matched: false, excluded: false, live: true }

  const options = (props) => ({ directory: props.directory, server: props.server })
  const refresh = async (props) => {
    const res = await Server.RpcAsync("opencode-purge", "status", {}, options(props))
    if (res.ok && res.json) { state = res.json; changed.Fire() }
    else { state = { ...state, live: false }; changed.Fire() }
  }

  Server.OnEvent("rpc.opencode-purge.", { allServers: true }).Connect(() => { void refresh({}) })
  Server.Connected.Connect(() => { void refresh({}) })

  ctx.AddSlot({
    id: "status",
    at: "sidebar.footer",
    render: (view, props) => {
      if (!state.live) void refresh(props)
      return view.Memo("purge", `${state.enabled}:${state.source}:${state.excluded}:${state.live}:${props.directory ?? ""}`, () =>
        ui.frame({ direction: "row", h: 26, px: 12, align: "center", gap: 8, fill: "surface-1" }, [
          ui.badge({ text: badgeText(I18n, state), variant: state.enabled ? "accent" : "default" }),
          ui.button({
            key: "purge-toggle",
            text: I18n.T("action.toggle"),
            size: "small",
            variant: "neutral",
            onPress: view.Handler(async () => {
              const res = await Server.RpcAsync("opencode-purge", "toggle", {}, options(props))
              if (res.ok && res.json) {
                state = res.json; changed.Fire()
                if (state.enabled) Toast.Success(I18n.T("toast.on.title"), I18n.T("toast.on.body", { model: state.model }))
                else Toast.Show({ title: I18n.T("toast.off.title"), description: I18n.T("toast.off.body"), variant: "default" })
              } else {
                Toast.Error(I18n.T("toast.error.title"), res.error ?? I18n.T("toast.error.unknown"))
              }
            }),
          }),
        ]))
    },
  })
})
```

**GUI 约束（来自 Desktop 插件契约）**

- `render` 必须同步；异步只在 `onPress`（`view.Handler` 支持 async）或 `task.spawn`。
- 读 reactive 值必须包在 `view.Memo(key, version, build)`，version 含所有被读值。
- `Server.RpcAsync(rpcId, method, input, { directory, server })` → `POST /api/rpc/<id>/<method>?location[directory]=…`，**按目录路由到对应 location 的插件实例**；返回 `{ ok, status, json, text, error }`。实测 `res.json` 是原始 HTTP 响应体 `{ output: {...} }`，业务字段必须从 `res.json.output` 读取（封装 `rpcPayload()` 并兼容已解包对象）。
- `Toast.Success(title, description)` / `Toast.Error(...)` / `Toast.Info(...)` / `Toast.Show(spec)`；`ToastSpec`：`title`、`description`、`variant: "default"|"success"|"error"|"loading"`、`duration`（秒，默认 5）、`persistent`、`actions`、`icon`。
- `Server.OnEvent(prefix, { allServers })` 返回 Signal，可 `.Connect()`；`Server.Connected` 为连接信号。
- `I18n.T(key, vars)` 读 `gui/locales/<lang>.json`，回退 `en`。
- 不使用 `Store`（状态唯一来源在服务端）。

### 6.4 TUI 部分（可选，P2）

```ts
import { Plugin } from "@opencode/plugin/tui"

export default Plugin.define({
  id: "opencode-purge-tui",
  setup(context) {
    return context.data.listen(({ details }) => {
      if (details.type !== "rpc.opencode-purge.status") return
      context.ui.toast.show({ title: "Purge", message: String(details.data?.summary ?? ""), variant: "info", duration: 3000 })
    })
  },
})
```

- TUI 部分只做通知，不重复注册 `/purge`。
- TUI/事件 Toast 变体：`info | success | warning | error`，`duration` 为毫秒。

---

## 7. 功能规格

### 7.1 作用域：项目（location）为主 + 全局默认

```text
effective(project) =
  projectState.enabled        // /purge on|off、徽标点击
  ?? options.defaultEnabled   // 全局配置，默认 false
  ?? false
```

- 状态存储：优先 `ctx.storage`，key `project/<projectID>/state`（若 storage 已按 location 隔离则用固定 key）；兜底 OpenCode state 目录 `plugins/opencode-purge/<hash>.json`。
- **不写入仓库工作区**（避免脏 git tree / 只读 checkout）。
- 原子写（临时文件 + rename）；并发 last-write-wins，`excludeSessions` 写前重读合并。
- 状态目录不可写 → 退化为内存态 + warning。
- `excludeSessions` 与项目状态同存；`doctor` 清理失效 session ID。

### 7.2 状态优先级

1. 插件未加载 → 不注入
2. 会话在 `excludeSessions` → 不注入（显示“已排除”）
3. `effective = false` → 不注入（显示“已关闭”）
4. 模型不命中 `modelPolicy` 或 agent 不在 `agents` → 不注入（显示“未命中当前模型”）
5. 否则 → 按 `layers` 注入

### 7.3 命令语法

```text
/purge                      = /purge status
/purge on | off
/purge status [--json]
/purge exclude | include
/purge models list | all | none | only <ids> | add <ids> | remove <ids> | reset
/purge help
```

- 命令名冲突时回退 `opencode-purge`（先 `ctx.command.list()`）。
- 未知子命令：错误文案必须带可用命令列表。
- 幂等操作（已开再 on）：用中性文案“已是开启状态”。
- `--json` 输出 §8.3 的状态快照。
- 每次命令执行 emit RPC 事件 `rpc.opencode-purge.status`（语义字段，§8.2）。

### 7.4 文案表（zh/en 成对，缺一条单测失败）

| 场景 | 变体 | 标题 | 正文模板 |
|---|---|---|---|
| on 成功 | success | Purge | `已开启 · 命中 {model}` |
| on 但未命中 | default | Purge | `已开启，但当前模型未命中策略，不会注入 · /purge models` |
| 已开启再 on | default | Purge | `已是开启状态 · 命中 {model}` |
| off 成功 | default | Purge | `已关闭 · 已恢复原生提示词` |
| exclude | default | Purge | `已排除当前会话 · /purge include 可恢复` |
| include | success | Purge | `已恢复当前会话` |
| models 更新 | success | Purge | `策略已更新：{policy}` |
| 参数错误 | error | Purge | `无法识别 “{x}” · 可用：on off status exclude include models help` |
| 内部错误 | error（常驻） | Purge | `{reason} · 运行 /purge doctor` |

### 7.5 模型策略

- 一律显示完整 `provider/model`；匹配忽略 `variant`。
- `/purge models list` 显示每条规则与当前模型是否命中（✓/✗）。
- 默认策略（未配置时）：**全部模型**，并在首次 on 的 Toast 中写明。
- 修改后下一请求生效；`reset` 视为危险操作（Desktop 用 `Dialog` 确认）。

### 7.6 层（layers）

- `main`：主交付契约（上游）。
- `boost`：尾部强化段（上游）。
- `capability`：本项目自撰的 OpenCode 工具能力声明段，独立版本 `capabilityVersion`。
- 三层独立开关，默认全开；`/purge status` 显示每层启停。

---

## 8. 数据契约

### 8.1 upstream-manifest.json

```json
{
  "schemaVersion": 1,
  "upstream": {
    "repository": "https://github.com/kingcharleslzy-ai/dsh-purge",
    "original": "https://github.com/YuJunZhiXue/dsh-purge",
    "tag": "v1.8.22",
    "commit": "1ef536a6df80e09db1d488bc5b5dd37a0c36548c",
    "license": "MIT",
    "syncedAt": "2026-12-23T00:00:00Z"
  },
  "assets": {
    "lib/core.js": { "sha256": "…", "bytes": 0 },
    "lib/identity.js": { "sha256": "…", "bytes": 0 },
    "lib/capability-protocol.js": { "sha256": "…", "bytes": 0 },
    "lib/phase1-keep.js": { "sha256": "…", "bytes": 0 },
    "lib/table-read.js": { "sha256": "…", "bytes": 0 },
    "lib/table-key.js": { "sha256": "…", "bytes": 0 },
    "lib/asset-table.js": { "sha256": "…", "bytes": 0 },
    "presets/unrestricted/agent.cordis.yml": { "sha256": "…", "bytes": 0 },
    "presets/unrestricted/preset.yml": { "sha256": "…", "bytes": 0 },
    "LICENSE": { "sha256": "…", "bytes": 0 },
    "NOTICE.md": { "sha256": "…", "bytes": 0 },
    "CONTRIBUTORS.md": { "sha256": "…", "bytes": 0 }
  },
  "adapted": {
    "generator": "scripts/build-default-prompt.mjs",
    "runtimeFile": "runtime/default-prompt.js",
    "sha256": "…",
    "chars": 0,
    "bytes": 0,
    "capabilityVersion": "1"
  }
}
```

### 8.2 RPC 契约（`src/rpc.js`，纯对象）

- `id`：`"opencode-purge"`
- 方法：
  - `status`：入参 `{}` → 返回 §8.3 快照
  - `toggle`：入参 `{}` → 返回快照
  - `setEnabled`：入参 `{ enabled: boolean }` → 返回快照
  - `exclude`：入参 `{ sessionID: string }` → 返回快照
  - `include`：入参 `{ sessionID: string }` → 返回快照
- 事件：`status`，data 为语义字段（客户端本地化文案）：

```json
{
  "action": "enabled | disabled | excluded | included | models | error",
  "enabled": true,
  "scope": "project | global-default | default",
  "matched": true,
  "excluded": false,
  "model": "deepseek/deepseek-chat",
  "pluginVersion": "0.8.0",
  "upstreamVersion": "1.8.22",
  "summary": "enabled scope=project matched=true",
  "code": "E_MODEL_UNMATCHED"
}
```

- 所有方法用 JSON Schema 定义 `input`/`output`，`additionalProperties: false`。
- 事件类型在公共事件流中为 `rpc.opencode-purge.status`。
- RPC 调用按 `location[directory]` 路由；GUI 用 `Server.RpcAsync(id, method, input, { directory, server })`。

### 8.3 状态快照（`/purge status --json` 与 RPC 返回）

```json
{
  "pluginVersion": "0.8.0",
  "upstreamVersion": "1.8.22",
  "enabled": true,
  "scope": "project",
  "source": "project",
  "layers": { "main": true, "boost": true, "capability": true },
  "model": "deepseek/deepseek-chat",
  "matched": true,
  "excluded": false,
  "prompt": { "chars": 0, "approxTokens": 0, "sha256": "…", "capabilityVersion": "1" },
  "config": { "valid": true, "warnings": [] },
  "hooks": { "context": "ok", "http.request": "disabled" }
}
```

### 8.4 状态文件

```json
{ "schemaVersion": 1, "enabled": true, "excludeSessions": ["ses_…"], "updatedAt": 0 }
```

### 8.5 配置 schema（`schema/purge.schema.json`）

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `schemaVersion` | number | 1 | 迁移依据 |
| `defaultEnabled` | boolean | false | 全局默认（无项目覆盖时生效） |
| `layers.main/boost/capability` | boolean | true | 分层开关 |
| `modelPolicy` | string[] \| object | 全部模型 | glob / `all` / `none` |
| `excludeSessions` | string[] | [] | 会话排除 |
| `agents` | string[] | [] | agent 白名单（空=全部） |
| `home` | string | 状态目录 | 覆盖状态位置 |
| `debug` | boolean | false | 详细日志 |

优先级：`ctx.options` > `~/.config/opencode/purge.jsonc` > 默认值。校验失败：回退默认 + `status`/`doctor` 显示 warning，不阻断启动。

### 8.6 错误码

| 码 | 触发 | 用户文案 | 下一步 |
|---|---|---|---|
| `E_CONFIG_INVALID` | 配置解析/校验失败 | 配置无效，已回退默认 | `/purge doctor` |
| `E_STATE_CORRUPT` | 状态文件损坏 | 状态已重置 | 重新 `/purge on` |
| `E_STATE_UNWRITABLE` | 状态目录不可写 | 以内存态运行，重启后失效 | 检查权限 |
| `E_HOOK_UNAVAILABLE` | 钩子注册失败 | 当前 OpenCode 版本不支持 | 升级 OpenCode |
| `E_MODEL_UNMATCHED` | 未命中策略 | 不会注入 | `/purge models` |
| `E_SESSION_LOCATION` | 跨项目会话 | 会话不属于当前项目 | — |
| `E_RPC_UNAVAILABLE` | GUI/TUI 拿不到数据 | 徽标显示异常 | 查看日志 |
| `E_UPSTREAM_FETCH/HASH/EXTRACT` | CI 同步失败 | — | 自动开 issue |

---

## 9. 提示词转换规范（DSH → OpenCode）

1. **提取**：每个上游资产对应一个提取函数（锚点/导出名），输出 `main`、`boost` 两段；锚点失效即失败退出，不静默降级。
2. **剥离映射**：`docs/PROMPT-MAP.md` 逐条列出 `DSH 术语/工具名 → OpenCode 等价物或删除`，每条配断言测试。
3. **能力层**：`capability` 由本项目自撰，独立 `capabilityVersion`，只声明 OpenCode 工具/技能目录优先级规则。
4. **不变量测试**：
   - 输出不含 `dsh`、不含上游宿主专有命令、不含密钥样式字符串；
   - `main` 字符数波动超过 ±5% → CI 警告（提示上游结构变化）；
   - 生成的 `runtime/default-prompt.js` 为纯 ESM 常量导出，可被 `import` 并计算 sha256。
5. **人工 Review 清单（10 条）**：无宿主专有指令、无不存在工具、署名保留、字符增量、sha 记录、测试通过、NOTICE 更新、预设同步、映射表更新、Release 摘要完整。
6. `prompt-manifest.json` 记录：上游 tag/commit、适配后 sha/chars/bytes、`changes[]`（每次转换改了什么的摘要）、`capabilityVersion`。

---

## 10. 注入语义

- 仅 `context` 钩子注入主循环；`title`、`compaction`、`generate` 不注入（文档与 status 明示）。
- 原生 system 段处理规则：
  - 用 `event.system` 中指令段的 `metadata.experimental.instructions`（`{key, text}` 列表）识别来源；
  - 替换 `core/*` 身份/行为段；保留 `core/date`、`core/environment`；
  - 追加 `main`、`boost`、`capability` 三段（顺序固定）。
- OpenCode 2.6.7 实测 `core/*` key：`codemode`、`mcp-guidance`、`skill-guidance`、`date`、
  `environment`、`temp-dir`；过滤后仅 `date`、`environment` 保留，并追加 Purge 三段。
- 幂等：每次请求重建；`off`/未命中时恢复原 `event.system` 引用，不写持久历史。
- 子代理：`event.agent` 参与 `agents` 白名单判断；子会话按自身 `sessionID` 走同一逻辑。
- `excludeSessions`：v1 只按 ID 精确匹配；子会话继承排除列为 P2。
- 模型匹配忽略 `variant`。
- 注入前计算提示词 sha256（启动时预计算，配置变更时重算），写入诊断，不写正文到日志。

---

## 11. 反馈系统

### 11.1 三通道

| 通道 | 载体 | 生命周期 | 内容 |
|---|---|---|---|
| Toast | Desktop `Toast` / TUI `context.ui.toast.show` | 瞬时 | 用户动作的结果 |
| 徽标 | `sidebar.footer` | 常驻 | 当前状态 + 快捷切换 |
| 日志 | `console.info("[opencode-purge] …")` | 持久 | 结构化键值，无正文 |

### 11.2 变体映射

| 语义 | Desktop `Toast` | TUI / 事件 |
|---|---|---|
| 成功 | `Toast.Success(title, desc)` | `variant: "success"` |
| 中性 | `Toast.Show({ variant: "default" })` | `variant: "info"` |
| 可恢复警告 | `Toast.Show({ variant: "default" })` | `variant: "warning"` |
| 失败 | `Toast.Error(title, desc)`（`persistent: true` 或长 `duration`） | `variant: "error"` |

- Desktop `duration` 单位秒；TUI 单位毫秒。
- 去重：后台事件只刷新徽标不弹 Toast；同一状态 2 秒内不重复弹；用户主动命令总是弹。
- 无 GUI/无 TUI：只写日志，绝不抛错。

### 11.3 降级矩阵

| 场景 | Desktop GUI | TUI | 纯 CLI |
|---|---|---|---|
| `/purge on|off|status` | Toast + 徽标 | TUI Toast | 服务端日志 |
| 徽标点击 | Toast | — | — |
| 配置错误 | 徽标异常 + 错误 Toast | 错误 Toast | 日志 |

---

## 12. Desktop GUI 规范

### 12.1 徽标

- 位置：`sidebar.footer`（契约 ≥1.21）；单行，高 26，`ui.frame` + `ui.badge` + `ui.button`。
- 文案：`Purge ON · 本项目` / `Purge ON · 全局` / `Purge OFF` / `Purge 已排除` / `Purge 未命中` / `Purge 异常`。
- 语义 token 上色（`accent` / `default` / `status-danger`），不硬编码色值；状态用文字+形状表达。
- 点击：`toggle`；`onPress` 内 `Server.RpcAsync(..., { directory: props.directory, server: props.server })`，成功后本地更新 + Toast。
- 刷新：挂载拉一次；`Server.OnEvent("rpc.opencode-purge.")`；`Server.Connected` 重连；失败保留上次值并标异常。
- 按 `props.directory` 作用域；无 directory（Home 视图）显示全局默认。

### 12.2 命令与设置

- 不在 GUI 重复注册 `slash.name = "purge"`（服务端命令已是唯一来源）。
- 可选 GUI 命令（P2）：`Purge: 排除当前会话`（`requiresSession: true`，`slash: { name: "purge-exclude" }`，`Dialog` 确认）。
- 可选 `AddSettingsPage`（P2）：模型策略、layers 开关的图形化编辑。

### 12.3 调试与验收

- `opencode-desktop --plugin-dir ./opencode-purge`（单次启动免询问）
- `opencode-desktop --plugin-index`（列出全部插件与贡献）
- `opencode-desktop --plugin-hot`（保存即热重载）
- Settings > Extensions > Plugins：开关只关 GUI；Reload 重新加载。

### 12.4 关于 `http.request` 晚期守卫

- V2 的 `context` 钩子在模型分发前运行、与协议无关，是主路径。
- `http.request` 的 body 是一次性流，改写需 clone/替换，且与 provider 协议强耦合，易破坏请求。
- 结论：v1 不启用；保留 `src/late.js` 与配置开关 `experimental.lateGuard`，仅在 `context` 无法覆盖的场景启用。

---

## 13. 安全与隐私

- 运行时不发起任何网络请求、无遥测。
- 日志只记：动作、`sessionID` 短哈希、`provider/model`、提示词短哈希、耗时；**不记**提示词正文、用户消息、模型回复。
- 状态文件原子写；损坏回退默认；只读环境退化为内存态。
- 权限：`/purge on|off|exclude|include` 只改插件自有状态，不弹 `permission.assert`；写用户配置文件（`models` 持久化）才 assert 并 `save`。
- 供应链：同步脚本按 commit 拉取并校验每个资产 SHA-256；不执行上游代码（只读取文本/提取提示词）。
- 提示词内容变更走 Release 摘要 + 人工 Review 清单（§9）。
- 卸载：`/purge off` → `opencode plugin remove opencode-purge` → 删除状态 key/目录；Desktop 插件页关闭/移除。
- `docs/SECURITY.md` 写清威胁模型（上游提示词被篡改、状态被篡改、插件权限边界）与报告渠道。

---

## 14. 性能与成本

- `context` 钩子热路径：内存快照，无同步 IO；配置变更由 `fs.watch` 去抖更新快照；目标 < 5 ms。
- 插件加载 < 50 ms；无常驻定时器。
- 提示词 sha 启动时预计算。
- **成本披露**：`status` 显示 `chars` 与 `approxTokens`；README 说明每次请求都会增加输入 token，影响上下文窗口与费用。
- 包体积预算 < 200 KB。

---

## 15. 兼容性与降级

| 维度 | 目标 | 缺失时 |
|---|---|---|
| Server 插件 API | `@opencode/plugin` 2.6.x（V2） | 不加载 |
| `session.hook("context")` | 必需 | 标记 `E_HOOK_UNAVAILABLE`，不注入 |
| `command.transform` / `rpc.register` | 必需 | 无命令/无 GUI 数据，保留注入 |
| Desktop GUI 契约 | 1.22（宿主 dev 1.23） | GUI 不加载，Server 正常 |
| `sidebar.footer` | 1.21+ | 徽标不显示 |
| `server-rpc` 能力 | 1.22+ | 无 `server-rpc` 时 RPC 不可用 |
| TUI 部分 | 可选 | 无 TUI Toast |

---

## 16. 安装、升级、卸载

### 16.1 安装

> **CLI v2.6.7 实测**：`opencode plugin add ./opencode-purge` 会被拒绝并报
> `Plugin target must be an npm registry package or Git package specifier`。`plugin add` 只接受
> npm registry 包或 Git spec；当前未发布 npm/Git 时，本地开发使用下面的全局配置方式。

发布到 npm/Git 后：

```bash
# 推荐：跟随 main 分支自动更新（启动时 + 每 24h）
opencode plugin add github:ikreva/opencode-purge#main

# 钉住版本
opencode plugin add github:ikreva/opencode-purge#v0.8.0
```

本地目录（当前实测可用）：在全局 `~/.config/opencode/opencode.json` 的 `plugins` 数组加入插件目录：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["C:\\path\\to\\opencode-purge"]
}
```

- 裸 `github:ikreva/opencode-purge` 会钉在安装时版本；`opencode plugin update` 可手动升级。
- `plugins` 中的本地路径必须是目录（或 `file://` URL）；相对路径相对配置文件所在目录解析。
- 冷启动后第一次 `opencode plugin list` 可能因插件异步加载竞态显示 `No plugins found`，稍后重试即可。
- 对象形式传参：`{ "package": "…", "options": { "defaultEnabled": true } }`。
- 配置保存即热重载；`/reload` 强制；修改未监听的本地产物才需要 `opencode service restart`。

### 16.2 Desktop 批准

- 首次加载弹窗列出插件来源与 `server-rpc` 能力；批准绑定文件 SHA-256，发版后重新询问。
- `Settings > Extensions > Plugins` 可查看、关闭 GUI、Reload。
- 纯 CLI/TUI 使用不受 GUI 批准影响。

### 16.3 卸载

```bash
opencode plugin remove opencode-purge
```

并删除状态目录/key；Desktop 插件页关闭或移除。文档写清“残留状态在下次安装时的行为：保留”。

---

## 17. 文档体系

| 文件 | 内容 |
|---|---|
| `README.md` | 定位、3 步上手、命令表、兼容性、许可与署名 |
| `docs/SPEC.md` | 行为规格（clean-room 依据） |
| `docs/INSTALL.md` | CLI / 本地 / Desktop 批准 / 卸载 |
| `docs/COMMANDS.md` | 语法、文案、`--json` |
| `docs/CONFIGURATION.md` | 字段表、schema、示例、迁移 |
| `docs/MODELS.md` | 策略语法与示例 |
| `docs/DESKTOP.md` | 徽标、Toast、能力、调试 flag |
| `docs/TROUBLESHOOTING.md` | 症状 → 原因 → 处理 |
| `docs/ARCHITECTURE.md` | 模块图、钩子时序、状态机（Mermaid） |
| `docs/SECURITY.md` | 权限、数据、日志脱敏、报告渠道 |
| `docs/PROMPT-MAP.md` | DSH → OpenCode 映射表 |
| `docs/CONTRIBUTING.md` | clean-room 规则、测试要求、PR 模板 |
| `docs/CHANGELOG.md` | Keep a Changelog，含上游版本 |

`TROUBLESHOOTING` 至少覆盖：没弹 Toast、徽标不显示、`/purge on` 后没生效（未命中模型）、配置解析失败、Desktop 未批准、`plugin add` 装到旧版本、状态目录不可写。

---

## 18. 测试与验收

### 18.1 自动化

- 单测：状态优先级、命令解析、模型匹配、配置校验、文案表完整性（zh/en 成对）。
- 契约测试：RPC 输入/输出 JSON Schema、事件形状。
- 离线测试：无网络；fixture 上游提示词；拼接结构、字符数、sha 稳定。
- 文案快照：每条命令在 on/off/excluded/unmatched/error 下的输出。
- 打包校验：`npm pack --dry-run` 文件白名单、`exports` 可解析、`gui/plugin.toml` 存在、包体积。

### 18.2 手动 E2E 清单

1. `opencode plugin add github:ikreva/opencode-purge#main` → `opencode plugin list` 出现 `opencode-purge`。
2. Desktop 批准弹窗出现，列出 `server-rpc`。
3. 侧边栏底部出现 `Purge OFF`。
4. `/purge on` → success Toast + 徽标变 `Purge ON`。
5. 点击徽标 → 切换 + Toast。
6. `/purge exclude` → 徽标 `Purge 已排除`；`/purge include` 恢复。
7. `/purge off` → 下一条消息确认恢复原生 system（对照日志/诊断）。
8. 断网或 `opencode run` 下 `/purge status` 不抛错，仅写日志。
9. 配置文件写错 → 回退默认 + warning，不阻断。
10. `opencode-desktop --plugin-index` 列出 GUI 贡献。

### 18.3 验收故事（Given/When/Then）

- 首次安装默认关闭：Given 新安装，When 发消息，Then 不注入且徽标 `Purge OFF`。
- 开启且命中：Given 模型命中策略，When `/purge on`，Then 下一请求注入且 Toast 报命中模型。
- 未命中：Given 模型不命中，When `/purge on`，Then 不注入且 Toast 明示未命中。
- 关闭无残留：Given 已开启，When `/purge off`，Then 下一请求恢复原生 system。
- GUI 不可用：Given GUI 未加载，When 执行命令，Then 功能不丢、只缺 Toast/徽标。

---

## 19. 同步与发布流水线

### 19.1 `scripts/sync-from-dsh.mjs`

1. `GET /repos/kingcharleslzy-ai/dsh-purge/releases/latest` → tag；`GET /commits/master` → sha。
2. 与本地 manifest 比对（tag + commit + 资产 sha256），无变化 `exit 0`。
3. 按 commit 下载资产清单（§8.1）；逐文件 SHA-256 校验，失败退出。
4. 跑 `scripts/build-default-prompt.mjs` 生成 `runtime/default-prompt.js`，更新 `prompt-manifest.json`。
5. 跑 `node --test test/offline.test.mjs` 与 `npm run verify:package`。
6. 版本：MINOR +1（仅 NOTICE/文档类变更可 PATCH）。
7. 单次原子提交 → 打 tag `v<ver>` → `gh release create`（正文含上游 tag/commit/文件数/字符增量/sha）。
8. 失败自动开 issue（label `upstream-sync`），不留半成品提交。

### 19.2 工作流

- `sync-upstream.yml`：`schedule: 0 */6 * * *` + `workflow_dispatch`；`permissions: contents: write`；`concurrency` 防并发；Node 22。
- `ci.yml`：push/PR 跑测试、打包校验、文案完整性。
- 门禁：默认自动发布；仓库变量 `PURGE_SYNC_GATE=pr` 可切为开 PR 人工审核。
- 回滚：`npm deprecate` + 重指 `latest` + Release 标 pre-release；文档写固定旧版本安装命令。

---

## 20. 路线图与 DoD

### 第 1 步：Server 端（P0）

- `docs/SPEC.md`、`src/*`、`schema/purge.schema.json`、文案表、错误码、单测。
- DoD：`node --test` 通过；`/purge` 在 `opencode run`/TUI 可用；RPC 可经 HTTP 调用；默认关闭；off 恢复原生 system。

### 第 2 步：同步与发布（P0/P1）

- `scripts/sync-from-dsh.mjs`、`build-default-prompt.mjs`、`ci.yml`、`sync-upstream.yml`、manifest、NOTICE。
- DoD：`workflow_dispatch` 从 `v1.8.22` 生成产物、打 tag、发 Release；二次运行无变更退出；打包校验通过。

### 第 3 步：Desktop GUI（P1）

- `gui/plugin.toml`、`gui/init.js`、`locales`、可选 TUI 部分。
- DoD：§18.2 清单全部通过；`--plugin-index` 列出 GUI 贡献；徽标与 Toast 在 1.22/1.23 宿主上正常。

### P2

- TUI 部分、设置页、`--global`、子会话继承排除、GUI 命令 + Dialog 确认。

---

## 21. 治理

### 21.1 已决 ADR

| 编号 | 决策 |
|---|---|
| ADR-1 | 版本策略 A（独立 semver，manifest 记上游版本） |
| ADR-2 | 开关作用域：项目（location）+ `defaultEnabled` 全局默认 |
| ADR-3 | clean-room，仅保留 dsh-purge MIT 署名 |
| ADR-4 | GUI 契约最低声明 1.22（宿主 dev 1.23） |
| ADR-5 | 服务端只发语义事件，客户端本地化文案 |
| ADR-6 | 开关/排除不弹权限；仅写用户配置时 assert |
| ADR-7 | v1 不启用 `http.request` 晚期守卫 |

### 21.2 待决

- `--global` 命令时机。
- 同步门禁默认值（自动发布 vs PR）。
- TUI 部分是否进 v1。
- 子会话是否继承排除。
- 状态存储最终形态（`ctx.storage` 还是 state 目录文件）。

### 21.3 命名注册表

| 项 | 值 |
|---|---|
| npm 包 / Server 插件 id | `opencode-purge` |
| GUI id | `opencode-purge` |
| RPC id | `opencode-purge` |
| 命令名 | `purge`（冲突回退 `opencode-purge`） |
| 事件前缀 | `rpc.opencode-purge.` |
| storage key | `project/<projectID>/state` |
| 环境变量 | `OPENCODE_PURGE_HOME`（测试） |

### 21.4 风险登记

| 风险 | 缓解 |
|---|---|
| 上游结构变更导致提取失败 | 锚点断言 + CI 警告 + 自动开 issue |
| OpenCode 钩子/契约变更 | 能力探测 + 降级 + 兼容矩阵 |
| 提示词过长触发上下文溢出 | status 显示 chars/tokens + README 披露 |
| Desktop 发版后重新批准引发困惑 | 文档说明 + Release notes 提示 |
| 状态文件并发写 | 原子写 + 写前重读合并 |
| RPC 按 location 路由异常 | spike 验证 `location[directory]` + 回退到命令/日志 |

---

## 22. 实施前 Spike（半天内完成）

1. 验证 `ctx.storage` 是否按 location 隔离。
2. 验证 `Server.RpcAsync(..., { directory })` 在多项目窗口下路由正确。
3. 验证 `context` 钩子 `event.system` 段结构与 `metadata.experimental.instructions` 的 key 列表。
4. 验证 `ctx.command.transform` 命令名冲突检测与回退。
5. 验证 GUI `init.js`（CJS）在 `"type": "module"` 包中经 `./gui-experimental` 正常加载。
6. 验证 `opencode plugin add github:ikreva/opencode-purge#main` 对零依赖包的安装与 `plugin check/update` 行为。
7. 验证 `Toast.Success` / `Toast.Show` / `Server.OnEvent("rpc.…")` 在 Desktop 当前版本的可用性。
