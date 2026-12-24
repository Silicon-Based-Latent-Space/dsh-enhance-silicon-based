import { resolveSelectable, seasonalEffect } from './effects/registry.js'
import { createHostConfig } from '../../../shared/host-config.js'

const storageKey = 'dsh.silicon-based.composer-effects.environment'
const listeners = new Set()

// Keep the current selection usable even when storage rejects writes.
let sessionEffect

export function readComposerEffect() {
  if (sessionEffect !== undefined) return sessionEffect
  try {
    return resolveSelectable(window.localStorage?.getItem(storageKey))
  } catch {
    return resolveSelectable()
  }
}

function notify() {
  for (const listener of Array.from(listeners)) listener()
}

export function readActiveEffect(now = new Date()) {
  const seasonal = holidayEnabled() ? seasonalEffect(now) : undefined
  return seasonal ?? readComposerEffect()
}

// The existing Host switch is an opt-out. Outside the window it cannot turn
// the seasonal atmosphere on, and an opted-out user keeps their own choice.
let holidayForm

function holidayEnabled() {
  return holidayForm?.getSnapshot()?.value?.holiday !== false
}

export function isHolidayShowing(now = new Date()) {
  return holidayEnabled() && Boolean(seasonalEffect(now))
}

export function connectHolidaySettings(form) {
  holidayForm = form
  const unsubscribe = form?.subscribe(notify) ?? (() => {})
  notify()
  return () => {
    unsubscribe()
    if (holidayForm === form) holidayForm = undefined
    notify()
  }
}

// The seasonal window is date-based, so React needs one notification when the
// local date rolls over even if the user does not type or open Settings.
let midnightTimer

function scheduleMidnight() {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  midnightTimer = setTimeout(() => {
    midnightTimer = undefined
    if (listeners.size) {
      scheduleMidnight()
      notify()
    }
  }, Math.max(1, next.getTime() - now.getTime()))
}

function onStorage(event) {
  if (event.key !== null && event.key !== storageKey) return
  sessionEffect = undefined
  notify()
}

export function subscribeComposerEffect(listener) {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('storage', onStorage)
    scheduleMidnight()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('storage', onStorage)
      clearTimeout(midnightTimer)
      midnightTimer = undefined
    }
  }
}

export function writeComposerEffect(value) {
  const next = resolveSelectable(value)
  try {
    window.localStorage.setItem(storageKey, next.id)
    sessionEffect = undefined
  } catch {
    sessionEffect = next
  }
  notify()
  void composerHostConfig.sync().catch(() => { /* local choice already applied; Host sync is best-effort */ })
}

function applyHostPreference(data) {
  const next = resolveSelectable(data?.environment)
  try {
    window.localStorage.setItem(storageKey, next.id)
    sessionEffect = undefined
  } catch {
    sessionEffect = next
  }
  notify()
}

const composerHostConfig = createHostConfig({
  id: 'composer-effects-silicon-based',
  defaults: { environment: resolveSelectable().id },
  collect: () => ({ environment: readComposerEffect().id }),
  apply: applyHostPreference,
})
