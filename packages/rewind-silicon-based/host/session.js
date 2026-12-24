import { createHash, randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { requireState, retainedSeed } from './boundary.js'
import { checkLog, eraseClosed } from './logs.js'
import { findDisposer } from './lifecycle.js'

export function checkIdle(ctx, agent, seq) {
  const { session, id } = agent
  requireState(ctx.get('agents').get(id) === agent && ctx.get('sessions').get(id) === session && session.seq === seq)
  requireState(agent.status === 'idle' && agent.inbox && !agent.inbox.hasPending &&
    !agent.inbox.nextTurn.length && !agent.inbox.nextStep.length, 'busy')
  requireState(!ctx.get('workspaceRegistry').archivedSessionIds.includes(id), 'unsupported')
}

// The workspace activity waterfall also reports the background jobs a
// Session owns. They are not a running turn (the Agent stays idle) and the
// Agent's scope disposal cancels and awaits its jobs. Rewind may therefore
// treat a job-only answer as idle — but it must stop those jobs before
// taking the snapshot, so their settlement records belong to the old log.
export async function checkActivity(ctx, agent, seq, allowJobs = false) {
  const active = await ctx.waterfall('workspace/session-activity', { sessionId: agent.id }, async () => [])
  requireState(Array.isArray(active) && (allowJobs
    ? active.every(entry => entry?.kind === 'job')
    : active.length === 0), 'busy')
  checkIdle(ctx, agent, seq)
  return active
}

export async function stopJobs(ctx, sessionId, signal) {
  signal?.throwIfAborted()
  await ctx.parallel('workspace/session-stop', { sessionId })
  signal?.throwIfAborted()
  const jobs = ctx.get('jobs')
  if (jobs) {
    const running = jobs.list(sessionId).filter(job =>
      job.owner === sessionId && (job.status === 'running' || job.status === 'stopping'))
    const results = await Promise.allSettled(running.map(job => jobs.wait(job.id, 30_000, sessionId, signal)))
    // Caller cancellation must propagate as abort (and release the working lock),
    // never get swallowed into a later 'busy' verdict.
    signal?.throwIfAborted()
    const aborted = results.find(result => result.status === 'rejected' && result.reason?.name === 'AbortError')
    if (aborted) throw aborted.reason
  }
  const active = await ctx.waterfall('workspace/session-activity', { sessionId }, async () => [])
  signal?.throwIfAborted()
  requireState(Array.isArray(active) && active.length === 0, 'busy')
}

export async function canReplace(ctx, agent) {
  const store = ctx.get('sessionPersistence')
  if (!store || !findDisposer(ctx, agent)) return false
  try {
    checkLog(store, await store.stat(agent.id), agent.session.header)
    return true
  } catch { return false }
}

function fingerprint(events) {
  const hash = createHash('sha256')
  for (const event of events) hash.update(JSON.stringify(event)).update('\n')
  return hash.digest('hex')
}

// Temporary swap targets carry an unmistakable prefix and header origin. Only a
// journal file with an exact matching name may ever claim one for deletion.
export const isTemporaryTarget = value => typeof value === 'string' &&
  /^rewind-tmp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)

function fsyncDirectory(path) {
  if (process.platform === 'win32') return
  try {
    const fd = openSync(path, 'r')
    try { fsyncSync(fd) } finally { closeSync(fd) }
  } catch { /* Directory fsync is best-effort on filesystems that refuse it. */ }
}

// Publish journal records atomically via temp + fsync + rename so readers never
// observe a half-written JSON document at the final name.
function writeAtomicJournal(path, record) {
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`
  let fd
  try {
    fd = openSync(tmp, 'wx', 0o600)
    writeFileSync(fd, JSON.stringify(record), 'utf8')
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    renameSync(tmp, path)
    fsyncDirectory(dirname(path))
  } catch (error) {
    if (fd !== undefined) { try { closeSync(fd) } catch {} }
    try { unlinkSync(tmp) } catch {}
    throw error
  }
}

function createSwapJournal(root, old, target, created, atSeq, seed) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  requireState(realpathSync(root) === resolve(root), 'unsupported')
  const path = join(root, `swap-${target}.json`)
  const base = { version: 1, source: old.id, sourceCreated: old.header.createdAt,
    target, created, reservedAt: Date.now(), atSeq }
  return {
    // Intent is durable BEFORE sessionData.create can persist any candidate log.
    reserve: () => writeAtomicJournal(path, { ...base, state: 'reserved',
      seedLength: seed.length, seedFingerprint: fingerprint(seed) }),
    stage: staged => writeAtomicJournal(path, { ...base, state: 'staged', fingerprint: fingerprint(staged) }),
    remove() { try { unlinkSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error } },
  }
}

function validJournalRecord(record, name) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || record.version !== 1) return false
  const { state, source, target, sourceCreated, created, reservedAt, atSeq } = record
  if (state !== 'reserved' && state !== 'staged') return false
  if (typeof source !== 'string' || !source || source === target) return false
  if (!isTemporaryTarget(target) || `swap-${target}.json` !== name) return false
  if (!Number.isSafeInteger(sourceCreated) || sourceCreated < 0 ||
    !Number.isSafeInteger(created) || created < 0 ||
    !Number.isSafeInteger(reservedAt) || reservedAt < 0 ||
    !Number.isSafeInteger(atSeq) || atSeq < -1) return false
  if (state === 'staged') return typeof record.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(record.fingerprint)
  return Number.isSafeInteger(record.seedLength) && record.seedLength >= 0 &&
    typeof record.seedFingerprint === 'string' && /^[0-9a-f]{64}$/.test(record.seedFingerprint)
}

async function forget(ctx, id) {
  const registry = ctx.get('workspaceRegistry')
  for (const workspace of registry.list()) {
    if (workspace.sessionIds.includes(id)) await workspace.detachSession(id)
  }
  await registry.unpinSession(id)
  // The last detach checkpoint includes original message previews. Queue the
  // removal behind it on the same DSH cache table, never edit a database file.
  const cache = ctx.get('sessionProjectionCache')
  if (cache?.table) await cache.table.delete(id)
}

async function finish(ctx, files, source, target, atSeq) {
  await files.rewind(source, target, atSeq)
  await forget(ctx, source)
}

function quarantineJournal(path) {
  renameSync(path, `${path}.corrupt-${Date.now()}-${randomUUID().slice(0, 8)}`)
}

export async function recover(ctx, files, root) {
  const store = ctx.get('sessionPersistence')
  if (!store || !lstatSync(root, { throwIfNoEntry: false })) return
  requireState(realpathSync(root) === resolve(root), 'unsupported')
  for (const name of readdirSync(root)) {
    const path = join(root, name)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) continue
    // Leftover temp files from an interrupted atomic publication are never live records.
    if (name.endsWith('.tmp')) {
      if (stat.isFile() && stat.nlink === 1) unlinkSync(path)
      continue
    }
    if (!name.startsWith('swap-') || !name.endsWith('.json')) continue
    if (!stat.isFile() || stat.nlink !== 1) continue
    if (stat.size > 16384) { quarantineJournal(path); continue }
    let record
    try { record = JSON.parse(readFileSync(path, 'utf8')) } catch { quarantineJournal(path); continue }
    if (!validJournalRecord(record, name)) { quarantineJournal(path); continue }
    const { source, target, sourceCreated, created, atSeq, state } = record
    const old = await store.stat(source)
    const next = await store.stat(target)
    if (old?.header.createdAt === sourceCreated && old) {
      // The source was never removed. Discard only the exact temporary copy we
      // own, and only while it is neither open nor edited beyond our own writes.
      if (next) {
        if (next.header.createdAt !== created || next.header.origin !== 'rewind' ||
          ctx.get('sessions').get(target) || ctx.get('agents').get(target)) continue
        const handle = await ctx.get('sessionData').open(target, { mode: 'read' })
        let staged
        try { staged = await handle.readEvents() } finally { await handle.close?.() }
        const intact = state === 'staged'
          ? fingerprint(staged) === record.fingerprint
          : staged.length >= record.seedLength &&
            fingerprint(staged.slice(0, record.seedLength)) === record.seedFingerprint &&
            staged.slice(record.seedLength).every(e => e.type === 'session/end-seed')
        if (!intact) continue
        await eraseClosed(ctx, next.header, staged, () => {})
      }
      await forget(ctx, target)
    } else if (state === 'staged') {
      if (old || ctx.get('sessions').get(source) ||
        next?.header.createdAt !== created || next.header.origin !== 'rewind') continue
      await finish(ctx, files, source, target, atSeq)
    } else continue
    try { unlinkSync(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

async function prepare(ctx, id, source, seed, created, staged) {
  const { cwd, agentPreset } = source.header
  const inherited = seed.findLast(e => e.type === 'session/end-seed' && e.data.inherited)
  const data = await ctx.get('sessionData').create(id, {
    cwd, ...(agentPreset && { agentPreset }), isSeeded: Boolean(inherited),
    createdAt: created, origin: 'rewind',
  }, { seed, inheritedEventCount: inherited?.seq ?? 0 })
  try {
    const candidate = ctx.get('sessions').prepare(data, { mode: 'create' })
    const stagedEvents = await candidate.readEvents()
    await data.flush()
    await staged(candidate, stagedEvents)
  } finally { await data.close() }
  // Use the controller's regular preset + model resolution. It owns this
  // agent, so disabling Rewind later cannot close the user's conversation.
  const { agent } = await ctx.get('sessionController').resolveAgent(id)
  requireState(agent && agent.id === id && !agent.inbox.hasPending, 'unsupported')
  requireState(isDeepStrictEqual(await agent.session.readEvents(0, seed.length), seed), 'unsupported')
  const store = ctx.get('sessionPersistence')
  checkLog(store, await store.stat(id), agent.session.header)
  return agent
}

async function discardCandidate(ctx, id, seed) {
  const store = ctx.get('sessionPersistence')
  const agent = ctx.get('agents').get(id)
  const snapshot = await store.stat(id)
  if (!snapshot) return
  const data = agent?.session ?? await ctx.get('sessionData').open(id, { mode: 'read' })
  const events = await data.readEvents()
  // A user who selected the provisional conversation in another window owns
  // any work they added. In that case fail closed, never erase that activity.
  requireState(isDeepStrictEqual(events.slice(0, seed.length), seed) &&
    events.slice(seed.length).every(e => e.type === 'session/end-seed'), 'cleanup')
  if (agent) {
    await checkActivity(ctx, agent, events.length)
    const close = findDisposer(ctx, agent)
    requireState(close, 'cleanup')
    await close()
  }
  await eraseClosed(ctx, snapshot.header, events, () => {})
  await forget(ctx, id)
}

export async function replaceSession(ctx, { agent, events, point, files, root, restore, signal }) {
  const { session, id } = agent
  const registry = ctx.get('workspaceRegistry')
  const workspace = registry.list().find(w => w.sessionIds.includes(id))
  const target = `rewind-tmp-${randomUUID()}`
  const seed = retainedSeed(events, point, agent.model.current())
  const created = Date.now()
  const seq = events.length
  const close = findDisposer(ctx, agent)
  requireState(close && point.turns > 0, 'unsupported')
  const swap = createSwapJournal(root, session, target, created, point.atSeq, seed)
  let tx, next, warning, closing = false, reserved = false
  try {
    // Do not hold maintenance while awaiting the disposer: the loop waits for
    // maintenance to settle before it releases its persistence writer.
    let targetSeq
    await agent.runMaintenance(async maintenance => {
      checkIdle(ctx, agent, seq)
      requireState(await ctx.get('sessions').flush(session), 'failed')
      requireState(await canReplace(ctx, agent), 'unsupported')
      swap.reserve()
      reserved = true
      next = await prepare(ctx, target, session, seed, created, (_candidate, staged) => swap.stage(staged))
      targetSeq = next.session.seq
      if (workspace) {
        await workspace.attachSession(target)
        await workspace.insertSessionBefore(target, id)
      }
      if (registry.pinnedSessionIds.includes(id)) await registry.pinSession(target)
      requireState(await ctx.get('sessions').flush(next.session), 'failed')
      await checkActivity(ctx, next, targetSeq)
      checkIdle(ctx, agent, seq)
      maintenance.throwIfAborted()
      signal.throwIfAborted()
      if (restore) tx = await restore()
      maintenance.throwIfAborted()
    })
    await checkActivity(ctx, agent, seq)
    signal.throwIfAborted()
    checkIdle(ctx, next, targetSeq)
    checkIdle(ctx, agent, seq)
    closing = true
    await close()
    warning = await eraseClosed(ctx, session.header, events, () => {
      checkIdle(ctx, next, targetSeq)
      requireState(!registry.archivedSessionIds.includes(id))
      signal.throwIfAborted()
    })
  } catch (error) {
    const failures = []
    if (tx) await tx.rollback().catch(e => failures.push(e))
    if (closing && !ctx.get('agents').get(id)) {
      const result = await ctx.get('sessionController').resolveAgent(id).catch(() => null)
      // Never erase the only verified readable copy.
      requireState(result?.agent, 'cleanup')
    }
    if (reserved) await discardCandidate(ctx, target, seed).catch(e => failures.push(e))
    if (failures.length) throw failures.find(e => e.code === 'files-rollback') ?? Object.assign(new Error('cleanup'), { code: 'cleanup' })
    if (reserved) swap.remove()
    throw error
  }
  // Past this point the original no longer exists. Never roll back its file
  // changes or suggest retrying a destructive operation on a different id.
  try {
    await finish(ctx, files, id, target, point.atSeq)
    swap.remove()
  } catch { warning = true }
  return { sessionId: target, ...(warning && { notice: 'cleanup' }) }
}
