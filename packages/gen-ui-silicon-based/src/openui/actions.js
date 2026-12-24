import { OPENUI_LIMITS } from './limits.js'

export const OPENUI_ALLOWED_ACTIONS = OPENUI_LIMITS.allowedActionSteps

const FORBIDDEN_STEP_NAMES = new Set(OPENUI_LIMITS.forbiddenActionSteps.map((name) => name.toLowerCase()))

const FORBIDDEN_TYPES = new Set(['run', 'custom_action', 'custom', 'mutation', 'query', 'tool', 'toolprovider', 'network'])

const STEP_NAMES = new Map([
  ['set', '@Set'],
  ['@set', '@Set'],
  ['reset', '@Reset'],
  ['@reset', '@Reset'],
  ['continue_conversation', '@ToAssistant'],
  ['to_assistant', '@ToAssistant'],
  ['toassistant', '@ToAssistant'],
  ['@toassistant', '@ToAssistant'],
  ['open_url', '@OpenUrl'],
  ['openurl', '@OpenUrl'],
  ['@openurl', '@OpenUrl'],
])

export function isAllowedOpenUiUrl(url) {
  if (typeof url !== 'string') return false
  if (url.length === 0 || url.length > OPENUI_LIMITS.urlChars) return false
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return false
  const lower = url.toLowerCase()
  if (!OPENUI_LIMITS.allowedUrlSchemes.some((scheme) => lower.startsWith(`${scheme}//`))) return false
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (!OPENUI_LIMITS.allowedUrlSchemes.includes(parsed.protocol)) return false
  return Boolean(parsed.hostname)
}

export function openExternalUrl(url, target = typeof window === 'undefined' ? undefined : window) {
  if (!isAllowedOpenUiUrl(url)) return false
  if (!target || typeof target.open !== 'function') return false
  const opened = target.open(url, '_blank', 'noopener,noreferrer')
  try {
    if (opened != null && typeof opened === 'object') opened.opener = null
  } catch {}
  return true
}

function normalizeStepName(raw) {
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase()
  if (FORBIDDEN_STEP_NAMES.has(key) || FORBIDDEN_TYPES.has(key) || FORBIDDEN_TYPES.has(key.replace(/^@/, ''))) {
    return { forbidden: true, name: raw }
  }
  const name = STEP_NAMES.get(key)
  if (!name) return { unknown: true, name: raw }
  return { name }
}

function reject(reason, rejected) {
  return { ok: false, reason, rejected: rejected ?? [], steps: [] }
}

function normalizeSetStep(step, typeName) {
  const params = step.params && typeof step.params === 'object' ? step.params : {}
  const target = step.target ?? params.target
  if (typeof target !== 'string' || !target.trim()) return reject('invalid-action', [{ type: typeName, reason: 'missing-target' }])
  const value = Object.prototype.hasOwnProperty.call(step, 'value') ? step.value
    : Object.prototype.hasOwnProperty.call(params, 'value') ? params.value
      : undefined
  return {
    ok: true,
    step: {
      name: '@Set',
      type: 'set',
      target,
      value,
      valueAST: step.valueAST,
    },
  }
}

function normalizeResetStep(step, typeName) {
  const params = step.params && typeof step.params === 'object' ? step.params : {}
  const rawTargets = step.targets ?? params.targets ?? (step.target ?? params.target)
  const targets = Array.isArray(rawTargets) ? rawTargets : typeof rawTargets === 'string' ? [rawTargets] : null
  if (!targets || targets.length === 0 || targets.some((target) => typeof target !== 'string' || !target.trim())) {
    return reject('invalid-action', [{ type: typeName, reason: 'missing-targets' }])
  }
  return { ok: true, step: { name: '@Reset', type: 'reset', targets: [...targets] } }
}

function normalizeAssistantStep(step, typeName) {
  const params = step.params && typeof step.params === 'object' ? step.params : {}
  const message = step.message ?? step.humanFriendlyMessage ?? params.message ?? ''
  if (typeof message !== 'string') return reject('invalid-action', [{ type: typeName, reason: 'invalid-message' }])
  const context = step.context ?? params.context
  return {
    ok: true,
    step: {
      name: '@ToAssistant',
      type: 'continue_conversation',
      message,
      ...(context !== undefined ? { context } : {}),
      ...(step.formState !== undefined ? { formState: step.formState } : {}),
      ...(step.formName !== undefined ? { formName: step.formName } : {}),
    },
  }
}

function normalizeOpenUrlStep(step, typeName) {
  const params = step.params && typeof step.params === 'object' ? step.params : {}
  const url = step.url ?? params.url
  if (!isAllowedOpenUiUrl(url)) {
    return reject('invalid-url', [{ type: typeName, name: '@OpenUrl', reason: 'invalid-url' }])
  }
  return { ok: true, step: { name: '@OpenUrl', type: 'open_url', url } }
}

function normalizeSingleStep(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return reject('invalid-action', [{ type: String(raw), reason: 'not-an-object' }])
  }
  const rawType = raw.type ?? raw.name ?? raw.step
  const resolved = normalizeStepName(rawType)
  if (!resolved || resolved.forbidden) {
    return reject(resolved?.forbidden ? 'forbidden-action' : 'unsupported-action', [{ type: typeof rawType === 'string' ? rawType : 'unknown' }])
  }
  if (resolved.unknown) return reject('unsupported-action', [{ type: resolved.name }])
  const typeName = resolved.name
  if (typeName === '@Set') return normalizeSetStep(raw, typeName)
  if (typeName === '@Reset') return normalizeResetStep(raw, typeName)
  if (typeName === '@ToAssistant') return normalizeAssistantStep(raw, typeName)
  return normalizeOpenUrlStep(raw, typeName)
}

export function validateOpenUiAction(input) {
  if (input == null) return { ok: true, reason: null, rejected: [], steps: [] }
  if (typeof input !== 'object') return reject('invalid-action', [{ type: typeof input }])
  const list = Array.isArray(input) ? input : Array.isArray(input.steps) ? input.steps : null
  if (list) {
    const steps = []
    for (const item of list) {
      const normalized = normalizeSingleStep(item)
      if (!normalized.ok) return normalized
      steps.push(normalized.step)
    }
    return { ok: true, reason: null, rejected: [], steps }
  }
  const normalized = normalizeSingleStep(input)
  if (!normalized.ok) return normalized
  return { ok: true, reason: null, rejected: [], steps: [normalized.step] }
}

export function createOpenUiActionHandler(callbacks = {}) {
  const fillDraft = typeof callbacks.fillDraft === 'function' ? callbacks.fillDraft : null
  const openUrl = typeof callbacks.openUrl === 'function' ? callbacks.openUrl : null
  const setState = typeof callbacks.setState === 'function' ? callbacks.setState : null
  const resetState = typeof callbacks.resetState === 'function' ? callbacks.resetState : null

  function preflight(steps, options) {
    for (const step of steps) {
      if (step.name === '@Set' && !setState) {
        return reject('missing-handler', [{ type: '@Set', reason: 'setState callback is required' }])
      }
      if (step.name === '@Reset' && !resetState) {
        return reject('missing-handler', [{ type: '@Reset', reason: 'resetState callback is required' }])
      }
      if (step.name === '@ToAssistant' && !fillDraft) {
        return reject('missing-handler', [{ type: '@ToAssistant', reason: 'fillDraft callback is required' }])
      }
      if (step.name === '@OpenUrl') {
        if (!isAllowedOpenUiUrl(step.url)) return reject('invalid-url', [{ type: '@OpenUrl', reason: 'invalid-url' }])
        if (options?.userInitiated !== true) {
          return reject('user-gesture-required', [{ type: '@OpenUrl', reason: 'requires explicit user click' }])
        }
        if (!openUrl) return reject('missing-handler', [{ type: '@OpenUrl', reason: 'openUrl callback is required' }])
      }
    }
    return { ok: true, reason: null, rejected: [], steps: [] }
  }

  function handle(input, options = {}) {
    const verdict = validateOpenUiAction(input)
    if (!verdict.ok) return verdict
    const checked = preflight(verdict.steps, options)
    if (!checked.ok) return checked
    const results = []
    try {
      for (const step of verdict.steps) {
        if (step.name === '@Set') {
          setState(step.target, step.value, step)
          results.push({ step: '@Set', target: step.target, value: step.value })
        } else if (step.name === '@Reset') {
          resetState(step.targets, step)
          results.push({ step: '@Reset', targets: step.targets })
        } else if (step.name === '@ToAssistant') {
          fillDraft(step.message, {
            ...(step.context !== undefined ? { context: step.context } : {}),
            ...(step.formState !== undefined ? { formState: step.formState } : {}),
            ...(step.formName !== undefined ? { formName: step.formName } : {}),
          })
          results.push({ step: '@ToAssistant', drafted: true, message: step.message })
        } else if (step.name === '@OpenUrl') {
          // The callback owns the navigation details (target, noopener,
          // noreferrer). Passing a metadata object here would shadow the
          // window-like second argument of openExternalUrl and turn the
          // whole action into a silent no-op.
          openUrl(step.url)
          results.push({ step: '@OpenUrl', url: step.url, rel: 'noopener noreferrer' })
        }
      }
    } catch (error) {
      return reject('handler-error', [{ message: error instanceof Error ? error.message : String(error) }])
    }
    return { ok: true, reason: null, rejected: [], results }
  }

  return Object.freeze({
    handle,
    onAction: (event) => handle(event, { userInitiated: true }),
    validate: validateOpenUiAction,
  })
}

export function handleOpenUiAction(input, callbacks = {}, options = {}) {
  return createOpenUiActionHandler(callbacks).handle(input, options)
}
