import { createHostConfig } from '../../../shared/host-config.js'
import {
  CONTEXT_MAX_CHARS_DEFAULT, CONTEXT_MAX_CHARS_MAX, CONTEXT_MAX_CHARS_MIN,
  CONTEXT_TURNS_DEFAULT, CONTEXT_TURNS_MAX, CONTEXT_TURNS_MIN,
} from './context-limits.js'

export const STORAGE_KEY = 'dsh.silicon-based.prompt-optimizer.preferences'
export const LEGACY_MODEL_KEY = 'dsh.silicon-based.prompt-optimizer.model'

export const DEFAULT_PREFERENCES = Object.freeze({
  model: null,
  injectContext: false,
  contextTurns: CONTEXT_TURNS_DEFAULT,
  contextMaxChars: CONTEXT_MAX_CHARS_DEFAULT,
})

function normalizeModel(value) {
  if (value === null) return null
  if (!value || typeof value !== 'object') return undefined
  const { provider, model } = value
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) return undefined
  return { provider, model }
}

function validInteger(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max ? value : undefined
}

function sameModel(left, right) {
  return left === right || left?.provider === right?.provider && left?.model === right?.model
}

function samePreferences(left, right) {
  return left === right
    || sameModel(left?.model, right?.model)
      && left?.injectContext === right?.injectContext
      && left?.contextTurns === right?.contextTurns
      && left?.contextMaxChars === right?.contextMaxChars
}

export function normalizePreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  // The previous Host payload and the legacy localStorage value were a bare model.
  if (typeof value.provider === 'string' && typeof value.model === 'string') {
    const model = normalizeModel(value)
    return model === undefined ? null : { ...DEFAULT_PREFERENCES, model }
  }
  const model = normalizeModel(value.model)
  return {
    model: model === undefined ? null : model,
    injectContext: value.injectContext === true,
    contextTurns: validInteger(value.contextTurns, CONTEXT_TURNS_MIN, CONTEXT_TURNS_MAX) ?? CONTEXT_TURNS_DEFAULT,
    contextMaxChars: validInteger(value.contextMaxChars, CONTEXT_MAX_CHARS_MIN, CONTEXT_MAX_CHARS_MAX)
      ?? CONTEXT_MAX_CHARS_DEFAULT,
  }
}

export function parsePreferences(raw) {
  if (raw === null || raw === undefined) return DEFAULT_PREFERENCES
  try { return normalizePreferences(JSON.parse(raw)) ?? DEFAULT_PREFERENCES } catch { return DEFAULT_PREFERENCES }
}

export function createPreferences(storage = () => globalThis.window?.localStorage, { onSync } = {}) {
  let snapshot = DEFAULT_PREFERENCES
  let memoryOnly = false
  const listeners = new Set()

  function storageOrThrow() {
    const target = storage()
    if (!target) throw new Error('storage unavailable')
    return target
  }

  function readStored(target) {
    const raw = target.getItem(STORAGE_KEY)
    if (raw !== null) return parsePreferences(raw)
    const legacy = target.getItem(LEGACY_MODEL_KEY)
    if (legacy === null) return DEFAULT_PREFERENCES
    try {
      const model = normalizeModel(JSON.parse(legacy))
      return model === undefined ? DEFAULT_PREFERENCES : { ...DEFAULT_PREFERENCES, model }
    } catch { return DEFAULT_PREFERENCES }
  }

  function restore() {
    try {
      const next = readStored(storageOrThrow())
      if (!samePreferences(next, snapshot)) snapshot = next
      memoryOnly = false
    } catch {
      // Keep the last usable selection if storage is inaccessible.
      memoryOnly = true
    }
  }

  function onStorage(event) {
    if (event.key !== STORAGE_KEY && event.key !== LEGACY_MODEL_KEY && event.key !== null) return
    const previous = snapshot
    restore()
    if (snapshot !== previous) for (const notify of listeners) notify()
  }

  function persist(target, next) {
    if (samePreferences(next, DEFAULT_PREFERENCES)) target.removeItem(STORAGE_KEY)
    else target.setItem(STORAGE_KEY, JSON.stringify(next))
    target.removeItem(LEGACY_MODEL_KEY)
  }

  function commit(next) {
    const previous = snapshot
    if (!samePreferences(previous, next)) snapshot = next
    try {
      persist(storageOrThrow(), next)
      memoryOnly = false
    } catch {
      memoryOnly = true
    }
    if (snapshot !== previous) for (const notify of listeners) notify()
    try { Promise.resolve(onSync?.()).catch(() => {}) } catch { /* offline sync must not break local edits */ }
    return true
  }

  return {
    getSnapshot() {
      // The composer reads on demand, even when no settings panel is mounted
      // to listen for changes made in another window.
      if (!listeners.size && !memoryOnly) restore()
      return snapshot
    },
    subscribe(notify) {
      if (!listeners.size) {
        globalThis.window?.addEventListener?.('storage', onStorage)
        if (!memoryOnly) restore()
      }
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
        if (!listeners.size) globalThis.window?.removeEventListener?.('storage', onStorage)
      }
    },
    /** Set the optimizer model, or `null` to follow the conversation's model. */
    set(model) {
      const normalized = normalizeModel(model)
      if (normalized === undefined) return false
      return commit({ ...snapshot, model: normalized })
    },
    setInjectContext(value) {
      if (typeof value !== 'boolean') return false
      return commit({ ...snapshot, injectContext: value })
    },
    setContextTurns(value) {
      const turns = validInteger(value, CONTEXT_TURNS_MIN, CONTEXT_TURNS_MAX)
      if (turns === undefined) return false
      return commit({ ...snapshot, contextTurns: turns })
    },
    setContextMaxChars(value) {
      const maxChars = validInteger(value, CONTEXT_MAX_CHARS_MIN, CONTEXT_MAX_CHARS_MAX)
      if (maxChars === undefined) return false
      return commit({ ...snapshot, contextMaxChars: maxChars })
    },
    collect() {
      const current = getSnapshot()
      return {
        model: current.model,
        injectContext: current.injectContext,
        contextTurns: current.contextTurns,
        contextMaxChars: current.contextMaxChars,
      }
    },
    applyHost(data) {
      const next = normalizePreferences(data)
      if (!next || samePreferences(next, snapshot)) return
      try {
        persist(storageOrThrow(), next)
        memoryOnly = false
      } catch { memoryOnly = true }
      snapshot = next
      for (const notify of listeners) notify()
    },
  }
}

export const optimizerPreferences = createPreferences(undefined, { onSync: () => optimizerHostConfig.sync() })
export const setOptimizerModel = model => optimizerPreferences.set(model)
export const setInjectContext = value => optimizerPreferences.setInjectContext(value)
export const setContextTurns = value => optimizerPreferences.setContextTurns(value)
export const setContextMaxChars = value => optimizerPreferences.setContextMaxChars(value)

const optimizerHostConfig = createHostConfig({
  id: 'prompt-optimizer-silicon-based',
  defaults: {
    model: null,
    injectContext: DEFAULT_PREFERENCES.injectContext,
    contextTurns: DEFAULT_PREFERENCES.contextTurns,
    contextMaxChars: DEFAULT_PREFERENCES.contextMaxChars,
  },
  collect: () => optimizerPreferences.collect(),
  apply: data => optimizerPreferences.applyHost(data),
})
