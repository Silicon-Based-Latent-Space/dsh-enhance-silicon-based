import React from 'react'
import { IconChevronDownOutlineRegular, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createModelDirectory } from '../../../shared/model-catalog.js'
import { ModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import styles from './plugin-settings.css'

const h = React.createElement
const PICKER_KEYS = [
  'title', 'search', 'saving', 'empty', 'noResults', 'reasoning', 'loading',
  'retry', 'providerFailure', 'failed', 'inUse', 'select', 'providerAccount',
  'providerDefault', 'all', 'resize', 'back', 'paneUnavailable',
]

function pickerTranslator(t) {
  return key => t(`settings.picker.${PICKER_KEYS.includes(key) ? key : 'title'}`)
}

function ModelField({ value, onChange, catalog, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
  const valueRef = React.useRef(value)
  valueRef.current = value
  const onChangeRef = React.useRef(onChange)
  onChangeRef.current = onChange
  const directoryRef = React.useRef(null)
  if (directoryRef.current === null) {
    directoryRef.current = createModelDirectory(catalog, {
      readValue: () => valueRef.current,
      onChange: next => onChangeRef.current(next),
      errorText: () => t('settings.modelLoadFailed'),
    })
  }
  const directory = directoryRef.current
  React.useEffect(() => { void catalog.load() }, [catalog])
  const translate = React.useMemo(() => pickerTranslator(t), [t])
  return h(ModelPicker, {
    directory,
    load: directory.load,
    select: selection => selection === null ? directory.clear() : directory.select(selection),
    unsetLabel: t('settings.modelFollow'),
    variant: 'setting',
    labelText: t('settings.model'),
    locked: false,
    t: translate,
    useDocumentPortal,
    useDocumentViewport,
    useMobile,
    useMediaQuery,
  })
}

function Choice({ value, options, onChange, label, disabled }) {
  const [open, setOpen] = React.useState(false)
  const selected = options.find(option => option.id === value)
  return h('div', { className: 'gs-select-wrap' },
    h(Menu, {
      open: open && !disabled,
      onClose: () => setOpen(false),
      onSelect: next => { setOpen(false); onChange(next) },
      portal: true,
      align: 'end',
      selectedId: value,
      items: options,
      anchor: h('button', {
        type: 'button', className: 'gs-select', disabled,
        'aria-label': `${label} ${selected?.label ?? ''}`, 'aria-haspopup': 'menu', 'aria-expanded': open,
        onClick: () => setOpen(current => !current),
      }, selected?.label ?? '—', h(IconChevronDownOutlineRegular, { size: 14 })),
    }))
}

export function PluginSettings({ form, preferences, setPreference, catalog, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
  const formSubscribe = React.useCallback(listener => form.subscribe(listener), [form])
  const formSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const host = React.useSyncExternalStore(formSubscribe, formSnapshot)
  const settings = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  const enabled = host.value?.enabled === true
  const disabled = host.status !== 'ready' || !host.writable
  const choice = (field, ids, labels) => h('div', { className: 'gs-row', 'data-control': 'choice' },
    h('div', { className: 'gs-text' }, h('span', { className: 'gs-label' }, t(`settings.${field}`))),
    h(Choice, {
      value: settings[field], onChange: next => setPreference(field, next), disabled,
      label: t(`settings.${field}`),
      options: ids.map(id => ({ id, label: t(`settings.${labels[id] ?? id}`) })),
    }))
  const toggle = field => h('div', { className: 'gs-row', 'data-control': 'switch', key: field },
    h('div', { className: 'gs-text' }, h('span', { className: 'gs-label' }, t(`settings.${field}`))),
    h(Switch, { checked: settings[field] === true, onChange: next => setPreference(field, next),
      label: t(`settings.${field}`), disabled }))

  return h(React.Fragment, null,
    h('style', null, styles),
    h('div', { className: 'gs-row', 'data-control': 'switch' },
      h('div', { className: 'gs-text' }, h('span', { className: 'gs-label' }, t('settings.enabled'))),
      h(Switch, { checked: enabled, onChange: next => { void form.set('enabled', next) },
        label: t('settings.enabled'), disabled })),
    choice('view', ['diagram', 'source'], { diagram: 'diagram', source: 'source' }),
    choice('theme', ['auto', 'light', 'dark'], { auto: 'auto', light: 'light', dark: 'dark' }),
    toggle('fit'),
    toggle('toolbar'),
    toggle('preview'),
    h('div', { className: 'gs-row', 'data-control': 'model' },
      h('div', { className: 'gs-text' },
        h('span', { className: 'gs-label' }, t('settings.model')),
        h('p', { className: 'gs-hint' }, t('settings.modelHint'))),
      h('div', { className: 'gs-model' },
        h(ModelField, {
          value: settings.model, onChange: next => setPreference('model', next), catalog, t,
          useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery,
        }))))
}
