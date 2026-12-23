# opencode-purge TODO

> 状态：2026-12-23 · v0.11.2（统一设置中心 + Desktop 左侧盾牌入口）· 步骤 1–3 已完成 · 59 项测试通过 · `verify-package` OK
> 提示词：`ready=true` · `UPSTREAM_VERSION=1.8.22` · 全量 35,631 / 35,631 字符

## 约束（已定）

- 版本策略 A：包版本独立 semver，上游版本记入 `upstream-manifest.json`。
- 开关作用域：项目（location）+ 配置 `defaultEnabled` 全局默认。
- clean-room：仅保留 `dsh-purge`（MIT）署名；`scripts/verify-package.mjs` 会扫描。
- 零运行时依赖：Server 端不 import 任何包；`@opencode/*` 仅 GUI/TUI 由宿主解析。

## 发布收尾执行清单（按顺序，npm 发布放最后）

> 2026-12-23 启动；仓库已公开并推送，CI 通过。以下为正式发布 v0.8.0 的收尾顺序。

- [x] **Step 1｜补齐关键离线测试（最高优先）**
  - [x] `agents` 白名单过滤（命中/未命中）
  - [x] 跨项目会话 `E_SESSION_LOCATION`（含 `ctx.session.get` 返回不同目录）
  - [x] 无 `ctx.storage` 时的文件兜底 + 原子写（落盘、重读、写入失败降级）
  - [x] 配置热更新 `ensureFresh`（`purge.jsonc` 修改后快照更新）
  - [x] RPC `setEnabled` / `include` 发出事件且 payload 正确
  - [x] `/purge models add | remove | none | all` 离线单测
  - [x] `scripts/bump-version.mjs` 自动化测试（package.json 与 gui/plugin.toml 同步）
  - [x] GUI：`Server.Connected` 重连刷新、`view.Memo` 版本键、Toast 抑制窗口完整覆盖
  - 测试顺带修复：RPC `status(sessionID)` 的 `diagnostics.lastAttempt` 改为按会话返回；
    `view.Memo` 版本键补入 `state.model` / `state.policy` / `props.server`；
    文件写入失败时清理临时文件（best-effort）
- [x] **Step 2｜发布文档**
  - [x] 新增 `docs/INSTALL.md`
  - [x] 新增 `docs/COMMANDS.md`
  - [x] 新增 `docs/CONFIGURATION.md`
  - [x] 新增 `docs/TROUBLESHOOTING.md`（记录本地目录 add 限制、冷启动竞态、`--plugin-index` 仅内置插件）
  - [x] 补 `docs/MODELS.md`、`docs/ARCHITECTURE.md`、`docs/SECURITY.md`、`docs/CONTRIBUTING.md`
  - [x] 将 `docs/PROMPT-MAP.md` 标注为历史设计稿，实际转换以 `upstream.mjs adaptPrompt()` 为准
  - [x] README 移除硬编码字符数/字节数/SHA，改以两个 manifest 为准；增加完整文档索引
  - 同步修正：`schema/purge.schema.json` 的 `$id` 改为 `ikreva/opencode-purge` 并补 `home` 保留字段；
    `docs/SPEC.md` 状态快照补 `diagnostics.lastAttempt/native`
- [x] **Step 3｜同步 workflow 收尾**
  - [x] `gh label create upstream-sync`（颜色 `#1D76DB`）
  - [x] `sync-upstream.yml` 失败建 issue 加 `--label upstream-sync`
  - [x] `workflow_dispatch` 演练无变化路径：上游 latest release `v1.8.22`、master `1ef536a` 与本地
        manifest 一致；run `51321908159` 成功，日志 `[sync] no upstream changes` /
        `changed=false publish=false`；Tests/Verify/Bump/Commit/Tag/Issue 步骤按条件全部跳过
- [x] **Step 4｜最终打包冒烟（不发布 npm）**
  - [x] `npm test`（43 通过）、`npm run verify:package`（OK，51 文件）、`npm pack --dry-run` 全部通过
  - [x] tarball `opencode-purge-0.8.0.tgz`（59,658 字节 / 41 entries）落盘安装到临时目录并成功导入
        `src/index.js` / `src/rpc.js` / `runtime/default-prompt.js`（`promptVersion=1.8.22`、`promptChars=35631`）
  - [x] 确认包中无 `docs/PLAN.md`、`docs/PROMPT-MAP.md`、`todo.md`、`test/`、`scripts/`
  - [x] 确认包含 `LICENSE`、`NOTICE.md`、`docs/upstream/*`、新增用户文档与 runtime
- [x] **Step 5｜提交并确认 CI**
  - [x] 所有改动 commit + push，`git status` 干净
  - [x] CI（Tests + Verify package）绿色：run `51322142714` 成功（43 tests / verify-package OK，
        对应最终 tag commit `afe51a3`）
- [x] **Step 6｜Tag 与 GitHub Release**
  - [x] 创建并推送 `v0.8.0` tag，指向 `afe51a3de3cf8fec57c9026e6e3259b38bd66583`（与 main 同一提交）
  - [x] GitHub Release 已发布（非 draft / 非 prerelease）：
        <https://github.com/ikreva/opencode-purge/releases/tag/v0.8.0>，notes 来自 `docs/CHANGELOG.md`
- [x] **Step 7｜发布后回归（npm 之前）**
  - [x] 干净隔离配置下 `opencode plugin add github:ikreva/opencode-purge#v0.8.0` 退出 0；
        `plugin list` 第二次显示 `opencode-purge afe51a3 github:ikreva/opencode-purge#v0.8.0`
  - [x] 隔离服务 `/api/plugin`：`source.type=package`、`version=afe51a3…`、`features={server,rpc,gui}=true`、
        `state.status=active`；RPC status：`ready=true`、`upstream=1.8.22`、`promptChars=35631`、
        `backend=storage`、`hooks.context=ok`
  - [x] 真实 Desktop 回归证据沿用同一份代码的实测（批准弹窗 `server-rpc`、Extensions 页面、
        `Purge OFF ⇄ Purge ON · 本项目`、单 Toast、真实模型请求 `lastAttempt.reason=injected`、
        原生 system 过滤通过）；tag 包隔离加载 active 已补验
- [ ] **Step 8｜最后做 npm 发布（等待用户提供 npm 登录或 NPM_TOKEN）**
  - [ ] 用户提供 npm 登录或 `NPM_TOKEN`
  - [ ] `npm publish --dry-run --access public --registry https://registry.npmjs.org/`
  - [ ] `npm publish --access public --registry https://registry.npmjs.org/`
  - [ ] `sync-upstream.yml` 增加 npm publish 步骤（NODE_AUTH_TOKEN）
  - [ ] 干净环境 `opencode plugin add opencode-purge` 回归
## P0 真实环境验证（阻塞“可发布”）

- [x] 本地加载（CLI v2.6.7 实测）：`opencode plugin add <本地目录>` 不支持；改为在全局
      `~/.config/opencode/opencode.json` 的 `plugins` 加入 `D:\Projects\opencode-purge` 后，
      `opencode plugin list` 显示 `opencode-purge local`，`/api/plugin` 状态 `active`
      （features `server/rpc/gui` 均为 true），RPC `status` 返回 200，`backend=storage`、
      `hooks.context=ok`、`/api/command` 已列出 `purge`
- [x] 修复 detached service stdout 关闭时的未处理 `EPIPE`：`src/diagnostics.js` 日志改为 best-effort
- [x] git 安装（隔离配置实测）：`opencode plugin add github:ikreva/opencode-purge#main` 退出 0，
      全局配置写入 `github:ikreva/opencode-purge#main`；`opencode plugin list` 第二次（加载竞态后）显示
      `opencode-purge  714416e  github:ikreva/opencode-purge#main`
- [x] Desktop 插件页（截图实测）：`Settings > Extensions > Plugins` 可见 `OpenCode Purge 0.8.0`
      （On，Capabilities: server-rpc，GUI 路径 `D:\Projects\opencode-purge\gui`）；侧边栏底部显示
      `Purge OFF` 与 `切换` 按钮，GUI 已加载且默认关闭
- [x] Desktop 首次批准弹窗（实测）：修改 GUI 文件后弹窗标题「启用插件“OpenCode Purge”？」，列出来源
      `Package · opencode-purge (D:\Projects\opencode-purge)`、GUI 路径与请求能力
      `Call server plugin RPC methods / server-rpc`；点击「启用」后新 GUI 加载成功
- [ ] `opencode-desktop --plugin-index` 实测：仅输出内置插件索引（未列出本地 `opencode-purge`）且进程不退出；
      本地插件的 server/gui 贡献已由 Desktop Extensions 页面与 `/api/plugin` 验证。是否需外部插件出现在
      `--plugin-index` 待确认（可能该 flag 只枚举内置插件）
- [x] 真实 `context` 钩子调用与注入分支（CLI 服务实测）：创建临时会话发送真实请求，随后 RPC `status`
      返回 `model=agent-plan/deepseek-v4.1-flash-1214`、`matched=true`、`enabled=true`、`ready=true`、
      `policy=all`、`excluded=false`、`lastError=null`（默认 `agents=[]`，按注入器分支逻辑进入
      `injected` 并已执行 `applySystemSections`）；临时会话已删除
- [x] 原生 `event.system` 结构与过滤（OpenCode 2.6.7 实测）：4 个 text parts，仅 index 2 带
      `metadata.experimental.instructions`，keys = `core/codemode`、`core/mcp-guidance`、
      `core/skill-guidance`、`core/date`、`core/environment`、`core/temp-dir`；过滤后仅保留
      `core/date`、`core/environment`（该段 11,373 → 265 字符），删除 4 个 `core/*`，其余 3 个
      parts 保持原样，追加 3 段 Purge（33,391 + 1,189 + 1,051 字符），最终 7 parts。
      诊断已扩展：`status.diagnostics.lastAttempt`（含 `reason=injected`、`sections=3`）与
      `status.diagnostics.native`（仅结构/key/长度，无正文）
- [x] `ctx.storage` 可用（真实服务 `state.backend=storage`、`degraded=false`）
- [x] 多项目作用域隔离（CLI 服务实测）：对 `D:\Projects\opencode-purge` 与
      `D:\Projects\project-test` 分别 `setEnabled`，一边置 false 另一边保持 true（双方向验证），
      最后恢复两者原始状态；`ctx.storage` key 按项目隔离，`source=project`
- [x] 多项目 RPC `directory` 路由（实测）：`/api/rpc/opencode-purge/{status,setEnabled}?location[directory]=…`
      按目录返回/修改对应实例；不同目录的 `enabled/policy/excluded` 状态互不覆盖
- [x] `rpc.opencode-purge.status` 事件到达 GUI，切换弹出「Purge 已开启 / 已关闭」Toast（截图实测）；
      修复首次开启尚无模型信息时误报“当前模型未命中策略”：改为 `toast.onPending.body` 待匹配提示，
      仅当 `model` 非空且 `matched=false` 才提示未命中（29 项测试通过；Desktop 重新加载后截图复测，
      「已开启；尚未收到模型信息，下一条请求将按策略匹配」显示正确）
- [x] 修复“点击切换无法 Purge ON”：`Server.RpcAsync` 返回的 `res.json` 是原始 HTTP 响应体
      `{ output: {...} }`，GUI 之前直接读取 `res.json.enabled` 得到 `undefined` 并把状态重置为 OFF；
      现统一经 `rpcPayload()` 解包 `res.json.output`（同时兼容已解包对象），`refresh` 与 `onPress` 共用。
      同时把 Toast 抑制窗口提前到 RPC 调用之前，消除事件先于响应到达时的重复 Toast。
      CUA 实测点击「切换」：`Purge ON · 本项目` ⇄ `Purge OFF` 双向即时更新且每次点击仅 1 条 Toast
      （31 项测试通过）
- [x] `/purge` 命令真实执行与解析（CLI 服务实测）：`POST /api/session/{sid}/command`
      `{name:"purge", text:"<args>"}` 全部返回 204，且状态变化符合预期：
      `status`、`off`→enabled=false、`on`→true、`models only openai/*`→`include=openai/*` 且
      `matched=false`、`add deepseek/*`、`remove openai/*`、`none`→`policy=none`、`all`→`all`、
      `exclude`→excluded=true、`include`→false、`models reset`→恢复默认；临时会话已删除。
      命令名冲突回退 `opencode-purge` 由离线单测覆盖
- [x] `opencode plugin check` / `update` 对 `#main` 的实测（隔离配置）：`check` 退出 0 但输出
      `No package plugins found`；`update` 退出 0 输出 `No plugin updates available`。
      记录为宿主对 Git spec 的现状，不影响 `plugin add` 与加载

## P1 文档

- [x] `docs/INSTALL.md`
- [x] `docs/COMMANDS.md`
- [x] `docs/CONFIGURATION.md`
- [x] `docs/MODELS.md`
- [x] `docs/TROUBLESHOOTING.md`
- [x] `docs/ARCHITECTURE.md`（模块图、钩子时序、状态机）
- [x] `docs/SECURITY.md`
- [x] `docs/CONTRIBUTING.md`（clean-room 规则、PR 检查）
- [x] `docs/CHANGELOG.md`（0.8.0 初始版本）
- [x] `docs/PROMPT-MAP.md` 标注为历史设计稿（当前转换以 `upstream.mjs adaptPrompt()` 为准）
- [x] `docs/PLAN.md` 不随 npm 发布：`package.json` → `files` 改为显式列出
      `docs/SPEC.md`、`docs/DESKTOP.md`、`docs/CHANGELOG.md`、`docs/upstream`

## P1 测试缺口

- [x] `agents` 白名单过滤
- [x] 跨项目会话 `E_SESSION_LOCATION`
- [x] `/purge models add | remove | none | all`
- [x] 无 `ctx.storage` 时的文件兜底 + 原子写
- [x] 配置热更新 `ensureFresh`
- [x] RPC `setEnabled` / `include` 事件
- [x] `scripts/bump-version.mjs`（`package.json` 与 `gui/plugin.toml` 同步）
- [x] GUI：`Server.Connected` 刷新、`view.Memo` 版本键、Toast 抑制窗口

## P1 发布准备

- [x] 建 GitHub 仓库 <https://github.com/ikreva/opencode-purge> 并 push：公开仓库，默认分支 `main`，
      初始提交 `714416e8f48ed16632beb07f391db1be0bf992e9`；首次 CI run 成功（16s）
- [x] 启用 Actions；添加 `upstream-sync` label
- [ ] 手动 `workflow_dispatch` 演练：无变化已通过；有变更自动发布 / 失败两条路径待用测试上游或故障注入验证
- [ ] npm 发布配置（`NPM_TOKEN`，`npm publish --access public`）
- [x] `package.json` 补 `repository` / `homepage` / `bugs` / `author` / `keywords`
- [x] `npm pack` 产物安装验证（最终 41 files / 59,658 bytes，临时目录安装导入通过）

## P2 可选

- [x] TUI 部分（`./tui` 导出）：`src/tui.js` 订阅 Server RPC `status` 事件并用
      `context.ui.toast.show` 显示原生 Toast；zh/en、按 location 过滤、容错清理；新增
      `test/tui.test.mjs`（5 项，测试总数 48）。真实 OpenCode CLI TUI v2.6.7 实测：
      插件加载后 TUI plugins=15，交互式输入 `/purge status` → `Purge 状态 / 已关闭 · v0.8.0`，
      `/purge on` → `Purge 已开启 / 已开启；尚未收到模型信息，下一条请求将按策略匹配`
- [x] TUI 常驻徽标与点击切换（v0.10.0）：`src/tui.tsx` 通过 `context.ui.slot({append:"sidebar.footer"})`
      渲染状态徽标（OFF/ON/全局/排除/未命中/未就绪/异常 + 主题色），Solid signal 响应式更新；
      整块绑定 `onMouseUp` → RPC `toggle` → apply + Toast（2500ms 抑制、busy 防连点）。
      真实 OpenCode TUI v2.6.7：`Show sidebar`（ctrl+x b）后显示 `Purge OFF 切换`；执行 `/purge on`
      徽标实时变绿为 `Purge ON · 本项目 切换` 并弹 `Purge 已开启` Toast。CUA 无法向 Windows Terminal
      内容区投递鼠标事件（内置关闭按钮同样不响应），鼠标点击需人工在终端点一次确认；命令兜底可靠
- [x] 统一设置中心（v0.11.0，详见 `docs/SETTINGS-PLAN.md`）：
  - [x] `src/settings-core.js` 共享 ESM 核心，`scripts/build-settings-core.mjs` 生成 `gui/settings-core.js`
        CJS 副本（Desktop 沙箱只允许 gui/ 内 CJS require），同步校验测试：`buildSettingsView`（6 组 view model）、`actionRequest`、
        `settingsToastAction`、`formatEnabledLayers`、`badgeForState`/`toastSpecForEvent`/`translate`；
        TUI 与 Desktop 共用 `gui/locales/{zh,en}.json`，TUI `src/tui.js` 删除重复 COPY
  - [x] state/RPC/events：项目级 `layers` 覆盖（持久化/重载/重置）；新增 RPC `setModelPolicy` /
        `resetModelPolicy` / `setLayers` / `resetLayers`；事件 data 增加 `layers`，新增 `layers` Toast
  - [x] TUI `src/tui.tsx`：footer 改为 `⚙ <badge>` 入口点击打开 `session.panel` 设置面板（已开则关）；
        注册 plugin route 兜底与全局 `/purge-settings`；设置页包含总览/通用/当前会话/模型策略/提示词层/诊断，
        动作经 RPC 更新状态/Toast；紧凑布局适配终端高度
  - [x] Desktop `gui/init.js`：footer 保留 `切换` 并新增 `sliders` 图标 `设置` 按钮 →
        `Layout.OpenSettings("opencode-purge")`；`ctx.AddSettingsPage({id:"opencode-purge",icon:"sliders"})`
        用 `ui.settingsList/Row` 渲染同一 view model，动作经同一 `actionRequest` → Server RPC → apply/Toast
  - [x] 测试：`test/settings-core.test.mjs` 新增；`test/offline.test.mjs` 层覆盖/新 RPC/实际注入验证；
        `test/gui.test.mjs` Desktop settings page 渲染/动作/Toast；总测试 59 通过
  - [x] 真实 TUI v2.6.7 隔离实例：`plugins=15`、`ctrl+x b` 后 footer `⚙ Purge OFF`；`/purge on` 后
        `⚙ Purge ON · 本项目`，`/purge-settings`（命令面板可见 `Purge 设置`）打开右侧面板，六组内容与全部动作
        完整可见，状态同步显示 `当前状态: Purge ON · 本项目` / `作用域来源: 项目设置` / `关闭当前项目`
  - [x] Desktop 真实渲染与动作验证（用户三次确认启用并排查宿主沙箱限制：GUI require 仅允许 gui/ 内 CJS .js
        且不能 require JSON；最终 `src/settings-core.js` ESM 源 → `npm run build:settings-core` 生成内嵌文案的
        `gui/settings-core.js` CJS，测试校验同步）。实测插件 `0.11.0 · On`，设置侧栏出现滑杆图标 `Purge 设置`，
        footer `Purge ON · 本项目` + `切换` + `设置`；打开设置页六组完整渲染，执行关闭项目 → OFF/Toast/按钮文字变化，
        再开启恢复 ON；关闭 boost → 行变已关闭 + Toast `当前启用：main, capability`，恢复默认层复位；
        模型 `none` → Toast，恢复默认 → `all`。独立设置页无会话绑定，当前会话组显示 `未绑定会话`/按钮禁用
  - [x] 发布：commit `ee4efb1` → push main；CI run `51329939981` Tests + Verify package 绿色；tag `v0.11.0`
        → GitHub Release <https://github.com/ikreva/opencode-purge/releases/tag/v0.11.0>；npm 仍最后等待凭据
  - [x] v0.11.1：Desktop 设置入口从 footer 移到主左侧栏 `sidebar.section`（`ctx.AddSlot({id:"navigation",
        at:"sidebar.section",order:100})`），`ui.button` ghost/full/sliders + `justify:"start"` + `px:12` 左对齐，
        整行点击打开设置；footer 仅保留状态徽标 + `切换`。真实 Desktop 截图确认左侧图标与新建会话等对齐。
        当前 Desktop 2.6.7 将该 slot 排在内置导航之前（新建会话上方）；上游最新布局已排在内置导航之后，
        升级后同一代码会自动落到自动化下方（官方 API 无插入内置导航内部的 slot）。测试断言更新、仍 59 通过
  - [x] v0.11.1 发布：commit `1207443` → push main；CI run `51331409338` Tests + Verify package 绿色；
        tag `v0.11.1` → GitHub Release <https://github.com/ikreva/opencode-purge/releases/tag/v0.11.1>；npm 仍最后等待凭据
  - [x] v0.11.2：Desktop 左侧栏入口与设置页图标由 `sliders` 改为内置 `shield`（盾牌轮廓带勾，贴近 dsh-purge），
        保持 ghost/full/justify:"start"/px:12 左对齐；真实 Desktop 截图确认左侧入口与 Settings 侧栏均为盾牌图标，
        点击入口可打开设置页；测试断言更新、59 通过
  - [x] v0.11.2 发布：commit `0ce5364` → push main；CI run `51331813309` Tests + Verify package 绿色；
        tag `v0.11.2` → GitHub Release <https://github.com/ikreva/opencode-purge/releases/tag/v0.11.2>；npm 仍等待凭据
- [ ] `/purge on --global` 命令（设置页已可切换项目/模型预设/提示词层）
- [ ] 子会话继承排除
- [ ] GUI 命令 + `Dialog` 确认
- [ ] `http.request` 晚期守卫（ADR-7 默认关闭）
- [ ] devDependency `@opencode/plugin` 供 `gui/` 编辑器类型
