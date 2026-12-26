---
name: active-scan
description: 主动端口与服务扫描（nmap/masscan），严格遵守授权范围
whenToUse: 需要确认资产存活与开放端口时
role: recon
---

## 前置检查
1. 确认目标 CIDR 在授权范围内。
2. 确认当前时间窗口允许主动扫描。

## 命令
- 快速存活：`nmap -sn <cidr>`
- 全端口（限速）：`nmap -sS -p- --min-rate 1000 -T4 <target> -oX redteam/runs/nmap-full.xml`
- 服务版本：`nmap -sV -sC -p <ports> <target> -oX redteam/runs/nmap-svc.xml`

## 常用工具速查（本技能主力为 `nmap`/`masscan`/`naabu`，其余为配套技能入口；先按平台检测，缺什么再向用户确认）
| 用途 | 命令 / 配套技能 |
| --- | --- |
| 端口扫描（本技能） | `nmap` / `masscan` / `$PURGE_TOOLS_DIR/naabu/naabu`（SYN 需 root，否则加 `-scan-type c`） |
| 内网综合扫描 | `$PURGE_TOOLS_DIR/fscan/fscan`（技能 `fscan-intranet`） |
| 内网测绘/指纹 | `$PURGE_TOOLS_DIR/gogo/gogo`（技能 `gogo-intranet`） |
| HTTP 探测（ProjectDiscovery） | `pd-httpx` 或 `$PURGE_TOOLS_DIR/httpx/httpx`（技能 `recon-pipeline` / `web-fingerprint`；**注意：`httpx` 命令可能是 Python httpx 库的 CLI，不是 ProjectDiscovery 版，用 `--version` / `-h` 确认**） |
| 子域/解析 | `$PURGE_TOOLS_DIR/subfinder/subfinder`、`$PURGE_TOOLS_DIR/dnsx/dnsx`（技能 `recon-pipeline`） |
| POC 扫描 | `nuclei`（技能 `nuclei-scan`，模板目录默认 `$PURGE_TOOLS_DIR/nuclei-templates`） |
| 目录爆破 | `ffuf`、`$PURGE_TOOLS_DIR/dirsearch/dirsearch`（技能 `dir-bruteforce`） |
| 隧道 | `$PURGE_TOOLS_DIR/suo5/suo5-linux-amd64`（`suo5-tunnel`）、`$PURGE_TOOLS_DIR/chisel/chisel`（`chisel-tunnel`）、`$PURGE_TOOLS_DIR/frp/{frpc,frps}`（`frp-tunnel`） |

外部二进制统一由用户放到 `$PURGE_TOOLS_DIR`（Windows 用 `$env:PURGE_TOOLS_DIR`）或按官方说明安装；首次使用先 `--version` / `--help` 记录实际版本。缺工具时按环境策略一次性说明并等用户确认，不要静默下载。

## 落库要求
通过 `redteam_asset_add` 写入 `provenance=active`、`tool=nmap`/`masscan`，并用 `redteam_chain_add` 记录本次扫描步骤。
