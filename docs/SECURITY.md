# 安全与隐私

## 权限

- Desktop GUI 只声明 `capabilities = ["server-rpc"]`，不申请 `network` / `process` / `server-write`
- 首次加载或 GUI 文件变化后由 Desktop 弹窗列出：
  - Package 来源与 GUI 目录
  - 请求的能力 `server-rpc`（Call server plugin RPC methods）
- Desktop 按文件 SHA-256 批准；不要对不信任的本地插件目录点击启用
- 服务端插件运行在 OpenCode 进程内，能够读取 `ctx.options` / 写入自有 `ctx.storage`；只安装来自可信来源的包

## 运行行为

- Server 端零第三方依赖、不发起网络请求、无遥测
- 运行时不执行上游资产中的代码：`scripts/lib/upstream.mjs` 只解析文本/解密提示词
- 只在 `context` 钩子内临时改写本次请求的 `system`；不写对话历史；`Purge OFF` 后下一次请求保持原生 `system`
- 错误被捕获并写入诊断，不阻断模型请求

## 数据与存储

- 状态只写插件自有 key：`ctx.storage` 优先；不可用时写用户状态目录
  （`$XDG_STATE_HOME/opencode/plugins/opencode-purge/<project-hash>.json` 或回退路径）
- 配置文件：`~/.config/opencode/purge.jsonc`（可被 `OPENCODE_PURGE_CONFIG` 覆盖）
- 不写提示词正文、用户消息或模型回复到日志/诊断；诊断只包含：
  - `sessionID`、`model`、`matched`、`reason`、`sections`、`sha256`
  - `event.system` 的 part 结构、key 名、字符长度、保留/删除 key 名称
  - 错误消息与位置（截断到 500 字符）
- `/purge status --json` 会将状态快照写入宿主服务端日志（包含版本、模型键、策略、prompt 长度与哈希、诊断摘要；不包含提示词正文）

## 提示词内容风险

- 注入的提示词来自上游 `kingcharleslzy-ai/dsh-purge` 的固定快照（见 `NOTICE.md` 与 manifest），
  包含面向通用模型的越狱/内容策略覆盖指令；项目只是按用户开启将其加入请求
- 默认关闭（`defaultEnabled=false`、项目未切换时 OFF）
- 可用 `layers` 关闭单层，或用 `modelPolicy`/`agents`/`excludeSessions` 缩小作用域
- 上游自动同步 workflow 可能更新提示词并推进版本；对提示词内容有审核需求时请钉住版本并检查 manifest 与 `runtime/default-prompt.js`
- 插件不保证上游提示词会被上游模型服务接受；行为后果由使用者评估

## 发布与凭据

- 不要把 npm token、GitHub token 或本机认证文件提交到 git（`.gitignore` 已忽略 `node_modules/`、`*.tgz` 等）
- GitHub Actions 使用 `secrets.NPM_TOKEN` / `GITHUB_TOKEN`，不要回显 token
- token 泄露后立即在 npmjs.com 撤销并轮换

## 报告问题

安全/隐私问题请通过 <https://github.com/ikreva/opencode-purge/issues> 报告；涉及敏感细节时先仅说明影响与复现条件。

