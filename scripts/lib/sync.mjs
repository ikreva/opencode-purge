// Upstream sync core: resolve refs, download assets, verify/extract prompts,
// update manifests and rebuild runtime/default-prompt.js.

import fs from "node:fs"
import path from "node:path"
import { adaptPrompt, extractPrompts, sha256 } from "./upstream.mjs"
import { buildPrompt } from "./build.mjs"

export const UPSTREAM = {
  owner: "kingcharleslzy-ai",
  repo: "dsh-purge",
  repository: "https://github.com/kingcharleslzy-ai/dsh-purge",
  original: "https://github.com/YuJunZhiXue/dsh-purge",
  license: "MIT",
}

export const REQUIRED_ASSETS = [
  "lib/asset-table.js",
  "lib/boost.js",
  "lib/capability-protocol.js",
  "LICENSE",
  "NOTICE.md",
  "CONTRIBUTORS.md",
]

export const OPTIONAL_ASSETS = [
  "lib/table-key.js",
  "lib/table-read.js",
  "lib/identity.js",
  "lib/core.js",
  "lib/phase1-keep.js",
  "presets/unrestricted/agent.cordis.yml",
  "presets/unrestricted/preset.yml",
]

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}

function headers(token) {
  const out = { "User-Agent": "opencode-purge-sync" }
  if (token) out.Authorization = `Bearer ${token}`
  return out
}

export async function resolveRefs({ from, tag, commit, token } = {}) {
  if (from) {
    const meta = readJson(path.join(from, "meta.json"), null)
    if (!meta?.tag || !meta?.commit) throw new Error("E_UPSTREAM_FETCH: fixture meta.json needs tag and commit")
    return { tag: meta.tag, commit: meta.commit }
  }

  let resolvedTag = tag
  let resolvedCommit = commit

  if (!resolvedTag) {
    const response = await fetch(`https://api.github.com/repos/${UPSTREAM.owner}/${UPSTREAM.repo}/releases/latest`, {
      headers: headers(token),
    })
    if (!response.ok) throw new Error(`E_UPSTREAM_FETCH: release lookup failed (${response.status})`)
    const json = await response.json()
    resolvedTag = json.tag_name
  }

  if (!resolvedCommit) {
    const response = await fetch(`https://api.github.com/repos/${UPSTREAM.owner}/${UPSTREAM.repo}/commits/master`, {
      headers: headers(token),
    })
    if (!response.ok) throw new Error(`E_UPSTREAM_FETCH: commit lookup failed (${response.status})`)
    const json = await response.json()
    resolvedCommit = json.sha
  }

  if (!resolvedTag || !resolvedCommit) throw new Error("E_UPSTREAM_FETCH: could not resolve upstream refs")
  return { tag: resolvedTag, commit: resolvedCommit }
}

async function loadOne(asset, { from, commit, token }) {
  if (from) {
    const file = path.join(from, asset)
    if (!fs.existsSync(file)) return null
    return fs.readFileSync(file, "utf8")
  }
  const url = `https://raw.githubusercontent.com/${UPSTREAM.owner}/${UPSTREAM.repo}/${commit}/${asset}`
  const response = await fetch(url, { headers: headers(token) })
  if (!response.ok) return null
  return await response.text()
}

export async function loadAssets({ from, commit, token } = {}) {
  const assets = {}
  for (const asset of REQUIRED_ASSETS) {
    const text = await loadOne(asset, { from, commit, token })
    if (text === null) throw new Error(`E_UPSTREAM_FETCH: required asset missing: ${asset}`)
    assets[asset] = text
  }
  for (const asset of OPTIONAL_ASSETS) {
    const text = await loadOne(asset, { from, commit, token })
    if (text !== null) assets[asset] = text
  }
  return assets
}

export function hashAssets(assets) {
  const out = {}
  for (const key of Object.keys(assets).sort()) {
    out[key] = { sha256: sha256(assets[key]), bytes: Buffer.byteLength(assets[key], "utf8") }
  }
  return out
}

function sameAssets(previous, next) {
  if (!previous || typeof previous !== "object") return false
  const a = Object.keys(previous).sort()
  const b = Object.keys(next).sort()
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
    if (previous[a[i]]?.sha256 !== next[a[i]]?.sha256) return false
  }
  return true
}

export async function runSync({
  root,
  from = null,
  tag = null,
  commit = null,
  force = false,
  dryRun = false,
  token = process.env.GITHUB_TOKEN,
  now = () => new Date().toISOString(),
  log = () => {},
} = {}) {
  const manifestPath = path.join(root, "upstream-manifest.json")
  const previous = readJson(manifestPath, null)

  const refs = await resolveRefs({ from, tag, commit, token })
  log(`upstream ${refs.tag} @ ${refs.commit.slice(0, 12)}`)

  const assets = await loadAssets({ from, commit: refs.commit, token })
  const hashes = hashAssets(assets)

  const changed =
    force ||
    !previous ||
    previous?.upstream?.tag !== refs.tag ||
    previous?.upstream?.commit !== refs.commit ||
    !sameAssets(previous?.assets, hashes)

  const result = {
    changed,
    publish: false,
    tag: refs.tag,
    commit: refs.commit,
  }

  if (!changed) {
    log("no upstream changes")
    return result
  }

  const extracted = adaptPrompt(extractPrompts(assets))
  const sections = {
    main: extracted.main,
    boost: extracted.boost,
    capability: extracted.capability,
  }

  if (dryRun) {
    result.publish = sections.main.length > 0 || sections.boost.length > 0
    log(`dry-run: would write prompt chars=${sections.main.length + sections.boost.length + sections.capability.length}`)
    return result
  }

  const upstreamDocsDir = path.join(root, "docs", "upstream")
  fs.mkdirSync(upstreamDocsDir, { recursive: true })
  for (const name of ["LICENSE", "NOTICE.md", "CONTRIBUTORS.md"]) {
    if (typeof assets[name] === "string") fs.writeFileSync(path.join(upstreamDocsDir, name), assets[name], "utf8")
  }

  const promptsDir = path.join(root, "upstream", "prompts")
  fs.mkdirSync(promptsDir, { recursive: true })
  const files = [
    ["main", "main.md"],
    ["boost", "boost.md"],
    ["capability", "capability.md"],
  ]
  for (const [key, file] of files) {
    const target = path.join(promptsDir, file)
    const body = sections[key]
    const text = body.endsWith("\n") ? body : `${body}\n`
    fs.writeFileSync(target, text, "utf8")
  }

  const manifest = {
    schemaVersion: 1,
    upstream: {
      repository: UPSTREAM.repository,
      original: UPSTREAM.original,
      tag: refs.tag,
      commit: refs.commit,
      license: UPSTREAM.license,
      syncedAt: now(),
    },
    assets: hashes,
    adapted: previous?.adapted ?? {},
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8")

  const built = buildPrompt(root, { now })
  const promptManifestPath = path.join(root, "prompt-manifest.json")
  const promptManifest = readJson(promptManifestPath, {})
  manifest.adapted = promptManifest.adapted ?? {}
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8")

  result.publish = built.ready
  result.adapted = built
  log(`built ready=${built.ready} chars=${built.chars} upstream=${built.upstreamVersion}`)
  return result
}
