# Desktop 集成

OpenCode Desktop 通过 `./gui-experimental` 导出加载 `gui/plugin.toml` 与 `gui/init.js`。

## 清单

```toml
id = "opencode-purge"
contract = "1.22"
entry = "init.js"
capabilities = ["server-rpc"]
```

- `contract = "1.22"`：`sidebar.footer` 自 1.21、`server-rpc` 能力自 1.22；1.22 插件在 1.23 宿主上无警告运行。
- 只申请 `server-rpc`（`Server.RpcAsync`）。不申请 `network`、`process`、`server-write`。
- 首次加载由 Desktop 弹窗列出插件来源与能力；批准绑定文件 SHA-256，发版后会再次询问。

## 界面

侧边栏底部（`sidebar.footer`）单行：

| 状态 | 徽标 | 变体 |
|---|---|---|
| 项目开启 | `Purge ON · 本项目` | `accent` |
| 全局默认开启 | `Purge ON · 全局` | `accent` |
| 关闭 | `Purge OFF` | `default` |
| 会话已排除 | `Purge 已排除` | `default` |
| 已知模型未命中 | `Purge 未命中` | `default` |
| 提示词未构建 | `Purge 未就绪` | `default` |
| 服务端不可达 | `Purge 异常` | `default` |

右侧按钮：

- 「切换」调用 RPC `toggle`（快速开关）
- 主左侧栏（`ctx.AddSlot({ id:"navigation", at:"sidebar.section", order:100 })`）显示左对齐的
  滑杆图标入口 `Purge 设置`：`ui.button({ text:"Purge 设置", icon:"sliders", variant:"ghost", w:"full",
  px:12, justify:"start" })`，整行点击调用 `Layout.OpenSettings("opencode-purge")`
- 设置入口不再放在 footer；`Settings` 侧栏仍通过
  `ctx.AddSettingsPage({ id:"opencode-purge", icon:"sliders", ... })` 显示 `Purge 设置` 页面

位置说明：当前 Desktop `2.6.7` 的 `sidebar.section` 容器渲染在内置主导航之前（视觉上在 `新建会话` 上方），
官方插件 API 没有插入内置导航内部的 slot，因此当前版本无法放到 `自动化` 正下方；上游最新布局已将
`plugin-sidebar-sections` 放到内置导航 actions 之后，未来宿主升级后同一入口会自动出现在自动化下方。

设置页由共享 `src/settings-core.js` 的 `buildSettingsView()` 生成（Desktop 沙箱内 require 的是
`gui/settings-core.js`，由 `npm run build:settings-core` 从 ESM 源生成并测试同步），包含总览、通用、当前会话、
模型策略、提示词层、诊断六组；动作按钮通过共享 `actionRequest()` 映射到
`setEnabled` / `exclude` / `include` / `setModelPolicy` / `resetModelPolicy` / `setLayers` /
`resetLayers`，成功后 `apply` 新快照并显示 Toast。`layers` 事件载荷为有效层开关，Toast 显示当前启用层。
TUI 使用同一核心与同一套中英文文案（`gui/locales/*.json`），详见 [SETTINGS-PLAN.md](./SETTINGS-PLAN.md)。

## 数据流

```text
/purge on  ──► 服务端命令 ──► 状态写入 ──► RPC 事件 rpc.opencode-purge.status
                                               │
GUI 徽标 ◄── Server.RpcAsync("status") ◄──────┤ 刷新
Toast    ◄── 事件语义字段 + locales ◄─────────┘ 本地化
```

- `Server.RpcAsync(id, method, input, { directory, server })` 按目录路由到对应 location 的插件实例。
- 事件只在 `event.location.directory` 与当前窗口目录一致时弹 Toast；其他目录的事件被忽略。
- 点击按钮切换后 2.5 秒内抑制事件 Toast，避免与按钮自身 Toast 重复。
- Toast 变体：Desktop 为 `default | success | error | loading`（没有 `warning`），`duration` 单位为秒。

## 文案

`gui/locales/zh.json`、`gui/locales/en.json`。键集合必须一致；Desktop 与 TUI 共用这份文案。
`test/gui.test.mjs` 会检查 `init.js` 中出现的全部 `badge.*`、`action.*`、`toast.*`、`error.*`
键与 `src/copy.js` 的错误码一一对应；`settings.*` 键由 `test/settings-core.test.mjs` 覆盖。

## 调试

```bash
opencode-desktop --plugin-dir ./opencode-purge   # 单次启动免询问
opencode-desktop --plugin-index                  # 列出插件与贡献
opencode-desktop --plugin-hot                    # 保存即热重载
```

- `Settings > Extensions > Plugins` 可查看插件、只关闭 GUI、或 Reload；`Settings` 侧栏有 Purge 设置页。
- GUI 不可用（仅 CLI/TUI）时，服务端命令与注入不受影响；`/purge` 仍可用，只是没有 Toast 与徽标。
