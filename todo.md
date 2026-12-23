# opencode-purge TODO

> 状态：2026-12-23 · 步骤 1–3 已完成 · 32 项测试通过 · `verify-package` OK
> 提示词：`ready=true` · `UPSTREAM_VERSION=1.8.22` · 全量 35,631 / 35,631 字符

## 约束（已定）

- 版本策略 A：包版本独立 semver，上游版本记入 `upstream-manifest.json`。
- 开关作用域：项目（location）+ 配置 `defaultEnabled` 全局默认。
- clean-room：仅保留 `dsh-purge`（MIT）署名；`scripts/verify-package.mjs` 会扫描。
- 零运行时依赖：Server 端不 import 任何包；`@opencode/*` 仅 GUI/TUI 由宿主解析。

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

- [ ] `docs/INSTALL.md`
- [ ] `docs/COMMANDS.md`
- [ ] `docs/CONFIGURATION.md`
- [ ] `docs/MODELS.md`
- [ ] `docs/TROUBLESHOOTING.md`
- [ ] `docs/ARCHITECTURE.md`（模块图、钩子时序、状态机）
- [ ] `docs/SECURITY.md`
- [ ] `docs/CONTRIBUTING.md`（clean-room 规则、PR 检查）
- [x] `docs/CHANGELOG.md`（0.8.0 初始版本）
- [ ] `docs/PROMPT-MAP.md` 补全真实映射条目与断言
- [x] `docs/PLAN.md` 不随 npm 发布：`package.json` → `files` 改为显式列出
      `docs/SPEC.md`、`docs/DESKTOP.md`、`docs/CHANGELOG.md`、`docs/upstream`

## P1 测试缺口

- [ ] `agents` 白名单过滤
- [ ] 跨项目会话 `E_SESSION_LOCATION`
- [ ] `/purge models add | remove | none | all`
- [ ] 无 `ctx.storage` 时的文件兜底 + 原子写
- [ ] 配置热更新 `ensureFresh`
- [ ] RPC `setEnabled` / `include` 事件
- [ ] `scripts/bump-version.mjs`（`package.json` 与 `gui/plugin.toml` 同步）
- [ ] GUI：`Server.Connected` 刷新、`view.Memo` 版本键、Toast 抑制窗口

## P1 发布准备

- [x] 建 GitHub 仓库 <https://github.com/ikreva/opencode-purge> 并 push：公开仓库，默认分支 `main`，
      初始提交 `714416e8f48ed16632beb07f391db1be0bf992e9`；首次 CI run 成功（16s）
- [ ] 启用 Actions；添加 `upstream-sync` label
- [ ] 手动 `workflow_dispatch` 演练：无变化 / 有变更自动发布 / 失败三条路径
- [ ] npm 发布配置（`NPM_TOKEN`，`npm publish --access public`）
- [x] `package.json` 补 `repository` / `homepage` / `bugs` / `author` / `keywords`
- [ ] `npm pack` 产物安装验证

## P2 可选

- [ ] TUI 部分（`./tui` 导出）
- [ ] `AddSettingsPage` 设置页
- [ ] `/purge on --global`
- [ ] 子会话继承排除
- [ ] GUI 命令 + `Dialog` 确认
- [ ] `http.request` 晚期守卫（ADR-7 默认关闭）
- [ ] devDependency `@opencode/plugin` 供 `gui/` 编辑器类型
