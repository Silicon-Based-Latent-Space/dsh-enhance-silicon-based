/**
 * Per-workspace appearance and extra source folders, keyed by the stable
 * Workspace id. localStorage is the synchronous cache; the settings plugin's
 * unified Host config bridge (`config-workspace-editor.json`) is the durable
 * authority. The Workspace record itself is never modified: the name is the
 * only field that changes DSH state, through WorkspaceController.rename.
 *
 * Shape:
 *   { version: 1, workspaces: { [workspaceId]: { icon, color, folders } } }
 *
 * `icon: null` and `color: null` mean the native folder and system color.
 * An all-default entry is deleted so restoring defaults leaves no residue.
 */
import { DEFAULT_ICON_ID, isIconId } from './icon-ids.js'
import { normalizeColor } from './colors.js'

export const META_STORAGE_KEY = ['dsh', 'silicon', 'workspace-editor', 'v1'].join('.')
export const META_VERSION = 1
export const MAX_FOLDERS = 32
export const MAX_FOLDER_LENGTH = 4096

export const EMPTY_META = Object.freeze({
  icon: null,
  color: null,
  folders: Object.freeze([]),
})

/**
 * Normalize a list of extra source folders; returns a new frozen array.
 * Deliberately does NOT truncate to MAX_FOLDERS: historical over-limit data
 * must stay visible so the dialog can ask the user to trim it before saving.
 */
export function normalizeFolders(value) {
  if (!Array.isArray(value)) return EMPTY_META.folders
  const folders = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const path = item.trim()
    if (path === '' || path.length > MAX_FOLDER_LENGTH || seen.has(path)) continue
    seen.add(path)
    folders.push(path)
  }
  return Object.freeze(folders)
}

/** Normalize one workspace entry. Invalid fields fall back to the system default. */
export function normalizeMeta(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_META
  const icon = isIconId(value.icon) && value.icon !== DEFAULT_ICON_ID ? value.icon : null
  const color = normalizeColor(value.color)
  const folders = normalizeFolders(value.folders)
  if (icon === null && color === null && folders.length === 0) return EMPTY_META
  return Object.freeze({ icon, color, folders })
}

/** Normalize the complete persisted map. */
export function normalizeAll(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.freeze({})
  const out = {}
  for (const [workspaceId, entry] of Object.entries(value)) {
    if (typeof workspaceId !== 'string' || workspaceId === ''
      || workspaceId === '__proto__' || workspaceId === 'constructor' || workspaceId === 'prototype') continue
    const normalized = normalizeMeta(entry)
    if (normalized !== EMPTY_META) out[workspaceId] = normalized
  }
  return Object.freeze(out)
}

function mapFromDocument(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.freeze({})
  if (value.version !== META_VERSION) return Object.freeze({})
  return normalizeAll(value.workspaces)
}

function readDocument(raw) {
  if (typeof raw !== 'string' || raw === '') return Object.freeze({})
  try {
    return mapFromDocument(JSON.parse(raw))
  } catch {
    return Object.freeze({})
  }
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/**
 * Create an isolated store. The plugin owns one instance; tests can pass a
 * fake storage and disable the cross-window storage listener.
 */
export function createMetaStore({
  storage = defaultStorage(),
  key = META_STORAGE_KEY,
  listen = typeof globalThis.addEventListener === 'function',
} = {}) {
  const listeners = new Set()
  let snapshot = readRaw()
  let disposed = false

  function readRaw() {
    try {
      return readDocument(storage?.getItem(key))
    } catch {
      return Object.freeze({})
    }
  }

  function emit() {
    for (const listener of listeners) {
      try { listener() } catch { /* a subscriber cannot undo a write */ }
    }
  }

  function persist(next) {
    const text = JSON.stringify({ version: META_VERSION, workspaces: next })
    if (Object.keys(next).length === 0) storage?.removeItem(key)
    else storage?.setItem(key, text)
  }

  function getAll() {
    return snapshot
  }

  function toDocument() {
    return { version: META_VERSION, workspaces: snapshot }
  }

  /** Adopt a value from the Host file without echoing it back. */
  function replace(value) {
    const all = mapFromDocument(value)
    try {
      persist(all)
    } catch {
      // A read-only or full localStorage must not block adopting the Host file.
    }
    snapshot = all
    emit()
    return snapshot
  }

  function get(workspaceId) {
    return Object.hasOwn(snapshot, workspaceId) ? snapshot[workspaceId] : EMPTY_META
  }

  /** Replace one entry; an empty entry is removed. Throws when storage rejects. */
  function set(workspaceId, value) {
    if (typeof workspaceId !== 'string' || workspaceId === ''
      || workspaceId === '__proto__' || workspaceId === 'constructor' || workspaceId === 'prototype') {
      throw new Error('invalid workspace id')
    }
    const next = { ...snapshot }
    const normalized = normalizeMeta(value)
    if (normalized === EMPTY_META) delete next[workspaceId]
    else next[workspaceId] = normalized
    const all = normalizeAll(next)
    persist(all)
    snapshot = all
    emit()
    return normalized
  }

  function remove(workspaceId) {
    return set(workspaceId, EMPTY_META)
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  function onStorage(event) {
    if (event?.key !== key && event?.key !== null) return
    snapshot = readRaw()
    emit()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    listeners.clear()
    if (listen) globalThis.removeEventListener?.('storage', onStorage)
  }

  if (listen && typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', onStorage)
  }

  return { key, getAll, get, set, remove, replace, toDocument, subscribe, dispose, getSnapshot: getAll }
}
