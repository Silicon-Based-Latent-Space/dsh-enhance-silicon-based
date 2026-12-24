import React from 'react'
import { IconChevronDownOutlineRegular, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { effects } from './effects/registry.js'
import {
  isHolidayShowing, readComposerEffect, subscribeComposerEffect, writeComposerEffect,
} from './preference.js'
import styles from './plugin-settings.css'

const h = React.createElement
const environmentSnapshots = new Map()

function environmentSnapshot() {
  const id = readComposerEffect().id
  const seasonal = isHolidayShowing()
  const key = `${id}:${seasonal}`
  if (!environmentSnapshots.has(key)) environmentSnapshots.set(key, { environment: id })
  return environmentSnapshots.get(key)
}

/** The plugin's own page settings: left label and hint, right-aligned control. */
export function PluginSettings({ form, t, useMediaQuery }) {
  const subscribe = React.useCallback(listener => form.subscribe(listener), [form])
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const holiday = React.useSyncExternalStore(subscribe, getSnapshot)
  const environment = React.useSyncExternalStore(subscribeComposerEffect, environmentSnapshot)
  const [busy, setBusy] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const holidayValue = holiday.value?.holiday !== false
  const writable = holiday.status === 'ready' && holiday.writable && !busy
  const hint = reducedMotion ? t('reduced') : isHolidayShowing() ? t('seasonal') : t('description')
  const options = effects.map(effect => ({ id: effect.id, label: t(`option.${effect.id}`) }))
  const selected = options.find(option => option.id === environment.environment)

  async function toggleHoliday(next) {
    if (!writable) return
    setBusy(true)
    try {
      await form.set('holiday', next)
    } catch {
      // The form keeps its last accepted value; the unchanged switch is feedback.
    } finally {
      setBusy(false)
    }
  }

  return h(React.Fragment, null,
    h('style', null, styles),
    h('div', { className: 'ce-row', 'data-control': 'switch' },
      h('div', { className: 'ce-text' },
        h('span', { className: 'ce-label' }, t('holiday')),
        h('p', { className: 'ce-hint' }, t('holidayHint'))),
      h(Switch, {
        checked: holidayValue,
        onChange: next => { void toggleHoliday(next) },
        label: t('holiday'),
        disabled: !writable,
      })),
    h('div', { className: 'ce-row', 'data-control': 'choice' },
      h('div', { className: 'ce-text' },
        h('span', { className: 'ce-label' }, t('label')),
        h('p', { className: 'ce-hint' }, hint)),
      h('div', { className: 'ce-select-wrap' },
        h(Menu, {
          open: menuOpen,
          onClose: () => setMenuOpen(false),
          onSelect: next => {
            setMenuOpen(false)
            writeComposerEffect(next)
          },
          portal: true,
          align: 'end',
          selectedId: environment.environment,
          items: options,
          anchor: h('button', {
            type: 'button',
            className: 'ce-select',
            disabled: busy,
            'aria-label': `${t('label')} ${selected?.label ?? ''}`,
            'aria-haspopup': 'menu',
            'aria-expanded': menuOpen,
            onClick: () => setMenuOpen(open => !open),
          }, selected?.label ?? '—', h(IconChevronDownOutlineRegular, { size: 14 })),
        }))))
}
