// SQLite-backed `redteam_*` AI tool definitions registered when Red Team mode is enabled.

import { collectPreflight } from "./preflight.js"

function textResult(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] }
}

function tool(name, description, properties, handler) {
  return {
    name,
    description,
    input: { type: "object", properties: properties ?? {}, additionalProperties: true },
    execute: async (input) => {
      try {
        return textResult(await handler(input ?? {}))
      } catch (error) {
        return textResult({ ok: false, error: String(error?.message ?? error) })
      }
    },
  }
}

function clampToolLimit(value, fallback = 200, max = 500) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(max, Math.floor(n))
}

function hasRecordId(value) {
  return value !== undefined && value !== null && String(value).trim() !== ""
}

function selectOrCreateEngagement(store, rawName, scope = undefined) {
  const name = String(rawName ?? "").trim() || "default"
  const lower = name.toLowerCase()
  const existing = store.listEngagements().find((item) => String(item?.name ?? "").toLowerCase() === lower)
  if (existing) {
    store.setEngagement(existing.name)
    if (typeof scope === "string" && scope.trim() && typeof store.updateEngagementScope === "function") {
      store.updateEngagementScope(existing.name, scope)
    }
  } else {
    store.createEngagement(name, typeof scope === "string" ? { scope } : {})
  }
  return store.currentEngagement()
}

function findAssetTarget(store, input) {
  if (input.id !== undefined && input.id !== null && String(input.id) !== "") {
    return { ok: true, row: store.get("assets", input.id) }
  }
  const ip = typeof input.ip === "string" ? input.ip.trim() : ""
  if (ip) {
    return { ok: true, row: store.query("assets", { ip }, { limit: 1, excludeKind: "link" })[0] ?? null }
  }
  return { ok: false, error: "id or ip required" }
}

const RECORD_TOOL_SCHEMAS = Object.freeze({
  credentials: {
    username: { type: "string" }, secret_value: { type: "string" }, secret_ref: { type: "string" },
    target: { type: "string" }, status: { type: "string" }, source: { type: "string" },
    tool: { type: "string" }, privilege: { type: "string" }, note: { type: "string" },
    asset_id: { type: "number" }, vuln_id: { type: "number" },
  },
  webshells: {
    url: { type: "string" }, shell_type: { type: "string" }, pass_key: { type: "string" },
    privilege: { type: "string" }, secret_ref: { type: "string" }, status: { type: "string" },
    note: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
  },
  tunnels: {
    kind: { type: "string" }, listen: { type: "string" }, entry: { type: "string" },
    reach: { type: "string" }, command: { type: "string" }, status: { type: "string" },
    webshell_id: { type: "number" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
  },
  access: {
    target: { type: "string" }, account: { type: "string" }, privilege: { type: "string" },
    method: { type: "string" }, status: { type: "string" }, note: { type: "string" },
    asset_id: { type: "number" }, vuln_id: { type: "number" },
  },
})

export function createRedteamTools(storeOrGetter, assets, { onDataChanged = null, envStore = null, getRedteam = null } = {}) {
  const getStore = typeof storeOrGetter === "function" ? storeOrGetter : () => storeOrGetter
  const tools = []
  const notify = () => {
    try {
      onDataChanged?.()
    } catch {
      // Event notification is best-effort.
    }
  }

  tools.push(
    tool("redteam_preflight", "检查红队平台、运行配置状态与当前所选角色/技能所需的常用工具（含工具目录）；只报告，不下载、不安装。", {}, () =>
      collectPreflight({ envStore, redteam: typeof getRedteam === "function" ? getRedteam() : null }),
    ),
  )

  tools.push(
    tool("redteam_asset_add", "新增或合并一条资产记录（ip/port 或 url 为主键）。", {
      ip: { type: "string" }, port: { type: "number" }, names: { type: "string" }, service: { type: "string" },
      product: { type: "string" }, version: { type: "string" }, banner: { type: "string" }, url: { type: "string" },
      title: { type: "string" }, provenance: { type: "string" }, tool: { type: "string" }, scope: { type: "string" },
      priority: { type: "string" }, status: { type: "string" },
    }, (input) => {
      const asset = getStore().upsertAsset(input)
      notify()
      return { ok: true, asset }
    }),
  )

  tools.push(
    tool("redteam_asset_upsert", "新增或按 id 更新资产。", {
      id: { type: "number" }, ip: { type: "string" }, port: { type: "number" }, url: { type: "string" },
      title: { type: "string" }, service: { type: "string" }, product: { type: "string" },
      priority: { type: "string" }, status: { type: "string" }, scope: { type: "string" },
    }, (input) => {
      const store = getStore()
      const asset = hasRecordId(input.id) ? store.update("assets", input.id, input) : store.add("assets", input)
      if (asset) notify()
      return asset
    }),
  )
  tools.push(
    tool("redteam_asset_get", "按 id 或 ip 读取资产详情。", { id: { type: "number" }, ip: { type: "string" } }, (input) => {
      const found = findAssetTarget(getStore(), input)
      if (!found.ok) return { ok: false, error: found.error }
      return found.row
    }),
  )
  tools.push(
    tool("redteam_asset_query", "按字段筛资产；sort=priority 按优先级，sort=todo 取未评估。", {
      ip: { type: "string" }, status: { type: "string" }, priority: { type: "string" }, sort: { type: "string" }, limit: { type: "number" },
    }, (input) => {
      const result = getStore().queryAssets({
        ip: input.ip,
        status: input.status,
        priority: input.priority,
        sort: input.sort,
        limit: clampToolLimit(input.limit, 200, 500),
      })
      return { ok: true, count: result.count, assets: result.assets }
    }),
  )
  tools.push(
    tool("redteam_asset_assess", "写资产的优先级、预期成果与依据。", {
      id: { type: "number" }, ip: { type: "string" }, priority: { type: "string" },
      potential: { type: "string" }, reason: { type: "string" },
    }, (input) => {
      const store = getStore()
      const found = findAssetTarget(store, input)
      if (!found.ok) return { ok: false, error: found.error }
      if (!found.row) return { ok: false, error: "asset not found" }
      const updated = store.update("assets", found.row.id, {
        priority: input.priority,
        potential: input.potential,
        reason: input.reason,
        assessed_at: new Date().toISOString(),
      })
      notify()
      return updated
    }),
  )
  tools.push(
    tool("redteam_asset_test", "追加资产测试状态与结论。", {
      id: { type: "number" }, ip: { type: "string" }, status: { type: "string" },
      test: { type: "string" }, surface: { type: "string" }, blocked: { type: "boolean" },
    }, (input) => {
      const store = getStore()
      const run = () => {
        const found = findAssetTarget(store, input)
        if (!found.ok) return { ok: false, error: found.error }
        if (!found.row) return { ok: false, error: "asset not found" }
        const row = found.row
        const notes = [row.test_notes, input.test].filter(Boolean).join("\n---\n")
        const isBlocked = input.blocked === true || input.blocked === "true"
        return store.update("assets", row.id, {
          test_status: input.status || row.test_status || "testing",
          test_notes: notes,
          surface: [row.surface, input.surface].filter(Boolean).join("\n"),
          blocked: isBlocked,
          blocked_count: Number(row.blocked_count || 0) + (isBlocked ? 1 : 0),
        })
      }
      const updated = typeof store.transaction === "function" ? store.transaction(run) : run()
      if (updated && updated.ok !== false) notify()
      return updated
    }),
  )
  tools.push(
    tool("redteam_asset_link", "记录资产之间的关联（域名/IP/C 段/证书）。", {
      source: { type: "string" }, target: { type: "string" }, relation: { type: "string" }, note: { type: "string" },
    }, (input) => {
      const created = getStore().add("assets", { kind: "link", ...input })
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_asset_stats", "资产统计：总数、已评估、端口、Web、内网。", {}, () => ({
      ok: true,
      ...getStore().assetStats(),
    })),
  )

  tools.push(
    tool("redteam_vuln_add", "新增漏洞记录。", {
      title: { type: "string" }, target: { type: "string" }, severity: { type: "string" }, status: { type: "string" },
      cve: { type: "string" }, evidence: { type: "string" }, confidence: { type: "string" },
      gained: { type: "string" }, agent: { type: "string" }, asset_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("vulns", { status: "candidate", ...input })
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_vuln_update", "更新漏洞状态或字段。", {
      id: { type: "number" }, status: { type: "string" }, severity: { type: "string" },
      title: { type: "string" }, evidence: { type: "string" }, gained: { type: "string" }, asset_id: { type: "number" },
    }, (input) => {
      if (!hasRecordId(input.id)) return { ok: false, error: "id required" }
      const updated = getStore().update("vulns", input.id, input)
      if (updated) notify()
      return updated
    }),
  )
  tools.push(
    tool("redteam_vuln_query", "按资产/状态筛漏洞。", {
      target: { type: "string" }, status: { type: "string" }, limit: { type: "number" },
    }, (input) => {
      const limit = clampToolLimit(input.limit, 200, 500)
      const rows = getStore().query("vulns", { target: input.target, status: input.status }, { limit, order: "desc" })
      return { ok: true, count: rows.length, vulns: rows }
    }),
  )

  for (const [key, name, label] of [
    ["credentials", "redteam_credential", "凭据"],
    ["webshells", "redteam_webshell", "WebShell"],
    ["tunnels", "redteam_tunnel", "隧道"],
    ["access", "redteam_access", "账号/权限"],
  ]) {
    tools.push(
      tool(`${name}_add`, `新增一条${label}记录。`, RECORD_TOOL_SCHEMAS[key], (input) => {
        const created = getStore().add(key, input)
        notify()
        return created
      }),
    )
    tools.push(
      tool(`${name}_list`, `列出${label}记录。`, { status: { type: "string" }, limit: { type: "number" } }, (input) => {
        const limit = clampToolLimit(input.limit, 200, 500)
        const rows = getStore().query(key, { status: input.status }, { limit, order: "desc" })
        return { ok: true, count: rows.length, [key]: rows }
      }),
    )
  }
  tools.push(
    tool("redteam_tunnel_update", "更新隧道状态（active/closed）。", {
      id: { type: "number" }, status: { type: "string" }, listen: { type: "string" }, reach: { type: "string" }, note: { type: "string" },
    }, (input) => {
      if (!hasRecordId(input.id)) return { ok: false, error: "id required" }
      const updated = getStore().update("tunnels", input.id, input)
      if (updated) notify()
      return updated
    }),
  )

  tools.push(
    tool("redteam_chain_add", "记录攻击步骤（tool/result/stage_code）。", {
      stage_code: { type: "string" }, tool: { type: "string" }, result: { type: "string" },
      target: { type: "string" }, note: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("chain", input)
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_attack_chain", "读取攻击链（默认最近 200 步）。", { limit: { type: "number" } }, (input) => ({
      ok: true,
      steps: getStore().query("chain", {}, { limit: clampToolLimit(input.limit, 200, 500), order: "desc" }),
    })),
  )
  tools.push(
    tool("redteam_http_evidence_add", "保存原始 HTTP 请求/响应摘要。", {
      target: { type: "string" }, request: { type: "string" }, response: { type: "string" },
      summary: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("evidence", input)
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_attack_file_add", "登记攻击脚本/文件。", {
      path: { type: "string" }, kind: { type: "string" }, target: { type: "string" },
      note: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("attack_files", input)
      notify()
      return created
    }),
  )

  tools.push(
    tool("redteam_poc_add", "回填通用 POC/EXP。", {
      title: { type: "string" }, cve: { type: "string" }, category: { type: "string" },
      content: { type: "string" }, verified: { type: "boolean" }, verified_note: { type: "string" },
      asset_target: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("pocs", input)
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_poc_search", "按关键词搜本地 POC（不联网）。", { query: { type: "string" } }, (input) => {
      const result = getStore().list("pocs", { search: input.query, limit: 50, order: "desc" })
      return { ok: true, count: result.total, pocs: result.items }
    }),
  )
  tools.push(
    tool("redteam_poc_get", "按 id 取 POC 全文。", { id: { type: "number" } }, (input) =>
      getStore().get("pocs", input.id) ?? { ok: false, error: "not found" },
    ),
  )

  tools.push(
    tool("redteam_score_hit", "记录得分点。", {
      code: { type: "string" }, title: { type: "string" }, points: { type: "number" },
      target: { type: "string" }, note: { type: "string" }, asset_id: { type: "number" }, vuln_id: { type: "number" },
    }, (input) => {
      const created = getStore().add("scores", input)
      notify()
      return created
    }),
  )
  tools.push(
    tool("redteam_score_list", "列出得分点与合计。", { limit: { type: "number" } }, (input) => {
      const rows = getStore().query("scores", {}, { limit: clampToolLimit(input.limit, 200, 500), order: "desc" })
      return { ok: true, count: rows.length, total_points: rows.reduce((sum, row) => sum + (Number(row.points) || 0), 0), scores: rows }
    }),
  )

  tools.push(
    tool("redteam_session_check", "查看当前靶标（engagement）的存储摘要（资产/漏洞/入口）。", {}, () => {
      const store = getStore()
      const info = typeof store.currentEngagementInfo === "function" ? store.currentEngagementInfo() : null
      const counts = store.counts({ excludeAssetLinks: true })
      return {
        ok: true,
        engagement: store.currentEngagement(),
        ...(info?.scope ? { scope: info.scope } : {}),
        assets: counts.assets,
        vulns: counts.vulns,
        credentials: counts.credentials,
        webshells: counts.webshells,
        tunnels: counts.tunnels,
        access: counts.access,
        evidence: counts.evidence,
        pocs: counts.pocs,
        chain: counts.chain,
      }
    }),
  )
  tools.push(
    tool("redteam_sessions", "列出当前靶标的会话入口（WebShell/隧道/凭据，每类默认最多 100 条）。", { limit: { type: "number" } }, (input) => {
      const store = getStore()
      const limit = clampToolLimit(input.limit, 100, 300)
      return {
        ok: true,
        engagement: store.currentEngagement(),
        webshells: store.query("webshells", {}, { limit, order: "desc" }),
        tunnels: store.query("tunnels", {}, { limit, order: "desc" }),
        credentials: store.query("credentials", {}, { limit, order: "desc" }),
        access: store.query("access", {}, { limit, order: "desc" }),
      }
    }),
  )
  tools.push(
    tool("redteam_session_info", "当前红队会话信息。", {}, () => {
      const store = getStore()
      const info = typeof store.currentEngagementInfo === "function" ? store.currentEngagementInfo() : null
      return {
        ok: true,
        engagement: store.currentEngagement(),
        ...(info?.scope ? { scope: info.scope } : {}),
        engagements: store.listEngagements().map((item) => item.name),
        tool: "opencode-purge",
      }
    }),
  )
  tools.push(
    tool(
      "redteam_engagement_open",
      "切换当前红队靶标（不存在则新建，可附带可选授权范围 scope，之后所有记录按靶标隔离）。",
      { name: { type: "string" }, scope: { type: "string" } },
      (input) => {
        const engagement = selectOrCreateEngagement(getStore(), input.name, input.scope)
        notify()
        return { ok: true, engagement }
      },
    ),
  )
  tools.push(
    tool("redteam_session_bind", "绑定当前会话到靶标（不存在则新建，本地记录）。", { engagement: { type: "string" } }, (input) => {
      const store = getStore()
      const engagement = selectOrCreateEngagement(store, input.engagement ?? store.currentEngagement())
      notify()
      return { ok: true, engagement }
    }),
  )
  tools.push(
    tool("redteam_agent_slot", "子代理并发提示。OpenCode 子代理在后台运行，插件不强制闸门；默认最多 3 个。", {
      action: { type: "string" }, key: { type: "string" },
    }, (input) => ({ ok: true, action: input.action || "status", max: 3, available: 3, note: "按指挥官提示控制并发，不要超过 3 个。" })),
  )
  tools.push(
    tool("redteam_role_prompt", "读取某个角色的提示词（只供查看）。", { role: { type: "string" } }, (input) => {
      const role = String(input.role ?? "")
      return assets.rolePrompts[role] ? { ok: true, role, prompt: assets.rolePrompts[role] } : { ok: false, error: "unknown role" }
    }),
  )

  return tools
}
