import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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

export async function stopJobs(ctx, sessionId) {
  await ctx.parallel('workspace/session-stop', { sessionId })
  const jobs = ctx.get('jobs')
  if (jobs) {
    for (const job of jobs.list(sessionId)) {
      if (job.owner === sessionId && (job.status === 'running' || job.status === 'stopping')) {
        await jobs.wait(job.id, 30_000, sessionId)
      }
    }
  }
  const active = await ctx.waterfall('workspace/session-activity', { sessionId }, async () => [])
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

// Bind recovery to the exact data we wrote, without storing a transcript.
function journal(root, old, next, atSeq, staged) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  requireState(realpathSync(root) === resolve(root), 'unsupported')
  const path = join(root, `swap-${next.id}.json`)
  const record = { source: old.id, sourceCreated: old.header.createdAt, target: next.id,
    created: next.header.createdAt, atSeq, fingerprint: fingerprint(staged) }
  writeFileSync(path, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true })
  return () => unlinkSync(path)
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

export async function recover(ctx, files, root) {
  const store = ctx.get('sessionPersistence')
  if (!store || !lstatSync(root, { throwIfNoEntry: false })) return
  requireState(realpathSync(root) === resolve(root), 'unsupported')
  for (const name of readdirSync(root)) {
    if (!/^swap-session-[a-f0-9-]{36}\.json$/.test(name)) continue
    const path = join(root, name)
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) continue
    let record
    try { record = JSON.parse(readFileSync(path, 'utf8')) } catch { continue }
    const { source, target, sourceCreated, created, atSeq } = record ?? {}
    if (`swap-${target}.json` !== name || source === target || !source || typeof source !== 'string' ||
      !Number.isSafeInteger(atSeq) || atSeq < -1 || !Number.isSafeInteger(created)) continue
    const old = await store.stat(source)
    const next = await store.stat(target)
    if (old?.header.createdAt === sourceCreated && old) {
      // The source was never removed. Discard only the exact unused temporary
      // copy. A published copy with further edits is deliberately left alone.
      if (next) {
        if (next.header.createdAt !== created || ctx.get('sessions').get(target)) continue
        const staged = await (await ctx.get('sessionData').open(target, { mode: 'read' })).readEvents()
        if (fingerprint(staged) !== record.fingerprint) continue
        await eraseClosed(ctx, next.header, staged, () => {})
      }
      await forget(ctx, target)
    } else {
      if (old || ctx.get('sessions').get(source) || next?.header.createdAt !== created) continue
      await finish(ctx, files, source, target, atSeq)
    }
    unlinkSync(path)
  }
}

async function prepare(ctx, id, source, seed, staged) {
  const { cwd, agentPreset } = source.header
  const inherited = seed.findLast(e => e.type === 'session/end-seed' && e.data.inherited)
  const data = await ctx.get('sessionData').create(id, {
    cwd, ...(agentPreset && { agentPreset }), isSeeded: Boolean(inherited),
  }, { seed, inheritedEventCount: inherited?.seq ?? 0 })
  try {
    const candidate = ctx.get('sessions').prepare(data, { mode: 'create' })
    staged(candidate, await candidate.readEvents())
    await data.flush()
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
  const target = `session-${randomUUID()}`
  const seed = retainedSeed(events, point, agent.model.current())
  const seq = events.length
  const close = findDisposer(ctx, agent)
  requireState(close && point.turns > 0, 'unsupported')
  let tx, done, next, warning, closing = false
  try {
    // Do not hold maintenance while awaiting the disposer: the loop waits for
    // maintenance to settle before it releases its persistence writer.
    let targetSeq
    await agent.runMaintenance(async maintenance => {
      checkIdle(ctx, agent, seq)
      requireState(await ctx.get('sessions').flush(session), 'failed')
      requireState(await canReplace(ctx, agent), 'unsupported')
      next = await prepare(ctx, target, session, seed, (candidate, staged) => {
        done = journal(root, session, candidate, point.atSeq, staged)
      })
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
    if (done) await discardCandidate(ctx, target, seed).catch(e => failures.push(e))
    if (failures.length) throw failures.find(e => e.code === 'files-rollback') ?? Object.assign(new Error('cleanup'), { code: 'cleanup' })
    done?.()
    throw error
  }
  // Past this point the original no longer exists. Never roll back its file
  // changes or suggest retrying a destructive operation on a different id.
  try {
    await finish(ctx, files, id, target, point.atSeq)
    done()
  } catch { warning = true }
  return { sessionId: target, ...(warning && { notice: 'cleanup' }) }
}
