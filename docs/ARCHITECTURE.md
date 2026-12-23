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
   └─ rpc.js        PurgeRpc 契约 + status/toggle/setEnabled/exclude/include/
                    setModelPolicy/resetModelPolicy/setLayers/resetLayers

src/settings-core.js ──► 共享设置核心（ESM 源，无 UI/宿主依赖）
   └─ npm run build:settings-core → gui/settings-core.js（CJS 副本，Desktop 沙箱内 require；测试校验同步）
   ├─ translate / badgeForState / toastSpecForEvent / sameLocation / formatEnabledLayers
   ├─ buildSettingsView(status,{t,sessionID})：总览/通用/会话/模型/层/诊断
   ├─ actionRequest(actionId,status,sessionID)：设置动作 → RPC method + input
   └─ settingsToastAction(actionId,payload)：动作结果 → Toast action
gui/locales/{zh,en}.json ◄── Desktop I18n 与 TUI translate 共用唯一文案源

gui/init.js ──► Desktop Window 插件（server-rpc）
   ├─ sidebar.footer：实时 badge + toggle 快速按钮
   ├─ sidebar.section：左对齐滑杆图标入口「Purge 设置」→ Layout.OpenSettings("opencode-purge")
   ├─ ctx.AddSettingsPage({id:"opencode-purge",icon:"sliders"}) → 共享 buildSettingsView → ui.settingsList/Row
   ├─ Layout.OpenSettings("opencode-purge")；动作经 actionRequest → Server.RpcAsync
   ├─ Server.RpcAsync("opencode-purge", ...) ──► 对应 location 的 server 实例
   └─ Server.OnEvent("rpc.opencode-purge.") + Server.Connected 刷新/Toast

src/tui.tsx ──► TUI 插件（package exports "./tui"，宿主 OpenTUI Solid 转换）
   ├─ sidebar.footer：⚙ 状态入口，onMouseUp → openSettings()
   ├─ session.panel + plugin route：设置页面，共享 buildSettingsView
   ├─ slot("app") + keymap.layer：全局 /purge-settings
   ├─ createSignal 保存 status 快照；refresh() → rpc.status({sessionID}, {location})
   ├─ runSettingsAction(actionId) → shared actionRequest → rpc[method] → apply + Toast
   ├─ 2500ms 事件 Toast 抑制 + busyAction 防连点
   ├─ context.client.rpc(PurgeRpc).events.on("status", ...)
   ├─ context.data.on("server.connected", refresh)
   └─ context.ui.toast.show({ title, message, variant, duration })
src/tui.js ──► 兼容导出 + toast-only fallback plugin，逻辑委托给 src/settings-core.js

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

会话排除集合、项目级 `modelPolicy` 覆盖、项目级 `layers` 覆盖独立于开关保存到同一项目状态对象。
有效提示词层 = `{ ...config.layers, ...project.layers }`；`resetLayers()` 清除项目覆盖回落配置。
旧状态缺少 `layers` 时按配置生效；非布尔层值被忽略并进入 `stateWarnings`。

## RPC 与事件

- RPC 路径：`POST /api/rpc/opencode-purge/<method>?location[directory]=<abs path>`
- 真实响应体是 `{ "output": <status> }`；GUI 的 `rpcPayload()` 统一解包（并兼容未包装对象）
- 每次状态变更（toggle/setEnabled/exclude/include/setModelPolicy/resetModelPolicy/setLayers/resetLayers）
  或命令执行发布 `rpc.opencode-purge.status`，事件 data 含 `layers` 有效层快照，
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
- `test/gui.test.mjs`：VM 沙箱加载 `gui/init.js`，验证 RPC 解包、Toast、抑制窗口、重连、Memo 版本键、
  左侧栏 `sidebar.section` 入口（左对齐 + 打开设置）与 AddSettingsPage 渲染/动作 RPC
- `test/settings-core.test.mjs`：共享设置 view model、动作映射、layers Toast、locale
- `.github/workflows/ci.yml`：Node 22，跑全部测试 + `verify-package`
- `.github/workflows/sync-upstream.yml`：每 6 小时/手动同步；仅在 `changed && publish` 时 MINOR 升版、提交、打 tag、建 Release

## TUI 部分

- 入口：`package.json` → `exports["./tui"] = "./src/tui.tsx"`；导出 `{ id: "opencode-purge-tui", setup }`
  （`src/tui.js` 导出共享 helper 并保留 toast-only `createTuiPlugin` 供测试/降级参考）
- 常驻入口：`context.ui.slot({ append: "sidebar.footer", render })` 渲染 `⚙ <badge>`；仅在右侧栏显示时可见
  （CLI `v2.6.7` 默认隐藏，`ctrl+x b` / 命令面板 `Show sidebar` 打开）
- 状态：Solid `createSignal(initialStatus())`；`apply(payload)` 更新 loaded/live/enabled/source/excluded/
  matched/ready/model/policy/version/upstreamVersion 以及 layers/prompt/diagnostics；
  `badgeForState(locale,state)` 生成文案与 tone
- 初始化：尝试 `context.client.rpc(PurgeRpc)` → 订阅 `status` 事件 → 监听 `server.connected` →
  `sidebar.footer`/`session.panel` slot + `router.register(SETTINGS_PANEL)` + `keymap.layer` →
  `refresh(currentProps)`；缺 API 或异常静默降级
- 刷新：`rpc.status(sessionID ? {sessionID} : {}, directory ? {location:{directory}} : undefined)`；
  竞态用 `inflight` 序号保护；失败保留状态并 `live=false`（`Purge 异常`）
- 设置入口：点击 `⚙` 调用 `openSettings()` → 会话中 `context.ui.panel.open(SETTINGS_PANEL,
  {presentation:"panel"})`（已开则关闭），失败/无 panel 回退 `router.navigate({type:"plugin", name})`；
  `/purge-settings` 或命令面板 `Purge 设置` 调用同一函数
- 设置面板：`session.panel` 匹配 `props.name === SETTINGS_PANEL` 时渲染；plugin route 为全屏兜底；
  内容来自 `buildSettingsView(state(), {t: translateTui, sessionID})`，标题/[关闭]/分组/行/动作；
  为适配终端右侧栏高度采用紧凑无空行布局
- 设置动作：`runSettingsAction(actionId)` 由共享 `actionRequest` 得到 `{method,input}`，调用
  `rpc[method]`；成功后 `apply(out)` + 与 Desktop 相同语义 Toast；设置 2500ms 事件抑制窗口；
  `busyAction` 防连点；错误显示本地化错误 Toast
- Toast 变体：`info` / `success` / `warning` / `error`；`duration` 4000ms
- 文案：直接读取 `gui/locales/{zh,en}.json`（与 Desktop 唯一共享源）；`resolveLocale("auto")`
  按系统 `Intl` locale；`test/tui.test.mjs` 覆盖 toast-only fallback 与 badge 逻辑
- 清理：`setup` 返回清理函数，释放 slot、取消 RPC 事件监听、取消 `server.connected` 监听并设置 disposed
- 容错：缺失 TUI API、Toast/render 异常均不抛到宿主；不影响 Server 注入
- 已知限制：鼠标点击依赖终端鼠标上报；若终端/多路复用器拦截鼠标事件，使用 `/purge-settings` 打开设置
  并用 `/purge on|off|exclude|include|models ...` 命令兜底；自定义模型 glob 文本编辑暂不在设置面板范围
