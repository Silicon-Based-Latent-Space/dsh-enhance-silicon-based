/** One open editor request at a time; the overlay is mounted for the plugin's lifetime. */
export function createRequestStore() {
  let current = null
  let seq = 0
  const listeners = new Set()

  function emit() {
    for (const listener of listeners) {
      try { listener() } catch { /* a subscriber cannot undo the request */ }
    }
  }

  return {
    open(target) {
      current = {
        seq: ++seq,
        workspaceId: target.workspaceId,
        path: target.path ?? '',
        displayTitle: target.displayTitle ?? '',
      }
      emit()
    },
    close() {
      if (current === null) return
      current = null
      emit()
    },
    getSnapshot() {
      return current
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
