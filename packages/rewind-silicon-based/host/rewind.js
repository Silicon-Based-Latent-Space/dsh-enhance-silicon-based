import { randomUUID } from 'node:crypto'
import { locate, requireState } from './boundary.js'
import { canReplace, checkActivity, checkIdle, recover, replaceSession, stopJobs } from './session.js'

const modes = ['conversation', 'both']
const errors = new Set(['invalid', 'disabled', 'busy', 'stale', 'not-found', 'unsupported', 'cleanup', 'recoveryPending',
  'files-stale', 'files-conflict', 'files-unavailable', 'files-failed', 'files-rollback'])

function validate(input) {
  const id = s => typeof s === 'string' && s.length > 0 && s.length < 512 && !/[\0-\x1f]/.test(s)
  requireState(id(input?.sessionId) && id(input.messageId), 'invalid')
  if (input.action === 'preview') return
  requireState(input.action === 'apply' && modes.includes(input.mode) && id(input.token) &&
    (input.skipConflicts === undefined || typeof input.skipConflicts === 'boolean'), 'invalid')
}

export function createRewind(ctx, { settings, files, root, ops = {} }) {
  const sessionOps = { canReplace, checkActivity, stopJobs, replaceSession, ...ops }
  const previews = new Map()
  let working = false
  const startRecovery = () => recover(ctx, files, root).then(() => true, () => false)
  let startup = startRecovery()
  const run = async (input, signal = new AbortController().signal) => {
    validate(input)
    const { sessionId, messageId, mode, token } = input
    const config = settings()
    requireState(config.enabled && config.showButton, 'disabled')
    const preview = input.action === 'preview'
    const ticket = previews.get(token)
    if (!preview) {
      previews.delete(token)
      requireState(ticket?.id === sessionId && ticket.messageId === messageId && ticket.expires > Date.now() &&
        ticket.config === JSON.stringify(config))
    }
    // The working lock covers recovery too. Report a failed attempt once and
    // retry only on the next preview, never by replaying an apply request.
    if (!startup) {
      signal.throwIfAborted()
      requireState(preview && ctx.get('sessionPersistence'), 'recoveryPending')
      startup = startRecovery()
    }
    const recovered = await startup
    if (!recovered) startup = undefined
    requireState(recovered, 'recoveryPending')
    signal.throwIfAborted()
    const live = ctx.get('agents').get(sessionId)
    const header = live?.session.header ?? (await ctx.get('sessionPersistence')?.stat(sessionId))?.header
    requireState(header?.id === sessionId, 'not-found')
    requireState(!header.delegationDepth && !['subagent', 'side'].includes(header.origin) &&
      !ctx.get('workspaceRegistry').archivedSessionIds.includes(sessionId), 'unsupported')
    const agent = live ?? (await ctx.get('sessionController').resolveAgent(sessionId))?.agent
    requireState(agent?.id === sessionId, 'not-found')
    const { session } = agent
    let seq = session.seq
    if (!preview) requireState(ticket.session.deref() === session && ticket.seq === seq)
    requireState(!agent.phase || agent.phase.kind === 'idle', 'busy')
    const active = await sessionOps.checkActivity(ctx, agent, seq, true)
    let events = await session.readEvents()
    let point = locate(events, messageId)
    checkIdle(ctx, agent, seq)
    signal.throwIfAborted()
    if (preview) {
      const data = await files.preview(sessionId, point.atSeq, session, events).catch(error => {
        if (error.code === 'files-rollback' || error.code === 'files-stale') throw error
        return { files: [], incomplete: true }
      })
      const { token: fileToken, ...view } = data
      const canRewind = point.turns > 0 && await sessionOps.canReplace(ctx, agent)
      checkIdle(ctx, agent, seq)
      const key = randomUUID()
      if (previews.size >= 100) previews.delete(previews.keys().next().value)
      previews.set(key, { session: new WeakRef(session), seq, id: sessionId, messageId,
        fileToken, canRewind, expires: Date.now() + 300000, config: JSON.stringify(config) })
      const { role, text, hasAttachments, turns } = point
      return { preview: { ...view, role, text: text.slice(0, 1000), turns, hasAttachments,
        canRewind, token: key,
        jobs: active.flatMap(entry => entry.items ?? []).map(item => ({ id: item.id, label: item.label })) } }
    }
    // Finish every non-destructive check (including file restore eligibility)
    // before killing background jobs, which cannot be undone on rollback.
    requireState(ticket.canRewind && point.turns > 0, 'unsupported')
    if (mode === 'both') {
      requireState(config.trackFiles && ticket.fileToken, 'files-unavailable')
      await files.preflight(sessionId, point.atSeq, ticket.fileToken, input.skipConflicts, session)
    }
    signal.throwIfAborted()
    checkIdle(ctx, agent, seq)
    if (active.length) {
      await sessionOps.stopJobs(ctx, sessionId, signal)
      seq = session.seq
      signal.throwIfAborted()
      events = await session.readEvents()
      point = locate(events, messageId)
      checkIdle(ctx, agent, seq)
    }
    const restore = () => {
      requireState(config.trackFiles && ticket.fileToken, 'files-unavailable')
      return files.restore(sessionId, point.atSeq, ticket.fileToken, input.skipConflicts, session)
    }
    const result = await sessionOps.replaceSession(ctx, { agent, events, point, root, files, signal,
      restore: mode === 'both' ? restore : undefined })
    if (config.refill && point.role === 'user') result.draft = point.text
    return result
  }
  // Sessions can share the same local workspace. Serialize apply and preview
  // to avoid interleaving a second operation with a partial file restore.
  return async (input, signal) => {
    requireState(!working, 'busy')
    working = true
    try { return await run(input, signal) } finally { working = false }
  }
}

export function route(run) {
  const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
  return {
    path: '/api/rewind-silicon-based', methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        requireState(request.method === 'POST' && request.headers.get('x-dsh-rewind') === '1' &&
          request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json', 'invalid')
        const raw = await request.text()
        requireState(raw.length <= 16384, 'invalid')
        let body
        try { body = JSON.parse(raw) } catch { return json(400, { ok: false, code: 'invalid' }) }
        return json(200, { ok: true, ...await run(body, request.signal) })
      } catch (error) {
        const code = errors.has(error?.code) ? error.code : 'failed'
        return json(code === 'invalid' ? 400 : 409, { ok: false, code })
      }
    },
  }
}
