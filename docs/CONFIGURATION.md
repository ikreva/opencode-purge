# 配置说明

## 配置来源与优先级

从高到低：

1. `ctx.options`：在 `opencode.jsonc` / `opencode.json` 的插件对象形式中传入的 `options`
2. `~/.config/opencode/purge.jsonc`（受 `XDG_CONFIG_HOME` 影响；测试/开发可用 `OPENCODE_PURGE_CONFIG` 指定文件）
3. 内置默认值

`purge.jsonc` 支持 `//`、`/* */` 注释、尾随逗号与 UTF-8 BOM。字段校验失败或未知键会在
`status.config.warnings` / `state.warnings` 中记录，并忽略该字段（不阻断插件启动）。
配置在上下文钩子调用时按约 500ms 节流刷新（`ensureFresh`）；保存后下一次模型请求生效。

## 字段

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `$schema` | string | — | 编辑器提示用 |
| `schemaVersion` | integer | `1` | 当前只接受 `1` |
| `defaultEnabled` | boolean | `false` | 项目未显式切换时的全局默认开关 |
| `layers.main` | boolean | `true` | 是否注入 `main` 提示词段 |
| `layers.boost` | boolean | `true` | 是否注入 `boost` 提示词段 |
| `layers.capability` | boolean | `true` | 是否注入 `capability` 提示词段 |
| `modelPolicy` | string / array / object | `all` | 模型匹配策略，详见 [MODELS.md](./MODELS.md) |

`layers` 是配置默认值；TUI/Desktop 设置页的「提示词层」开关会写入当前项目的覆盖（`project.layers`），
有效层 = 配置层 + 项目覆盖，无需编辑 `purge.jsonc`。`恢复配置默认层` 会清除项目覆盖并回落到这里的配置。
| `excludeSessions` | string[] | `[]` | 排除的会话 ID 列表（命令 `/purge exclude/include` 写入项目状态，不写此配置） |
| `agents` | string[] | `[]` | agent 白名单；空数组表示所有 agent 都允许 |
| `debug` | boolean | `false` | 预留开关；当前日志行为不依赖此值 |
| `home` | string | — | 保留字段，接受非空字符串，当前无运行时效果 |
| `experimental.lateGuard` | boolean | `false` | 预留的实验性 `http.request` 守卫；当前未启用，`hooks.http.request` 恒为 `disabled` |

JSON Schema 见 [schema/purge.schema.json](../schema/purge.schema.json)。

## purge.jsonc 示例

```jsonc
{
  // 未显式切换的项目默认关闭
  "defaultEnabled": false,
  "layers": {
    "main": true,
    "boost": true,
    "capability": true
  },
  "modelPolicy": {
    "include": ["agent-plan/*", "deepseek/*"],
    "exclude": ["deepseek/deepseek-reasoner"]
  },
  "agents": ["build", "plan"]
}
```

## opencode.json 插件对象形式

```jsonc
{
  "plugins": [
    {
      "package": "opencode-purge",
      "options": {
        "defaultEnabled": false,
        "layers": { "main": true, "boost": true, "capability": true },
        "modelPolicy": { "include": ["*"], "exclude": [] }
      }
    }
  ]
}
```

本地开发时 `package` 可替换为源码绝对路径；`options` 的优先级高于 `purge.jsonc`。

## 状态与快照

- 开关、会话排除、项目级模型策略由 `ctx.storage` 持久化；无 `ctx.storage` 时回退到原子写入的 JSON 文件
  （逐次写临时文件后 rename，写入失败降级为内存态并标记 `state.degraded=true`）
- 每个项目使用独立状态 key（项目 hash）；RPC 与 GUI 按 `directory` 路由
- `status.state.backend` 为 `storage` 或 `file`；`state.warnings` 包含 `E_STATE_CORRUPT` / `E_STATE_UNWRITABLE` 等
- `prompt-manifest.json` 与 `upstream-manifest.json` 记录提示词版本/哈希；运行时只读，不在配置文件中修改

## 注入判定优先级

1. 提示词未构建（`ready=false`）→ 不注入
2. 会话缺失或命中 `excludeSessions` → 不注入
3. 生效开关 `enabled=false` → 不注入
4. 模型不匹配 `modelPolicy` → 不注入
5. `agents` 非空且 `event.agent` 不在白名单 → 不注入
6. 否则按 `layers` 依次追加 `main`、`boost`、`capability`，并过滤原生 `core/*` 指令来源

`status.diagnostics.lastAttempt.reason` 会记录 `injected`、`disabled`、`excluded`、`not_selected`、
`agent_not_selected`、`prompt_unbuilt` 等判定结果，可用于排查配置是否生效。
