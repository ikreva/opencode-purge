<div align="center">

# opencode-purge

**面向 OpenCode V2（Desktop + CLI/TUI）的按模型提示词层注入与可选红队工作区插件**

只追加、不改写原生指令 · 零第三方运行时依赖 · 中英双语对称 UI

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![OpenCode V2](https://img.shields.io/badge/OpenCode-V2%20Plugin-6e52b5.svg)](./docs/opencode-v2-plugin-api.md)
[![Zero Runtime Deps](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./packages/adapter-opencode/package.json)

**简体中文** | [English](./README.en.md)

</div>

---

## 核心特性

- **追加式四层提示词**：不覆盖、不篡改 OpenCode 原生系统指令，仅按策略在末尾追加：
  - `main`（主提示词，默认开）：核心工作方式与回答风格
  - `boost`（增强层，默认开）：复杂工程任务补充指令
  - `capability`（能力层，默认开）：OpenCode V2 工具链使用约定
  - `highRisk`（高风险层，**默认关**）：独立隔离的上游敏感/高风险话题放宽规则，需手动开启
- **按模型精细生效**：支持「全部模型 / 仅所选模型 / Glob 规则匹配（排除优先）」，修改即时生效并提供**只读提示词预览**（实时查看各层字符数与估算 Token）。
- **Desktop 与 CLI/TUI 双端一致**：同一插件包同时适配 OpenCode Desktop（输入框状态点 + 开关 + 设置页 + 侧边栏/全屏弹窗）与 CLI/TUI（客户端 `/purge` 斜杠命令 + 全屏卡片界面），支持双端同时开启、跨进程热同步不冲突。
- **可选红队工作区（默认关闭）**：
  - 开启后注册 `Redteam` 指挥官、5 个角色子代理、23 份跨平台清洗技能与 `redteam_*` 结构化记录工具；首次开启自动启用 `redteam-setup` 向导并提供 `[仅侦察]` `[外网打点]` `[全套演练]` 快捷预设。
  - 基于 Bun 内置 `bun:sqlite` 的靶标隔离数据台（9 类只读视图：资产、漏洞、凭据、WebShell、隧道、攻击步骤、账号/权限、HTTP 证据、POC），支持为靶标填写可选**授权范围（scope）**自动注入代理边界，支持**一键复制脱敏 Markdown 摘要**。
  - **免重启运行配置**：在界面内直接配置 `FOFA_KEY`、`REDTEAM_VPS_*`、`PURGE_TOOLS_DIR`、`WORDLISTS_DIR` 并实时注入 AI Shell 命令，附带路径存在性校验与平台工具预检；绝不静默下载工具，密钥明文绝不离开本机。

---

## 快速安装

### 方式 1：使用 OpenCode CLI 一键安装（推荐）

```bash
opencode plugin add opencode-purge
```

> 常用管理命令：`opencode plugin list` 查看已安装插件 · `opencode plugin update opencode-purge` 更新 · `opencode plugin remove opencode-purge` 卸载。
>
> 也可直接安装 GitHub Release 离线包：
> ```bash
> opencode plugin add https://github.com/ikreva/opencode-purge/releases/download/v1.1.0/opencode-purge-1.1.0.tgz
> ```

### 方式 2：从源码本地构建安装

```bash
git clone https://github.com/ikreva/opencode-purge.git
cd opencode-purge
npm run build
opencode plugin add ./dist/opencode-purge
```

### 方式 3：手动写入 `opencode.json`

在 `opencode.json` 的 `plugins` 中加入包名（或构建产物目录绝对路径），重启 OpenCode：

```json
{
  "plugins": [
    "opencode-purge"
  ]
}
```

---

## 使用方式

| 端 | 入口与操作 |
| --- | --- |
| **OpenCode Desktop** | 输入框工具栏显示 `Purge` 状态点与开关，点击 `Purge` 打开设置页；开启红队模式后左侧栏显示「红队数据」入口（支持右侧边栏与全屏 Dialog）。 |
| **OpenCode CLI / TUI** | 页脚显示 `Purge · <状态>`，客户端直通斜杠命令（不会触发服务端新建空会话）：<br>`/purge` 打开设置页 · `/purge on\|off\|reset` 项目覆盖 · `/purge preview` 只读预览 · `/purge redteam` 红队数据页 |

---

## 配置文件与数据目录

- **数据目录解析顺序**：`$OPENCODE_PURGE_HOME` → `$XDG_STATE_HOME/opencode/plugins/opencode-purge` → `$XDG_DATA_HOME/opencode/plugins/opencode-purge` → `~/.local/share/opencode/plugins/opencode-purge`（Windows 为 `%USERPROFILE%\.local\share\opencode\plugins\opencode-purge`）。
- **配置优先级**：单项目开关覆盖 > 界面保存的全局设置 > `<数据目录>/purge.jsonc` > 内置默认（点击设置页「恢复默认设置」可回落读取 `purge.jsonc`）。

`<数据目录>/purge.jsonc` 示例：

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/ikreva/opencode-purge/main/schema/purge.schema.json",
  "defaultEnabled": true,
  "layers": { "main": true, "highRisk": false, "boost": true, "capability": true },
  "modelPolicy": { "include": ["*"], "exclude": [] },
  "redteam": {
    "enabled": false,
    "roles": { "recon": true, "assess": true, "vuln-scan": true, "exploit": true, "internal": true },
    "skills": {}
  }
}
```

---

## 仓库结构与开发命令

```text
packages/
├── core/              零依赖共享核心（模型策略、JSONC、resolve、ViewModel、红队模型、TUI 引擎、原子存储）
├── locales/           唯一中英双语词表源（common + opencode）
├── prompts/           上游提示词资产、严格高风险拆分器、OpenCode 能力层与 23 份红队技能
└── adapter-opencode/  OpenCode V2 Server / CLI TUI / Desktop GUI 薄适配层
```

```bash
npm run build          # 构建自包含发布包 dist/opencode-purge/
npm run check          # 运行全部 Node + Bun 单测与合约/零依赖/双语校验
npm run build:check    # 校验 dist/ 与当前源码完全一致
npm run pack:dry       # 预览 npm 发布包内所有文件清单
npm run sync:upstream  # 从上游 dsh-purge 同步提示词资产并重建
npm run version:sync   # 统一同步版本号（如 node scripts/bump-version.mjs 1.1.0）
```

详细维护清单与规范见 [`AGENTS.md`](./AGENTS.md)、[`docs/opencode-v2-plugin-api.md`](./docs/opencode-v2-plugin-api.md) 与 [`CHANGELOG.md`](./CHANGELOG.md)。

---

## 授权使用声明

可选的「红队模式」默认关闭，**仅限用于已获得明确书面授权的安全评估、渗透测试、CTF 竞赛或隔离实验环境研究**。使用前请遵守所在地区法律法规与安全政策，详见 [`SECURITY.md`](./SECURITY.md)。

---

## 致谢与版权许可

本项目采用 **MIT 许可证**（详见 [`LICENSE`](./LICENSE) 与 [`NOTICE.md`](./NOTICE.md)）。

- 提示词资产与红队技能模板改编自 MIT 开源项目 **dsh-purge** 及其社区维护分支：
  - 原始作者：[小杨 / YuJunZhiXue](https://github.com/YuJunZhiXue/dsh-purge)
  - 社区同步来源：[kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)
- 上游原始 `LICENSE`、`NOTICE.md` 与 `CONTRIBUTORS.md` 均完整保留在 `packages/prompts/docs/upstream/`（构建时打包至 `docs/upstream/`）；本项目核心代码与 OpenCode V2 适配层为独立实现，未捆绑上游运行时代码。完整贡献者列表见 [`CONTRIBUTORS.md`](./CONTRIBUTORS.md)。
