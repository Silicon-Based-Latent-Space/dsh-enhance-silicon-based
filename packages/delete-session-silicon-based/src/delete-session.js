// Document-relative form of the Host route registered in index.js.
const DELETE_ROUTE = 'api/delete-session-silicon-based'
// Bounded wait so a hung Host cannot lock the modal forever. A timeout is
// reported as unconfirmed; the deletion request itself is never re-sent.
const DELETE_TIMEOUT_MS = 60_000

// Only display known local messages. Host errors may contain storage paths.
const REFUSALS = new Map([
  ['session-running', 'errorRunning'],
  ['session-locked', 'errorLocked'],
  ['activity-unavailable', 'errorActivity'],
  ['unsafe-path', 'errorPath'],
  ['not-found', 'errorMissing'],
  ['no-storage', 'errorStorage'],
  ['delete-in-progress', 'errorDeleting'],
])

export function createDeletionFlow(ctx, t) {
  // A live session can stay listed in memory even after its log is gone.
  const removed = new Set()
  const shownHere = (row) => (row?.retainedBy?.mainView ?? 0) > 0

  /** Prefer recent conversations over blank drafts, within this workspace only. */
  const leaveMainView = async (sessionId, sessions) => {
    const ui = ctx.get('uiWorkspace')
    const workspaces = ctx.get('workspaces')?.list.getSnapshot()
    if (!ui || !workspaces || workspaces.phase === 'pending' || workspaces.state === 'error') return false
    const home = workspaces.items.find(item => item.sessionIds.includes(sessionId))
    const row = sessions.byId[sessionId]
    const members = new Set(home ? home.sessionIds : workspaces.items.flatMap(item => item.sessionIds))
    const archived = new Set(workspaces.archivedSessionIds)
    let successor
    for (const id of sessions.ids) {
      const candidate = sessions.byId[id]
      if (!candidate || id === sessionId || archived.has(id) || removed.has(id)) continue
      if (candidate.origin === 'subagent' || candidate.origin === 'side') continue
      if (home ? !members.has(id) : members.has(id) || candidate.cwd !== row.cwd) continue
      if (!successor || (successor.blank && !candidate.blank) ||
          (candidate.blank === successor.blank && candidate.updatedAt > successor.updatedAt)) successor = candidate
    }
    if (successor) {
      await ui.openSession(successor.id)
    } else if (home && !row.blank) {
      await ui.openWorkspace(home.workspaceId)
    } else {
      // openWorkspace can reuse the very blank being deleted. Request a distinct one.
      const id = await ctx.sessions.create(home ? { workspaceId: home.workspaceId } : { cwd: row.cwd })
      if (id === sessionId || !shownHere(ctx.sessions.list.getSnapshot().byId[sessionId])) return false
      await ui.openSession(id)
    }
    return true
  }

  // A slow list refresh must not hold the user in a disabled confirmation dialog.
  const refreshList = async (sessionId, unsynced) => {
    try {
      await ctx.sessions.refresh()
      if (!ctx.sessions.list.getSnapshot().byId[sessionId]) removed.delete(sessionId)
    } catch {
      if (!unsynced) ctx.contextMenus.notify(t('refreshFailed'))
    }
  }

  const unconfirmed = () => ({ result: { title: 'unconfirmed', text: t('errorUnknown') } })
  const removeSession = async (sessionId) => {
    const sessions = ctx.sessions.list.getSnapshot()
    const row = sessions.byId[sessionId]
    if (!row || !sessions.ids.includes(sessionId) || removed.has(sessionId)) return { error: 'errorMissing' }
    if (row.running) return { error: 'errorRunning' }
    if (shownHere(row)) {
      try {
        if (!await leaveMainView(sessionId, sessions)) return { error: 'errorSwitch' }
        // A superseded openWorkspace can resolve without changing the selection.
        const current = ctx.sessions.list.getSnapshot().byId[sessionId]
        if (!current || shownHere(current)) return { error: 'errorSwitch' }
        if (current.running) return { error: 'errorRunning' }
      } catch {
        return { error: 'errorSwitch' }
      }
    }
    let payload
    const controller = new AbortController()
    let timer
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error('delete timed out'))
        }, DELETE_TIMEOUT_MS)
      })
      const exchange = (async () => {
        const response = await fetch(DELETE_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dsh-delete-session': '1' },
          body: JSON.stringify({ sessionId }),
          signal: controller.signal,
        })
        return { response, body: await response.json() }
      })()
      const settled = await Promise.race([exchange, timeout])
      payload = settled.body
      if (payload?.ok !== settled.response.ok) return unconfirmed()
      if (!settled.response.ok) return { error: REFUSALS.get(payload.code) ?? 'failed' }
    } catch {
      return unconfirmed()
    } finally {
      clearTimeout(timer)
      controller.abort()
    }

    // The delete is final. Refresh and cleanup problems must never offer a retry.
    removed.add(sessionId)
    const unsynced = payload.open === true && payload.archived === false
    void refreshList(sessionId, unsynced)
    const notices = []
    if (payload.cleanupPending === true) notices.push(t('cleanupPending'))
    if (unsynced) notices.push(t('unsynced'))
    return notices.length ? { result: { title: 'deleted', text: notices.join(' ') } } : null
  }

  return { removeSession, isRemoved: sessionId => removed.has(sessionId) }
}
