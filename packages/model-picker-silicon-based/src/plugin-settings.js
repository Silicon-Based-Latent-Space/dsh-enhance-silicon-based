import React from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import styles from './plugin-settings.css'

const h = React.createElement

/**
 * The model picker's own Plugins page settings. The switch writes immediately
 * through the existing preference bridge, matching DSH's native switch
 * behavior; there is no staged form and therefore no save button.
 */
export function PluginSettings({ preferences, setShowModelIcons, t }) {
  const current = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  return h(React.Fragment, null,
    h('style', null, styles),
    h('div', { className: 'mp-settings-switch' },
      h('div', { className: 'mp-settings-text' },
        h('span', { className: 'mp-settings-label' }, t('showModelIcons')),
        h('p', { className: 'mp-settings-hint' }, t('modelIconsHint'))),
      h(Switch, {
        checked: current.showModelIcons,
        onChange: next => setShowModelIcons(next),
        label: t('showModelIcons'),
      })))
}
