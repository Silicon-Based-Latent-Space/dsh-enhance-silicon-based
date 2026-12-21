import { syncSettingsHost } from './host-preferences.js'

const key = 'dsh.silicon-based.settings.menu'
// The enhanced Silicon-based menu is the default; users can switch to the stock one.
const DEFAULT_MENU = true
const listeners = new Set()
let snapshot = { menu: DEFAULT_MENU }
let memoryOnly = false

function restore() {
  try {
    const stored = window.localStorage.getItem(key)
    const menu = stored === null ? DEFAULT_MENU : stored !== 'false'
    if (menu !== snapshot.menu) snapshot = { menu }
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

export const menuPreferences = {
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

export function setSiliconMenu(menu) {
  if (menu === snapshot.menu) return
  commit(menu)
  syncSettingsHost()
}

function commit(menu) {
  snapshot = { menu }
  try {
    window.localStorage.setItem(key, String(menu))
    memoryOnly = false
  } catch {
    memoryOnly = true
  }
  notify()
}

// Host adoption writes the cache without echoing back into the Host file.
export function applyMenuFromHost(menu) {
  if (typeof menu !== 'boolean' || menu === snapshot.menu) return
  commit(menu)
}
