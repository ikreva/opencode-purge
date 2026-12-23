# 安装与卸载

## 环境要求

- OpenCode CLI `v2.6.7` 或 OpenCode Desktop（`opencode-rune`）`v2.6.7`（已实测）
- Desktop GUI 插件最低契约 `1.22`（本项目声明 `1.22`，不申请 `network` / `process` / `server-write`）
- 仅从源码构建时需要 Node.js `>= 22.13`
- 运行时零第三方依赖；提示词已内置于发布产物 `runtime/default-prompt.js`

## 从 GitHub 安装

当前推荐方式（仓库已公开）：

```bash
opencode plugin add github:ikreva/opencode-purge#main
opencode plugin list
```

预期 `plugin list` 出现类似：

```text
ID              VERSION  SOURCE
opencode-purge  714416e  github:ikreva/opencode-purge#main
```

> 冷启动后第一次 `plugin list` 可能因加载竞态显示 `No plugins found`；等待片刻再执行一次即可。

发布 tag 后可钉住版本：

```bash
opencode plugin add github:ikreva/opencode-purge#v0.8.0
```

## 从 npm 安装（发布后）

```bash
opencode plugin add opencode-purge
```

截至 0.8.0 发布准备阶段尚未执行 `npm publish`；在 npm 包上线前请使用 GitHub 方式。

## 本地源码开发安装

CLI `v2.6.7` 的 `opencode plugin add <本地目录>` **不支持目录路径**，会报：

```text
Plugin target must be an npm registry package or Git package specifier
```

本地开发请编辑全局配置 `~/.config/opencode/opencode.json`（Windows 下为用户目录下的
`.config\opencode\opencode.json`），在 `plugins` 数组加入源码目录绝对路径或 `file://` URL：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["C:\\path\\to\\opencode-purge"]
}
```

保存后重启/等待服务重载，再执行 `opencode plugin list`，`SOURCE` 应为
`local` 并指向 `C:\path\to\opencode-purge`。

## Desktop 批准与加载

OpenCode Desktop 首次加载或更新 GUI 文件后会弹出：

```text
启用插件“OpenCode Purge”？
```

弹窗会列出来源、GUI 路径和请求的能力：

- `Call server plugin RPC methods`
- `server-rpc`

点击「启用」后：

1. `Settings > Extensions > Plugins` 中应出现 `OpenCode Purge 0.11.1`（状态 On）。
2. 主左侧栏顶部应出现左对齐的滑杆图标入口 `Purge 设置`（0.11.1 起由 footer 移入 `sidebar.section`；
   当前 Desktop 2.6.7 排在「新建会话」上方，上游新布局会排在「自动化」之后）；侧边栏底部保留
   `Purge OFF` 徽标与 `切换` 快速按钮（默认关闭）。
3. 点击 `切换` 或执行 `/purge on` 后，徽标应变为蓝色的 `Purge ON · 本项目`。
4. 点击左侧栏 `Purge 设置`（或设置侧栏中的 Purge 页）打开统一设置页：总览、通用开关、当前会话、模型策略、
   提示词层、诊断六个分组；按钮操作通过 Server RPC 落盘并显示 Toast。

首次批准按文件 SHA-256 记账；每次修改 `gui/` 下文件后 Desktop 会重新要求批准，点击「启用」即加载新 GUI。

## CLI / TUI 加载

包同时导出 `./tui`（`src/tui.tsx`，共享逻辑在 `src/tui.js`）。OpenCode CLI 的交互式 TUI 会与 Server 插件
一起加载它，无需额外批准：

```text
opencode
```

在 TUI 中：

- 右侧栏底部（`sidebar.footer`）常驻入口：`⚙ Purge OFF` / `⚙ Purge ON · 本项目` 等
- **点击入口**即可打开 Purge 设置面板（`session.panel`；首页/无侧栏时回退独立 plugin route）；
  设置内容与 Desktop 相同，来自共享 `src/settings-core.js`（Desktop 使用自动生成的 `gui/settings-core.js`）
- 无法点击鼠标时：输入 `/purge-settings`，或按 `ctrl+p` 在命令面板选择 `Purge 设置`；`/purge` 命令维持原样
- 输入 `/purge status`、`/purge on`、`/purge off`、`/purge models ...` 等命令时，右上角显示原生 Toast
- 右侧栏默认可能隐藏：在会话中按 `ctrl+x b`，或在命令面板（`ctrl+p`）执行 `Show sidebar`
- 设置动作包括：开/关项目、排除/恢复会话、模型策略预设（全部/不命中/恢复默认）、
  `main`/`boost`/`capability` 层开关与恢复默认；诊断区显示最近判定、原生过滤摘要、最近错误与提示词版本
- 外壳通过 `sidebar.footer` + `session.panel` + `router.register` + `keymap.layer` 注册；状态用 Solid
  signal 响应式更新，启动拉取 `status`，并订阅 RPC `status` 事件与 `server.connected` 重连刷新
- TUI 部分不重复注册 `/purge`；事件与状态按当前 `location.directory` / `sessionID` 区分
- 宿主缺少 `context.client.rpc`、`context.ui.slot` 或 Toast API 时静默降级，不影响 Server 注入

## 验证安装

在 OpenCode 会话中：

```text
/purge status
/purge on
/purge off
```

或点击 Desktop 侧边栏 `切换`。也可以检查运行中的服务 API：

```text
GET  /api/plugin?location[directory]=<项目绝对路径>
POST /api/rpc/opencode-purge/status?location[directory]=<项目绝对路径>
```

`/api/plugin` 中 `opencode-purge` 应为 `active` 且 `features` 包含 `server`、`rpc`、`gui`；
RPC `status.output.ready=true`、`hooks.context=ok`、`state.backend=storage`。

## 更新与卸载

更新（GitHub / npm 安装）：

```bash
opencode plugin add github:ikreva/opencode-purge#main
```

或使用宿主提供的 `opencode plugin update`（Git spec 下的现行行为见
[TROUBLESHOOTING.md](./TROUBLESHOOTING.md)）。

卸载：

```bash
opencode plugin remove opencode-purge
```

如果是本地源码的 `plugins` 条目，删除配置数组中的对应路径即可。可选的本地状态：

- 关闭插件不会删除状态文件或宿主 storage 记录
- 配置文件位于 `~/.config/opencode/purge.jsonc`（受 `XDG_CONFIG_HOME` / `OPENCODE_PURGE_CONFIG` 影响）
- 文件兜底状态位于 `$XDG_STATE_HOME/opencode/plugins/opencode-purge/`（未设置时使用
  `~/.local/share/opencode/plugins/opencode-purge/`），文件名为项目 hash 的 JSON
