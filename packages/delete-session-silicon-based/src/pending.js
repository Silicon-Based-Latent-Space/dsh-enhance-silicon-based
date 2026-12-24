/** Keep the target and submission guard together, even if the overlay remounts. */
export function createPendingStore(removeSession) {
  let value = null
  const listeners = new Set()
  const set = (next) => {
    value = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    request(next) { if (value === null) set(next) },
    dismiss(request) {
      // Closing the local view of an unconfirmed result never touches Host state.
      if (value === request && (!request.busy || request.result?.title === 'unconfirmed')) set(null)
    },
    async confirm(request) {
      if (value !== request || request.busy || request.result) return
      const inflight = { ...request, busy: true, error: null }
      set(inflight)
      const next = await removeSession(request.sessionId).catch(() => ({ error: 'failed' }))
      // A late answer must not reopen a dialog the user already closed.
      if (value !== inflight) return
      set(next ? { ...inflight, busy: false, error: null, ...next } : null)
    },
  }
}
