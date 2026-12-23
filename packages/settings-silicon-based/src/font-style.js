import { syncSettingsHost } from './host-preferences.js'

export const FONT_STYLE_KEY = 'dsh.silicon-based.settings.fontStyle'
export const DEFAULT_FONT_STYLE = 'default'
export const FONT_STYLE_VALUES = ['default', 'source-han-serif', 'lxgw-wenkai']
export const FONT_FAMILY_ALIASES = {
  'source-han-serif': 'SBC Source Han Serif',
  'lxgw-wenkai': 'SBC LXGW WenKai',
}
const API = 'api/settings-silicon-based/font'

const listeners = new Set()
let snapshot = DEFAULT_FONT_STYLE
let memoryOnly = false

export function normalizeFontStyle(value) {
  if (value === 'source-han-serif' || value === 'lxgw-wenkai') return value
  if (value === 'serif') return 'source-han-serif'
  return 'default'
}

function restore() {
  try {
    const stored = globalThis.window?.localStorage.getItem(FONT_STYLE_KEY)
    const next = normalizeFontStyle(stored)
    if (next !== snapshot) snapshot = next
    memoryOnly = false
  } catch {
    // Keep the last usable value when storage is inaccessible.
  }
}

function notify() {
  for (const listener of Array.from(listeners)) listener()
}

function onStorage(event) {
  if (event.key !== null && event.key !== FONT_STYLE_KEY) return
  const previous = snapshot
  restore()
  if (snapshot !== previous) notify()
}

export const fontStylePreferences = {
  getSnapshot() {
    if (!listeners.size && !memoryOnly) restore()
    return snapshot
  },
  subscribe(listener) {
    if (!listeners.size) {
      globalThis.window?.addEventListener('storage', onStorage)
      if (!memoryOnly) restore()
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) globalThis.window?.removeEventListener('storage', onStorage)
    }
  },
}

export function setFontStyle(value) {
  if (!FONT_STYLE_VALUES.includes(value)) return false
  if (value === snapshot) return true
  snapshot = value
  try {
    globalThis.window?.localStorage.setItem(FONT_STYLE_KEY, value)
    memoryOnly = false
  } catch {
    memoryOnly = true
  }
  notify()
  syncSettingsHost()
  return true
}

// Host adoption writes the cache without echoing back into the Host file.
export function applyFontStyleFromHost(value) {
  const next = normalizeFontStyle(value)
  if (next === snapshot) return
  snapshot = next
  try {
    globalThis.window?.localStorage.setItem(FONT_STYLE_KEY, next)
    memoryOnly = false
  } catch {
    memoryOnly = true
  }
  notify()
}

export async function getFontState(id) {
  const response = await globalThis.fetch(`${API}?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('font status failed')
  return await response.json()
}

export async function getFontStatus(id) {
  if (typeof globalThis.fetch !== 'function') return false
  return (await getFontState(id))?.installed === true
}

export async function downloadFont(id) {
  const preferProxy = typeof globalThis.navigator !== 'undefined'
    && /^zh/i.test(globalThis.navigator.language ?? '')
  const response = await globalThis.fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, preferProxy }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || data?.ok !== true) {
    throw Object.assign(new Error(data?.code ?? 'download-failed'), { code: data?.code ?? 'download-failed' })
  }
  return data
}

export async function loadFontFamily(id) {
  const alias = FONT_FAMILY_ALIASES[id]
  if (!alias || typeof document === 'undefined' || document.fonts === undefined) return
  try {
    await document.fonts.load(`500 16px "${alias}"`)
  } catch {
    // The CSS fallback chain still applies if the downloaded face cannot load.
  }
}

// The setting is global (conversation messages only), so its stylesheet lives
// for the lifetime of the plugin instead of only while the appearance menu is open.
export function installFontStyle(css) {
  if (typeof document === 'undefined') return () => {}
  const style = document.createElement('style')
  style.dataset.sbcFontStyle = ''
  style.textContent = css
  document.head.appendChild(style)
  const root = document.documentElement
  const apply = () => {
    const value = fontStylePreferences.getSnapshot()
    if (value === 'default') delete root.dataset.sbcFontStyle
    else root.dataset.sbcFontStyle = value
  }
  apply()
  const unsubscribe = fontStylePreferences.subscribe(apply)
  const value = fontStylePreferences.getSnapshot()
  if (value !== 'default' && typeof globalThis.fetch === 'function') {
    void getFontStatus(value).then(installed => {
      if (!installed) setFontStyle('default')
    }).catch(() => {})
  }
  return () => {
    unsubscribe()
    style.remove()
    delete root.dataset.sbcFontStyle
  }
}
