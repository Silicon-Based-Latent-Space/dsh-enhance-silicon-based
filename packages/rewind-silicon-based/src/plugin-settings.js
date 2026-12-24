import React from 'react'
import { IconChevronDownOutlineRegular, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import styles from './plugin-settings.css'

const h = React.createElement
const switches = ['enabled', 'showButton', 'refill', 'trackFiles']
const MiB = 1024 ** 2
const choices = {
  defaultMode: ['conversation', 'both'],
  maxCheckpoints: [10, 25, 50, 100, 200, 500],
  maxBytes: [128, 256, 512, 1024, 2048, 4096].map(n => n * MiB),
}

function labelFor(field, value, t) {
  if (field === 'defaultMode') return t(value)
  if (field === 'maxBytes') return value < 1024 * MiB ? `${value / MiB} MB` : `${value / (1024 * MiB)} GB`
  return String(value)
}

function Choice({ field, value, t, disabled, failed, onChange }) {
  const [open, setOpen] = React.useState(false)
  const options = choices[field].map(id => ({ id: String(id), label: labelFor(field, id, t) }))
  const selected = options.find(option => option.id === String(value))
  return h('div', { className: 'rs-select-wrap' },
    h(Menu, {
      open: open && !disabled,
      onClose: () => setOpen(false),
      onSelect: id => { setOpen(false); onChange(id) },
      portal: true,
      align: 'end',
      selectedId: String(value),
      items: options,
      anchor: h('button', {
        type: 'button', className: 'rs-select', disabled,
        'aria-label': `${t(field)} ${selected?.label ?? ''}`, 'aria-haspopup': 'menu', 'aria-expanded': open,
        onClick: () => setOpen(current => !current),
      }, selected?.label ?? '—', h(IconChevronDownOutlineRegular, { size: 14 })),
    }),
    failed && h('span', { className: 'rs-error', role: 'alert' }, t('failed')))
}

export function PluginSettings({ form, t }) {
  const subscribe = React.useCallback(listener => form.subscribe(listener), [form])
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot)
  const [failures, setFailures] = React.useState(() => new Set())
  const value = snapshot.status === 'ready' ? snapshot.value : undefined
  const disabled = snapshot.status !== 'ready' || !snapshot.writable

  async function setField(field, next) {
    try {
      const saved = await form.set(field, next)
      setFailures(previous => {
        const changed = saved ? previous.delete(field) : !previous.has(field) && previous.add(field)
        return changed ? new Set(previous) : previous
      })
    } catch {
      setFailures(previous => previous.has(field) ? previous : new Set(previous).add(field))
    }
  }

  return h(React.Fragment, null,
    h('style', null, styles),
    switches.map(field => h('div', { className: 'rs-row', 'data-control': 'switch', key: field },
      h('div', { className: 'rs-text' },
        h('span', { className: 'rs-label' }, t(field)),
        field === 'trackFiles' && h('p', { className: 'rs-hint' }, t('tracking'))),
      h(Switch, {
        checked: value?.[field] === true,
        onChange: next => { void setField(field, next) },
        label: t(field), disabled,
      }))),
    Object.keys(choices).map(field => h('div', { className: 'rs-row', 'data-control': 'choice', key: field },
      h('div', { className: 'rs-text' }, h('span', { className: 'rs-label' }, t(field))),
      h(Choice, {
        field, value: value?.[field], t, disabled, failed: failures.has(field),
        onChange: id => { void setField(field, Number.isFinite(Number(id)) ? Number(id) : id) },
      }))))
}
