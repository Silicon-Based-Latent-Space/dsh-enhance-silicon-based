import { createHostConfig } from '../../settings-silicon-based/src/host-config.js'

export const STORAGE_KEY = 'dsh.silicon-based.prompt-optimizer.model'

function normalize(value) {
  if (value === null) return null
  if (!value || typeof value !== 'object') return undefined
  const { provider, model } = value
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) return undefined
  return { provider, model }
}

function same(left, right) {
  return left === right || left?.provider === right?.provider && left?.model === right?.model
}

export function parsePreference(raw) {
  if (raw === null || raw === undefined) return null
  try { return normalize(JSON.parse(raw)) ?? null } catch { return null }
}

export function createPreferences(storage = () => globalThis.window?.localStorage, { onSync } = {}) {
  let snapshot = { model: null }
  let memoryOnly = false
  const listeners = new Set()

  function storageOrThrow() {
    const target = storage()
    if (!target) throw new Error('storage unavailable')
    return target
  }

  function restore() {
    try {
      const next = parsePreference(storageOrThrow().getItem(STORAGE_KEY))
      if (!same(next, snapshot.model)) snapshot = { model: next }
      memoryOnly = false
    } catch {
      // Keep the last usable selection if storage is inaccessible.
      memoryOnly = true
    }
  }

  function onStorage(event) {
    if (event.key !== STORAGE_KEY && event.key !== null) return
    const previous = snapshot
    restore()
    if (snapshot !== previous) for (const notify of listeners) notify()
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
    set(next) {
      const model = normalize(next)
      if (model === undefined) return false
      const previous = snapshot
      if (!same(previous.model, model)) snapshot = { model }
      try {
        const target = storageOrThrow()
        if (model === null) target.removeItem(STORAGE_KEY)
        else target.setItem(STORAGE_KEY, JSON.stringify(model))
        memoryOnly = false
      } catch {
        memoryOnly = true
      }
      if (snapshot !== previous) for (const notify of listeners) notify()
      onSync?.()
      return true
    },
    collect() { return { model: getSnapshot().model } },
    applyHost(data) {
      const model = normalize(data?.model)
      if (model === undefined || same(snapshot.model, model)) return
      try {
        const target = storageOrThrow()
        if (model === null) target.removeItem(STORAGE_KEY)
        else target.setItem(STORAGE_KEY, JSON.stringify(model))
        memoryOnly = false
      } catch { memoryOnly = true }
      snapshot = { model }
      for (const notify of listeners) notify()
    },
  }
}

export const optimizerPreferences = createPreferences(undefined, { onSync: () => optimizerHostConfig.sync() })
export const setOptimizerModel = model => optimizerPreferences.set(model)

const optimizerHostConfig = createHostConfig({
  id: 'prompt-optimizer-silicon-based',
  defaults: { model: null },
  collect: () => optimizerPreferences.collect(),
  apply: data => optimizerPreferences.applyHost(data),
})
