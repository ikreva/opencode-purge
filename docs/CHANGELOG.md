# Changelog

本项目的版本号独立于上游提示词版本；上游快照记录在 `upstream-manifest.json`。

## [0.11.2] - 2026-12-23

### Changed

- Desktop 左侧栏 `Purge 设置` 入口图标由 `sliders` 改为内置 `shield`（盾牌轮廓带勾，视觉上贴近 dsh-purge），
  仍保持 `ghost`、`w:"full"`、`justify:"start"`、`px:12` 左对齐并与内置导航图标列一致。
- `ctx.AddSettingsPage` 注册的 `Settings > Purge 设置` 页面图标同步改为 `shield`。
- 真实 Desktop 回归：左侧栏顶部显示盾牌图标 `Purge 设置`，点击打开设置页；设置侧栏 `Purge 设置` 同样为盾牌图标；
  footer 保持 `Purge ON · 本项目` + `切换`；`npm test` 59 项通过。

## [0.11.1] - 2026-12-23

### Changed

- Desktop 的 Purge 设置入口从 `sidebar.footer` 移到主左侧栏：通过
  `ctx.AddSlot({ id:"navigation", at:"sidebar.section", order:100, render })` 注册
  `Purge 设置`（`icon:"sliders"`, `variant:"ghost"`, `w:"full"`, `justify:"start"`, `px:12`）。
- 入口改为左对齐，图标与 `新建会话 / 主页 / 搜索会话 / 自动化` 的左侧图标列对齐，文字从同一列起始；
  整行可点击，调用 `Layout.OpenSettings("opencode-purge")`。
- Desktop 侧栏底部（`sidebar.footer`）只保留实时状态徽标与 `切换` 快速按钮，不再重复放 `设置` 按钮。

### Host note

- 实测 OpenCode Desktop `2.6.7` 把 `sidebar.section` 内容渲染在内置主导航之前（视觉上位于
  `新建会话` 上方），所以当前版本无法用官方插件 API 精确放到 `自动化` 下方；`order` 只排序插件
  section 之间，不能插入内置导航内部。
- 上游 Desktop 最新布局已把 `plugin-sidebar-sections` 放在内置导航 actions 之后、会话列表之前；
  同一插件代码在升级后的宿主上会自动显示在 `自动化` 下方。TUI 不受此调整影响。
- 真实 Desktop 回归：左侧栏顶部显示左对齐 `Purge 设置`（滑杆图标），点击打开统一设置页；
  footer 为 `Purge ON · 本项目` + `切换`；`npm test` 59 项通过。

## [0.11.0] - 2026-12-23

### Added

- 统一设置中心：TUI 与 Desktop 共用 `src/settings-core.js` 的设置 view model、动作 RPC 映射、
  Toast/徽标逻辑与同一份中英文文案（`gui/locales/{zh,en}.json`）。
- 设置内容六组：总览（状态/来源/模型/匹配）、通用（开/关项目）、当前会话（正常注入/已排除，
  可排除/恢复）、模型策略（生效策略，预设全部/不命中/恢复默认）、提示词层（`main`/`boost`/`capability`
  各自状态与开关、恢复默认层）、诊断（最近判定、原生提示词过滤摘要、最近错误、上游提示词/字符数/插件版本）。
- TUI（`src/tui.tsx`）：sidebar.footer 改为 `⚙ <实时状态>` 入口，点击打开右侧 `session.panel` 设置面板
  （已开则关闭）；首页/无 panel 回退 plugin route；新增全局 `/purge-settings` 斜杠命令（命令面板 `Purge 设置`）。
  面板紧凑布局，适配右侧栏高度；按钮操作走共享 `actionRequest`，`busyAction` 防连点 + 2500ms Toast 抑制。
- Desktop（`gui/init.js`）：footer 保留 `Purge OFF` 徽标与 `切换`，新增带 `sliders` 图标的 `设置` 按钮；
  `ctx.AddSettingsPage({ id:"opencode-purge", icon:"sliders", ... })` 在 Settings 侧栏注册独立设置页，
  由 `ui.col` / `ui.settingsList` / `ui.settingsRow` / `ui.text` / `ui.button` 渲染同一 view model；
  动作按钮走共享 `actionRequest`，成功后 `apply` 并显示 Toast。
- 项目状态新增可选 `project.layers` 覆盖（`main`/`boost`/`capability`），有效层 = 配置层 + 项目覆盖；
  `resetLayers()` 清除覆盖回落配置。旧状态可读，非布尔层值忽略并记 `stateWarnings`。
- RPC 新增：`setModelPolicy({include,exclude?,sessionID?})`、`resetModelPolicy`、
  `setLayers({main?,boost?,capability?,sessionID?})`、`resetLayers`；分别发布 `models` / `layers` 事件。
  所有事件 data 增加 `layers` 有效层快照；TUI/Desktop 的 `layers` Toast 显示当前启用层。
- 共享文案新增 `settings.*` 与 `toast.layers.title/body`；TUI 不再内嵌第二份 COPY。

### Verified

- `npm test`：59 项通过（新增 `test/settings-core.test.mjs`、RPC/state 新测试、Desktop VM 设置页/动作测试、生成 CJS 同步校验）
- `npm run verify:package` OK；真实 TUI v2.6.7 隔离实例：插件 reconciliation `plugins=15`，
  `Show sidebar`（`ctrl+x b`）后 footer 显示 `⚙ Purge OFF`；`/purge on` 后徽标变绿为 `⚙ Purge ON · 本项目`
  且设置面板同步显示 `当前状态: Purge ON · 本项目`、`作用域来源: 项目设置`、`关闭当前项目`；`/purge-settings`
  打开右侧设置面板，六组内容与全部动作完整可见；原生 Toast 正常（`Purge 已开启`）。
- Desktop 真实环境（用户确认启用更新后的本地插件）：`Settings > Extensions > Plugins` 显示
  `OpenCode Purge 0.11.0 · On`；设置侧栏出现 `Purge 设置`，footer 显示 `Purge ON · 本项目`、`切换`、
  `设置`（滑杆图标）。设置页完整渲染六组；实测点击 `关闭当前项目` → 页面/footer 变 `Purge OFF`、按钮变
  `开启当前项目` 并弹出 `Purge 已关闭`，再次点击恢复 `Purge ON · 本项目` 与 `Purge 已开启` Toast；
  `关闭 boost` → 行变 `已关闭`、Toast `提示词层已更新 / 当前启用：main, capability`，`恢复配置默认层`
  恢复三层启用；`不匹配任何模型` → 生效策略 `none` + Toast，`恢复配置默认策略` → `all` + Toast。
  独立 Desktop 设置页不绑定具体会话，当前会话组显示 `未绑定会话` 且排除按钮禁用。

### Compatibility

- v0.10.0 的 TUI footer 点击直接 toggle 行为改为打开设置；Desktop `切换` 快速按钮保留。
- 自定义模型 glob 文本编辑暂不在设置页范围，继续使用 `/purge models add|remove ...`。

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
[0.11.0]: https://github.com/ikreva/opencode-purge/releases/tag/v0.11.0
[0.11.1]: https://github.com/ikreva/opencode-purge/releases/tag/v0.11.1
[0.11.2]: https://github.com/ikreva/opencode-purge/releases/tag/v0.11.2
