// Client bridge to the Host preference files owned by settings-silicon-based.
// localStorage stays the synchronous cache and cross-window channel; the Host
// file is the durable authority adopted on load and written through on change.
// When the Host is unreachable the module keeps its existing local behavior.
const API = 'api/settings-silicon-based/config'

export function createHostConfig({ id, collect, apply, defaults = {}, fetchImpl, force = false }) {
  // Only the real DSH page (which injects __DSH_BOOT__) talks to the Host file.
  // Unit tests and offline realms keep the local cache behavior untouched.
  const enabled = force || Boolean(globalThis.window?.__DSH_BOOT__)
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  let revision = 0
  let initialized = false
  let writing = false
  let queued = false

  async function request(method, body) {
    const res = await doFetch(
      method === 'GET' ? `${API}?id=${encodeURIComponent(id)}` : API,
      method === 'GET' ? undefined : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      },
    )
    const data = await res.json()
    if (!res.ok || data?.ok !== true) throw Object.assign(new Error('config request failed'), { code: data?.code })
    return data
  }

  const isDefault = data => JSON.stringify(data) === JSON.stringify(defaults)

  async function push() {
    if (!enabled) return
    if (writing) { queued = true; return }
    writing = true
    try {
      const data = await request('POST', { id, data: collect(), revision })
      revision = data.revision ?? revision
    } catch (error) {
      if (error?.code === 'conflict') {
        try {
          const fresh = await request('GET')
          revision = fresh.revision ?? revision
          if (fresh.data) apply(fresh.data)
        } catch { /* stay on the local cache */ }
      }
    } finally {
      writing = false
      if (queued) { queued = false; void push() }
    }
  }

  async function init() {
    if (!enabled || initialized) return
    initialized = true
    try {
      const data = await request('GET')
      revision = data.revision ?? 0
      if (data.absent) {
        // Seed only real user values; a fresh install leaves no file behind.
        if (!isDefault(collect())) await push()
      } else if (data.data) {
        apply(data.data)
      }
    } catch { /* offline: localStorage remains the cache */ }
  }

  void init()
  return {
    sync() { void push() },
    reload() { initialized = false; return init() },
  }
}