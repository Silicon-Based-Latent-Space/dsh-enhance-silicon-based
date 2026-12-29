import React from 'react'
import { Button, Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelPreference } from '../../../shared/model-preference.js'
import styles from './plugin-settings.css'

const h = React.createElement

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
export function PluginSettings({ preferences, catalog, t, useDocumentPortal, useDocumentViewport, useMobile }) {
  const snapshot = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  const retry = preferences.retryNeeded
  const retryNeeded = React.useSyncExternalStore(retry.subscribe, retry.get)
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
    retryNeeded && h('div', { className: 'cp-row' },
      h('p', { className: 'cp-hint', role: 'status' }, t('settings.notSynced')),
      h(Button, { type: 'button', variant: 'ghost', size: 'sm', onClick: preferences.retry }, t('settings.retry'))),
    h('div', { className: 'cp-row', 'data-control': 'model' },
      h('div', { className: 'cp-text' },
        h('span', { className: 'cp-label' }, t('settings.model')),
        h('p', { className: 'cp-hint' }, t('settings.modelHint'))),
      h('div', { className: 'cp-model' },
        h(ModelPreference, {
          value: snapshot.model,
          onChange: model => preferences.setModel(model),
          catalog,
          useDocumentPortal,
          useDocumentViewport,
          useMobile,
          unsetLabel: t('settings.modelFollow'), labelText: t('settings.model'),
          loadError: t('settings.modelLoadFailed'), t: key => t(`picker.${key}`),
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
