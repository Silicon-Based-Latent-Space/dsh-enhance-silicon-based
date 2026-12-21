// Unified on-disk persistence for Silicon-based plugin preferences.
// One file per plugin: <DSH_HOME>/silicon-based/settings-silicon-based/config-<id>.json
// Format: { plugin, version, revision, data }. Writes are serialized per file
// and published by atomic temp+fsync+rename+dir-fsync, mirroring DSH's JSON
// backend. A missing file reads as defaults and is NOT created until a write.
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const BASE_DIR = 'silicon-based'
export const CONFIG_DIR = 'settings-silicon-based'
const ID_RE = /^[a-z][a-z0-9-]*$/
const MAX_BYTES = 4 * 1024 * 1024

export function resolveConfigRoot(home = process.env.DSH_HOME) {
  const base = typeof home === 'string' && home.trim() ? home.trim() : join(homedir(), '.dsh')
  return join(base, BASE_DIR, CONFIG_DIR)
}

export function configFileName(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw Object.assign(new Error('invalid config id'), { code: 'invalid' })
  return `config-${id}.json`
}

const failure = code => Object.assign(new Error(code), { code })

async function fsyncDirectory(path) {
  if (process.platform === 'win32') return
  const handle = await open(path, 'r')
  try { await handle.sync() } finally { await handle.close() }
}

async function writeAtomic(path, text) {
  const tmp = join(dirname(path), `.${randomUUID()}.tmp`)
  try {
    const handle = await open(tmp, 'wx', 0o600)
    try { await handle.writeFile(text, 'utf8'); await handle.sync() } finally { await handle.close() }
    await rename(tmp, path)
    await fsyncDirectory(dirname(path))
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

function parseDocument(text, id, version, migrate) {
  let doc
  try { doc = JSON.parse(text) } catch { throw failure('malformed') }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw failure('malformed')
  if (doc.plugin !== id || typeof doc.version !== 'number' || typeof doc.revision !== 'number') throw failure('malformed')
  if (!doc.data || typeof doc.data !== 'object' || Array.isArray(doc.data)) throw failure('malformed')
  if (doc.version === version) return { data: doc.data, revision: doc.revision }
  if (doc.version < version && typeof migrate === 'function') {
    const data = migrate(doc.data, doc.version)
    if (!data || typeof data !== 'object') throw failure('malformed')
    return { data, revision: doc.revision }
  }
  throw failure('version-mismatch')
}

export function createConfigStore({ root = resolveConfigRoot() } = {}) {
  const entries = new Map()

  function register(id, { version = 1, defaults = {}, migrate, validate } = {}) {
    if (entries.has(id)) throw failure('duplicate')
    configFileName(id)
    const path = join(root, configFileName(id))
    const listeners = new Set()
    let cache = null
    let queue = Promise.resolve()
    let closed = false

    async function load() {
      if (cache) return cache
      let text
      try { text = await readFile(path, 'utf8') } catch (error) {
        if (error?.code === 'ENOENT') {
          cache = { data: structuredClone(defaults), revision: 0, absent: true }
          return cache
        }
        throw error
      }
      const parsed = parseDocument(text, id, version, migrate)
      if (validate) {
        const next = validate(parsed.data)
        if (next === false) throw failure('malformed')
        if (next && typeof next === 'object') parsed.data = next
      }
      cache = { data: parsed.data, revision: parsed.revision, absent: false }
      return cache
    }

    function enqueue(operation) {
      if (closed) return Promise.reject(failure('closed'))
      const result = queue.then(operation)
      queue = result.catch(() => {})
      return result
    }

    async function publish(data, revision) {
      const text = `${JSON.stringify({ plugin: id, version, revision, data }, null, 2)}\n`
      if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw failure('too-large')
      await mkdir(root, { recursive: true, mode: 0o700 })
      try {
        await writeAtomic(path, text)
      } catch (error) {
        // A rename may have landed before the failure; drop the cache so the
        // next read reloads disk instead of trusting stale memory.
        cache = null
        throw error
      }
      cache = { data, revision, absent: false }
      for (const notify of listeners) { try { notify() } catch { /* subscriber cannot undo a write */ } }
      return cache
    }

    const handle = {
      id,
      read() { return enqueue(load) },
      write(data, expectedRevision) {
        return enqueue(async () => {
          const current = await load()
          if (expectedRevision !== undefined && expectedRevision !== current.revision) throw failure('conflict')
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw failure('invalid')
          let next = data
          if (validate) {
            const checked = validate(data)
            if (checked === false) throw failure('invalid')
            if (checked && typeof checked === 'object') next = checked
          }
          return publish(next, current.revision + 1)
        })
      },
      subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify) },
      dispose() { closed = true; listeners.clear(); return queue },
    }
    entries.set(id, handle)
    return handle
  }

  function ensure(id) {
    return entries.get(id) ?? register(id)
  }

  return {
    root,
    register,
    ensure,
    get: id => entries.get(id),
    dispose() { for (const handle of entries.values()) handle.dispose() },
  }
}

// Authenticated owner-only route used by client preference bridges.
export function configRoute(store) {
  const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
  const statuses = new Map([['invalid', 400], ['malformed', 422], ['version-mismatch', 409], ['conflict', 409], ['too-large', 413], ['closed', 503]])
  return {
    path: '/api/settings-silicon-based/config', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        const url = new URL(request.url)
        if (request.method === 'GET') {
          const id = url.searchParams.get('id') ?? ''
          let handle
          try { handle = store.ensure(id) } catch { return json(400, { ok: false, code: 'invalid' }) }
          const { data, revision, absent } = await handle.read()
          return json(200, { ok: true, id, data, revision, absent })
        }
        if (request.method !== 'POST'
          || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'invalid' })
        }
        const raw = await request.text()
        if (raw.length > MAX_BYTES) return json(413, { ok: false, code: 'too-large' })
        let body
        try { body = JSON.parse(raw) } catch { return json(400, { ok: false, code: 'invalid' }) }
        if (!body || typeof body !== 'object') return json(400, { ok: false, code: 'invalid' })
        let handle
        try { handle = store.ensure(body.id) } catch { return json(400, { ok: false, code: 'invalid' }) }
        const { data, revision } = await handle.write(body.data, body.revision)
        return json(200, { ok: true, id: body.id, data, revision })
      } catch (error) {
        const code = error?.code
        if (statuses.has(code)) return json(statuses.get(code), { ok: false, code })
        return json(500, { ok: false, code: 'failed' })
      }
    },
  }
}