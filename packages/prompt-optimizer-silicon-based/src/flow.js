import { hasOuterFence, normalizeOptimizedText } from '../host/normalize.js'

export const NS = 'prompt-optimizer-silicon-based'
export const TIMEOUT_MS = 90_000

export class OptimizeFailure extends Error {
  constructor(code, reason) {
    super(code)
    this.code = code
    this.reason = reason
  }
}

export function canOptimize(input) {
  return input.phase === 'plain' && input.draft.trim() !== ''
    && input.attachmentIds.length === 0 && input.occurrences.length === 0 && !input.quotes?.length
}

export function idleLabelKey(input) {
  if (input.draft.trim() === '') return 'empty'
  if (!canOptimize(input)) return 'unsupported'
  return 'button'
}

export function modelSelection(preference, current) {
  if (preference?.provider && preference?.model) return preference
  if (current?.provider && current?.model) return current
  return null
}

function sessionModel(state) {
  // DSH retains the previous selection during a switch and after removal.
  if (state.pending || state.status === 'selecting') throw new OptimizeFailure('switching')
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
    timer = setTimeout(() => reject(new OptimizeFailure('timeout')), timeoutMs)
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

export async function requestOptimization({
  text, provider, model, context, signal, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS,
}) {
  if (typeof text !== 'string' || !text.trim()) throw new OptimizeFailure('invalid')
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) {
    throw new OptimizeFailure('no-model')
  }
  const controller = new AbortController()
  let timedOut = false
  const abort = () => controller.abort()
  if (signal?.aborted) throw new OptimizeFailure('aborted')
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  try {
    const body = { text, provider, model }
    if (Array.isArray(context) && context.length) body.context = context
    const response = await fetchImpl(`api/${NS}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-prompt-optimizer': '1' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    let data
    try { data = await response.json() } catch { throw new OptimizeFailure('failed') }
    if (!response.ok || data?.ok !== true) {
      throw new OptimizeFailure(typeof data?.code === 'string' ? data.code : 'failed', data?.reason)
    }
    if (typeof data.text !== 'string' || !data.text.trim()) throw new OptimizeFailure('empty')
    const clean = normalizeOptimizedText(data.text, text)
    if (!clean) throw new OptimizeFailure('empty')
    return clean
  } catch (error) {
    if (signal?.aborted) throw new OptimizeFailure('aborted')
    if (timedOut) throw new OptimizeFailure('timeout')
    if (error instanceof OptimizeFailure) throw error
    throw new OptimizeFailure('network')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

const RESULT_LENGTH_FACTOR = 4
const RESULT_LENGTH_SLACK = 2000

export function implausibleResult(original, optimized) {
  const text = String(optimized ?? '').trim()
  if (!text || text.length > original.length * RESULT_LENGTH_FACTOR + RESULT_LENGTH_SLACK) return true
  // Host/client normalization already unwraps clean outer fences; any wrapper
  // still enclosing the whole result here is residual and must not overwrite.
  if (hasOuterFence(text) && !original.trimStart().startsWith('```')) return true
  return false
}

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
  if (code === 'too-long' || code === 'too-large') return 'tooLong'
  if (['switching', 'incomplete', 'timeout', 'network', 'aborted', 'rateLimit', 'credentials', 'modelUnavailable'].includes(code)) return code
  return 'failed'
}
