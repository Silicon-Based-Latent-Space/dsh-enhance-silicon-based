// Relative so the desktop webview and the web app use the same handler.
const URL = 'api/subagents-silicon-based/templates'

export const PERMISSIONS = ['workspace-write', 'auto-review', 'danger-full-access']

/** Editor draft that outlives panel/tab mounts and clears explicitly. */
export function createDraftStore() {
  let value = null
  const listeners = new Set()
  const publish = () => { for (const notify of listeners) notify() }
  return {
    getSnapshot: () => value,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(next) { value = next; publish() },
    clear() { value = null; publish() },
    dispose() { value = null; listeners.clear() },
  }
}

export function createTemplateStore(request = (...args) => fetch(...args)) {
  const initial = { status: 'idle', items: [], saving: false }
  let snapshot = initial
  let generation = 0
  const listeners = new Set()
  function publish(next) {
    snapshot = next
    for (const fn of listeners) fn()
  }

  async function call(body) {
    const response = await request(URL, body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    } : { method: 'GET' })
    const data = await response.json()
    if (!response.ok || data?.ok !== true) {
      throw Object.assign(new Error('Template request failed'), {
        code: data?.code,
        rejected: Boolean(data?.code),
      })
    }
    return data
  }

  async function load() {
    if (snapshot.saving) return
    const current = ++generation
    publish({ ...snapshot, status: 'loading' })
    try {
      const { items } = await call()
      if (!Array.isArray(items)) throw new Error('Invalid template list')
      if (current === generation) publish({ ...snapshot, status: 'ready', items })
    } catch {
      if (current === generation) publish({ ...snapshot, status: 'error' })
    }
  }

  async function verifyRemoved(id) {
    if (snapshot.saving) throw new Error('Template write already pending')
    const current = ++generation
    const previous = snapshot
    publish({ ...snapshot, saving: true })
    try {
      const { items } = await call()
      if (!Array.isArray(items)) throw new Error('Invalid template list')
      if (current !== generation) return { removed: false }
      publish({ status: 'ready', items, saving: false })
      return { removed: !items.some(entry => entry.id === id) }
    } catch (error) {
      if (current === generation) publish(previous)
      throw Object.assign(new Error('Template delete could not be confirmed'), { code: 'recheck-failed', cause: error })
    }
  }

  async function write(body) {
    if (snapshot.saving) throw new Error('Template write already pending')
    // A slower GET must never roll back a completed POST. Use the returned
    // record directly so a failed reread cannot make a create look unsaved.
    const current = ++generation
    const previous = snapshot
    publish({ ...snapshot, saving: true })
    let reconciled = false
    try {
      const { item } = await call(body)
      if (current !== generation) return
      const items = previous.items.filter(entry => entry.id !== body.id)
      if (body.action !== 'remove') {
        const index = previous.items.findIndex(entry => entry.id === item.id)
        items.splice(index < 0 ? items.length : index, 0, item)
      }
      publish({ status: 'ready', items, saving: false })
    } catch (error) {
      if (current !== generation) throw error
      if (body.action === 'remove' && !error?.rejected) {
        try {
          const { items } = await call()
          if (!Array.isArray(items)) throw new Error('Invalid template list')
          if (current !== generation) return
          publish({ status: 'ready', items, saving: false })
          reconciled = true
          if (!items.some(entry => entry.id === body.id)) return { reconciled: 'removed' }
          throw error
        } catch (recheckError) {
          if (reconciled) throw recheckError
          if (current === generation) publish(previous)
          throw Object.assign(new Error('Template delete could not be confirmed'), { code: 'recheck-failed', cause: recheckError })
        }
      }
      publish(previous)
      throw error
    } finally {
      if (current === generation && !reconciled && previous.status !== 'ready') void load()
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    load,
    verifyRemoved,
    reset() { generation++; publish(initial) },
    dispose() { generation++; listeners.clear() },
    create: input => write({ action: 'create', input }),
    update: (id, input) => write({ action: 'update', id, input }),
    remove: id => write({ action: 'remove', id }),
  }
}
