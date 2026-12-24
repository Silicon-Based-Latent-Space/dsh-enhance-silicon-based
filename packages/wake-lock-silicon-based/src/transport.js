/** Browser-side state: persistence, the Host route call, and response shape. */
export const NS = 'wake-lock-silicon-based'
export const STORAGE_KEY = 'dsh.silicon-based.wake-lock'
const MODES = Object.freeze(['always', 'agent', 'off'])
export const DEFAULT_STATE = Object.freeze({ mode: 'off', display: false })

/** Validate one mode id, or undefined when it is not a known mode. */
export function normalizeMode(value) {
  return MODES.includes(value) ? value : undefined
}

/** Normalize a persisted preference object into `{ mode, display }`. */
export function normalizeSaved(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_STATE }
  return {
    mode: normalizeMode(value.mode) ?? DEFAULT_STATE.mode,
    display: value.display === true,
  }
}

function storageOf(storage) {
  if (storage !== undefined) return storage
  try { return globalThis.window?.localStorage ?? null } catch { return null }
}

/** Read the persisted preference, falling back to the default on any failure. */
export function readSaved(storage) {
  try {
    const target = storageOf(storage)
    if (target === null || target === undefined) return { ...DEFAULT_STATE }
    const raw = target.getItem(STORAGE_KEY)
    if (raw === null) return { ...DEFAULT_STATE }
    return normalizeSaved(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_STATE }
  }
}

/** Persist `{ mode, display }`; a storage failure keeps the in-memory state. */
export function writeSaved(state, storage) {
  try {
    const target = storageOf(storage)
    target?.setItem(STORAGE_KEY, JSON.stringify({ mode: state.mode, display: state.display === true }))
  } catch { /* memory-only */ }
}

/** Map a Host response body onto the client state, rejecting malformed bodies. */
export function applyResponse(body) {
  if (body === null || typeof body !== 'object' || body.ok !== true) {
    throw new Error('wake-lock: invalid response')
  }
  return {
    mode: normalizeMode(body.mode) ?? DEFAULT_STATE.mode,
    display: body.display === true,
    active: body.active === true,
    supported: body.supported !== false,
    failed: body.failed === true,
    error: typeof body.error === 'string' ? body.error : null,
  }
}

/**
 * Call the Host route. `action` is `'get'` or `'set'`; `set` carries the
 * desired mode/display.
 */
export async function requestState(action, payload = {}, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('wake-lock: fetch unavailable')
  const response = await fetchImpl(`api/${NS}/state`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-dsh-wake-lock': '1' },
    body: JSON.stringify({ action, ...payload }),
  })
  if (!response.ok) throw new Error(`wake-lock: HTTP ${response.status}`)
  return applyResponse(await response.json())
}
