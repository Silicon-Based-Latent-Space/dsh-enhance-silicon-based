import { dirname } from 'node:path'
import { DeleteError, unavailable, unsafePath } from './errors.js'
import { cleanupGenerations, commitLogDeletion, inspectFiles, sessionLog } from './session-logs.js'

async function requireIdle(ctx, sessionId) {
  let activity
  try {
    activity = await ctx.waterfall('workspace/session-activity', { sessionId }, async () => [])
  } catch {
    throw unavailable()
  }
  const agents = ctx.get('agents')
  if (!Array.isArray(activity) || !agents) throw unavailable()
  const agent = agents.get(sessionId)
  if (activity.length || agent?.status === 'running' || agent?.inbox?.hasPending ||
      agent?.inbox?.nextTurn?.length || agent?.inbox?.nextStep?.length) {
    throw new DeleteError('This session still has work in progress.', 409, 'session-running')
  }
  if (agent && (agent.status !== 'idle' || !agent.inbox)) throw unavailable()
  return agent
}

/**
 * Take a removed-but-live Session out of the list. The Host lists live
 * Sessions from memory, so the row survives a filesystem removal until the
 * process restarts; archiving hides it now and the next launch simply has
 * nothing left to list. Best effort: a registry that refuses only leaves the
 * row in place.
 * @param {object} ctx - Host context carrying the Workspace registry.
 * @param {string} sessionId - the removed Session.
 * @returns {Promise<boolean>} whether the Session is now archived.
 */
async function archiveRemoved(ctx, sessionId) {
  try {
    await ctx.get('workspaceRegistry').archiveSession(sessionId)
    return true
  } catch {
    return false
  }
}

export async function deleteSession(ctx, sessionId) {
  const agent = await requireIdle(ctx, sessionId)
  if (!agent) return removeLogs(ctx, sessionId)
  // A maintenance job can own the driver even when public status is idle.
  // Only a synchronous refusal means we failed to reserve the idle phase.
  if (typeof agent.runMaintenance !== 'function') throw unavailable()
  try {
    return agent.runMaintenance(signal => removeLogs(ctx, sessionId, agent, signal))
  } catch {
    throw new DeleteError('The session is busy.', 409, 'session-running')
  }
}

async function removeLogs(ctx, sessionId, agent, signal) {
  const persistence = ctx.get('sessionPersistence')
  if (!persistence) throw new DeleteError('Session storage is unavailable.', 503, 'no-storage')
  const sessions = ctx.get('sessions')
  if (!sessions) throw unavailable()
  const live = sessions.get(sessionId)
  if (agent && agent.session !== live) throw unavailable()
  const seq = live?.seq
  const snapshot = await persistence.stat(sessionId)
  // A fresh blank session has a header but no path until its first flush.
  const pending = live && snapshot?.header?.id === sessionId && !snapshot.location
  const first = pending ? undefined : sessionLog(persistence, snapshot, sessionId)
  if (first) inspectFiles(first)

  // A live session already owns its writer. For a cold session, let DSH
  // acquire the process and OS locks and keep them until the main log is gone.
  let writer
  let closeFailed = false
  let log
  try {
    if (live) {
      if (!await sessions.flush(live)) throw unavailable()
    } else {
      writer = await persistence.open(sessionId, 'write')
    }
    // A write open can publish a newer generation in this same directory.
    const latest = await persistence.stat(sessionId)
    log = sessionLog(persistence, latest, sessionId)
    const dir = dirname(log)
    if (first && dir !== dirname(first)) throw unsafePath()
    const current = await requireIdle(ctx, sessionId)
    if (signal?.aborted || agent !== current || sessions.get(sessionId) !== live || live?.seq !== seq ||
        ctx.get('sessionPersistence')?.identity !== persistence.identity) throw unavailable()

    // No event-loop gap between the final check and unlinking the current
    // log. The main log is the single commit point: older generations are
    // never deleted first, so a failed commit changes nothing on disk.
    commitLogDeletion(log)
  } finally {
    if (writer) {
      // Close (drain + lease release) immediately after the commit attempt,
      // never deferred behind cleanup and never unlinked while held.
      try { await writer.close() } catch { closeFailed = true }
    }
  }
  const cleaned = cleanupGenerations(log)
  const cleanupPending = closeFailed || !cleaned
  const archived = live ? await archiveRemoved(ctx, sessionId) : false
  return { ok: true, open: Boolean(live), archived, cleanupPending }
}
