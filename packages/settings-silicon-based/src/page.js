import React from 'react'
import { Input, SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './page.css'
import menuCss from './menu.css'
import { ChoiceMenu } from './menu.js'
import { ModelChoice } from './model-choice.js'
import { text } from './registry.js'

const h = React.createElement

export function SettingsPage({
  tabs, sections, t, useMediaQuery, useDocumentPortal, useDocumentViewport, useMobile, modelCatalog, hideTitle = false,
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
  // Registry ids are non-empty, so the empty string is the permanent General tab.
  const tabItems = items.map((item, index) => ({
    value: item?.id ?? '',
    label: item ? item.title() : t('general'),
    id: `${id}-tab-${index}`,
    panelId: `${id}-panel-${index}`,
  }))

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
    hideTitle ? null : h('h2', null, t('title')),
    h(SegmentedTabs, {
      className: 'sbc-plugins', label: t('plugins'), value: current?.id ?? '', items: tabItems,
      onChange: value => select(value === '' ? null : plugins.find(item => item.id === value) ?? null),
    }),
    items.map((item, index) => h('section', {
      key: item?.id ?? '', id: `${id}-panel-${index}`, role: 'tabpanel', className: 'sbc-panel',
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

// Visibility predicates are supplied by plugins; a throw must not take down the page.
function rowShown(field, when, snapshot) {
  if (typeof when !== 'function') return true
  try {
    return Boolean(when(snapshot))
  } catch (error) {
    console.warn(`[settings-silicon-based] when() for "${field}" failed:`, error)
    return true
  }
}

// Plugins supply a snapshot and field descriptors. All hooks live here.
function PreferenceRows({ panel: { store, rows }, ...runtime }) {
  const subscribe = React.useCallback(listener => store.subscribe(listener), [store])
  const snapshot = React.useSyncExternalStore(subscribe, () => store.getSnapshot())
  const reducedMotion = runtime.useMediaQuery('(prefers-reduced-motion: reduce)')
  return rows.map(row => {
    if (!rowShown(row.field, row.when, snapshot)) return null
    const { field, label, hint, options, onChange, control, min, max, step } = row
    const value = snapshot?.[field]
    const model = control === 'model'
    const number = control === 'number'
    const choices = resolveChoices(field, options)
    const valid = model
      ? value === null || typeof value?.provider === 'string' && typeof value?.model === 'string'
      : number
        ? Number.isInteger(value) && (min === undefined || value >= min) && (max === undefined || value <= max)
        : choices ? typeof value === 'string' : typeof value === 'boolean'
    return h(SettingRow, {
      key: field, label: text(label, field), hint: text(hint, '', { reducedMotion }),
      options: choices?.map(item => ({ id: item.id, label: text(item.label, item.id) })),
      control: model ? 'model' : number ? 'number' : undefined,
      min, max, step,
      value: valid ? value : model ? null : number ? min ?? 0 : false, disabled: !valid, onChange, runtime,
    })
  })
}

function NumberChoice({ label, hintId, value, min, max, step, onChange, disabled, t, onError }) {
  const [text, setText] = React.useState(() => String(value ?? ''))
  const [lastValue, setLastValue] = React.useState(value)
  if (lastValue !== value) {
    setLastValue(value)
    setText(String(value ?? ''))
  }
  const message = key => (typeof t === 'function' ? t(key) : key)
  function commit(raw) {
    const number = typeof raw === 'string' ? Number(raw.trim()) : Number(raw)
    if (typeof raw !== 'string' || raw.trim() === '' || !Number.isInteger(number)
      || (min !== undefined && number < min) || (max !== undefined && number > max)) {
      setText(String(value ?? ''))
      onError?.(message('numberInvalid'))
      return
    }
    if (number === value) {
      setText(String(value ?? ''))
      onError?.(null)
      return
    }
    let accepted = false
    try {
      accepted = onChange(number)
    } catch {
      accepted = false
    }
    if (accepted === false) {
      // Refused by the writer: keep the stored value visible and explain why.
      setText(String(value ?? ''))
      onError?.(message('numberRejected'))
      return
    }
    setText(String(number))
    onError?.(null)
  }
  return h('div', { className: 'sbc-number-field' },
    h(Input, {
      type: 'number', inputMode: 'numeric', className: 'sbc-number-input',
      value: text, min, max, step, disabled,
      'aria-label': label, 'aria-describedby': hintId,
      onChange: event => { setText(event.target.value); onError?.(null) },
      onBlur: event => commit(event.target.value),
      onKeyDown: event => {
        if (event.key === 'Enter') {
          event.preventDefault?.()
          commit(event.currentTarget.value)
        }
      },
    }))
}

function SettingRow({
  label, hint, options, value, onChange, disabled = false, error, control, min, max, step, runtime,
}) {
  const id = React.useId()
  const hintId = hint ? id : undefined
  const [numberError, setNumberError] = React.useState(null)
  React.useEffect(() => { setNumberError(null) }, [value])
  if (control === 'model') {
    return h('div', { className: 'sbc-row', 'data-control': 'model' },
      h('div', { className: 'sbc-text' }, label, hint && h('small', { id, role: 'status' }, hint)),
      h(ModelChoice, { label, hintId, value, onChange, disabled, catalog: runtime.modelCatalog, ...runtime }))
  }
  if (control === 'number') {
    return h('div', { className: 'sbc-row', 'data-control': 'number' },
      h('div', { className: 'sbc-text' }, label, hint && h('small', { id, role: 'status' }, hint),
        numberError && h('div', { role: 'alert' }, numberError)),
      h(NumberChoice, {
        label, hintId, value, min, max, step, onChange, disabled, t: runtime.t, onError: setNumberError,
      }))
  }
  return h('div', { className: 'sbc-row', 'data-control': options ? 'choice' : 'switch' },
    h('div', { className: 'sbc-text' }, label, hint && h('small', { id, role: 'status' }, hint),
      error && h('div', { role: 'alert' }, error)),
    options ? h(ChoiceMenu, { label, hintId, options, value, onChange, disabled }) :
      h(Switch, { checked: value, onChange: next => onChange(next), label, disabled, describedBy: hintId }))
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
        disabled: !writable || Boolean(pending), onChange: next => toggle(panel, field, next),
      })),
    status === 'ready' && !writable && h('p', { role: 'status' }, t('readonly')),
  )
}
