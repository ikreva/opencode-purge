# opencode-purge

OpenCode V2 提示词注入插件：按 `provider/model` 精确接管系统提示词，状态可见、可逆、
按项目与会话隔离，运行时零第三方依赖。

> 提示词资产来自 [kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)
> （MIT，原作者 小杨 / YuJunZhiXue）。详见 [NOTICE.md](./NOTICE.md) 与 [LICENSE](./LICENSE)。

## 当前状态

步骤 1（Server 端核心）、步骤 2（同步与发布流水线）与步骤 3（Desktop GUI）已完成：

- `src/index.js`：OpenCode V2 插件入口（`{ id, setup }`，运行时不 import 任何包）
- `src/injector.js` + `src/native-prompt.js`：`context` 钩子注入与原生 system 段过滤
- `src/commands.js`：`/purge on|off|status|exclude|include|models|help`
- `src/rpc.js`：RPC 契约（`status` / `toggle` / `setEnabled` / `exclude` / `include` /
  `setModelPolicy` / `resetModelPolicy` / `setLayers` / `resetLayers`，事件 `status`）
- `src/state.js`：项目作用域状态（`ctx.storage` 优先，文件兜底，原子写）
- `src/config.js`：`ctx.options` + `~/.config/opencode/purge.jsonc`（JSONC）
- `scripts/sync-from-dsh.mjs` + `scripts/lib/*`：拉取上游、校验哈希、解码提示词、完整打包、重建运行时
- `gui/plugin.toml` + `gui/init.js` + `gui/locales/*`：Desktop 侧边栏徽标/切换/设置入口、
  `AddSettingsPage` 设置页、Toast、RPC 事件订阅
- `src/tui.tsx` + `src/tui.js` + `src/settings-core.js`（Desktop 用自动生成的 `gui/settings-core.js` CJS 副本）+ `./tui` 导出：TUI 原生 Toast、
  右侧栏 `⚙` Purge 入口、设置面板/路由、共享设置核心
- `.github/workflows/ci.yml`、`sync-upstream.yml`：测试与定时同步
- `test/offline.test.mjs`、`test/sync.test.mjs`、`test/gui.test.mjs`、`test/tui.test.mjs`、
  `test/settings-core.test.mjs`：离线单测（无网络）

> **提示词状态**：同步脚本已成功构建上游固定快照，当前 `ready=true`。上游 tag/commit、提示词字符数、
> 字节数与 SHA-256 以 [upstream-manifest.json](./upstream-manifest.json) 和
> [prompt-manifest.json](./prompt-manifest.json) 为准。内容闸门已移除，`main`、`boost`、`capability`
> 按上游原文完整打包，不丢弃、不拦截任何段落。
>
> 也可在 `upstream/prompts/` 放置自己的 `main.md`、`boost.md`、`capability.md` 后运行
> `npm run build:prompt`；只要 `main` 或 `boost` 非空即构建为 `ready=true`。

## 使用

从 GitHub 安装（跟随 `main` 分支）：

```bash
opencode plugin add github:ikreva/opencode-purge#main
```

发布到 npm 后也可使用：

```bash
opencode plugin add opencode-purge
```

本地开发时，在全局 `~/.config/opencode/opencode.json` 的 `plugins` 数组加入本插件源码目录的绝对路径（或 `file://` URL）：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["C:\\path\\to\\opencode-purge"]
}
```

> `opencode plugin add`（CLI v2.6.7）只接受 npm registry 包或 Git spec，传入本地目录会报
> `Plugin target must be an npm registry package or Git package specifier`，因此本地目录使用上面的
> `plugins` 配置方式。克隆仓库时可使用 `git clone https://github.com/ikreva/opencode-purge.git`。

在会话中：

```text
/purge on
/purge status
/purge exclude
/purge off
```

默认关闭；开启只影响当前项目。

CLI/TUI 中，`./tui` 部分在右侧栏底部（`sidebar.footer`）显示 `⚙ Purge OFF` / `⚙ Purge ON · 本项目`
常驻状态入口，点击即可打开 Purge 设置面板；也可输入 `/purge-settings`（或在命令面板选择 Purge 设置）。
右侧栏默认隐藏，可在会话中按 `ctrl+x b` 或从命令面板运行 `Show sidebar` 显示。`/purge` 命令与状态变更
同时显示右上角原生 Toast（自动中/英文）。

Desktop 主左侧栏新增左对齐的滑杆图标入口 `Purge 设置`（`sidebar.section` slot，整行可点击，打开
`Settings > Purge 设置` 页面）；侧栏底部保留 `Purge OFF` 徽标与 `切换` 快速按钮，设置侧栏也有 Purge 页面。
当前 Desktop `2.6.7` 将插件 section 排在新建会话上方；上游新布局已将其排在自动化之后，升级后自动落到
自动化下方。TUI 与 Desktop 共用 `src/settings-core.js` 的设置模型、动作协议、状态 RPC
和同一份中英文文案：可查看总览/诊断，开启或关闭当前项目、排除/恢复当前会话、切换模型策略预设
（全部/不命中/恢复默认）、分别开关 `main`/`boost`/`capability` 提示词层并恢复默认。

详情见 [统一设置中心计划](./docs/SETTINGS-PLAN.md)。

## 配置

`opencode.jsonc`：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-purge",
      "options": {
        "defaultEnabled": false,
        "layers": { "main": true, "boost": true, "capability": true },
        "modelPolicy": { "include": ["deepseek/*"], "exclude": [] }
      }
    }
  ]
}
```

完整字段见 [docs/SPEC.md](./docs/SPEC.md) 与 [schema/purge.schema.json](./schema/purge.schema.json)。

## 文档

- [安装与 Desktop 批准](./docs/INSTALL.md)
- [命令参考](./docs/COMMANDS.md)
- [配置说明](./docs/CONFIGURATION.md)
- [模型策略](./docs/MODELS.md)
- [故障排查](./docs/TROUBLESHOOTING.md)
- [架构说明](./docs/ARCHITECTURE.md)
- [安全与隐私](./docs/SECURITY.md)
- [Desktop 集成](./docs/DESKTOP.md)
- [贡献指南](./docs/CONTRIBUTING.md)
- [行为规格](./docs/SPEC.md)
- [变更记录](./docs/CHANGELOG.md)

## 开发

以下命令在源码仓库中运行（npm 包不包含 `scripts/` 与 `test/`）：

```bash
npm test                  # 运行全部离线测试
npm run build:prompt      # 从 upstream/prompts/*.md 生成 runtime/default-prompt.js
npm run verify:package    # 清单、导出、零依赖、clean-room 检查
```

兼容性：已在 OpenCode CLI / Desktop `v2.6.7`（opencode-rune `v2.6.7`）上实测；Desktop GUI 最低契约 `1.22`。

## 许可

MIT（见 [LICENSE](./LICENSE)）。上游署名见 [NOTICE.md](./NOTICE.md)。
