import { inspectOpenUi } from './validation.js'
import { OPENUI_LIBRARY_VERSION } from './library.js'

export const NS = 'gen-ui-silicon-based'
export const HEADER = 'x-dsh-gen-ui'
export const TIMEOUT_MS = 120_000
export const LAYOUT_CACHE_LIMIT = 24

export class LayoutFailure extends Error {
  constructor(code, reason) {
    super(code)
    this.code = code
    this.reason = reason
  }
}

export function hashText(text) {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ ((code + index) & 0xff), 0x01000193)
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

export function modelSelection(preference, current) {
  if (preference?.provider && preference?.model) return { provider: preference.provider, model: preference.model }
  if (current?.provider && current?.model) return current
  return null
}

function sessionModel(state) {
  // DSH retains the previous selection during a switch and after removal.
  if (state.pending || state.status === 'selecting') throw new LayoutFailure('switching')
  if (state.routable === false) return null
  return modelSelection(null, state.current)
}

export async function resolveModel(preference, directory, signal, timeoutMs = TIMEOUT_MS) {
  if (signal?.aborted) return null
  const fixed = modelSelection(preference, null)
  if (fixed) return fixed
  const state = directory.getSnapshot()
  const current = sessionModel(state)
  if (current && state.routable !== null) return current
  // The shared directory has no abort parameter. Bound this caller's wait
  // without cancelling a load used by the composer and other controls.
  let timer, cancel
  const interrupted = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new LayoutFailure('timeout')), timeoutMs)
    cancel = () => resolve()
    signal?.addEventListener('abort', cancel, { once: true })
  })
  try {
    await Promise.race([directory.load().catch(() => undefined), interrupted])
    if (signal?.aborted) return null
    const latest = directory.getSnapshot()
    return latest.routable === null ? null : sessionModel(latest)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

export async function requestLayout({
  text, provider, model, signal, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS,
}) {
  if (typeof text !== 'string' || !text.trim()) throw new LayoutFailure('invalid')
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) {
    throw new LayoutFailure('no-model')
  }
  const controller = new AbortController()
  let timedOut = false
  const abort = () => controller.abort()
  if (signal?.aborted) throw new LayoutFailure('aborted')
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  try {
    const response = await fetchImpl(`api/${NS}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [HEADER]: '1' },
      body: JSON.stringify({ text, provider, model }),
      signal: controller.signal,
    })
    let data
    try { data = await response.json() } catch { throw new LayoutFailure('failed') }
    if (!response.ok || data?.ok !== true) {
      throw new LayoutFailure(typeof data?.code === 'string' ? data.code : 'failed', data?.reason)
    }
    if (typeof data.text !== 'string' || !data.text.trim()) throw new LayoutFailure('empty')
    return data.text
  } catch (error) {
    if (signal?.aborted) throw new LayoutFailure('aborted')
    if (timedOut) throw new LayoutFailure('timeout')
    if (error instanceof LayoutFailure) throw error
    throw new LayoutFailure('network')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

/** Every fenced block in a Markdown document as `{ lang, code }`, in order. */
export function fencedBlocks(markdown) {
  const blocks = []
  const lines = String(markdown).split('\n')
  let fence = null
  let body = []
  for (const line of lines) {
    const match = /^(\s{0,3})(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      const closing = match && match[2][0] === fence.marker[0] && match[2].length >= fence.marker.length && match[3].trim() === ''
      if (closing) {
        blocks.push({ lang: fence.lang, code: body.join('\n') })
        fence = null
        body = []
      } else body.push(line)
      continue
    }
    if (match) {
      fence = { marker: match[2], lang: match[3].trim().split(/\s+/)[0]?.toLowerCase() ?? '' }
      body = []
    }
  }
  if (fence) blocks.push({ lang: fence.lang, code: body.join('\n') })
  return blocks
}

/**
 * A converted document is shown only when every openui program in it is a
 * complete program this build can render; otherwise the original reply stays.
 */
export function inspectLayoutResult(original, output) {
  if (typeof output !== 'string' || !output.trim()) return { status: 'empty' }
  const text = output.trim()
  if (text === String(original).trim()) return { status: 'unchanged' }
  const blocks = fencedBlocks(output)
  if (text.startsWith('```') && text.endsWith('```') && !String(original).trim().startsWith('```')
    && blocks.length === 1 && blocks[0].lang !== 'openui') {
    return { status: 'wrapped' }
  }
  let openuiBlocks = 0
  for (const block of blocks) {
    if (block.lang !== 'openui') continue
    openuiBlocks += 1
    const verdict = inspectOpenUi(block.code)
    if (verdict.status !== 'ok') return { status: 'invalid', reason: verdict.reason ?? verdict.status }
  }
  return { status: 'ok', openuiBlocks }
}

/**
 * Whether a reply already renders at least one OpenUI block. Replies whose
 * OpenUI fence is invalid still keep the manual-layout action: the action is
 * also the visible repair path for a failed generation.
 */
export function renderedOpenUiBlocks(text) {
  const blocks = []
  if (typeof text !== 'string') return blocks
  for (const block of fencedBlocks(text)) {
    if (block.lang === 'openui' && inspectOpenUi(block.code).status === 'ok') blocks.push(block.code)
  }
  return blocks
}

export function hasRenderedOpenUi(text) {
  return renderedOpenUiBlocks(text).length > 0
}

/** The durable assistant message `messageId` in the Session's event window, with its turn. */
export function findAssistantMessage(entries, messageId) {
  if (!Array.isArray(entries) || messageId == null) return null
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]
    const event = entry?.type === 'event' ? entry.event : null
    if (event?.type !== 'assistant/message' || event.data?.message?.id !== messageId) continue
    const content = event.data.message.content
    const parts = Array.isArray(content) ? content : []
    const text = parts.filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text).join('\n').trim()
    return { turn: event.data.turn, text }
  }
  return null
}

/**
 * Layout results keyed by Session and Turn. An entry is reused only while the
 * reply text and the component library stay the same; pending entries carry the
 * controller so a second click cancels the request. Nothing here persists.
 */
export function createLayoutStore(limit = LAYOUT_CACHE_LIMIT) {
  const listeners = new Set()
  let entries = new Map()
  const emit = () => {
    entries = new Map(entries)
    for (const notify of listeners) notify()
  }
  const keyOf = (sessionId, turn) => `${sessionId}|${turn}`

  return {
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    getSnapshot() { return entries },
    keyOf,
    read(key, hash) {
      const entry = entries.get(key)
      // Without a hash the caller reads whatever finished for the turn (the panel).
      return entry && (hash === undefined || entry.hash === hash) && entry.version === OPENUI_LIBRARY_VERSION ? entry : null
    },
    begin(key, { hash, controller }) {
      entries.set(key, { hash, version: OPENUI_LIBRARY_VERSION, phase: 'pending', controller, text: '', open: false })
      emit()
    },
    complete(key, text) {
      const entry = entries.get(key)
      if (!entry) return
      entries.delete(key)
      entries.set(key, { ...entry, phase: 'done', controller: null, text, open: true })
      for (const [oldest, candidate] of entries) {
        if (entries.size <= limit) break
        if (candidate.phase !== 'pending') entries.delete(oldest)
      }
      emit()
    },
    cancel(key) {
      const entry = entries.get(key)
      if (!entry) return
      entry.controller?.abort()
      entries.delete(key)
      emit()
    },
    toggle(key) {
      const entry = entries.get(key)
      if (!entry || entry.phase !== 'done') return
      entries.set(key, { ...entry, open: !entry.open })
      emit()
    },
    clear() {
      for (const entry of entries.values()) entry.controller?.abort()
      entries = new Map()
      for (const notify of listeners) notify()
    },
  }
}

export const layoutStore = createLayoutStore()

const reasonKeys = {
  RATE_LIMIT: 'rateLimit', QUOTA: 'rateLimit', ACCOUNT_QUOTA: 'rateLimit',
  AUTH: 'credentials', MISSING_CREDENTIAL: 'credentials', INVALID_CREDENTIAL: 'credentials',
  NO_ADAPTER: 'modelUnavailable', MODEL_NOT_FOUND: 'modelUnavailable',
  CONTEXT_WINDOW_EXCEEDED: 'tooLong',
}

export function failureLabelKey(error) {
  const code = error?.code
  if (code === 'provider') return reasonKeys[error?.reason] ?? 'failed'
  if (code === 'no-model') return 'noModel'
  if (code === 'empty') return 'empty'
  if (code === 'unchanged') return 'unchanged'
  if (code === 'invalid' || code === 'wrapped') return 'invalid'
  if (code === 'disabled') return 'disabled'
  if (code === 'too-long' || code === 'too-large') return 'tooLong'
  if (['switching', 'incomplete', 'timeout', 'network', 'aborted', 'rateLimit', 'credentials', 'modelUnavailable'].includes(code)) return code
  return 'failed'
}

/**
 * Run one manual layout for a message. A matching done entry is returned
 * without a request; a pending entry is cancelled; otherwise one request is
 * started and awaited, and the result is accepted only when it passes
 * `inspectLayoutResult`.
 */
export async function runLayout({
  store, sessionId, messageId, turn, text, preference, directory, signal, request = requestLayout, timeoutMs = TIMEOUT_MS,
}) {
  const key = store.keyOf(sessionId, turn)
  const hash = hashText(text)
  const done = store.read(key, hash)
  if (done?.phase === 'done') return { status: 'done', text: done.text }
  const pending = store.read(key, hash)
  if (pending?.phase === 'pending') {
    store.cancel(key)
    return { status: 'cancelled' }
  }
  if (signal?.aborted) return { status: 'cancelled' }
  // Content changed while a request was pending: drop the stale attempt so
  // this run can own the key without leaving an orphaned controller behind.
  if (store.read(key)?.phase === 'pending') store.cancel(key)
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  store.begin(key, { hash, controller })
  const release = () => {
    if (store.read(key)?.controller === controller) store.cancel(key)
  }
  try {
    const model = await resolveModel(preference, directory, controller.signal, timeoutMs)
    if (controller.signal.aborted) {
      release()
      return { status: 'cancelled' }
    }
    if (!model) throw new LayoutFailure('no-model')
    const output = await request({ text, provider: model.provider, model: model.model, signal: controller.signal, timeoutMs })
    if (controller.signal.aborted) {
      release()
      return { status: 'cancelled' }
    }
    const verdict = inspectLayoutResult(text, output)
    if (verdict.status !== 'ok') throw new LayoutFailure(verdict.status)
    store.complete(key, output)
    return { status: 'done', text: output }
  } catch (error) {
    if (controller.signal.aborted) {
      release()
      return { status: 'cancelled' }
    }
    release()
    throw error
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}
