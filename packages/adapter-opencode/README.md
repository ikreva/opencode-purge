# opencode-purge

**简体中文** | [English](./README.en.md)

OpenCode V2（Desktop + CLI/TUI）的按模型系统提示词层注入与可选红队演练工作区插件。**只追加、不改写原生指令，零第三方运行时依赖。**

## 安装

推荐使用 OpenCode CLI 一键安装：

```bash
opencode plugin add opencode-purge
```

或手动在 `opencode.json` 的 `plugins` 中加入 `opencode-purge`，重启 OpenCode：

```json
{
  "plugins": [
    "opencode-purge"
  ]
}
```

## 主要功能

- **四层提示词**：`main`（主提示词，默认开）、`boost`（增强层，默认开）、`capability`（OpenCode 能力层，默认开）、`highRisk`（高风险层，默认关，需显式开启）。
- **OpenCode Desktop**：输入框工具栏显示 `Purge` 状态点与开关，点击打开设置页；开启红队模式后左侧栏显示「红队数据」入口（侧边栏 + 全屏 Dialog）。
- **OpenCode CLI / TUI**：页脚显示 `Purge · <状态>`，提供客户端斜杠命令（不创建空会话）：
  - `/purge`：打开全屏卡片设置页
  - `/purge on | off | reset`：项目覆盖开 / 关 / 恢复跟随全局
  - `/purge preview`：打开只读提示词预览页
  - `/purge redteam`：打开红队数据与环境状态页
- **可选红队模式（默认关闭）**：
  - 自动注册 `Redteam` 指挥官、5 个角色子代理与 23 份清洗技能；首次开启自动启用 `redteam-setup` 向导并提供快捷预设。
  - 靶标隔离 `bun:sqlite` 数据库（支持可选授权范围 `scope` 注入提示词）、9 类只读视图、一键复制脱敏 Markdown 摘要。
  - 免重启内联运行配置（`FOFA_KEY` / `REDTEAM_VPS_*` / `PURGE_TOOLS_DIR` / `WORDLISTS_DIR`）与本地路径存在性检测。

## 配置（`<数据目录>/purge.jsonc`）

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

- **数据目录**：`$OPENCODE_PURGE_HOME` → `$XDG_STATE_HOME/opencode/plugins/opencode-purge` → `$XDG_DATA_HOME/opencode/plugins/opencode-purge` → 默认 `~/.local/share/opencode/plugins/opencode-purge`。
- **优先级**：单项目开关 > 界面保存的全局设置 > `purge.jsonc` > 内置默认。

## 版权与授权声明

- 红队模式仅限已获明确书面授权的安全测试与研究使用。
- 许可证 MIT，上游提示词资产署名见 `LICENSE`、`NOTICE.md`、`CONTRIBUTORS.md` 与 `docs/upstream/`。
