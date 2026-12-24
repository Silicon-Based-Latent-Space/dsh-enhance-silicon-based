import React from 'react'
import { Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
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
  return key => t(`picker.${PICKER_KEYS.includes(key) ? key : 'title'}`)
}

function ModelControl({ value, onChange, catalog, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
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

function NumberControl({ value, onChange, t }) {
  const [text, setText] = React.useState(() => String(value))
  const [error, setError] = React.useState(null)
  React.useEffect(() => { setText(String(value)) }, [value])

  function commit(raw) {
    const number = Number(raw)
    if (typeof raw !== 'string' || raw.trim() === '' || !Number.isInteger(number)
      || number < 2 || number > 50) {
      setText(String(value))
      setError(t('settings.contextInvalid'))
      return
    }
    setError(null)
    if (number !== value) onChange(number)
  }

  return h('div', { className: 'cp-number-control' },
    h(Input, {
      className: 'cp-number',
      type: 'number', inputMode: 'numeric', min: 2, max: 50, step: 1,
      value: text,
      'aria-label': t('settings.context'),
      onChange: event => { setText(event.target.value); setError(null) },
      onBlur: event => commit(event.target.value),
      onKeyDown: event => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          commit(event.target.value)
          event.currentTarget?.blur?.()
        }
      },
    }),
    error !== null && h('p', { className: 'cp-error', role: 'alert' }, error))
}

/** The plugin's own page settings: left label and hint, right-aligned control. */
export function PluginSettings({ preferences, catalog, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
  const snapshot = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  return h(React.Fragment, null,
    h('style', null, styles),
    h('div', { className: 'cp-row', 'data-control': 'switch' },
      h('div', { className: 'cp-text' },
        h('span', { className: 'cp-label' }, t('settings.title')),
        h('p', { className: 'cp-hint' }, t('settings.description'))),
      h(Switch, {
        checked: snapshot.enabled,
        onChange: next => preferences.set(next),
        label: t('settings.title'),
      })),
    h('div', { className: 'cp-row', 'data-control': 'model' },
      h('div', { className: 'cp-text' },
        h('span', { className: 'cp-label' }, t('settings.model')),
        h('p', { className: 'cp-hint' }, t('settings.modelHint'))),
      h('div', { className: 'cp-model' },
        h(ModelControl, {
          value: snapshot.model,
          onChange: model => preferences.setModel(model),
          catalog,
          t,
          useDocumentPortal,
          useDocumentViewport,
          useMobile,
          useMediaQuery,
        }))),
    snapshot.enabled
      ? h('div', { className: 'cp-row', 'data-control': 'number' },
        h('div', { className: 'cp-text' },
          h('span', { className: 'cp-label' }, t('settings.context')),
          h('p', { className: 'cp-hint' }, t('settings.contextHint'))),
        h(NumberControl, {
          value: snapshot.messages,
          onChange: messages => preferences.setMessages(messages),
          t,
        }))
      : null)
}
