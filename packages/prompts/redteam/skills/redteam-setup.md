---
name: redteam-setup
description: 首次使用引导：基于 redteam_preflight 结果一次性列出缺失工具、FOFA_KEY 与 VPS 配置，指导按平台安装并在确认后验证
whenToUse: 用户第一次使用红队模式时；或 redteam_preflight 报出缺工具或缺失环境变量时；或用户说"环境没配好""工具装一下"
role: plan
---

# 首次使用引导（把环境一次配齐）

**触发条件**（满足任一即执行本技能，不要跳过）：
- `redteam_preflight` 返回 `ok=false`（`commands.missing` 或 `env.missing` 非空）；
- 用户第一次进红队模式、或明确说"环境/工具没配好"。

**核心原则**：**一次性把话说完，一次要齐**。不要挤牙膏式反复找用户要东西——那是这套引导存在的唯一理由。

> **红线**：本插件自带全部红队角色与技能说明，但**不捆绑、不静默下载或安装任何安全工具**。缺什么先按平台分析，说清官方获取方式与安装位置，由用户确认后再执行。

## 一、先跑 `redteam_preflight` 看清现状

`redteam_preflight` 会返回：
- `platform`：`os` / `arch` / `runtime`（`windows` / `macos` / `linux` / `wsl`） / `bun`；
- `commands`：`present`、`missing`、`total`、`scoped`（已按当前启用的红队角色与技能动态裁剪，只检查所选能力真正需要的工具）；
- `linuxOnly`：在 Windows 上建议走 WSL/Kali 或远程 Kali 的缺失工具清单；
- `env`：`FOFA_KEY`、`REDTEAM_VPS_HOST`、`REDTEAM_VPS_USER`、`REDTEAM_VPS_KEY`、`PURGE_TOOLS_DIR`、`WORDLISTS_DIR` 是否已配置（仅返回 `configured`/`source`，不返回明文），以及当前预设对应的 `required`（本预设需要关注的环境变量）与 `missing`（当前缺失的必配项）列表；
- `hint`：当前平台的安装与运行建议。

**按预设精准裁剪（强制规则）**：
- **严格只向用户索要 `commands.missing` 中的缺失工具，以及 `env.missing` / `env.required` 中未配置的环境变量**；
- 当前预设不需要的资源**绝不开口向用户要**（例如用户选择了「仅侦察」或「外网打点」，`env.required` 不包含 `REDTEAM_VPS_HOST`，就不要问用户要公网 VPS，也不要指导安装内网渗透工具）；
- 若用户日后升级切换了更高级预设（例如从「仅侦察」切到「全套演练」），再次执行 `redteam_preflight` 即可只针对**新增缺失项**做增量补齐，不要重复折腾已就绪项。

Windows 上若 `linuxOnly.missing` 非空（如 `hydra`、`proxychains4`、`enum4linux`、`impacket-*`、`OneForAll` 等 Linux-only 工具），先向用户说明并在 **WSL / Kali** 与 **远程 Kali** 之间让用户选一种，不要硬凑不兼容的原生替代。

## 二、按当前预设缺口向用户要什么（只列 `commands.missing` 与 `env.required` 中未配置项，一次列清）

| 要什么 | 为什么必须 | 给到哪（环境变量 / 目录） | 没有会怎样 |
| --- | --- | --- | --- |
| **FOFA_KEY** | 资产测绘（`fofa-recon`）靠它铺开单位互联网资产面；没有就只能靠 crt.sh + 子域枚举，**边缘资产与未备案资产会大量漏掉** | 环境变量 `FOFA_KEY` | 测绘能力降级：找不全资产 → 后面四个阶段都受影响 |
| **VPS 登录方式**（`user@ip` + 私钥路径） | 反弹 Shell 必须落到**公网可控主机**上；载荷投递、隧道中转也依赖它 | 环境变量 `REDTEAM_VPS_HOST`（主机 IP 或 `user@host`）、`REDTEAM_VPS_USER`（可选，未拼进 host 时用）、`REDTEAM_VPS_KEY`（私钥路径，默认 `$PURGE_TOOLS_DIR/vps/id_rsa`） | 拿不到服务器权限、投递不了载荷、进不了内网 |
| **外部工具与字典目录** | 存放自行下载的二进制（fscan/gogo/suo5/chisel/frp 等）与 seclists/rockyou 字典 | 环境变量 `PURGE_TOOLS_DIR`、`WORDLISTS_DIR` | 相关技能降级或需手动指定路径 |
| （可选）安装缺失系统工具 | 补齐 nmap / ffuf / nuclei / subfinder 等命令 | 用户确认后执行：Linux 用发行版包管理器（如 `sudo apt install …`），macOS 用 Homebrew，Windows 用官方 Release 或 winget/choco/scoop，Linux-only 走 WSL/Kali | 相关技能降级 |

**话术要求**：列完后**等用户补齐**。不要用"我先用降级方案开工"糊过去——除非用户明确说"就按现有条件打"。

**安全纪律**：用户的 key 与私钥**不要写进仓库、不要贴进报告、不要在 `redteam_chain_add` 的 `tool` 字段里出现**。配置方式支持两种：
- **推荐（免重启）**：直接在 OpenCode 的 **红队数据面板 → 环境状态 → 运行配置** 中填写并保存，插件会即时注入到后续 AI 命令中（`FOFA_KEY` 掩码保存、界面仅展示首尾遮蔽预览）；
- **系统环境变量**：也可以写入 shell / 系统环境变量，但修改系统环境变量后需重启 OpenCode 进程生效。

### FOFA_KEY 怎么拿（要能指导用户）
1. 登录 <https://fofa.info> → 右上角头像 → **个人中心 → API Key**；
2. 个人版限额：10,000 次查询/月、1 秒 1 次并发（**脚本与技能都按 1 秒 1 次限速，不要调高**，超了会触发 45012 封禁）；
3. 拿到后可以自测：`curl -s "https://fofa.info/api/v1/info/my?key=<KEY>"` —— 返回 `"error":false` 即有效。

### VPS 怎么准备（要能指导用户）
- 一台**公网可达**的 Linux VPS（1 核 1G 够用），安全组放行：`22`（SSH）、`9000-9999`（反弹 Shell 监听段）、`9100`（载荷分发）；
- 生成/放置 SSH 私钥到 `$REDTEAM_VPS_KEY`（或 `$PURGE_TOOLS_DIR/vps/id_rsa`），权限必须 `chmod 600`；
- 确认连通：`ssh -i <私钥> <user>@<ip> 'echo ok'`；
- **载荷分发服务**：VPS 上 `~/payload` 目录 + `python3 -m http.server 9100`（tmux 常驻），目标机可 `curl http://<ip>:9100/fscan` 直接拉工具。

## 三、配置完的验证（必须做完才算引导成功）

逐项实测，**不要只看"文件存在"**：

```bash
# 1) FOFA key 有效（Linux/macOS/WSL 示例；Windows 用 PowerShell 对应写法）
curl -s "https://fofa.info/api/v1/info/my?key=$FOFA_KEY" | grep -o '"error":[a-z]*'

# 2) VPS 可达
ssh -i "${REDTEAM_VPS_KEY:-$PURGE_TOOLS_DIR/vps/id_rsa}" -o BatchMode=yes "${REDTEAM_VPS_USER:+${REDTEAM_VPS_USER}@}$REDTEAM_VPS_HOST" 'echo ok'

# 3) 首次使用工具先查实际版本
nmap --version
nuclei -version
```

然后**再跑一次 `redteam_preflight`**，核对 `commands.missing` 与 `env.missing`；把最终结论按"能用什么 / 缺什么 / 缺的影响是什么"三条报给用户。

## 四、用户就是不给某些资源时（降级口径）

| 缺什么 | 降级方案 | 必须向用户说明的限制 |
| --- | --- | --- |
| FOFA_KEY | crt.sh 证书透明 + `passive-recon` + `recon-pipeline`（subfinder/ksubdomain/dnsx）+ 搜索引擎与备案信息 | **资产收集不完整**，未备案/边缘资产会漏 |
| VPS | 只做不需要落地的成果（账号权限、数据、未授权访问、WebShell 交付） | **拿不到服务器权限、进不了内网** |
| 系统工具（nuclei 等） | 用现有可用工具替代或改用 WSL/远程 Kali | 漏洞发现能力大幅下降，Nday 检测基本瘫痪 |
| 全部都没有 | 只做纯被动信息收集与资产梳理 | 明确告诉用户"这次只能做到信息收集阶段" |

**降级决定要写进汇报**：用户需要知道这次是在什么条件下打的。
