// Client bridge to the Host config files owned by settings-silicon-based.
// localStorage stays the synchronous cache; the Host file is the durable authority.
// Contract:
// - Initial GET and every POST share one serial queue (never concurrent).
// - sync() returns a Promise that resolves once this batch is persisted on the
//   Host and rejects on failure (offline, malformed, exhausted conflicts).
// - A 409 conflict rebases local changes made since the last sync onto fresh
//   server data and retries; it never blindly rolls local edits back.
// - Local edits made while the initial GET is in flight are not overwritten by
//   that GET response; a push on the fresh revision persists them instead.
const API = '/api/settings-silicon-based/config'
const MAX_CONFLICT_RETRIES = 5

function clone(value) {
  if (value === undefined || value === null) return value
  return JSON.parse(JSON.stringify(value))
}

function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]))
}

export function createHostConfig({ id, collect, apply, defaults = {}, fetchImpl, force = false, onError }) {
  const enabled = force || Boolean(globalThis.window?.__DSH_BOOT__)
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const instanceToken = Math.random().toString(36).slice(2)
  let revision = 0
  let serverData = {}
  let lastSynced
  let disposed = false
  let chain = Promise.resolve()
  let openBatch = null
  let localEdits = 0

  function applyAndRecord(data) {
    apply(data)
    lastSynced = clone(collect())
  }

  const useChannel = typeof fetchImpl !== 'function'
    && typeof globalThis.window !== 'undefined'
    && typeof globalThis.BroadcastChannel === 'function'
  let channel = null
  if (useChannel) {
    try {
      channel = new globalThis.BroadcastChannel('dsh-silicon-host-config')
      channel.onmessage = (event) => {
        const msg = event?.data
        if (disposed || !msg || msg.type !== 'config-written' || msg.id !== id || msg.senderId === instanceToken) return
        if (typeof msg.revision === 'number' && msg.revision > revision) revision = msg.revision
        if (!openBatch && msg.data && typeof msg.data === 'object') {
          serverData = clone(msg.data)
          applyAndRecord({ ...defaults, ...serverData })
        }
      }
    } catch { channel = null }
  }

  async function request(method, body) {
    const res = await doFetch(
      method === 'GET' ? `${API}?id=${encodeURIComponent(id)}` : API,
      method === 'GET' ? undefined : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    const data = await res.json().catch(() => null)
    if (!res.ok || data?.ok !== true) {
      throw Object.assign(new Error(data?.message || `config ${method} failed (${res.status})`), {
        code: data?.code ?? 'http', status: res.status,
      })
    }
    return data
  }

  async function pushLoop() {
    let attempts = 0
    while (true) {
      const payload = { ...defaults, ...serverData, ...collect() }
      try {
        const res = await request('POST', { id, data: payload, revision })
        revision = res.revision ?? revision + 1
        serverData = clone(res.data && typeof res.data === 'object' ? res.data : payload)
        lastSynced = clone(collect())
        try { channel?.postMessage({ type: 'config-written', id, revision, data: serverData, senderId: instanceToken }) } catch { /* closed channel */ }
        return { ok: true, data: serverData }
      } catch (error) {
        if (error?.code !== 'conflict' || attempts >= MAX_CONFLICT_RETRIES) throw error
        attempts += 1
        const fresh = await request('GET')
        revision = fresh.revision ?? 0
        serverData = fresh.data && typeof fresh.data === 'object' ? clone(fresh.data) : {}
        const localNow = collect()
        const merged = { ...defaults, ...serverData }
        if (lastSynced === undefined) {
          for (const key of Object.keys(localNow)) merged[key] = clone(localNow[key])
        } else {
          for (const key of Object.keys(localNow)) {
            // Keep local fields the user touched since last sync; adopt fresh
            // remote values for untouched fields.
            if (!deepEqual(localNow[key], lastSynced[key])) merged[key] = clone(localNow[key])
          }
        }
        applyAndRecord(merged)
      }
    }
  }

  function runBatch(batch) {
    if (openBatch === batch) openBatch = null
    pushLoop()
      .then(batch.resolve, batch.reject)
      .catch(() => { /* batch.reject never throws */ })
  }

  function sync() {
    if (!enabled) return Promise.resolve({ ok: true, localOnly: true })
    if (disposed) return Promise.reject(Object.assign(new Error('config bridge disposed'), { code: 'closed' }))
    localEdits += 1
    if (openBatch) return openBatch.promise
    let resolveFn, rejectFn
    const promise = new Promise((resolve, reject) => { resolveFn = resolve; rejectFn = reject })
    const batch = { resolve: resolveFn, reject: rejectFn }
    openBatch = batch
    const task = chain.then(() => runBatch(batch), () => runBatch(batch))
    chain = task.catch(() => { /* keep serial queue alive */ })
    return promise
  }

  function init() {
    if (!enabled || disposed) return Promise.resolve({ ok: false })
    const editsAtStart = localEdits
    const task = chain.then(async () => {
      try {
        const data = await request('GET')
        revision = data.revision ?? 0
        serverData = data.data && typeof data.data === 'object' ? clone(data.data) : {}
        if (data.absent) {
          // Seed only real user values; a fresh install leaves no file behind.
          // If a push batch is already queued behind init, it will persist on
          // this revision without an extra duplicate POST here.
          if (openBatch) return { ok: true, deferredToQueuedPush: true }
          if (localEdits > editsAtStart || !deepEqual(collect(), defaults)) {
            return await pushLoop()
          }
          lastSynced = clone(collect())
          return { ok: true, seeded: false }
        }
        if (localEdits === editsAtStart && !openBatch) {
          applyAndRecord({ ...defaults, ...serverData })
          return { ok: true, seeded: false }
        }
        // Local changes happened while GET was in flight: do not apply stale
        // server values over them. A queued push (if any) persists them; otherwise
        // push now on the fresh revision.
        if (!openBatch) return await pushLoop()
        return { ok: true, deferredToQueuedPush: true }
      } catch (error) {
        try { onError?.(error, 'init') } catch { /* observer cannot break init */ }
        return { ok: false, error }
      }
    })
    chain = task.catch(() => { /* keep queue alive */ })
    return task
  }

  const ready = init()

  return {
    sync,
    ready,
    reload: () => init(),
    dispose() {
      disposed = true
      try { channel?.close() } catch { /* already closed */ }
      channel = null
    },
  }
}
