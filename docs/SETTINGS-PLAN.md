# 统一设置中心（TUI + Desktop）实施计划

> 日期：2026-12-23 · 目标版本：v0.11.0 · 状态：已完成（见文末进度）

## 1. 目标

把 `/purge` 命令仍然保留为自动化/键盘入口的同时，为 TUI 和 Desktop 提供同一套
**侧边栏 Purge 入口 → 设置界面**，让用户不需要记命令也能完成日常配置：

- 查看当前 Purge 状态、模型、策略匹配、作用域来源、提示词版本和诊断信息
- 开启/关闭当前项目
- 排除/恢复当前会话
- 切换模型策略预设：全部模型 / 不命中任何模型 / 恢复配置默认
- 分别开关 `main` / `boost` / `capability` 三个提示词层，并可恢复配置默认层
- 所有写操作持久化到项目状态，并通过 RPC 事件同步到 TUI、Desktop 与 `/purge` 命令

## 2. 设计原则：共享核心，不共享渲染代码

TUI 使用 Solid + OpenTUI；Desktop 使用 `@opencode/plugin` 的声明式 `@opencode/ui`。
两者不能共用 JSX，但可以共用 100% 的**设置模型、操作协议、持久化和文案资源**：

```text
gui/locales/zh.json, en.json          ← 唯一文案源（TUI 与 Desktop 共用）
                ▲
src/settings-core.js                  ← 共享纯逻辑（ESM 源，无 UI/宿主 import）
  └─ npm run build:settings-core → gui/settings-core.js（CJS 副本）
  ├─ resolveLocale / translate
  ├─ badgeForState / toastSpecForEvent / sameLocation
  ├─ formatEnabledLayers
  ├─ buildSettingsView(status, {t, sessionID}) → sections / rows / actions
  ├─ actionRequest(actionId, status, sessionID) → { method, input }
  └─ settingsToastAction(actionId, payload) → toast action
                ▲                                  ▲
src/tui.tsx + src/tui.js               gui/init.js
  ├─ sidebar.footer ⚙ 状态入口            ├─ sidebar.footer 徽标 + 切换 + ⚙ 设置
  ├─ session.panel 设置面板               ├─ ctx.AddSettingsPage({ id:"opencode-purge", icon:"settings", ... })
  ├─ plugin route 兜底                    ├─ ctx.GetService("Layout").OpenSettings("opencode-purge")
  └─ global keymap: /purge-settings       └─ 同一 buildSettingsView + actionRequest
                ▲                                  ▲
                └──────── src/rpc.js / src/state.js / src/events.js ────────┘
```

文件格式与位置说明：共享核心的源文件 `src/settings-core.js` 为 ESM，TUI 与 Node 测试直接 import；
Desktop 的插件沙箱只允许 `require` `gui/` 目录内且被识别的 CommonJS `.js` 文件（实测 `.cjs`/`.mjs` 或
`../src/...` 会报路径越界/模块不存在）。因此 `scripts/build-settings-core.mjs` 从同一 ESM 源确定性生成
`gui/settings-core.js`（只做 import/export 头尾转换，无独立逻辑副本）；测试 `renderCjs` 校验生成物与源一致。

## 3. 共享设置内容

| 分组 | 只读行 | 动作 |
|---|---|---|
| 总览 `overview` | 当前状态、作用域来源、当前模型、策略匹配 | — |
| 通用 `general` | — | 开启/关闭当前项目 |
| 当前会话 `session` | 会话状态（正常注入/已排除/未绑定） | 排除/恢复当前会话（无会话时禁用） |
| 模型策略 `models` | 生效策略 | 允许全部模型、不匹配任何模型、恢复配置默认策略 |
| 提示词层 `layers` | main、boost、capability 各自启用状态 | 分别切换每层、恢复配置默认层 |
| 诊断 `diagnostics` | 最近判定 reason、原生提示词过滤摘要、最近错误、上游版本/字符数/插件版本 | — |

说明：自定义模型 glob 文本编辑不在本期范围；继续使用 `/purge models add|remove ...` 命令。

## 4. 状态与 RPC 扩展

### 4.1 项目状态 `src/state.js`

- 新可选字段 `project.layers?: { main?, boost?, capability? }`，只存项目级覆盖
- 有效层 = `{ ...config.layers, ...project.layers }`
- `setLayers(patch)` 合并布尔值并持久化到 `ctx.storage` 或文件兜底
- `resetLayers()` 清除项目覆盖，回落配置
- 读旧状态时校验非布尔层值并写入 `stateWarnings`；旧状态无需迁移

### 4.2 事件载荷 `src/events.js`

- 状态事件 payload 增加 `layers` 快照，便于 TUI/Desktop Toast 显示当前启用层

### 4.3 RPC `src/rpc.js`

在现有 `status/toggle/setEnabled/exclude/include` 基础上增加：

| 方法 | 输入 | 行为 / 事件 action |
|---|---|---|
| `setModelPolicy` | `{ include: string[], exclude?: string[], sessionID? }` | 写入项目策略，发布 `models` 事件 |
| `resetModelPolicy` | `{ sessionID? }` | 清除项目策略，发布 `models` 事件 |
| `setLayers` | `{ main?, boost?, capability?, sessionID? }` | 合并项目层覆盖，发布 `layers` 事件 |
| `resetLayers` | `{ sessionID? }` | 清除层覆盖，发布 `layers` 事件 |

所有输出仍为统一 status 快照；会话相关事件按 `sessionID` 返回 `excluded/matched/current model` 等。

### 4.4 文案与 Toast

- 新增 `settings.*` 设置页文案（中/英）
- 新增 `toast.layers.title/body`；TUI `toastSpecForEvent` 与 Desktop `toastFor` 均处理 action=`layers`
- TUI `src/tui.js` 不再内嵌第二份 COPY，改为从共享核心读取；旧测试导出保持兼容

## 5. TUI 实现

- `sidebar.footer`：渲染可点击入口 `⚙ <badge>`（如 `⚙ Purge OFF` / `⚙ Purge ON · 本项目`），
  点击调用 `openSettings()`
- `openSettings()`：会话中优先 `ui.panel.open(SETTINGS_PANEL, { presentation:"panel" })`，已打开则关闭；
  没有 panel 时回退 `ui.router.navigate({ type:"plugin", name:SETTINGS_PANEL, data:{sessionID, returnRoute} })`
- `session.panel` slot：`props.name === SETTINGS_PANEL` 时渲染设置面板；右上 `[关闭]`
- `ui.router.register({ name: SETTINGS_PANEL, render })`：plugin route 全屏页面兜底
- `keymap.layer` + `slot("app")`：注册全局斜杠命令 `/purge-settings`（命令面板可见），用于无法点击鼠标的终端
- 设置操作：`runSettingsAction` 从共享 `actionRequest` 取 RPC 方法与参数；`busyAction` 防连点；
  成功后 `apply` + 本地 Toast，设置 2500ms 抑制窗口避免与 RPC 事件重复 Toast
- 面板紧凑无额外空行（终端右侧栏高度有限）；保留实时刷新、错误配色、主题色
- 终端鼠标点击依赖终端鼠标上报；CUA 无法向 Windows Terminal 内容区投递鼠标事件，故真实点击仍需人工确认；
  全流程可通过 `/purge-settings` 打开并用现有 `/purge` 命令验证状态同步

## 6. Desktop 实现

- `gui/init.js`：
  - 顶部 `require("./settings-core.js")` 取得生成的 CJS 共享核心
  - `state` 增加 `layers/prompt/diagnostics` 快照字段，`apply()` 同步写入
  - `ctx.GetService("Layout")`（容错）：侧边栏 footer 新增带 `icon:"settings"` 的「设置」按钮，
    点击 `Layout.OpenSettings("opencode-purge")`
  - `ctx.AddSettingsPage({ id:"opencode-purge", icon:"settings", title/description/entries, render })`：
    注册到 Desktop 设置侧栏的独立 Purge 页面；`renderSettingsPage` 用共享 `buildSettingsView` 生成内容，
    通过 `ui.col` / `ui.settingsList` / `ui.settingsRow` / `ui.text` / `ui.button` 渲染
  - 每个动作按钮调用共享 `actionRequest`，经 `Server.RpcAsync` 执行，成功后 `apply + toastFor`
  - `view.Memo` 版本键包含整个 state 与 `lastSessionID`，确保状态/动作/诊断变化即时重绘
- Desktop 模块加载新版本时宿主会弹出插件启用确认（安全提示），需用户点击「启用」后生效

## 7. 测试与验收

### 离线/单元测试

- 共享核心：翻译/locale、layers Toast、view model 分组/行/动作/禁用态、所有 actionRequest 映射、Toast action 映射
- state：层覆盖持久化、重载生效、合并、重置回落配置
- RPC：新方法输出、事件 action/payload、策略过滤实际生效、关闭 boost 后注入内容实际不含 BOOST 段、重置恢复
- Desktop GUI（Node VM）：footer 设置按钮调用 `Layout.OpenSettings("opencode-purge")`；
  设置页渲染共享 view model；点击总开关/层/模型动作调用正确 RPC 并更新页面与 Toast
- 既有 49 项测试全部保持通过

### 真实环境

- TUI v2.6.7 隔离实例：插件 reconciliation `plugins=15`；`/purge-settings` 打开右侧设置面板；
  逐项确认 6 个分组、行与动作完整可见；与现有 `/purge on` 状态同步
- Desktop：新版本触发插件启用确认；用户点击启用后 `Settings > Extensions > Plugins` 显示
  `OpenCode Purge 0.11.0 · On`；设置侧栏出现滑杆图标 `Purge 设置`，footer 显示
  `Purge ON · 本项目` + `切换` + 滑杆图标 `设置`；点击 `设置` 打开设置页，六组内容完整渲染。
  实测 `关闭当前项目` → footer/页面均变 `Purge OFF`、按钮变 `开启当前项目`、Toast `Purge 已关闭`；
  再点开启恢复 `Purge ON · 本项目` 与 Toast。实测 `关闭 boost` → 行变 `已关闭`、Toast
  `提示词层已更新 · 当前启用：main, capability`，`恢复配置默认层` → 全启用 Toast；实测
  `不匹配任何模型` → 生效策略 `none` + Toast，`恢复配置默认策略` → `all` + Toast。
  独立设置页不绑定具体会话（当前会话组显示 `未绑定会话`、按钮禁用）；TUI 会话面板中可操作排除/恢复。

## 8. 版本与交付

1. 文档同步：README、CHANGELOG（0.11.0）、INSTALL、COMMANDS、ARCHITECTURE、SPEC、DESKTOP、
   TROUBLESHOOTING、todo.md 与本计划进度
2. `node scripts/bump-version.mjs --part minor` → 0.11.0；更新 `gui/plugin.toml` description
3. `npm test`、`npm run verify:package`、`npm pack --dry-run`（确认 `src/settings-core.js`、生成的 `gui/settings-core.js` 等纳入包）
4. commit + push main，等待 CI 绿色
5. tag `v0.11.0` + GitHub Release；npm 发布继续等待用户 npm 登录或 `NPM_TOKEN`
6. 清理隔离 TUI 进程与临时目录；保留用户真实 Desktop 进程

## 9. 进度

- [x] 共享核心 `src/settings-core.js` + 生成 `gui/settings-core.js` + 共享文案
- [x] state/RPC/事件扩展（层覆盖、模型策略 set/reset、layers 事件）
- [x] TUI 侧栏入口、设置面板、plugin route、`/purge-settings`
- [x] Desktop footer 设置按钮、AddSettingsPage 设置页、动作接线
- [x] 离线测试（共享核心/state/RPC/Desktop VM）
- [x] 真实 TUI 面板渲染（隔离实例）
- [x] Desktop 真实渲染与动作验证（用户确认启用后完成：设置页、footer、开关/层/模型预设、Toast、
      `settings-core.js` 生成链）
- [x] 版本 0.11.0、文档同步、提交 `ee4efb1`、push main、CI #51329939981 绿色（Tests + Verify package）；
  tag `v0.11.0` 与 GitHub Release 已发布：<https://github.com/ikreva/opencode-purge/releases/tag/v0.11.0>；
  npm 发布继续等待用户 npm 登录或 `NPM_TOKEN`

## 10. v0.11.1 后续调整（Desktop 左侧栏入口）

- Desktop 设置入口从 `sidebar.footer` 移到主左侧栏 `sidebar.section`：
  `ctx.AddSlot({ id:"navigation", at:"sidebar.section", order:100, render })`，按钮为
  `text:"Purge 设置", icon:"shield", variant:"ghost", w:"full", justify:"start", px:12`，整行可点击调用
  `Layout.OpenSettings("opencode-purge")`；footer 只保留徽标 + `切换`。
- 真实 Desktop 2.6.7 截图验证：入口与内置导航图标列左对齐；点击可打开统一设置页。
- 位置限制：2.6.7 把 `plugin-sidebar-sections` 渲染在内置导航 actions 之前（当前显示在 `新建会话` 上方）；
  `order` 只影响插件 section 之间的排序，不能越入内置导航。上游最新 `sidebar.rs` 已按
  `actions → plugin-sidebar-sections → sidebar-list` 排列，宿主升级后同一入口自动显示在 `自动化` 下方。
- 测试/package：GUI 测试断言 `at:"sidebar.section"`、ghost/full/justify:"start"/px:12、点击打开设置、
  footer 不再有重复设置按钮；`npm test` 59 项通过，版本 0.11.1。
- 发布：commit `1207443` → push main；CI run `51331409338` 绿色；tag `v0.11.1` 与 GitHub Release
  <https://github.com/ikreva/opencode-purge/releases/tag/v0.11.1> 已发布；npm 发布仍等待凭据。
- v0.11.2：按用户反馈将左侧入口与 `AddSettingsPage` 设置页图标由 `sliders` 改为内置 `shield`（盾牌轮廓带勾，
  类似 dsh-purge），左对齐/整行点击/设置页行为不变；真实 Desktop 验证两处盾牌图标正常显示并可从入口打开设置页；
  GUI 测试断言 `icon:"shield"`（入口与页面），59 项通过。
- v0.11.2 发布：commit `0ce5364` → push main；CI run `51331813309` 绿色；tag `v0.11.2` 与 GitHub Release
  <https://github.com/ikreva/opencode-purge/releases/tag/v0.11.2> 已发布；npm 发布仍等待凭据。
