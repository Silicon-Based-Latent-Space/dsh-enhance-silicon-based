// The settings page reads the same Host-generation model catalog as DSH's own
// model selector. It only changes the optimizer's preference, never a Session.
export function createModelCatalog(getModels) {
  let snapshot = { value: null, status: 'idle', error: null }
  let inflight = null
  const listeners = new Set()

  function publish(next) {
    snapshot = next
    for (const notify of listeners) notify()
  }

  async function refresh() {
    publish({ value: snapshot.value, status: 'loading', error: null })
    try {
      const response = await getModels()?.catalog?.()
      if (response?.ok !== true || !Array.isArray(response.value?.groups)) throw new Error('unavailable')
      publish({ value: response.value, status: 'ready', error: null })
      return response.value
    } catch {
      publish({ value: snapshot.value, status: 'error', error: 'unavailable' })
      return null
    }
  }

  function load() {
    inflight ??= refresh().finally(() => { inflight = null })
    return inflight
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    load,
  }
}

export function normalizeModel(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || typeof value.provider !== 'string' || !value.provider
    || typeof value.model !== 'string' || !value.model) return null
  return { provider: value.provider, model: value.model }
}

function sameModel(left, right) {
  return left === right || left?.provider === right?.provider && left?.model === right?.model
}

// A fresh `[]` per getSnapshot call would break useSyncExternalStore's
// snapshot identity check and loop React into a crash while the catalog idle.
const NO_FAILURES = []

function sameSnapshot(left, right) {
  return left !== null && sameModel(left.current, right.current) && left.groups === right.groups
    && left.failures === right.failures && left.status === right.status && left.error === right.error
}

/**
 * Adapt the shared catalog and one preference into the directory contract
 * consumed by model-picker-silicon-based. Reasoning controls are intentionally
 * absent: the optimizer setting selects a model, not a per-request effort.
 */
export function createModelDirectory(catalog, { readValue, onChange, errorText }) {
  const listeners = new Set()
  let cached = null
  let groupsSource
  let groups = []
  let previousProp = normalizeModel(readValue())
  let current = previousProp
  let unsubscribeCatalog = null

  function notify() { for (const listener of listeners) listener() }

  function getSnapshot() {
    const incoming = normalizeModel(readValue())
    if (!sameModel(incoming, previousProp)) {
      previousProp = incoming
      current = incoming
    }
    const state = catalog.getSnapshot()
    if (state.value !== groupsSource) {
      groupsSource = state.value
      groups = (state.value?.groups ?? []).map(group => ({
        ...group,
        models: group.models.map(({ reasoning, ...model }) => model),
      }))
    }
    const next = {
      current, routable: current === null ? null : groups.some(group =>
        group.id === current.provider && group.models.some(model => model.id === current.model)),
      groups,
      failures: state.value?.failures ?? NO_FAILURES,
      status: state.status === 'idle' ? 'loading' : state.status,
      pending: null,
      error: state.status === 'error' ? errorText() : null,
    }
    if (!sameSnapshot(cached, next)) cached = next
    return cached
  }

  function update(next) {
    try {
      if (onChange(next) === false) return { ok: false }
    } catch {
      return { ok: false }
    }
    current = next
    notify()
    return { ok: true, value: undefined }
  }

  return {
    getSnapshot,
    subscribe(listener) {
      listeners.add(listener)
      if (!unsubscribeCatalog) unsubscribeCatalog = catalog.subscribe(notify)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          unsubscribeCatalog?.()
          unsubscribeCatalog = null
        }
      }
    },
    load: catalog.load,
    async select(selection) {
      const next = normalizeModel(selection)
      if (!next) return { ok: false, error: { message: 'invalid selection' } }
      return update(next)
    },
    clear() {
      return update(null)
    },
  }
}
