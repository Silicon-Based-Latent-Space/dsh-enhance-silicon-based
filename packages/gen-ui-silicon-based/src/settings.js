import React from 'react'
import { createHostConfig } from '../../../shared/host-config.js'

const storageKey = 'dsh.silicon-based.gen-ui.settings'
const hostId = 'gen-ui-silicon-based'
const defaults = { view: 'diagram', theme: 'auto', fit: true, toolbar: true, preview: true, model: null }
const choices = { view: ['diagram', 'source'], theme: ['auto', 'light', 'dark'] }
const fields = Object.keys(defaults)
const listeners = new Set()
let snapshot = defaults
let memoryOnly = false

export const settingsLocales = {
  zh: {
    'settings.title': '生成式 UI',
    'settings.enabled': 'OpenUI 自动排版',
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
    'settings.model': '手动排版模型',
    'settings.modelHint': '仅用于手动排版，会把该条回复发送给所选模型；不设置时跟随当前会话模型。',
  },
  en: {
    'settings.title': 'Generative UI',
    'settings.enabled': 'OpenUI automatic layout',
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
    'settings.model': 'Manual layout model',
    'settings.modelHint': 'Used only for manual layout and sends that reply to the chosen model. Follows the session model when unset.',
  },
}

function normalizeModel(value) {
  if (value === null || value === undefined) return null
  if (!value || typeof value !== 'object') return undefined
  const { provider, model } = value
  if (typeof provider !== 'string' || !provider || typeof model !== 'string' || !model) return undefined
  return { provider, model }
}

function normalize(saved) {
  const next = { ...defaults }
  for (const field of fields) {
    const value = saved?.[field]
    if (field === 'model') {
      const model = normalizeModel(value)
      if (model !== undefined) next[field] = model
    } else if (choices[field] ? choices[field].includes(value) : typeof value === 'boolean') next[field] = value
  }
  return next
}

function sameModel(a, b) {
  const left = a ?? null
  const right = b ?? null
  if (left === right) return true
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false
  return left.provider === right.provider && left.model === right.model
}

function sameField(field, a, b) {
  return field === 'model' ? sameModel(a, b) : a === b
}

function withPreservedModel(next, current) {
  if (sameModel(current.model, next.model)) next.model = current.model
  return next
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
  const next = normalize(saved)
  memoryOnly = false
  // React compares snapshots by reference, including across a resubscription.
  if (!fields.every(field => sameField(field, snapshot[field], next[field]))) {
    snapshot = withPreservedModel(next, snapshot)
  }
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
  const next = field === 'model' ? normalizeModel(value) : value
  if (next === undefined || sameField(field, snapshot[field], next)) return
  snapshot = field === 'model' ? { ...snapshot, model: next } : { ...snapshot, [field]: next }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(snapshot))
    memoryOnly = false
  } catch {
    // Keep changes usable through unmounts when storage is unavailable or full.
    memoryOnly = true
  }
  for (const notify of listeners) notify()
  genUiHostConfig.sync().catch(() => {})
}

function applyHostSettings(data) {
  if (!data || typeof data !== 'object') return
  const next = normalize(data)
  if (fields.every(field => sameField(field, next[field], snapshot[field]))) return
  try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* cache stays in memory */ }
  snapshot = withPreservedModel(next, snapshot)
  memoryOnly = false
  for (const notify of listeners) notify()
}

const genUiHostConfig = createHostConfig({
  id: hostId,
  defaults,
  collect: () => ({ ...getSnapshot() }),
  apply: applyHostSettings,
})

export function useSettings() {
  return React.useSyncExternalStore(subscribe, getSnapshot)
}

export const preferences = { subscribe, getSnapshot }

const modelRow = { field: 'model', control: 'model' }

export function registerSettings(ctx, name) {
  const form = ctx.configForms.get(name)
  ctx.inject(['siliconSettings'], child => {
    const t = ctx.locale.bind(name)
    child.effect(() => child.siliconSettings.registerTab({
      id: name, order: 20, title: () => t('settings.title'), form,
      switches: [{ field: 'enabled', label: () => t('settings.enabled') }],
      store: preferences,
      rows: fields.map(field => ({
        field,
        ...(field === 'model' ? modelRow : { options: choices[field]?.map(id => ({ id, label: () => t(`settings.${id}`) })) }),
        label: () => t(`settings.${field}`),
        hint: field === 'model' ? () => t('settings.modelHint') : undefined,
        onChange: value => update(field, value),
      })),
    }))
  })
}
