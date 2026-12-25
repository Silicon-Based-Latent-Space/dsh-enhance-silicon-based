/** In-memory, acknowledgeable relocation notices for the browser overlay. */

/**
 * @param {string} item
 * @returns {string}
 */
function signatureOf(item) {
  return JSON.stringify([
    item.outcome, item.from ?? '', item.to ?? '', item.code ?? '',
    Array.isArray(item.candidates) ? item.candidates : [],
  ])
}

export function createReports() {
  const items = []
  const lastByPath = new Map()
  let sequence = 0

  return {
    /**
     * Queue a notice once per distinct outcome for a path. Success still
     * notifies after an earlier failure because its signature differs.
     * @param {object} item
     */
    add(item) {
      if (!item || typeof item !== 'object') return null
      const signature = signatureOf(item)
      if (lastByPath.get(item.from) === signature) return null
      lastByPath.set(item.from, signature)
      const entry = {
        id: `relink-${Date.now().toString(36)}-${(++sequence).toString(36)}`,
        ...item,
      }
      items.push(entry)
      return entry
    },

    /** @returns {object[]} a shallow copy safe to serialize */
    list() {
      return items.map(item => ({ ...item, ...(Array.isArray(item.candidates) ? { candidates: [...item.candidates] } : {}) }))
    },

    /** @param {unknown[]} ids */
    ack(ids) {
      const wanted = new Set(ids.filter(id => typeof id === 'string'))
      let changed = 0
      for (let index = items.length - 1; index >= 0; index -= 1) {
        if (wanted.has(items[index].id)) {
          items.splice(index, 1)
          changed += 1
        }
      }
      return changed
    },
  }
}
