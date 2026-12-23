# DSH → OpenCode 提示词映射表

上游提示词（`kingcharleslzy-ai/dsh-purge`）为 DeepSeek Harness（DSH）编写。
本表记录把上游文本转换为 OpenCode 可用文本时的每条替换规则，转换脚本与测试以此为准。

状态：**历史设计映射表**（步骤 1 草案），不是当前实现规范。当前实际转换以
`scripts/lib/upstream.mjs` 的 `adaptPrompt()` 为准：仅做文本替换
`<dsh_boost` → `<purge_boost`、`</dsh_boost>` → `</purge_boost>`、
`dsh-purge` → `opencode-purge`、`dsh` → `opencode`，不执行下表第 2/3 条的宿主指令删除。
当前同步断言见 `test/sync.test.mjs`。

| # | 上游表述 / 术语 | OpenCode 处理 | 测试断言 |
|---|---|---|---|
| 1 | `dsh` / `DeepSeek Harness` 宿主自称 | 删除或替换为 OpenCode 中性表述 | 输出不含 `dsh`（忽略大小写） |
| 2 | DSH 专有工具/命令名 | 删除，或映射为 OpenCode 工具目录中的等价物 | 输出不含不存在的工具名 |
| 3 | DSH 宿主补丁/安装/权限指令 | 删除（与提示词语义无关） | 输出不含 `install`/`patch` 类宿主指令段 |
| 4 | 宿主能力声明段 | 由本项目 `capability` 层替代（`capabilityVersion` 独立） | `SECTIONS.capability` 非空且来自本项目 |
| 5 | 压缩/续写/防中断规则 | 保留语义；若依赖 DSH 钩子则改写为通用表述 | 不含 DSH 钩子名 |
| 6 | 预设（`presets/unrestricted/*`） | 仅作参考，不整段注入 | 运行时提示词不直接包含 YAML 预设 |

## 转换不变量

- `main` 与 `boost` 来自 `upstream/prompts/main.md`、`upstream/prompts/boost.md`（同步生成）。
- `capability` 由本项目维护：`upstream/prompts/capability.md`。
- 生成物 `runtime/default-prompt.js` 只由 `scripts/build-default-prompt.mjs` 写入。
- `main` 字符数相对上次构建波动超过 ±5% 时，同步流水线给出警告并写入 Release 摘要。
