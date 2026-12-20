import React from 'react'
import css from './page.css'
import menuCss from './menu.css'
import { ChoiceMenu } from './menu.js'
import { ModelChoice } from './model-choice.js'
import { text } from './registry.js'

const h = React.createElement

function navigateTabs(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const buttons = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'))
  const index = buttons.indexOf(event.target)
  if (index < 0) return
  let next
  switch (event.key) {
    case 'ArrowRight': next = (index + 1) % buttons.length; break
    case 'ArrowLeft': next = (index + buttons.length - 1) % buttons.length; break
    case 'Home': next = 0; break
    case 'End': next = buttons.length - 1; break
    default: return
  }
  event.preventDefault()
  buttons[next].focus()
  buttons[next].click()
}

export function SettingsPage({
  tabs, sections, t, useMediaQuery, useDocumentPortal, useDocumentViewport, useMobile, modelCatalog,
}) {
  const plugins = React.useSyncExternalStore(tabs.subscribe, tabs.getSnapshot)
  const groups = React.useSyncExternalStore(sections.subscribe, sections.getSnapshot)
  const [selected, select] = React.useState(null)
  const [pending, setPending] = React.useState(() => new Map())
  const [failed, setFailed] = React.useState(() => new Map())
  // General is permanent and has no plugin id to collide with.
  const items = [null, ...plugins]
  const current = plugins.includes(selected) ? selected : null
  const id = React.useId()

  async function toggle(panel, field, next) {
    const { form } = panel
    if (pending.has(form)) return
    setPending(previous => new Map(previous).set(form, { panel, field }))
    setFailed(previous => {
      const remaining = new Map(previous)
      remaining.delete(panel)
      return remaining
    })
    let saved = false
    try {
      saved = await form.set(field, next)
    } catch {
      // Rejections and refused writes use the same localized feedback.
    } finally {
      if (!saved) setFailed(previous => new Map(previous).set(panel, field))
      setPending(previous => {
        const remaining = new Map(previous)
        remaining.delete(form)
        return remaining
      })
    }
  }

  function renderPanel(panel) {
    if (!panel.rows.length && !panel.switches.length) return h('p', { className: 'sbc-empty' }, t('noOptions'))
    return h('div', { className: 'sbc-card' },
      panel.switches.length > 0 && h(SwitchPanel, { panel, t, pending: pending.get(panel.form), failed: failed.get(panel), toggle }),
      panel.rows.length > 0 && h(PreferenceRows, {
        panel, useMediaQuery, useDocumentPortal, useDocumentViewport, useMobile, modelCatalog, t,
      }))
  }

  function renderGeneral() {
    if (!groups.length) return h('p', { className: 'sbc-empty', role: 'status' }, t('empty'))
    return groups.map((group, index) => h('section', {
      key: group.id, className: 'sbc-section', 'aria-labelledby': `${id}-group-${index}`,
    }, h('h3', { id: `${id}-group-${index}` }, group.title()), renderPanel(group)))
  }

  return h('section', { className: 'sbc-page' },
    h('style', null, css + '\n' + menuCss),
    h('h2', null, t('title')),
    h('div', { className: 'sbc-plugins', role: 'tablist', 'aria-label': t('plugins'), onKeyDown: navigateTabs },
      items.map((item, index) => h('button', {
        key: item?.id ?? '', type: 'button', role: 'tab', id: `${id}-tab-${index}`,
        'aria-selected': item === current, tabIndex: item === current ? 0 : -1,
        'aria-controls': `${id}-panel-${index}`, onClick: () => select(item),
      }, item ? item.title() : t('general')))),
    items.map((item, index) => h('section', {
      key: item?.id ?? '', id: `${id}-panel-${index}`, role: 'tabpanel',
      'aria-labelledby': `${id}-tab-${index}`, hidden: item !== current, tabIndex: 0,
    }, item === current && (item ? renderPanel(item) : renderGeneral()))),
  )
}

// A throwing callback or an invalid return must not take down the whole settings page:
// the row degrades to an empty (disabled) menu and the failure is logged.
function resolveChoices(field, options) {
  if (typeof options !== 'function') return options
  try {
    return options()
  } catch (error) {
    console.warn(`[settings-silicon-based] options() for "${field}" failed:`, error)
    return []
  }
}

// Plugins supply a snapshot and field descriptors. All hooks live here.
function PreferenceRows({ panel: { store, rows }, ...runtime }) {
  const subscribe = React.useCallback(listener => store.subscribe(listener), [store])
  const snapshot = React.useSyncExternalStore(subscribe, () => store.getSnapshot())
  const reducedMotion = runtime.useMediaQuery('(prefers-reduced-motion: reduce)')
  return rows.map(({ field, label, hint, options, onChange, control }) => {
    const value = snapshot?.[field]
    const model = control === 'model'
    const choices = resolveChoices(field, options)
    const valid = model
      ? value === null || typeof value?.provider === 'string' && typeof value?.model === 'string'
      : choices ? typeof value === 'string' : typeof value === 'boolean'
    return h(SettingRow, {
      key: field, label: text(label, field), hint: text(hint, '', { reducedMotion }),
      options: choices?.map(item => ({ id: item.id, label: text(item.label, item.id) })),
      control: model ? 'model' : undefined,
      value: valid ? value : model ? null : false, disabled: !valid, onChange, runtime,
    })
  })
}

function SettingRow({ label, hint, options, value, onChange, disabled = false, busy = false, error, control, runtime }) {
  const id = React.useId()
  const hintId = hint ? id : undefined
  if (control === 'model') {
    return h('div', { className: 'sbc-row', 'data-control': 'model' },
      h('div', { className: 'sbc-text' }, label, hint && h('small', { id, role: 'status' }, hint)),
      h(ModelChoice, { label, hintId, value, onChange, disabled, catalog: runtime.modelCatalog, ...runtime }))
  }
  return h('div', { className: 'sbc-row', 'data-control': options ? 'choice' : 'switch' },
    h('div', { className: 'sbc-text' }, label, hint && h('small', { id, role: 'status' }, hint),
      error && h('div', { role: 'alert' }, error)),
    options ? h(ChoiceMenu, { label, hintId, options, value, onChange, disabled }) :
      h('button', {
        className: 'sbc-switch', type: 'button', role: 'switch', 'aria-label': label,
        'aria-describedby': hintId, 'aria-checked': value, 'aria-busy': busy,
        disabled, onClick: () => onChange(!value),
      }))
}

function SwitchPanel({ panel, t, pending, failed, toggle }) {
  const { form, switches } = panel
  const subscribe = React.useCallback(listener => form.subscribe(listener), [form])
  const { status, writable, value } = React.useSyncExternalStore(subscribe, () => form.getSnapshot())
  return h(React.Fragment, null,
    status !== 'ready' ? h('p', { role: 'status' }, t(status)) :
      switches.map(({ field, label, hint }) => h(SettingRow, {
        key: field, label: text(label, field), hint: text(hint), value: value[field] === true,
        error: failed === field && t('failed'),
        busy: pending?.panel === panel && pending.field === field,
        disabled: !writable || Boolean(pending), onChange: next => toggle(panel, field, next),
      })),
    status === 'ready' && !writable && h('p', { role: 'status' }, t('readonly')),
  )
}
