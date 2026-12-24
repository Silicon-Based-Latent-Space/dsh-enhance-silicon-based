export const OPENUI_SOURCE_VIEW_LIMIT = 200

/**
 * Bounded source-view store. Holds only `true` entries (absence means rendered
 * view), stored in an insertion-ordered Map with least-recently-inserted eviction
 * above `limit`. Keys are block-instance scoped (`React.useId()`) or reply scoped
 * (fallback for callers without a DOM node), never full source code strings.
 */
export function createSourceViewStore(limit = OPENUI_SOURCE_VIEW_LIMIT) {
  const entries = new Map()
  const listeners = new Set()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  const touchTrue = (key) => {
    entries.delete(key)
    entries.set(key, true)
  }
  const trim = () => {
    while (entries.size > limit) {
      const oldest = entries.keys().next().value
      entries.delete(oldest)
    }
  }

  const get = (key) => entries.get(key) === true
  return {
    get size() { return entries.size },
    keys: () => [...entries.keys()],
    has: (key) => entries.has(key),
    get,
    set(key, show) {
      if (typeof key !== 'string' || !key) return
      const next = Boolean(show)
      const changed = get(key) !== next
      if (next) {
        touchTrue(key)
        trim()
      } else entries.delete(key)
      if (changed) emit()
    },
    setMany(pairs) {
      let changed = false
      for (const [key, show] of pairs) {
        if (typeof key !== 'string' || !key) continue
        const next = Boolean(show)
        if (get(key) !== next) changed = true
        if (next) touchTrue(key)
        else entries.delete(key)
      }
      trim()
      if (changed) emit()
    },
    delete(key) {
      if (!entries.has(key)) return
      entries.delete(key)
      emit()
    },
    clear() {
      const had = entries.size > 0
      entries.clear()
      if (had) emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export function openUiBlockSourceKey(sessionId, instanceId) {
  return `${sessionId || 'local'}\u0000instance:${instanceId}`
}

export function openUiReplySourceKey(sessionId, messageId) {
  return `${sessionId || 'local'}\u0000message:${messageId}`
}

export function createSourceViewRegistry(store, limit = OPENUI_SOURCE_VIEW_LIMIT) {
  const mounted = new Map()
  return {
    track(record) {
      mounted.delete(record.key)
      mounted.set(record.key, record)
      while (mounted.size > limit) mounted.delete(mounted.keys().next().value)
      return () => {
        if (mounted.get(record.key) === record) mounted.delete(record.key)
      }
    },
    /**
     * Target only the mounted blocks of one reply: matched by session, turn
     * attribute (from the transcript DOM row when present), and the reply's
     * ordered OpenUI `codes` multiset — never by code alone across replies.
     * Falls back to a per-message reply key when no matching instance exists.
     */
    targetsForReply(sessionId, turn, codes, messageId) {
      const session = sessionId || ''
      const turnText = turn == null ? null : String(turn)
      const pool = [...mounted.values()].filter((record) => record.sessionId === session
        && (turnText === null || record.turn === turnText || record.turn === null))
      const used = new Set()
      const claimed = []
      for (const code of codes) {
        const found = pool.find((record) => !used.has(record) && record.code === code)
        if (found) { used.add(found); claimed.push(found.key) }
      }
      const replyKey = openUiReplySourceKey(sessionId, messageId)
      return { instanceKeys: claimed, replyKey }
    },
    clearMounted() {
      mounted.clear()
    },
  }
}
