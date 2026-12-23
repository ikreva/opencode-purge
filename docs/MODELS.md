# 模型策略（modelPolicy）

## 模型键

策略匹配的是 `provider/model-id` 键：

- 优先取事件 `model.providerID` 与 `model.id`（或 `model.provider` / `model.modelID`）
- 结果形如 `agent-plan/deepseek-v4.1-flash-1214`、`deepseek/deepseek-chat`
- 无模型信息（尚未收到模型请求）时 `status.model=""`、`matched=false`；GUI 此时显示“尚未收到模型信息”而不是未命中

## 匹配语法

- `*` 匹配任意字符（包括 `/`）
- `?` 匹配任意单个字符
- 匹配不区分大小写
- 先检查 `include` 是否有任一 glob 命中，再检查 `exclude` 是否有任一 glob 命中；命中 exclude 即不匹配

## 配置形式

```jsonc
// 全部模型（默认）
"modelPolicy": "all"

// 全部不匹配
"modelPolicy": "none"

// 数组简写：等价于 { include: [...], exclude: [] }
"modelPolicy": ["agent-plan/*", "deepseek/*"]

// 完整形式
"modelPolicy": {
  "include": ["*"],
  "exclude": ["deepseek/deepseek-reasoner", "openai/gpt-*"]
}
```

`include` 省略时默认 `["*"]`，`exclude` 省略时默认 `[]`。非法或非数组字段会记录 warning 并回退到默认
`include: ["*"]` 对应部分。

## 命令覆盖

项目级覆盖优先级高于配置文件，可用 `/purge models` 管理：

| 命令 | 结果 |
|---|---|
| `/purge models all` | `include=["*"]`，`exclude=[]` |
| `/purge models none` | `include=[]`，`exclude=[]` |
| `/purge models only agent-plan/*` | `include=["agent-plan/*"]`，清空旧 include |
| `/purge models add deepseek/*` | 把 `deepseek/*` 追加到现有 include |
| `/purge models remove deepseek/*` | 从 include 移除该字符串 |
| `/purge models reset` | 清除项目覆盖，回落到配置 `modelPolicy` |

`/purge models ...` 修改的是当前项目状态，不是 `purge.jsonc`。

TUI/Desktop 的 Purge 设置页「模型策略」组提供同样的项目级预设：`允许全部模型`（`include=["*"]`）、
`不匹配任何模型`（`include=[]`）、`恢复配置默认策略`（清除项目覆盖）；分别对应 RPC
`setModelPolicy` / `resetModelPolicy`，效果与 `/purge models all|none|reset` 等价。自定义 glob 继续用命令编辑。

## 状态字段

- `status.policy` 是策略的文本描述：`all`、`none`、`include=...`（可带 `exclude=...`）
- `status.model` 是该会话最近一次观察到的模型键
- `status.matched` 仅在已知模型且策略命中时为 `true`
- 实际注入前的 `modelPolicy` 判断在每个 `context` 请求中实时执行；修改策略后下一条请求生效
