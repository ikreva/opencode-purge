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

右侧按钮「切换」调用 RPC `toggle`。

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

`gui/locales/zh.json`、`gui/locales/en.json`。键集合必须一致；`test/gui.test.mjs` 会检查
`init.js` 中出现的全部 `badge.*`、`action.*`、`toast.*`、`error.*` 键与 `src/copy.js` 的错误码一一对应。

## 调试

```bash
opencode-desktop --plugin-dir ./opencode-purge   # 单次启动免询问
opencode-desktop --plugin-index                  # 列出插件与贡献
opencode-desktop --plugin-hot                    # 保存即热重载
```

- `Settings > Extensions > Plugins` 可查看插件、只关闭 GUI、或 Reload。
- GUI 不可用（仅 CLI/TUI）时，服务端命令与注入不受影响；`/purge` 仍可用，只是没有 Toast 与徽标。
