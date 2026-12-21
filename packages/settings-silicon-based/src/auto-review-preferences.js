import { syncSettingsHost } from './host-preferences.js'

const key = 'dsh.silicon-based.settings.skip-auto-review-confirmation'
const listeners = new Set()
let snapshot = { skipAutoReviewConfirmation: false }
let memoryOnly = false

function restore() {
  try {
    const skipAutoReviewConfirmation = window.localStorage.getItem(key) === 'true'
    if (skipAutoReviewConfirmation !== snapshot.skipAutoReviewConfirmation) {
      snapshot = { skipAutoReviewConfirmation }
    }
    memoryOnly = false
  } catch {
    // Keep the last usable value when storage is inaccessible.
  }
}

function notify() {
  for (const listener of Array.from(listeners)) listener()
}

function onStorage(event) {
  if (event.key !== null && event.key !== key) return
  const previous = snapshot
  restore()
  if (snapshot !== previous) notify()
}

export const autoReviewPreferences = {
  getSnapshot() {
    if (!listeners.size && !memoryOnly) restore()
    return snapshot
  },
  subscribe(notify) {
    if (!listeners.size) {
      window.addEventListener('storage', onStorage)
      if (!memoryOnly) restore()
    }
    listeners.add(notify)
    return () => {
      listeners.delete(notify)
      if (!listeners.size) window.removeEventListener('storage', onStorage)
    }
  },
}

export function setSkipAutoReviewConfirmation(skipAutoReviewConfirmation) {
  if (skipAutoReviewConfirmation === snapshot.skipAutoReviewConfirmation) return
  commit(skipAutoReviewConfirmation)
  syncSettingsHost()
}

function commit(skipAutoReviewConfirmation) {
  snapshot = { skipAutoReviewConfirmation }
  try {
    window.localStorage.setItem(key, String(skipAutoReviewConfirmation))
    memoryOnly = false
  } catch {
    memoryOnly = true
  }
  notify()
}

export function applyAutoReviewFromHost(skipAutoReviewConfirmation) {
  if (typeof skipAutoReviewConfirmation !== 'boolean' || skipAutoReviewConfirmation === snapshot.skipAutoReviewConfirmation) return
  commit(skipAutoReviewConfirmation)
}
