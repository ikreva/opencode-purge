#!/usr/bin/env node
// Unified upstream sync from kingcharleslzy-ai/dsh-purge.
// Updates packages/prompts/ once and rebuilds the opencode-purge target.
// Usage: node scripts/sync-from-dsh.mjs [--from <fixture dir>] [--tag v1.8.27] [--commit <sha>] [--force] [--dry-run]

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { adaptPrompt, extractPrompts, sha256 } from "../packages/prompts/upstream.mjs"
import { ROOT, buildAll } from "./build.mjs"

const UPSTREAM = {
  owner: "kingcharleslzy-ai",
  repo: "dsh-purge",
  repository: "https://github.com/kingcharleslzy-ai/dsh-purge",
  original: "https://github.com/YuJunZhiXue/dsh-purge",
  license: "MIT",
}

const REQUIRED_ASSETS = [
  "lib/asset-table.js",
  "lib/boost.js",
  "lib/capability-protocol.js",
  "LICENSE",
  "NOTICE.md",
  "CONTRIBUTORS.md",
]

const OPTIONAL_ASSETS = [
  "docs/redteam-upstream-LICENSE",
  "docs/redteam-upstream-DISCLOSURE",
]

const REQUEST_TIMEOUT_MS = 30000

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}

function requestOptions(token) {
  const headers = { "User-Agent": "purge-sync" }
  if (token) headers.Authorization = `Bearer ${token}`
  return { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
}

async function resolveTagCommit(tag, { token, fetchImpl }) {
  const base = `https://api.github.com/repos/${UPSTREAM.owner}/${UPSTREAM.repo}`
  const response = await fetchImpl(`${base}/git/ref/tags/${encodeURIComponent(tag)}`, requestOptions(token))
  if (!response.ok) throw new Error(`E_UPSTREAM_FETCH: tag lookup failed (${response.status})`)
  let object = (await response.json())?.object
  for (let depth = 0; depth < 8; depth++) {
    if (!object?.sha) break
    if (object.type === "commit") return object.sha
    if (object.type !== "tag") break
    const annotated = await fetchImpl(`${base}/git/tags/${encodeURIComponent(object.sha)}`, requestOptions(token))
    if (!annotated.ok) throw new Error(`E_UPSTREAM_FETCH: tag dereference failed (${annotated.status})`)
    object = (await annotated.json())?.object
  }
  throw new Error(`E_UPSTREAM_FETCH: tag ${tag} does not resolve to a commit`)
}

export async function resolveRefs({ from, tag, commit, token, fetchImpl = fetch } = {}) {
  if (from) {
    const meta = readJson(path.join(from, "meta.json"), null)
    if (!meta?.tag || !meta?.commit) throw new Error("E_UPSTREAM_FETCH: fixture meta.json needs tag and commit")
    return { tag: meta.tag, commit: meta.commit }
  }
  let resolvedTag = tag
  let resolvedCommit = commit
  if (!resolvedTag) {
    const response = await fetchImpl(
      `https://api.github.com/repos/${UPSTREAM.owner}/${UPSTREAM.repo}/releases/latest`,
      requestOptions(token),
    )
    if (!response.ok) throw new Error(`E_UPSTREAM_FETCH: release lookup failed (${response.status})`)
    resolvedTag = (await response.json()).tag_name
  }
  if (!resolvedTag) throw new Error("E_UPSTREAM_FETCH: could not resolve upstream tag")
  if (!resolvedCommit) resolvedCommit = await resolveTagCommit(resolvedTag, { token, fetchImpl })
  return { tag: resolvedTag, commit: resolvedCommit }
}

async function loadOne(asset, { from, commit, token, optional = false }) {
  if (from) {
    const file = path.join(from, asset)
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null
  }
  const url = `https://raw.githubusercontent.com/${UPSTREAM.owner}/${UPSTREAM.repo}/${commit}/${asset}`
  const response = await fetch(url, requestOptions(token))
  if (response.ok) return response.text()
  if (optional && response.status === 404) return null
  throw new Error(`E_UPSTREAM_FETCH: failed to fetch ${asset} (${response.status})`)
}

export async function loadAssets({ from, commit, token } = {}) {
  const assets = {}
  for (const asset of REQUIRED_ASSETS) {
    const text = await loadOne(asset, { from, commit, token, optional: false })
    if (text === null) throw new Error(`E_UPSTREAM_FETCH: required asset missing: ${asset}`)
    assets[asset] = text
  }
  for (const asset of OPTIONAL_ASSETS) {
    const text = await loadOne(asset, { from, commit, token, optional: true })
    if (text !== null) assets[asset] = text
  }
  return assets
}

function hashAssets(assets) {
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
  return a.every((k, i) => k === b[i] && previous[k]?.sha256 === next[k]?.sha256)
}

export async function runSync({
  root = ROOT,
  from = null,
  tag = null,
  commit = null,
  force = false,
  dryRun = false,
  token = process.env.GITHUB_TOKEN,
  now = () => new Date().toISOString(),
  log = () => {},
} = {}) {
  const promptsRoot = path.join(root, "packages", "prompts")
  const manifestPath = path.join(promptsRoot, "upstream-manifest.json")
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

  if (!changed) {
    log("no upstream changes")
    return { changed: false, publish: false, tag: refs.tag, commit: refs.commit }
  }

  const extracted = adaptPrompt(extractPrompts(assets))
  if (dryRun) {
    const publish = extracted.main.length > 0 || extracted.boost.length > 0
    return { changed: true, publish, tag: refs.tag, commit: refs.commit }
  }

  const upstreamDocsDir = path.join(promptsRoot, "docs", "upstream")
  fs.mkdirSync(upstreamDocsDir, { recursive: true })
  for (const [assetKey, destName] of [
    ["LICENSE", "LICENSE"],
    ["NOTICE.md", "NOTICE.md"],
    ["CONTRIBUTORS.md", "CONTRIBUTORS.md"],
    ["docs/redteam-upstream-LICENSE", "redteam-upstream-LICENSE"],
    ["docs/redteam-upstream-DISCLOSURE", "redteam-upstream-DISCLOSURE"],
  ]) {
    if (typeof assets[assetKey] === "string") {
      fs.writeFileSync(path.join(upstreamDocsDir, destName), assets[assetKey], "utf8")
    }
  }

  const upstreamDir = path.join(promptsRoot, "upstream")
  fs.mkdirSync(upstreamDir, { recursive: true })
  for (const [key, file] of [
    ["main", "main.md"],
    ["boost", "boost.md"],
    ["capability", "capability.upstream.md"],
  ]) {
    const body = extracted[key]
    fs.writeFileSync(path.join(upstreamDir, file), body.endsWith("\n") ? body : `${body}\n`, "utf8")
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
  }
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8")

  const built = buildAll({ distRoot: path.join(root, "dist"), now: now() })
  return {
    changed: true,
    publish: built.opencode.ready,
    tag: refs.tag,
    commit: refs.commit,
    built,
  }
}

const invokedDirectly = (() => {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  const args = process.argv.slice(2)
  const val = (flag) => {
    const i = args.indexOf(flag)
    return i >= 0 ? args[i + 1] : null
  }
  runSync({
    from: val("--from") ? path.resolve(val("--from")) : null,
    tag: val("--tag"),
    commit: val("--commit"),
    force: args.includes("--force"),
    dryRun: args.includes("--dry-run"),
    log: (msg) => console.log(`[sync] ${msg}`),
  })
    .then((res) => console.log(`[sync] done changed=${res.changed} publish=${res.publish}`))
    .catch((err) => {
      console.error(`[sync] failed: ${err?.message ?? err}`)
      process.exit(1)
    })
}
