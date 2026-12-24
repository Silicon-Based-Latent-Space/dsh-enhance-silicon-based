import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileDiff } from './files-diff.js'
import { directory, localPath, replace, snapshot } from './files-io.js'
import { digest, fileError, openStore } from './files-store.js'

function owner(ctx, exec) {
  if (exec?.host !== undefined) return
  let session = exec?.agent?.session
  const visited = new Set()
  while (session?.header.origin === 'subagent' || session?.header.delegationDepth > 0) {
    if (visited.has(session.id) || !session.header.parentSession) return
    visited.add(session.id)
    session = ctx.sessions.get(session.header.parentSession)
  }
  return session
}

// Preserve the first basis and final effect. A break in the intervening chain
// means an external editor (or a different Session) also changed this path.
function collapse(rows) {
  const net = new Map()
  for (const row of rows) {
    const prior = net.get(row.path)
    if (!prior) net.set(row.path, { ...row, conflict: false })
    else {
      prior.conflict ||= prior.dst !== row.src
      prior.dst = row.dst
    }
  }
  return [...net.values()].filter(row => row.src !== row.dst || row.conflict)
}

// Git summaries include concurrent user edits. They can warn about missing
// coverage, but are never a source of bytes or permission to revert a path.
async function coverage(ctx, session, cutoff, rows, events) {
  const names = new Set()
  const empty = { untracked: false, untrackedFiles: [] }
  if (!session?.header?.cwd) return empty
  let untracked = false
  let start = cutoff + 1
  try {
    const changes = ctx.get('workspaceChanges')
    const cwd = directory(ctx, session)
    const history = events ?? await session.readEvents?.(start) ?? []
    for (const event of history) {
      if (event.seq <= cutoff) continue
      if (event.type === 'turn/start') start = event.seq
      if (event.type === 'tool/call' && event.data.name === 'bash') untracked = true
      if (event.type !== 'workspace/changes') continue
      const summary = changes?.summary(session.id, event.seq)
      if (!summary || summary.cwd !== cwd) {
        untracked = true
        continue
      }
      const recorded = new Set(rows.filter(row => row.seq >= start && row.seq <= event.seq).map(row => row.path))
      if (summary.total > summary.files.length) untracked = true
      for (const file of summary.files) {
        const name = relative(cwd, resolve(cwd, file.path))
        if (!name || isAbsolute(name) || name === '..' || name.startsWith(`..${sep}`) || recorded.has(name)) continue
        untracked = true
        if (names.size < 50) names.add(name)
      }
    }
  } catch { untracked = true }
  return { untracked, untrackedFiles: [...names] }
}

// Single source of truth for restore eligibility; replace() still rechecks
// sandbox policy and file versions per path under TOCTOU protection.
export function checkRestorePlan(view, token, skipConflicts, policy) {
  if (!token || token !== view.token) throw fileError('files-stale')
  if (view.files.some(file => file.conflict) && skipConflicts !== true) throw fileError('files-conflict')
  if (!view.changes.length || policy?.mode === 'read-only') throw fileError('files-unavailable')
}

/** Local, content-addressed history shared by the message preview and restore operations. */
export function createFileHistory(ctx, { root, settings }) {
  let db
  const store = () => db ??= openStore(root, settings)
  const tracking = () => {
    const { enabled, trackFiles } = settings()
    return enabled !== false && trackFiles !== false
  }
  const pending = new WeakMap()
  const points = new WeakMap()
  const broken = new Set()
  const transactions = new Map()
  let tail = Promise.resolve()
  const queue = work => {
    const result = tail.then(work)
    tail = result.catch(() => {})
    return result
  }
  const miss = ({ session, seq }) => {
    try { store().missing(session, seq) } catch { broken.add(session) }
  }
  ctx.effect(() => async () => {
    await tail
    db?.close()
  })

  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start' || (event.type === 'user/message' && event.data.source?.kind === 'user')) {
      points.set(session, event.seq)
    }
  })
  for (const action of ['write', 'edit', 'delete']) {
    ctx.on(`fs/${action}-intent`, async (target, exec, next) => {
      const guard = await next()
      // Intent observers never change policy or fail the caller's mutation.
      try {
        const session = owner(ctx, exec)
        if (!session || !Number.isSafeInteger(session.seq)) return guard
        const cwd = directory(ctx, session)
        const path = localPath(ctx, root, cwd, target)
        const row = { session: session.id, seq: session.seq, point: points.get(session) ?? session.seq, cwd, path }
        let entries = pending.get(exec)
        if (!entries) pending.set(exec, entries = new Map())
        const entry = { row }
        entries.set(target.targetKey, entry)
        if (tracking()) {
          await queue(async () => {
            const before = await snapshot(ctx, root, cwd, path)
            if (guard?.version && guard.version !== before.version) return
            if (guard?.kind === 'createIfAbsent' && before.key !== null) return
            entry.before = before
          })
        }
      } catch { /* Failed captures are counted only when the tool confirms a mutation. */ }
      return guard
    }, { prepend: true })
  }
  // Each committed patch target has its own authoritative observation, even
  // if a later hunk fails. A read or a rejected intent creates no checkpoint.
  ctx.on('fs/observed', (target, observation, exec) => {
    const entries = pending.get(exec)
    const entry = entries?.get(target.targetKey)
    if (!entry) return
    entries.delete(target.targetKey)
    const { row, before } = entry
    void queue(async () => {
      try {
        if (!before || !tracking()) return miss(row)
        const after = await snapshot(ctx, root, row.cwd, row.path)
        if (observation.kind === 'absent' ? after.key !== null : !after.version || after.version !== observation.version) {
          return miss(row)
        }
        if (before.key !== after.key) store().record(row, before, after)
      } catch { miss(row) }
    })
  })
  // The observation event itself is synchronous. Finish its disk read before
  // releasing the tool, so an edit immediately after completion stays external.
  ctx.on('tools/post-execute', async (exec, _result, next) => {
    if (pending.has(exec)) await tail
    return next()
  })
  ctx.on('tools/result', exec => { pending.delete(exec) })

  const rollback = async (id, session) => {
    const journal = store().pending(id)
    if (!journal) return
    let failed = false
    for (const row of JSON.parse(journal.plan).slice(0, journal.attempted).reverse()) {
      try { await replace(ctx, root, session, store(), row, true) } catch { failed = true }
    }
    if (failed) throw fileError('files-rollback')
    store().finish(id)
  }

  const plan = async (id, cutoff, session) => {
    if (transactions.has(id)) throw fileError('files-stale')
    if (broken.has(id) || !Number.isSafeInteger(cutoff) || cutoff < -1) throw fileError('files-unavailable')
    const empty = { files: [], token: '', incomplete: false, changes: [] }
    if (store().pending(id)) {
      if (session?.id !== id) throw fileError('files-rollback')
      await rollback(id, session)
    }
    if (!tracking()) return empty
    const history = store().history(id, cutoff)
    if (!history.rows.length) return { ...empty, incomplete: history.incomplete }
    if (session?.id !== id) throw fileError('files-unavailable')
    const cwd = directory(ctx, session)
    if (history.incomplete || history.rows.some(row => row.cwd !== cwd)) return { ...empty, incomplete: true }
    const changes = []
    const files = []
    const fingerprints = []
    let budget = 256 * 1024
    for (const row of collapse(history.rows)) {
      const { path, src, dst } = row
      let current
      try { current = await snapshot(ctx, root, cwd, path) } catch { /* An unsafe path is always a conflict. */ }
      const conflict = row.conflict || !current || current.key !== dst
      const kind = src === null ? 'add' : dst === null ? 'delete' : 'modify'
      const diff = fileDiff(store().read(src), store().read(dst), Math.max(0, Math.min(budget, 32768)))
      budget -= diff.diff.length
      files.push({ path, kind, conflict, ...diff })
      fingerprints.push([row.id, path, src, dst, current?.key, current?.version, conflict])
      if (!conflict) changes.push(row)
    }
    const token = digest(JSON.stringify([id, cutoff, cwd, fingerprints]))
    return { files, changes, token, incomplete: false, rows: history.rows }
  }

  const restore = (id, cutoff, token, skipConflicts = false, session = ctx.sessions.get(id)) => queue(async () => {
    const view = await plan(id, cutoff, session)
    checkRestorePlan(view, token, skipConflicts, ctx.get('sandboxPolicy')?.resolve({ session }))
    const storage = store()
    storage.begin(id, cutoff, view.changes)
    const transaction = Symbol()
    transactions.set(id, transaction)
    try {
      for (const [i, row] of view.changes.entries()) {
        storage.attempting(id, i + 1)
        await replace(ctx, root, session, storage, row)
      }
    } catch (error) {
      transactions.delete(id)
      await rollback(id, session)
      if (error.code === 'files-stale') throw error
      throw fileError('files-failed')
    }
    const seq = session.seq
    // File-only restores are themselves changes. Recording their inverse makes
    // a second restore across this point follow the same continuity checks.
    const inverse = view.changes.map(row => ({ ...row, seq, point: seq, src: row.dst, dst: row.src }))
    const finish = commit => queue(async () => {
      if (transactions.get(id) !== transaction) return
      try {
        if (!commit) return await rollback(id, session)
        try { storage.finish(id, inverse) } catch {
          await rollback(id, session)
          throw fileError('files-failed')
        }
      } finally { transactions.delete(id) }
    })
    return { rollback: () => finish(false), commit: () => finish(true) }
  })

  return {
    preview: (id, cutoff, session = ctx.sessions.get(id), events) => queue(async () => {
      const { files, token, incomplete, rows = [] } = await plan(id, cutoff, session)
      const warning = tracking() ? await coverage(ctx, session, cutoff, rows, events) : {}
      return { files, token, incomplete, ...warning }
    }),
    // Read-only eligibility check shared with restore(); safe to run before stopJobs.
    preflight: (id, cutoff, token, skipConflicts = false, session = ctx.sessions.get(id)) => queue(async () => {
      const view = await plan(id, cutoff, session)
      checkRestorePlan(view, token, skipConflicts, ctx.get('sandboxPolicy')?.resolve({ session }))
    }),
    restore,
    rewind: (source, target, cutoff) => queue(() => {
      if (!source || !target || !Number.isSafeInteger(cutoff) || cutoff < -1) throw fileError('files-unavailable')
      store().rewind(source, target, cutoff)
      transactions.delete(source)
    }),
  }
}
