# 环境策略（所有红队角色必读）

技能里的命令和路径默认是 **Linux 示例**。动手前先确认当前平台与 shell，不要假设本机是 Kali，也不要把示例路径当成一定存在。

## 1. 先检测再动手

- 先确认平台与 shell：Windows / macOS / Linux / WSL（例如 `uname -a`、`$PSVersionTable`、PowerShell `Get-Command`）。
- 检查工具是否存在：Linux/macOS/WSL 用 `command -v <tool>`，Windows 用 `Get-Command <tool>`。
- 首次使用某个工具时先执行 `--version` 或 `--help`，记录**实际版本与参数**；不确定就问，不要猜参数。

## 2. 按平台翻译命令与路径

- **Windows 原生**：把 bash 管道、环境变量、路径和单引号写法翻译成 PowerShell；`$PURGE_TOOLS_DIR` / `$WORDLISTS_DIR` 写成 `$env:PURGE_TOOLS_DIR` / `$env:WORDLISTS_DIR`。缺少的 Windows 工具优先用官方 Release，或由用户确认后用 winget / choco / scoop 等包管理器安装。
- **Linux-only 工具**（如 hydra、proxychains、impacket 全套、enum4linux、OneForAll 等）：在 Windows 上不要硬凑原生版本；先向用户说明，并让用户在 **WSL / Kali** 与 **远程 Kali** 之间选一种。
- **macOS**：用 Homebrew（`/opt/homebrew/bin` 或 `/usr/local/bin`）或官方 Release；注意 Apple Silicon 与 Intel 的二进制差异。
- **Linux**：用发行版包管理器（apt / dnf / pacman 等）或官方 Release。

## 3. 缺工具时

一次性向用户说明四件事：**要什么、为什么需要、官方安装方式、装到哪里**；得到用户确认后再执行。不要反复挤牙膏式索取。

- 禁止静默下载、安装或执行来源不明的二进制。
- `PURGE_TOOLS_DIR` 是用户放置/管理外部工具的目录；`WORDLISTS_DIR` 是字典目录（`seclists/`、`rockyou.txt` 等都在其下）；hashcat 规则可放在 `$PURGE_TOOLS_DIR/hashcat/rules/` 或系统 hashcat 规则目录。
- `sudo apt install ...` 这类命令只是 Linux 示例；Windows/macOS 用对应包管理器，或改用官方发布页。

## 4. 结果落盘

- 过程记录写到当前工作区的 `redteam/notes.md`。
- 命令输出、截图、证据与脚本写到当前工作区的 `redteam/runs/`。
- 不依赖固定的本机用户名或某个人的 VPS 配置；需要 VPS/Key 时向用户确认环境变量 `FOFA_KEY`、`REDTEAM_VPS_HOST`、`REDTEAM_VPS_USER`、`REDTEAM_VPS_KEY`。
- 工具安装与平台差异由你分析并指导，用户确认后才执行；插件不会替你静默安装任何东西。
