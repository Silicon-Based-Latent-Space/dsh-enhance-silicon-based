import React from 'react'
import { createHostConfig } from '../../settings-silicon-based/src/host-config.js'

const storageKey = 'dsh.silicon-based.mermaid.settings'
const defaults = { view: 'diagram', theme: 'auto', fit: true, toolbar: true, preview: true }
const choices = { view: ['diagram', 'source'], theme: ['auto', 'light', 'dark'] }
const fields = Object.keys(defaults)
const listeners = new Set()
let snapshot = defaults
let memoryOnly = false

export const settingsLocales = {
  zh: {
    'settings.title': 'Mermaid',
    'settings.view': '默认视图',
    'settings.diagram': '图表',
    'settings.source': '源码',
    'settings.theme': '图表主题',
    'settings.auto': '跟随 DSH',
    'settings.light': '浅色',
    'settings.dark': '深色',
    'settings.fit': '自动适应对话宽度',
    'settings.toolbar': '显示图表工具栏',
    'settings.preview': '启用放大预览',
  },
  en: {
    'settings.title': 'Mermaid',
    'settings.view': 'Default view',
    'settings.diagram': 'Diagram',
    'settings.source': 'Source',
    'settings.theme': 'Diagram theme',
    'settings.auto': 'Follow DSH',
    'settings.light': 'Light',
    'settings.dark': 'Dark',
    'settings.fit': 'Fit diagrams to chat width',
    'settings.toolbar': 'Show diagram toolbar',
    'settings.preview': 'Enable enlarged preview',
  },
}

function restore() {
  let raw
  try {
    raw = window.localStorage.getItem(storageKey)
  } catch {
    return
  }
  let saved
  try {
    saved = JSON.parse(raw)
  } catch {
    // A malformed entry is equivalent to having no saved preferences.
  }
  const next = { ...defaults }
  for (const field of fields) {
    const value = saved?.[field]
    if (choices[field] ? choices[field].includes(value) : typeof value === 'boolean') next[field] = value
  }
  memoryOnly = false
  // React compares snapshots by reference, including across a resubscription.
  if (fields.some(field => snapshot[field] !== next[field])) snapshot = next
}

function getSnapshot() {
  if (!listeners.size && !memoryOnly) restore()
  return snapshot
}

function onStorage(event) {
  if (event.key !== null && event.key !== storageKey) return
  const previous = snapshot
  restore()
  if (previous !== snapshot) for (const notify of listeners) notify()
}

function subscribe(notify) {
  if (!listeners.size) {
    window.addEventListener('storage', onStorage)
    if (!memoryOnly) restore()
  }
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
    if (!listeners.size) window.removeEventListener('storage', onStorage)
  }
}

function update(field, value) {
  if (snapshot[field] === value) return
  snapshot = { ...snapshot, [field]: value }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(snapshot))
    memoryOnly = false
  } catch {
    // Keep changes usable through unmounts when storage is unavailable or full.
    memoryOnly = true
  }
  for (const notify of listeners) notify()
  mermaidHostConfig.sync()
}

function applyHostSettings(data) {
  if (!data || typeof data !== 'object') return
  const next = { ...defaults }
  for (const field of fields) {
    const value = data[field]
    if (choices[field] ? choices[field].includes(value) : typeof value === 'boolean') next[field] = value
  }
  if (fields.every(field => next[field] === snapshot[field])) return
  try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* cache stays in memory */ }
  snapshot = next
  memoryOnly = false
  for (const notify of listeners) notify()
}

const mermaidHostConfig = createHostConfig({
  id: 'mermaid-silicon-based',
  defaults,
  collect: () => ({ ...getSnapshot() }),
  apply: applyHostSettings,
})

export function useSettings() {
  return React.useSyncExternalStore(subscribe, getSnapshot)
}

export function registerSettings(ctx, name) {
  ctx.inject(['siliconSettings'], child => {
    const t = ctx.locale.bind(name)
    child.effect(() => child.siliconSettings.registerGeneralSection({
      id: name, order: 20, title: () => t('settings.title'),
      store: { subscribe, getSnapshot },
      rows: fields.map(field => ({
        field, label: () => t(`settings.${field}`),
        options: choices[field]?.map(id => ({ id, label: () => t(`settings.${id}`) })),
        onChange: value => update(field, value),
      })),
    }))
  })
}
