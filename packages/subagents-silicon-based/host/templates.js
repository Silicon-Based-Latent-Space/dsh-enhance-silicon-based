// User-defined subagent templates: avatar / name / description / model /
// default permission. Persisted in the Host json storage so delegation tools
// (same plugin) and every window read one authoritative registry.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DEFAULT_DESCRIPTION, DEFAULT_ID, DEFAULT_NAME } from './default.js'

export const NS = 'subagents-silicon-based'
export const PERMISSIONS = ['workspace-write', 'auto-review', 'danger-full-access']
const MAX_AVATAR_CHARS = 200 * 1024
const TABLE = 'templates'
// Avatars are stored as variant ids; legacy data URLs are mapped back by payload.
const AVATAR_IDS = ['silver', 'gold', 'copper', 'titanium', 'graphite']
const DEFAULT_AVATAR = 'silver'
const AVATAR_RAW = new Map(AVATAR_IDS.map(id => [
  id, readFileSync(new URL(`../assets/avatars/${id}.svg`, import.meta.url), 'utf8').trim(),
]))
function avatarIdFromDataUrl(value) {
  try {
    const payload = decodeURIComponent(value.split(',').slice(1).join(',')).trim()
    for (const [id, raw] of AVATAR_RAW) if (raw === payload) return id
  } catch { /* fall through to default */ }
  return DEFAULT_AVATAR
}

function validRoutePart(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512 && !/[\0-\x1f]/.test(value)
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const failure = code => Object.assign(new Error(code), { code })

export function normalizeTemplate(input, existing) {
  if (!isRecord(input)) throw failure('invalid')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 64) throw failure('invalid')
  for (const field of ['description', 'systemPrompt', 'avatar']) {
    if (input[field] != null && typeof input[field] !== 'string') throw failure('invalid')
  }
  const description = input.description?.trim() ?? ''
  if (description.length > 2000) throw failure('invalid')
  const systemPrompt = input.systemPrompt?.trim() ?? ''
  if (systemPrompt.length > 8000) throw failure('invalid')
  let avatar = DEFAULT_AVATAR
  if (input.avatar) {
    if (AVATAR_IDS.includes(input.avatar)) avatar = input.avatar
    else if (input.avatar.startsWith('data:image/')) {
      if (input.avatar.length > MAX_AVATAR_CHARS) throw failure('invalid')
      avatar = avatarIdFromDataUrl(input.avatar)
    } else throw failure('invalid')
  }
  let model = null
  if (input.model !== null && input.model !== undefined) {
    if (!validRoutePart(input.model?.provider) || !validRoutePart(input.model?.model)) {
      throw failure('invalid')
    }
    model = Object.freeze({ provider: input.model.provider, model: input.model.model })
  }
  // Omission preserves an existing override. Explicit null restores inheritance.
  const permission = input.permission === undefined ? (existing?.permission ?? null) : input.permission
  if (permission !== null && !PERMISSIONS.includes(permission)) throw failure('invalid')
  // The JSON backend keeps record references until the next whole-unit write.
  return Object.freeze({
    id: existing?.id ?? randomUUID(),
    name, description, systemPrompt, avatar, model, permission,
    createdAt: existing?.createdAt ?? Date.now(),
  })
}

function readTemplates(records) {
  // A virtual first row needs no migration or write on read. Replacing a Map
  // entry preserves its position, even when the override was saved last.
  const initial = normalizeTemplate({ name: DEFAULT_NAME, description: DEFAULT_DESCRIPTION }, { id: DEFAULT_ID, createdAt: 0 })
  const templates = new Map([[DEFAULT_ID, initial]])
  for (const [id, record] of Object.entries(records)) {
    // Never delegate with a malformed record. Leave it untouched on disk.
    if (!id || Object.hasOwn(Object.prototype, id) || !isRecord(record) || record.id !== id) continue
    try {
      templates.set(id, normalizeTemplate(id === DEFAULT_ID
        ? { ...record, model: null, description: DEFAULT_DESCRIPTION }
        : record, record))
    } catch (error) {
      if (error.code !== 'invalid') throw error
    }
  }
  return templates
}

export function createTemplateRegistry(ctx) {
  let unit = null
  let cache = new Map()
  let pending = Promise.resolve()
  let closing = null
  const listeners = new Set()
  function publish() {
    for (const fn of listeners) {
      try { fn() } catch { /* a subscriber cannot undo a committed change */ }
    }
  }

  async function closeUnit() {
    const current = unit
    unit = null
    await current?.close()
  }

  async function openUnit() {
    const backend = ctx.get('storage')?.backend?.get('json')
    if (!backend?.kv) throw failure('unavailable')
    unit = await backend.kv.open({ name: 'silicon_subagents', version: 1, tables: [TABLE], hasGlobal: false })
    try {
      const { tables } = await unit.loadAll()
      cache = readTemplates(tables[TABLE])
    } catch (error) {
      await closeUnit()
      throw error
    }
    publish()
  }

  // DSH permits one live handle and leaves ordering of whole-file writes to us.
  // Serialize the read/modify/write as a unit, including name checks and teardown.
  function enqueue(operation) {
    if (closing) return Promise.reject(failure('unavailable'))
    const result = pending.then(async () => {
      if (!unit) await openUnit()
      return operation?.()
    })
    pending = result.catch(() => {})
    return result
  }

  function requireTemplate(id) {
    if (typeof id !== 'string' || !id.trim()) throw failure('invalid')
    const existing = cache.get(id)
    if (!existing) throw failure('not-found')
    return existing
  }

  async function commit(id, template) {
    // Existing duplicates remain editable by id. Only new names need checking.
    if (template && cache.get(id)?.name !== template.name) {
      for (const item of cache.values()) {
        if (item.id !== id && (item.name === template.name || item.id === template.name)) {
          throw failure('duplicate-name')
        }
      }
    }
    try {
      if (template) await unit.putRecord(TABLE, id, template)
      else await unit.deleteRecord(TABLE, id)
    } catch (error) {
      // An I/O error can follow atomic replacement. Reload before the next edit.
      await closeUnit()
      throw error
    }
    if (template) cache.set(id, template)
    else cache.delete(id)
    publish()
    return template
  }

  return {
    load() { return enqueue() },
    list() { return [...cache.values()] },
    get(id) { return cache.get(id) },
    subscribe(fn) {
      if (!closing) listeners.add(fn)
      return () => listeners.delete(fn)
    },
    create(input) {
      return enqueue(() => {
        const template = normalizeTemplate(input)
        return commit(template.id, template)
      })
    },
    update(id, input) {
      return enqueue(() => {
        if (!isRecord(input)) throw failure('invalid')
        const existing = requireTemplate(id)
        if (id === DEFAULT_ID && input.model != null) throw failure('invalid')
        if (id === DEFAULT_ID && input.description !== undefined
          && (typeof input.description !== 'string' || input.description.trim() !== DEFAULT_DESCRIPTION)) {
          throw failure(typeof input.description === 'string' ? 'protected' : 'invalid')
        }
        return commit(id, normalizeTemplate({ ...existing, ...input, ...(id === DEFAULT_ID ? { description: DEFAULT_DESCRIPTION } : {}) }, existing))
      })
    },
    remove(id) {
      return enqueue(() => {
        if (id === DEFAULT_ID) throw failure('protected')
        return commit(requireTemplate(id).id)
      })
    },
    dispose() {
      listeners.clear()
      closing ??= pending.then(() => {
        cache.clear()
        return closeUnit()
      })
      return closing
    },
  }
}

export function route(registry) {
  const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
  const statuses = new Map([['invalid', 400], ['protected', 403], ['not-found', 404], ['duplicate-name', 409], ['unavailable', 503]])
  return {
    // Exact Connection routes are dispatched only for an authenticated owner.
    path: `/api/${NS}/templates`, methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'GET') {
          await registry.load()
          return json(200, { ok: true, items: registry.list() })
        }
        if (request.method !== 'POST'
          || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'invalid' })
        }
        const raw = await request.text()
        if (raw.length > MAX_AVATAR_CHARS + 8192) return json(413, { ok: false, code: 'too-large' })
        let body
        try { body = JSON.parse(raw) } catch { return json(400, { ok: false, code: 'invalid' }) }
        if (!isRecord(body)) return json(400, { ok: false, code: 'invalid' })
        if (body.action === 'create') return json(200, { ok: true, item: await registry.create(body.input) })
        if (body.action === 'update') return json(200, { ok: true, item: await registry.update(body.id, body.input) })
        if (body.action === 'remove') { await registry.remove(body.id); return json(200, { ok: true }) }
        return json(400, { ok: false, code: 'invalid' })
      } catch (error) {
        const code = ['backend-not-found', 'closed'].includes(error?.code) ? 'unavailable' : error?.code
        if (statuses.has(code)) return json(statuses.get(code), { ok: false, code })
        return json(500, { ok: false, code: 'failed' })
      }
    },
  }
}
