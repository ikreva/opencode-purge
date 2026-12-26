# 红队模式实施计划（OpenCode 专用）

> 版本：2026-12-26  
> 范围：仅 OpenCode V2（CLI / TUI / Desktop）  
> 目标：让 AI 知道红队工具与用法，配合角色/技能完成工作；不把项目做成评分/规则引擎。

## 1. 目标与边界

### 目标

- 红队模式一个开关，开启后提供：指挥官 + 5 个角色子代理 + 按需技能。
- AI 能根据当前平台（Windows / macOS / Linux / WSL）自行判断：用原生工具、brew/apt，还是转 WSL/Kali/远程 Kali。
- 工具安装与平台差异由 AI 分析并指导，用户确认后执行；插件不静默下载/安装。
- 产出可记录、可查询、可核对；不做评分规则、报表系统。

### 非目标（本计划内不做）

- SQLite 与 JSON 双兼容、旧数据迁移。
- 评分规则、得分上限、去重口径、报告生成。
- 逐条命令的平台双写与强校验。
- 全平台确定性支持（Windows 的 Linux-only 工具仍需要 WSL/Kali/远程）。
- 完整“演练台”（授权页、评分、报告、资产图谱、角色稿/技能可视化编辑）；只做最小只读数据页。

## 2. 当前状态

已完成：

- `purge.jsonc` 的 `redteam` 配置（`enabled` / `roles` / `skills`），默认关闭。
- 23 份红队技能（`packages/prompts/redteam/skills/`）。
- 6 份角色稿（`packages/prompts/redteam/roles/`）。
- OpenCode 注册：`ctx.agent.transform`（指挥官 + 角色子代理）、`ctx.skill.transform`（技能开关）、`ctx.tool.transform`（`redteam_*` 记录工具）。
- TUI / Desktop GUI 的红队开关、角色开关、技能开关（含字节数/≈tokens）。
- 轻量 JSON store：`<数据目录>/redteam/store.json`。

已知问题：

- 技能正文仍含 Kali 路径/环境断言：`/usr/bin/...`、`/usr/share/seclists`、`~/.dsh/redteam/toolkit/...`、“本机已就位/固定版本”。
- `redteam_preflight` 只检查命令是否存在，不区分平台，也不提示 WSL/Kali。
- 指挥官/角色稿没有“平台检测 → 命令翻译 → 安装指导”的统一策略。
- JSON store 每次全量重写，并发写有覆盖风险，导入扫描结果会明显变慢。

## 3. 原则

1. **确定性只放在便宜的地方**：开关、角色/技能注册、工具存在性检查、结构化记录。
2. **平台差异交给 AI**：翻译命令、选择包管理器、指导 WSL/Kali，但必须“先检测、再问、后验证”。
3. **不静默安装/下载**：安装命令由用户确认；工具首次使用前 `--version` / `--help` 验证。
4. **Bun 优先**：存储直接 `bun:sqlite`，不做 JSON/Node 回退。
5. **评分延后**：没有真实需求就不做规则引擎。

## 4. 阶段一（当前重点）：环境策略 + 技能轻量清洗

### 4.1 环境策略提示词

新增 `packages/prompts/redteam/roles/_env.md`（或构建时统一追加），内容：

- 先确认平台与 shell：Windows / macOS / Linux / WSL，不要假设 Kali。
- 技能中的命令/路径是 Linux 示例，必须翻译：
  - Windows 原生工具 → PowerShell；
  - Linux-only（hydra、proxychains、impacket 全套、enum4linux、OneForAll）→ WSL/Kali 或远程 Kali，先问用户选哪种；
  - macOS → Homebrew（`/opt/homebrew/bin` 或 `/usr/local/bin`）；
  - Linux → 发行版包管理器。
- 动手前检测：`command -v <tool>`（Windows `Get-Command`）。
- 缺工具时一次性说明：要什么、为什么、官方安装方式、装到哪里；用户确认后再执行。
- 不静默下载、不使用来源不明二进制。
- 首次使用工具先 `--version` / `--help` 验证；不确定就问。
- 结果写工作区 `redteam/notes.md`、`redteam/runs/`，不依赖固定本机路径。

接入方式：

- 指挥官与 5 个角色稿统一拼接该段（避免各写一份）；
- 红队模式开启时由 `redteam.js` 生成 instructions，关闭时不出现。

### 4.2 技能轻量清洗

只做机械替换，不改命令语义：

| 原文 | 替换 |
| --- | --- |
| `/usr/bin/`、`/usr/sbin/` | 去掉前缀，保留工具名 |
| `/usr/share/seclists/...` | `seclists/...`（配 `WORDLISTS_DIR`） |
| `/usr/share/wordlists/rockyou.txt` | `$WORDLISTS_DIR/rockyou.txt` |
| `~/.dsh/redteam/toolkit/...` | `$PURGE_TOOLS_DIR/...` |
| `sudo apt install ...` | 保留，并注明 Windows/macOS 用对应包管理器 |
| “本机已就位 / 版本 vX / N 个模板” | 改为“运行时 `--version` 记录实际版本” |

保留：工具名、参数示例、判断逻辑、落库/记录要求。

### 4.3 preflight 最小增强

`redteam_preflight` 返回：

- `platform`：`process.platform`、arch、是否 Bun；
- `commands`：已存在/缺失；
- `env`：`FOFA_KEY` 等；
- `hint`：Windows 缺 Linux 工具时提示 WSL/Kali；macOS 提示 brew；Linux 提示包管理器；
- 不做安装、不修改系统。

### 4.4 验收

- Windows 上：preflight 明确显示平台、缺失项、建议（WSL/Kali 或原生）；
- 技能中不再出现 `~/.dsh`、`$DSH_HOME`、`/usr/bin/` 硬编码；
- `npm run check` 通过；
- 手工冒烟：开红队模式 → preflight → 选一个角色 → 加载技能 → 记录一条资产。

**预估**：1–2 天。

## 5. 阶段二：换 `bun:sqlite`

### 5.1 范围

- 删除 JSON store（`store.json` 读写逻辑约 80 行）；
- 不实现 `node:sqlite` / JSON 回退；
- 数据库：`<数据目录>/redteam/redteam.db`；
- 启动检查：`typeof Bun === "undefined"` 时抛出明确错误（OpenCode 应为 Bun）。

### 5.2 Schema

`assets`、`vulns`、`credentials`、`webshells`、`tunnels`、`access`、`chain`、`evidence`、`pocs`、`scores`、`attack_files`。

- 外键：`asset_id`、`vuln_id`；
- `PRAGMA journal_mode=WAL`、`busy_timeout=5000`、`foreign_keys=ON`；
- `PRAGMA user_version` 做迁移版本。

### 5.3 迁移

- 不导入旧 `store.json`；存在则改名为 `store.json.bak`；
- 只建新库。

### 5.4 验收

- 20 次并发 `asset_add` 不丢；
- 10,000 条资产插入 < 2 秒（事务）；
- 查询/过滤正确；
- 重启后数据仍在；
- Node 测试不受影响：DB 测试用 `bun test` 或内存 fake。

**预估**：0.5–1 天。

## 6. 阶段三：最小红队数据页（建议做，但不是完整演练台）

### 6.1 结论

不做完整演练台。只做三件事：

1. **只读数据概览**：资产 / 漏洞 / 凭据 / WebShell / 隧道 / 最近攻击步骤；
2. **当前靶标切换与隔离**：查看/切换/新建 engagement，所有列表和查询按靶标隔离；
3. **环境状态**：平台、preflight 缺失项、FOFA/VPS 是否已配置（不显示明文）。

优先级：**数据浏览 > 靶标隔离（必须绑定一起做）> 环境状态**。角色稿/技能可视化编辑不做。

### 6.2 UI 范围

**TUI**：新增一个全屏 `redteam` 页（与现有 `/purge` 设置页同级），键盘列表 + 过滤 + 详情。

**GUI**：默认使用**侧边面板**（`ctx.AddPanel`），而不是塞进设置页：

- 会话右侧多一个“红队”标签页，可一边聊天一边看数据；
- 不需要额外权限；
- 提供“全屏查看”按钮时，用 `ctx.AddDialog` + `Dialog.Open`（`size: "fullscreen"`）；
- 独立浮动窗口（`ctx.AddWindow` + `Windows.Open`）留作后续可选项，需要 `plugin.toml` 增加 `windows` 能力，第一版不做。

两种形态共享同一套内容：

```text
红队
├── 模式 / 角色 / 技能（已有）
├── 当前靶标：[ engagement 名称 ] [切换] [新建]
├── 数据概览（只读）
│   ├── 资产 / 漏洞 / 凭据 / WebShell / 隧道
│   └── 过滤、分页、最近条目
└── 环境状态
    ├── 平台：Windows / WSL / macOS
    ├── preflight：缺失工具
    └── FOFA_KEY / VPS：已配置 / 未配置（不显示明文，提供配置指引）
```

不做：授权/法律页、评分与阶段、报告导出、资产图谱、角色稿/技能可视化编辑。

### 6.3 技术要点

- RPC 新增只读方法：`redteamOverview`、`redteamList`、`redteamEngagement`（get/set）、`redteamEnvStatus`；
- SQLite 增加 `engagement` 概念（表或列），所有查询按当前 engagement 作用域；
- 旧数据不迁移；新建 engagement 从空开始；
- 密钥只返回 `configured: true/false`，不返回明文，也不在 GUI 里编辑密钥；
- 列表只读，不提供修改/删除（修改仍由 AI 的 `redteam_*` 工具完成）；
- GUI 形态与权限：
  - `AddPanel` / `AddDialog`：无需新增 capability；
  - `AddWindow`（可选、后续）：`plugin.toml` 增加 `"windows"`，desktop-only；
  - TUI：新增 `redteam` screen，复用现有 `screen()` 状态机。

### 6.4 验收

- 切换靶标后，资产/漏洞/凭据列表随之切换，不串数据；
- 空状态有明确提示；
- 任何 RPC 响应里没有 `FOFA_KEY` / VPS 私钥明文；
- `npm run check` 通过。

**预估**：1–2 天（在阶段二之后）。

## 7. 阶段四（可选）：评分 / 报表

只有明确需要时再做：

- 规则表（code / 档位 / 上限 / 去重口径）；
- `redteam_score_hit` 服务端计算；
- `redteam_score_list` 汇总；
- 报告导出。

**预估**：1–2 天。没有需求则不做。

## 8. 文件与任务清单

| 阶段 | 文件 | 任务 |
| --- | --- | --- |
| 1 | `packages/prompts/redteam/roles/_env.md` | 新增环境策略 |
| 1 | `packages/prompts/redteam/roles/*.md` | 拼接公共策略 |
| 1 | `packages/prompts/redteam/skills/*.md` | 轻量路径清洗 |
| 1 | `packages/adapter-opencode/src/redteam.js` | preflight 平台分类、instructions 注入 |
| 1 | `test/redteam.test.mjs` | 平台分类/清洗断言 |
| 2 | `packages/adapter-opencode/src/redteam/db.js` | `bun:sqlite` store |
| 2 | `packages/adapter-opencode/src/redteam.js` | 切换到 db.js |
| 2 | `test/redteam-db.test.mjs` | 并发/插入/查询 |
| 3 | `packages/adapter-opencode/src/rpc.js` | 只读数据/靶标/环境 RPC |
| 3 | `packages/adapter-opencode/gui/init.js` | 红队数据卡片 |
| 3 | `packages/adapter-opencode/src/tui.tsx` | TUI 红队数据页 |
| 3 | `packages/core/viewmodel.js` | 概览数据模型 |
| 4 | `packages/adapter-opencode/src/redteam/scoring.js` | 评分规则（可选） |

## 9. 风险与处理

| 风险 | 处理 |
| --- | --- |
| AI 编造安装命令/参数 | 要求 `--version`/`--help` 验证，用户确认后执行 |
| Windows 缺 Linux-only 工具 | 明确提示 WSL/Kali/远程，降级并说明限制 |
| `bun:sqlite` 在桌面端不可用 | 启动断言并报错，不静默回退 |
| 技能清洗破坏命令语义 | 只做路径替换，保留参数；人工抽查 + 冒烟 |
| Node 测试无法加载 `bun:sqlite` | DB 测试用 `bun test` 或 fake store |
| 数据页串靶标 | engagement 作用域写进所有查询，切换后强刷；测试覆盖 |
| GUI 泄露密钥 | 只返回 configured 布尔值；密钥仍由用户改 `.env`/环境变量 |

## 10. 时间线

| 阶段 | 内容 | 预估 |
| --- | --- | --- |
| 1 | 环境策略 + 技能轻量清洗 + preflight | 1–2 天 |
| 2 | `bun:sqlite` 替换 | 0.5–1 天 |
| 3 | 最小红队数据页（只读 + 靶标隔离 + 环境状态） | 1–2 天 |
| 4 | 评分/报表（可选） | 1–2 天 |

核心（阶段 1+2+3）预计 3–5 天。
