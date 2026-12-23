# 架构说明

## 模块图

```text
runtime/default-prompt.js ──┐
package.json ───────────────┼─► src/index.js (default export {id, setup})
src/plugin.js ◄─────────────┘
   ├─ state.js      项目状态/storage 或 JSON 文件、配置加载、ensureFresh
   ├─ injector.js   context 钩子：策略判定 → 原生 system 过滤 → 追加提示词
   │    └─ native-prompt.js  识别 metadata.experimental.instructions 并保留/删除
   ├─ diagnostics.js 尝试/错误/原生结构诊断 + status 快照
   ├─ commands.js   /purge 命令解析 → 状态变更 + RPC 事件
   └─ rpc.js        PurgeRpc 契约 + status/toggle/setEnabled/exclude/include

gui/init.js ──► Desktop Window 插件（server-rpc）
   ├─ 侧边栏 badge + toggle 按钮（sidebar.footer）
   ├─ Server.RpcAsync("opencode-purge", ...) ──► 对应 location 的 server 实例
   └─ Server.OnEvent("rpc.opencode-purge.") + Server.Connected 刷新/Toast

src/tui.tsx ──► TUI 插件（package exports "./tui"，宿主 OpenTUI Solid 转换）
   ├─ context.ui.slot({ append: "sidebar.footer", render }) 常驻徽标 + onMouseUp 点击切换
   ├─ createSignal 保存 status 快照；refresh() → rpc.status({sessionID}, {location})
   ├─ toggle() → rpc.toggle(...) → apply + Toast；2500ms 事件 Toast 抑制 + busy 防连点
   ├─ context.client.rpc(PurgeRpc).events.on("status", ...)
   ├─ context.data.on("server.connected", refresh)
   └─ context.ui.toast.show({ title, message, variant, duration })
src/tui.js ──► 纯逻辑：文案、toastSpecForEvent、badgeForState、sameLocation、locale

scripts/sync-from-dsh.mjs → upstream.mjs（解码/适配）→ sync.mjs / build.mjs
   → upstream/prompts/*.md + manifests + runtime/default-prompt.js
```

## 启动与请求时序

1. OpenCode 加载 `src/index.js` 默认导出。
2. `setup(ctx)`：
   - `createState` 读取 `ctx.storage`（或文件兜底）与配置，生成项目快照
   - 注册 `ctx.session.hook("context")`；失败记录 `hooks.context`
   - 注册 RPC `PurgeRpc` 与处理器
   - 通过 `ctx.command.transform` 注册 `/purge`（重名时回退 `opencode-purge`）
3. 每次模型请求触发 `context` 钩子：
   - `injector.apply(event)` → `state.ensureFresh()` → 依次判定
     `ready → session/excluded → enabled → matched → agents`
   - 通过后 `applySystemSections(event.system, sections, report)`：
     - 仅修改带 `metadata.experimental.instructions` 的 part：删除 `core/*` 中除 `core/date`、
       `core/environment` 外的条目，并用保留条目的 `text` 重拼；
     - 其他 part 原样保留；随后追加非空 `main` / `boost` / `capability` 文本 part
   - `diagnostics.attempt({reason, model, matched, sections, sha256})` 记录尝试；异常捕获为 `failed`
4. `status` 由状态快照 + 诊断合成；GUI 只通过 RPC 读取，不持有独立真相。

## 状态模型

```text
项目未显式切换（project.enabled=undefined）
   ├─ defaultEnabled=false ─► OFF  source=default
   └─ defaultEnabled=true  ─► ON   source=global-default
项目显式切换（project.enabled=true/false）─► source=project
```

会话排除集合、项目级 `modelPolicy` 覆盖独立于开关保存到同一项目状态对象。

## RPC 与事件

- RPC 路径：`POST /api/rpc/opencode-purge/<method>?location[directory]=<abs path>`
- 真实响应体是 `{ "output": <status> }`；GUI 的 `rpcPayload()` 统一解包（并兼容未包装对象）
- 每次状态变更（toggle/setEnabled/exclude/include）或命令执行发布 `rpc.opencode-purge.status`，
  GUI 按 `event.data.action` 显示本地化 Toast；`OnEvent` 只对当前 `props.directory` 弹 Toast
- 点击按钮时 GUI 先设置 2500ms 抑制窗口再发 RPC，避免事件先到导致重复 Toast

## 诊断字段

- `diagnostics.lastAttempt`：当前会话最近尝试（`reason`、`model`、`matched`、`sections`、`sha256`、`at`）
- `diagnostics.lastError`：最近一次失败（`where`、`code`、`message`、`at`）
- `diagnostics.native`：最近一次成功注入时 `event.system` 的结构摘要：
  `systemIsArray`、`partCountBefore/After`、每个 part 的 `type/keys/metadataKeys/experimentalKeys/instructionsKeys`、
  `filteredParts`、`keptKeys`、`droppedKeys`、`partChanges`、`appendedSections`、`appendedLengths`
- 诊断不保存提示词正文；仅元数据、key、长度和字符统计

## 构建与同步

- 上游固定资产记录在 `upstream-manifest.json`（tag/commit/资产 SHA-256）
- `scripts/lib/upstream.mjs`：解析加密资产表、模板字面量并做 `dsh → opencode` 文本适配
- `scripts/lib/sync.mjs`：拉取/校验/提取/写入 `upstream/prompts/`，重建 `runtime/default-prompt.js`
- `scripts/lib/build.mjs`：原样打包 main/boost/capability，仅无内容时 `ready=false`
- 已移除内容闸门；不再丢弃/拦截段落

## 测试与 CI

- `test/offline.test.mjs`：配置/模型/注入/命令/状态/RPC/原生过滤/版本脚本
- `test/sync.test.mjs`：上游解密、适配、同步幂等与完整打包
- `test/gui.test.mjs`：VM 沙箱加载 `gui/init.js`，验证 RPC 解包、Toast、抑制窗口、重连与 Memo 版本键
- `.github/workflows/ci.yml`：Node 22，跑全部测试 + `verify-package`
- `.github/workflows/sync-upstream.yml`：每 6 小时/手动同步；仅在 `changed && publish` 时 MINOR 升版、提交、打 tag、建 Release

## TUI 部分

- 入口：`package.json` → `exports["./tui"] = "./src/tui.tsx"`；导出 `{ id: "opencode-purge-tui", setup }`
  （`src/tui.js` 保留纯逻辑与 toast-only `createTuiPlugin` 供测试/降级参考）
- 常驻徽标：`context.ui.slot({ append: "sidebar.footer", render })`；`sidebar.footer` 仅在右侧栏显示时可见
  （CLI `v2.6.7` 默认隐藏，`ctrl+x b` / 命令面板 `Show sidebar` 打开）
- 状态：Solid `createSignal(initialStatus())`；`apply(payload)` 更新 loaded/live/enabled/source/excluded/
  matched/ready/model/policy/version/upstreamVersion；`badgeForState(locale,state)` 生成文案与 tone
- 初始化：尝试 `context.client.rpc(PurgeRpc)` → 订阅 `status` 事件 → 监听 `server.connected` →
  `context.ui.slot(...)` → `refresh(currentProps)`；缺 API 或异常静默降级
- 刷新：`rpc.status(sessionID ? {sessionID} : {}, directory ? {location:{directory}} : undefined)`；
  竞态用 `inflight` 序号保护；失败保留状态并 `live=false`（`Purge 异常`）
- 点击切换：整块 `<box onMouseUp={() => void toggle()}>`；`rpc.toggle(...)` 成功后 `apply` + 本地 Toast；
  调用前设 2500ms 抑制窗口抑制同动作 RPC 事件 Toast；`busy` 防连点；错误显示 `Purge 出错`
- Toast 变体：`info` / `success` / `warning` / `error`；`duration` 4000ms
- 文案：内置 zh/en，`resolveLocale("auto")` 按系统 `Intl` locale；`test/tui.test.mjs` 覆盖纯逻辑
- 清理：`setup` 返回清理函数，释放 slot、取消 RPC 事件监听、取消 `server.connected` 监听并设置 disposed
- 容错：缺失 TUI API、Toast/render 异常均不抛到宿主；不影响 Server 注入
- 已知限制：鼠标点击依赖终端鼠标上报；若终端/多路复用器拦截鼠标事件，使用 `/purge on|off` 命令兜底
