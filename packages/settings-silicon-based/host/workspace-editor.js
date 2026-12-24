/**
 * Workspace source-folder support owned by the settings plugin.
 *
 * The durable list lives in the plugin's unified config store, not in a new
 * file. This host half does the two things that make the list real:
 *  1. exposes every secondary folder to the model as runtime context;
 *  2. grants each live Session's workspace-write sandbox those folders as
 *     additional writable roots.
 *
 * Only validated, existing directories are listed and authorized. Model
 * context and writable roots resolve through the exact same helpers against
 * one live `workspaceRegistry.list()` snapshot so they never diverge.
 */

import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

const PROJECT_ID = 'workspace-editor'
export const MAX_FOLDERS = 32
export const MAX_FOLDER_LENGTH = 4096

function cleanFolderString(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_FOLDER_LENGTH || trimmed.includes('\0') || !isAbsolute(trimmed)) return null
  return trimmed
}

// Canonical real path of an existing directory, or null. Resolving symlinks
// here also gives registerWritableRoot non-symlink paths (DSH rejects symlinks
// at execution time) and dedupes symlink aliases by their real directory.
function existingDirRealpath(value) {
  const clean = cleanFolderString(value)
  if (clean === null) return null
  try {
    const real = realpathSync(clean)
    return statSync(real).isDirectory() ? real : null
  } catch {
    return null
  }
}

function looseCanonical(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  return existingDirRealpath(value) ?? resolve(value.trim())
}

/**
 * Filter a workspace's raw extra folders to the exact directories allowed in
 * both model context and sandbox writable roots: trimmed absolute paths, no
 * NUL, <= 4096 chars, existing directories, deduped by realpath, excluding the
 * primary directory (also by realpath), capped at MAX_FOLDERS.
 */
export function resolveExtraFolders(primaryPath, rawFolders) {
  if (!Array.isArray(rawFolders)) return []
  const seen = new Set()
  const primaryReal = looseCanonical(primaryPath)
  if (primaryReal !== null) seen.add(primaryReal)
  const out = []
  for (const item of rawFolders) {
    const real = existingDirRealpath(item)
    if (real === null || seen.has(real)) continue
    seen.add(real)
    out.push(real)
    if (out.length >= MAX_FOLDERS) break
  }
  return out
}

function foldersOf(data) {
  const out = new Map()
  const workspaces = data && typeof data === 'object' && !Array.isArray(data) ? data.workspaces : undefined
  if (!workspaces || typeof workspaces !== 'object' || Array.isArray(workspaces)) return out
  for (const [workspaceId, entry] of Object.entries(workspaces)) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.folders)) continue
    const folders = []
    const seen = new Set()
    for (const item of entry.folders) {
      const clean = cleanFolderString(item)
      if (clean === null || seen.has(clean)) continue
      seen.add(clean)
      folders.push(clean)
    }
    if (folders.length > 0) out.set(workspaceId, folders)
  }
  return out
}

function workspaceForSession(list, session, canonicalize = looseCanonical) {
  if (!session || !Array.isArray(list)) return undefined
  // 1. Live membership wins (a Session belongs to one Workspace only).
  const byMembership = list.find(item => Array.isArray(item?.sessionIds) && item.sessionIds.includes(session.id))
  if (byMembership) return byMembership
  // 2. Fallback for subagents/forks not yet in sessionIds: cwd (by realpath).
  const cwd = session.header?.cwd
  if (typeof cwd !== 'string' || !cwd) return undefined
  const exact = list.find(item => item?.path === cwd)
  if (exact) return exact
  const cwdReal = canonicalize(cwd)
  return list.find(item => typeof item?.path === 'string' && canonicalize(item.path) === cwdReal)
}

const RESOLVE_CACHE_TTL_MS = 10_000

/**
 * Install the host-side source-folder behavior.
 * @param {object} ctx - settings host context.
 * @param {object} store - the settings plugin's unified config store.
 * @param {object} [deps] - optional injectable clock/resolvers for tests.
 */
export function installWorkspaceEditorHost(ctx, store, deps = {}) {
  const handle = store.ensure(PROJECT_ID)
  const now = deps.now ?? (() => Date.now())
  const resolveExtras = deps.resolveExtraFolders ?? resolveExtraFolders
  const canonicalizeBase = deps.looseCanonical ?? looseCanonical
  let foldersByWorkspace = new Map()
  let agents = null
  let workspaceService = null
  let contextWorkspaceApi = null
  let sandboxPolicy = null
  const registrations = new Map()
  const extrasCache = new Map()
  const cwdCanonicalCache = new Map()

  function looseCanonicalCached(value) {
    if (typeof value !== 'string' || !value.trim()) return null
    const at = now()
    const hit = cwdCanonicalCache.get(value)
    if (hit && at - hit.at < RESOLVE_CACHE_TTL_MS) return hit.value
    if (cwdCanonicalCache.size >= 256) {
      for (const [key, entry] of cwdCanonicalCache) {
        if (at - entry.at >= RESOLVE_CACHE_TTL_MS) cwdCanonicalCache.delete(key)
      }
    }
    const resolved = canonicalizeBase(value)
    cwdCanonicalCache.set(value, { value: resolved, at })
    return resolved
  }

  function liveWorkspaces() {
    const api = workspaceService ?? contextWorkspaceApi
    try { return api?.list?.() ?? [] } catch { return [] }
  }

  function extrasEntryForWorkspace(workspace) {
    if (!workspace) return { extras: [], signature: '[]' }
    const rawFolders = foldersByWorkspace.get(workspace.id)
    const key = `${workspace.id}\n${workspace.path}\n${rawFolders ? JSON.stringify(rawFolders) : ''}`
    const at = now()
    const hit = extrasCache.get(key)
    if (hit && at - hit.at < RESOLVE_CACHE_TTL_MS) return hit
    const extras = resolveExtras(workspace.path, rawFolders)
    const entry = { extras, signature: JSON.stringify(extras), at }
    extrasCache.set(key, entry)
    return entry
  }

  function extrasForWorkspace(workspace) {
    return extrasEntryForWorkspace(workspace).extras
  }

  function disposeSession(sessionId) {
    const entry = registrations.get(sessionId)
    if (!entry) return
    for (const dispose of entry.disposers) {
      try { dispose() } catch { /* a stale registration cannot block cleanup */ }
    }
    registrations.delete(sessionId)
  }

  function disposeAll() {
    for (const sessionId of [...registrations.keys()]) disposeSession(sessionId)
    extrasCache.clear()
    cwdCanonicalCache.clear()
  }

  function reconcileAgent(agent, list) {
    const session = agent?.session
    if (!session || !sandboxPolicy) return
    const { extras, signature } = extrasEntryForWorkspace(workspaceForSession(list, session, looseCanonicalCached))
    const current = registrations.get(session.id)
    if (current && current.signature === signature) return
    disposeSession(session.id)
    if (extras.length === 0) return
    const disposers = []
    for (const directory of extras) {
      try {
        disposers.push(sandboxPolicy.registerWritableRoot(session, directory))
      } catch {
        // Roll back a partial registration atomically; retry on the next pass.
        for (const dispose of disposers) { try { dispose() } catch { /* best effort */ } }
        return
      }
    }
    registrations.set(session.id, { signature, disposers })
  }

  function reconcileAll() {
    const list = liveWorkspaces()
    const live = agents?.list?.() ?? []
    const liveIds = new Set(live.map(agent => agent.session?.id))
    for (const sessionId of [...registrations.keys()]) {
      if (!liveIds.has(sessionId)) disposeSession(sessionId)
    }
    for (const agent of live) reconcileAgent(agent, list)
  }

  function readProjects() {
    // A transient read failure must keep the last known folders and grants.
    return handle.read().then(({ data }) => {
      foldersByWorkspace = foldersOf(data)
      extrasCache.clear()
      reconcileAll()
    }, () => {})
  }

  ctx.effect(() => disposeAll, 'workspace-editor: session roots')

  const unsubscribe = handle.subscribe(() => { void readProjects() })
  ctx.effect(() => () => {
    try { unsubscribe() } catch { /* already gone */ }
  }, 'workspace-editor: config subscription')

  void readProjects()

  ctx.inject(['agents', 'workspaceRegistry', 'sandboxPolicy'], child => {
    agents = child.agents
    workspaceService = child.workspaceRegistry
    sandboxPolicy = child.sandboxPolicy
    child.effect(() => () => {
      disposeAll()
      agents = null
      workspaceService = null
      sandboxPolicy = null
    }, 'workspace-editor: root services')
    child.effect(() => child.on('agent/created', () => {
      reconcileAll()
    }, { global: true }))
    child.effect(() => child.on('agent/disposed', ({ agent }) => {
      if (agent?.session?.id !== undefined) disposeSession(agent.session.id)
    }, { global: true }))
    // Workspace membership/path changes land in the workspace domain; reconcile
    // promptly in addition to the pre-step safety net below.
    child.effect(() => child.on('domain/changed', (change) => {
      if (change?.domain === 'workspace') reconcileAll()
    }, { global: true }))
    // Fallback reconciliation before every model step. Must stay synchronous
    // and pass through next()'s result untouched.
    child.effect(() => child.on('agent/pre-step', (_payload, next) => {
      reconcileAll()
      return next()
    }, { global: true }))
    reconcileAll()
  })

  ctx.inject(['workspaceRegistry', 'systemPrompt'], child => {
    contextWorkspaceApi = child.workspaceRegistry
    child.effect(() => () => { contextWorkspaceApi = null }, 'workspace-editor: context workspace service')
    child.systemPrompt.context({
      name: 'workspace-editor:source-folders',
      order: 105,
      required: true,
      interpolate: false,
      text: (assembly) => {
        const session = assembly.agent?.session
        if (!session) return ''
        const list = (workspaceService ?? contextWorkspaceApi)?.list?.() ?? []
        const workspace = workspaceForSession(list, session, looseCanonicalCached)
        if (!workspace) return ''
        const extras = extrasForWorkspace(workspace)
        if (extras.length === 0) return ''
        return [
          'Workspace source folders (primary first):',
          `- ${JSON.stringify(workspace.path)} (primary, current working directory)`,
          ...extras.map(path => `- ${JSON.stringify(path)}`),
        ].join('\n')
      },
    })
  })
}
