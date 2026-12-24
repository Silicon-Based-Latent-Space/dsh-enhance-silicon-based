import { inspectOpenUi } from './validation.js'

const OPENUI_THROTTLE_MS = 80
// Larger streaming programs cost more to parse; lengthen their throttle slightly
// so a long OpenUI response does fewer full parses per generated kilobyte.
const OPENUI_LONG_THROTTLE_MS = 180
const OPENUI_LONG_SOURCE_CHARS = 16 * 1024

const FALLBACK = Object.freeze({ mode: 'fallback', code: null, isStreaming: false, reason: null })

function keyOf(code, streaming) {
  return `${streaming ? 's' : 'f'}:${code}`
}

export function createOpenUiController(options = {}) {
  const inspect = options.inspect ?? inspectOpenUi
  const fixedThrottleMs = options.throttleMs
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer = options.clearTimeout ?? ((id) => globalThis.clearTimeout(id))
  const listeners = new Set()
  let snapshot = FALLBACK
  let disposed = false
  let timer = null
  let pending = null
  let lastEvaluationKey = null
  let lastEvaluatedAt = -Infinity

  function publish(next) {
    if (snapshot.mode === next.mode && snapshot.code === next.code
      && snapshot.isStreaming === next.isStreaming && snapshot.reason === next.reason) return
    snapshot = Object.freeze(next)
    for (const listener of [...listeners]) listener()
  }

  function cancel() {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
    pending = null
  }

  function fallback(reason) {
    publish({ mode: 'fallback', code: null, isStreaming: false, reason: reason ?? null })
  }

  function applyOutcome(code, streaming) {
    let outcome
    try {
      outcome = inspect(code, { streaming })
    } catch {
      outcome = { status: 'invalid', reason: 'exception' }
    }
    if (!outcome || typeof outcome !== 'object') outcome = { status: 'invalid', reason: 'invalid' }
    const { status } = outcome
    if (status === 'ok') {
      publish({ mode: 'rendered', code, isStreaming: streaming, reason: null })
      return
    }
    if (status === 'limit' || status === 'unimplemented' || status === 'empty') {
      fallback(outcome.reason ?? status)
      return
    }
    if (streaming) {
      if (snapshot.mode === 'rendered' && !snapshot.isStreaming) {
        publish({ ...snapshot, isStreaming: true })
      }
      return
    }
    fallback(outcome.reason ?? status)
  }

  function evaluateNow(code, streaming) {
    cancel()
    lastEvaluationKey = keyOf(code, streaming)
    lastEvaluatedAt = now()
    applyOutcome(code, streaming)
  }

  function update(nextCode, nextStreaming = false) {
    const code = typeof nextCode === 'string' ? nextCode : ''
    const streaming = Boolean(nextStreaming)
    disposed = false
    const key = keyOf(code, streaming)
    if (key === lastEvaluationKey && timer === null && pending === null) return
    if (!streaming) {
      evaluateNow(code, streaming)
      return
    }
    const throttleMs = fixedThrottleMs
      ?? (code.length >= OPENUI_LONG_SOURCE_CHARS ? OPENUI_LONG_THROTTLE_MS : OPENUI_THROTTLE_MS)
    const elapsed = now() - lastEvaluatedAt
    if (timer === null && elapsed >= throttleMs) {
      evaluateNow(code, streaming)
      return
    }
    pending = { code, streaming }
    if (timer !== null) return
    const delay = Math.max(0, throttleMs - Math.max(0, elapsed))
    timer = setTimer(() => {
      timer = null
      if (disposed) return
      const next = pending
      pending = null
      if (next) evaluateNow(next.code, next.streaming)
    }, delay)
  }

  function fail(reason = 'runtime') {
    cancel()
    fallback(reason)
  }

  function dispose() {
    disposed = true
    cancel()
    listeners.clear()
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function getSnapshot() {
    return snapshot
  }

  if (options.code !== undefined || options.streaming !== undefined) {
    evaluateNow(typeof options.code === 'string' ? options.code : '', Boolean(options.streaming))
  }

  return { update, fail, dispose, subscribe, getSnapshot }
}
