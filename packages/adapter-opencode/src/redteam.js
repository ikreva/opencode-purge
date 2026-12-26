// Red-team preset orchestrator for OpenCode: registers commander + role
// subagents + selected skills + SQLite-backed tool suite through OpenCode
// plugin domains and removes them cleanly when switched off.

import path from "node:path"
import { fileURLToPath } from "node:url"
import { REDTEAM_ROLE_IDS, REDTEAM_ROLE_TITLES } from "../../core/redteam-model.js"
import { createStore as createRedteamStore } from "./redteam/db.js"
import { createEnvStore } from "./redteam/env-store.js"
import {
  LINUX_ONLY_COMMANDS,
  PREFLIGHT_COMMANDS,
  PREFLIGHT_ENV_KEYS,
  collectEnvStatus,
  collectPreflight,
  extraToolsDirs,
} from "./redteam/preflight.js"
import { createRedteamTools } from "./redteam/tools.js"

export {
  LINUX_ONLY_COMMANDS,
  PREFLIGHT_COMMANDS,
  PREFLIGHT_ENV_KEYS,
  collectEnvStatus,
  collectPreflight,
  extraToolsDirs,
}

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const AGENT_PREFIX = "redteam-"
const COMMANDER_ID = "redteam"

function applyAgentFields(agent, info) {
  if (!agent || typeof agent !== "object") return
  agent.name = info.name
  agent.description = info.description
  agent.mode = info.mode
  agent.hidden = info.hidden === true
  // OpenCode V2 Agent.Info uses `system` for the agent system prompt.
  agent.system = info.system
}

function agentSpec(id, fields) {
  return {
    id,
    name: fields.name,
    description: fields.description,
    mode: fields.mode,
    hidden: fields.hidden === true,
    system: fields.system,
  }
}

function cloneTemplateAgent(id, info, sample) {
  if (sample && typeof sample === "object") {
    const cloned = { ...sample, id }
    applyAgentFields(cloned, info)
    return cloned
  }
  return { ...info }
}

function upsertAgent(editor, id, info) {
  const hasGet = typeof editor.get === "function"
  const hasUpdate = typeof editor.update === "function"
  const hasAdd = typeof editor.add === "function"
  const sample =
    (hasGet && (editor.get("build") ?? editor.get("plan"))) ||
    (typeof editor.list === "function" ? editor.list()[0] : null)

  // OpenCode V2 AgentEditor: editor.update(id, fn) creates from Agent.Info.default(id)
  // when missing, guaranteeing host-valid request/permissions/prompt fields.
  if (hasUpdate) {
    try {
      editor.update(id, (agent) => applyAgentFields(agent, info))
      if (!hasGet || editor.get(id)) return
    } catch (updateError) {
      if (!hasAdd) throw updateError
    }
  }

  if (hasAdd) {
    const candidate = cloneTemplateAgent(id, info, sample)
    try {
      editor.add(candidate)
      return
    } catch {
      editor.add(id, candidate)
      return
    }
  }

  throw new Error("agent editor supports neither update-create nor add")
}

function skillPathFor(id) {
  return path.join(PACKAGE_ROOT, "prompts", "redteam", "skills", `${id}.md`)
}

function appendScopeBlock(text, engagement) {
  const scope = typeof engagement?.scope === "string" ? engagement.scope.trim() : ""
  if (!scope) return text
  const name = typeof engagement?.name === "string" && engagement.name.trim() ? engagement.name.trim() : "default"
  return `${text}\n\n## 当前靶标与授权范围（硬边界）\n- 当前靶标：\`${name}\`\n- 授权范围与限制：${scope}\n- 严格遵守上述授权边界，禁止对范围外目标发起扫描、探测或利用。`
}

function buildCommanderPrompt(assets, redteam, engagement = null) {
  const roles = REDTEAM_ROLE_IDS.filter((id) => redteam.roles?.[id] !== false)
  const roleLines = roles.map(
    (id) => `- \`redteam-${id}\` ${REDTEAM_ROLE_TITLES[id]}：派活时用 \`subagent({ agent: "redteam-${id}", ... })\``,
  )
  const skillLines = []
  for (const skill of assets.skills) {
    if (redteam.skills?.[skill.id] !== true) continue
    if (skill.role && skill.role !== "plan" && redteam.roles?.[skill.role] === false) continue
    skillLines.push(`- \`${skill.id}\`${skill.role ? `（${REDTEAM_ROLE_TITLES[skill.role] || skill.role}）` : ""}：${skill.description}`)
  }
  const base = assets.rolePrompts.plan || ""
  const rolesBlock = roles.length ? roleLines.join("\n") : "（本次没有启用任何角色；先让用户打开至少一个角色。）"
  const skillsBlock = skillLines.length ? skillLines.join("\n") : "（本次没有启用任何红队技能；按需让用户打开。）"
  // Function replacers avoid interpreting "$" sequences in skill descriptions.
  const built = base
    .replace("（由插件按用户开关注入；只派这里列出的角色。）", () => rolesBlock)
    .replace("（由插件按用户开关注入。）", () => skillsBlock)
  return appendScopeBlock(built, engagement)
}

function buildRolePrompt(assets, role, redteam, engagement = null) {
  const base = assets.rolePrompts[role] || ""
  const skills = assets.skills
    .filter((skill) => skill.role === role && redteam.skills?.[skill.id] === true)
    .map((skill) => `- \`${skill.id}\`：${skill.description}`)
  const built = skills.length === 0 ? base : `${base}\n\n## 本次启用的技能\n${skills.join("\n")}`
  return appendScopeBlock(built, engagement)
}

function createRegistrar({ ctx, state, assets, logger, store: providedStore = null, envStore: providedEnvStore = null, onDataChanged = null }) {
  // Open SQLite lazily on first Red Team store access so non-Bun hosts or
  // unwritable redteam dirs never crash core prompt injection when Red Team is OFF.
  let storeInstance = providedStore
  function getStore() {
    if (!storeInstance) storeInstance = createRedteamStore(state.dataDir)
    return storeInstance
  }

  const envStore = providedEnvStore ?? createEnvStore(state.dataDir)
  const tools = createRedteamTools(getStore, assets, { onDataChanged, envStore, getRedteam: () => state.snapshot().redteam })
  const knownSkillIds = new Set(assets.skills.map((skill) => skill.id))
  const registeredTools = new Set()
  const handles = { agent: null, skill: null, tool: null }
  let lastSignature = ""
  let transformsRegistered = false
  let refreshQueue = Promise.resolve()

  async function disposeHandle(key) {
    const handle = handles[key]
    handles[key] = null
    try {
      await handle?.dispose?.()
    } catch {
      // ignore disposal failures
    }
  }

  function redteam() {
    return state.snapshot().redteam || { enabled: false, roles: {}, skills: {} }
  }

  function activeEngagementContext() {
    if (redteam().enabled !== true) return null
    try {
      const store = storeInstance || (typeof Bun !== "undefined" ? getStore() : null)
      if (!store) return null
      if (typeof store.currentEngagementInfo === "function") return store.currentEngagementInfo()
      if (typeof store.currentEngagement === "function") return { name: store.currentEngagement(), scope: "" }
    } catch {
      // Fail open on non-Bun or inaccessible store when reading optional scope.
    }
    return null
  }

  function desiredAgents() {
    const rt = redteam()
    const out = new Map()
    if (rt.enabled !== true) return out
    const engagement = activeEngagementContext()
    out.set(COMMANDER_ID, agentSpec(COMMANDER_ID, {
      name: "Redteam",
      description: "红队模式：只派活、核对落库、汇报；不亲自扫描或利用。",
      mode: "primary",
      system: buildCommanderPrompt(assets, rt, engagement),
    }))
    for (const role of REDTEAM_ROLE_IDS) {
      if (rt.roles?.[role] === false) continue
      out.set(`${AGENT_PREFIX}${role}`, agentSpec(`${AGENT_PREFIX}${role}`, {
        name: `红队·${REDTEAM_ROLE_TITLES[role]}`,
        description: `红队子代理：${REDTEAM_ROLE_TITLES[role]}`,
        mode: "subagent",
        system: buildRolePrompt(assets, role, rt, engagement),
      }))
    }
    return out
  }

  function desiredSkills() {
    const rt = redteam()
    const out = new Map()
    if (rt.enabled !== true) return out
    for (const skill of assets.skills) {
      if (rt.skills?.[skill.id] !== true) continue
      if (skill.role && skill.role !== "plan" && rt.roles?.[skill.role] === false) continue
      out.set(skill.id, {
        id: skill.id,
        name: skill.name,
        description: skill.description,
        path: skillPathFor(skill.id),
        content: skill.content,
      })
    }
    return out
  }

  // OpenCode V2 transforms are registered once and replayed synchronously by the
  // host on every `reload()`. Reading `redteam()` inside each callback ensures
  // every reload reflects the latest state without dispose/re-register churn.
  async function ensureTransformsRegistered() {
    if (transformsRegistered) return

    if (!handles.agent && typeof ctx?.agent?.transform === "function") {
      handles.agent = await ctx.agent.transform((editor) => {
        const desired = desiredAgents()
        if (typeof editor.list === "function") {
          for (const existing of editor.list()) {
            const id = String(existing?.id ?? "")
            if ((id === COMMANDER_ID || id.startsWith(AGENT_PREFIX)) && !desired.has(id)) editor.remove(id)
          }
        }
        for (const [id, info] of desired) {
          try {
            upsertAgent(editor, id, info)
          } catch (error) {
            logger?.("warn", { message: `redteam agent ${id}: ${error?.message ?? error}` })
          }
        }
      })
    }

    if (!handles.skill && typeof ctx?.skill?.transform === "function") {
      handles.skill = await ctx.skill.transform((editor) => {
        const desired = desiredSkills()
        if (typeof editor.list === "function") {
          for (const existing of editor.list()) {
            const id = String(existing?.id ?? "")
            if (knownSkillIds.has(id) && !desired.has(id)) editor.remove(id)
          }
        }
        for (const [id, info] of desired) {
          const current = typeof editor.get === "function" ? editor.get(id) : undefined
          try {
            if (current && typeof editor.update === "function") {
              editor.update(id, (skill) => {
                skill.name = info.name
                skill.description = info.description
                skill.path = info.path
                skill.content = info.content
              })
            } else {
              editor.add(info)
            }
          } catch (error) {
            logger?.("warn", { message: `redteam skill ${id}: ${error?.message ?? error}` })
          }
        }
      })
    }

    if (!handles.tool && typeof ctx?.tool?.transform === "function") {
      handles.tool = await ctx.tool.transform((editor) => {
        const rt = redteam()
        const enabled = rt.enabled === true
        for (const item of tools) {
          const id = item.name
          const current = typeof editor.get === "function" ? editor.get(id) : undefined
          if (enabled) {
            try {
              if (current && typeof editor.update === "function") {
                editor.update(id, (existing) => {
                  existing.description = item.description
                  existing.input = item.input
                  existing.execute = item.execute
                })
              } else {
                editor.add(item)
              }
              registeredTools.add(id)
            } catch (error) {
              logger?.("warn", { message: `redteam tool ${id}: ${error?.message ?? error}` })
            }
          } else if (registeredTools.has(id)) {
            editor.remove(id)
            registeredTools.delete(id)
          } else if (current && id.startsWith("redteam_")) {
            editor.remove(id)
          }
        }
      })
    }

    transformsRegistered = true
  }

  async function reload() {
    let allOk = true
    for (const domain of ["agent", "skill", "tool"]) {
      if (typeof ctx?.[domain]?.reload !== "function") continue
      try {
        await ctx[domain].reload()
      } catch (error) {
        allOk = false
        logger?.("warn", { message: `redteam ${domain} reload failed: ${error?.message ?? error}` })
      }
    }
    return allOk
  }

  function refresh({ reloadHost = true } = {}) {
    const task = refreshQueue.then(async () => {
      const rt = redteam()
      const eng = activeEngagementContext()
      const signature = JSON.stringify({
        enabled: rt.enabled === true,
        roles: rt.roles,
        skills: rt.skills,
        engagement: eng?.name ?? "",
        scope: eng?.scope ?? "",
      })
      const firstRegistration = !transformsRegistered
      if (!firstRegistration && signature === lastSignature) return false
      await ensureTransformsRegistered()
      const reloaded = reloadHost ? await reload() : true
      if (reloaded) lastSignature = signature
      return true
    })
    refreshQueue = task.then(
      () => undefined,
      () => undefined,
    )
    return task
  }

  async function dispose() {
    transformsRegistered = false
    lastSignature = ""
    await disposeHandle("agent")
    await disposeHandle("skill")
    await disposeHandle("tool")
  }

  function closeStore() {
    try {
      storeInstance?.close?.()
    } catch {
      // Closing the store is best-effort during plugin disposal.
    }
    storeInstance = null
  }

  return { refresh, getStore, envStore, dispose, closeStore }
}

export function redteamAgentIds(redteam) {
  const out = []
  if (redteam?.enabled !== true) return out
  out.push(COMMANDER_ID)
  for (const role of REDTEAM_ROLE_IDS) if (redteam.roles?.[role] !== false) out.push(`${AGENT_PREFIX}${role}`)
  return out
}

export function redteamSkillIds(assets, redteam) {
  const out = []
  if (redteam?.enabled !== true) return out
  for (const skill of assets?.skills ?? []) {
    if (redteam.skills?.[skill.id] !== true) continue
    if (skill.role && skill.role !== "plan" && redteam.roles?.[skill.role] === false) continue
    out.push(skill.id)
  }
  return out
}

export function createRedteam({ ctx, state, assets, logger = null, store = null, envStore = null, onDataChanged = null } = {}) {
  if (!assets || !Array.isArray(assets.skills) || !assets.rolePrompts) {
    const fallbackEnv = envStore ?? createEnvStore(state?.dataDir ?? null)
    return {
      refresh: async () => false,
      store: store ?? null,
      getStore: () => store ?? null,
      envStore: fallbackEnv,
      collectEnv: ({ fresh = false } = {}) => collectEnvStatus({ envStore: fallbackEnv, useCache: !fresh }),
      setEnvVar: (key, value) => {
        fallbackEnv.set(key, value)
        return collectEnvStatus({ envStore: fallbackEnv, useCache: false })
      },
      close: async () => {},
    }
  }
  const registrar = createRegistrar({ ctx, state, assets, logger, store, envStore, onDataChanged })
  return {
    refresh: (options) => registrar.refresh(options),
    get store() {
      return registrar.getStore()
    },
    getStore: () => registrar.getStore(),
    envStore: registrar.envStore,
    collectEnv: ({ fresh = false } = {}) => collectEnvStatus({ envStore: registrar.envStore, useCache: !fresh }),
    setEnvVar: (key, value) => {
      registrar.envStore.set(key, value)
      return collectEnvStatus({ envStore: registrar.envStore, useCache: false })
    },
    close: async () => {
      await registrar.dispose()
      registrar.closeStore()
    },
  }
}
