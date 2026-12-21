import { createHostConfig } from '../../settings-silicon-based/src/host-config.js'

const key = 'dsh.silicon-based.model-picker.show-icons'
const RAIL_WIDTH_KEY = 'dsh.silicon-based.model-picker.rail-width'
const listeners = new Set()
let snapshot = { showModelIcons: true }
let memoryOnly = false

function restore() {
  try {
    const showModelIcons = window.localStorage.getItem(key) !== 'false'
    if (showModelIcons !== snapshot.showModelIcons) snapshot = { showModelIcons }
    memoryOnly = false
  } catch {
    // Keep the last usable value if storage is inaccessible.
  }
}

function onStorage(event) {
  if (event.key !== key && event.key !== null) return
  const previous = snapshot
  restore()
  if (snapshot !== previous) for (const notify of listeners) notify()
}

export const pickerPreferences = {
  getSnapshot() {
    // A different window can change the preference while both panels are closed.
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

export function setShowModelIcons(showModelIcons) {
  if (showModelIcons === snapshot.showModelIcons) return
  snapshot = { showModelIcons }
  try {
    window.localStorage.setItem(key, String(showModelIcons))
    memoryOnly = false
  } catch {
    memoryOnly = true
  }
  for (const notify of listeners) notify()
  syncModelPickerHost()
}

function readRailWidth() {
  try {
    const raw = window.localStorage.getItem(RAIL_WIDTH_KEY)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : null
  } catch { return null }
}

function applyHostPreferences(data) {
  if (!data || typeof data !== 'object') return
  if (typeof data.showModelIcons === 'boolean' && data.showModelIcons !== snapshot.showModelIcons) {
    snapshot = { showModelIcons: data.showModelIcons }
    try { window.localStorage.setItem(key, String(data.showModelIcons)); memoryOnly = false } catch { memoryOnly = true }
    for (const notify of listeners) notify()
  }
  if (typeof data.railWidth === 'number' && Number.isFinite(data.railWidth)) {
    try { window.localStorage.setItem(RAIL_WIDTH_KEY, String(data.railWidth)) } catch { /* cache only */ }
  }
}

const modelPickerHostConfig = createHostConfig({
  id: 'model-picker-silicon-based',
  defaults: { showModelIcons: true, railWidth: null },
  collect: () => ({ showModelIcons: getSnapshot().showModelIcons, railWidth: readRailWidth() }),
  apply: applyHostPreferences,
})

export function syncModelPickerHost() {
  modelPickerHostConfig.sync()
}
