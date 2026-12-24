import React from 'react'
import { createFlow, NS } from './flow.js'
import { dictionaries, successLabel } from './locale.js'
import { RewindDialog } from './dialog.js'
import { PluginSettings } from './plugin-settings.js'
import { dictionaries as rewindSettingsDictionaries } from './settings.js'
import css from './rewind.css'

const h = React.createElement

export default {
  name: NS,
  inject: ['slots', 'locale', 'sessions', 'configForms', 'conversation', 'uiWorkspace'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, dictionaries), `${NS}: dictionaries`)
    ctx.effect(() => ctx.locale.register(`${NS}-settings`, rewindSettingsDictionaries), `${NS}: settings dictionaries`)
    const rewindForm = ctx.configForms.get(NS)
    const rewindPending = { enabled: false, showButton: false }
    const preferences = {
      getSnapshot: () => rewindForm.getSnapshot().value ?? rewindPending,
      subscribe: notify => rewindForm.subscribe(notify),
    }
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
      name: 'plugins.bundle.settings', id: NS, order: 10, locale: `${NS}-settings`,
      inject: () => ({ form: ctx.configForms.get(NS) }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === NS
      ? h(PluginSettings, props)
      : null))
    const flow = createFlow(ctx, preferences)
    ctx.effect(flow.start, `${NS}: session synchronization`)

    for (const role of ['user', 'assistant']) {
      const name = `conversation.chat.${role}-actions`
      ctx.slots.inject(name, () => ctx.slots.register({ name, id: NS, locale: NS, order: 20 },
        function RewindAction({ messageId, sessionId, inputActions, t }) {
          const settings = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
          if (!settings.enabled || !settings.showButton || !messageId) return null
          const label = t('action')
          return h('button', {
            type: 'button', className: `sbr-action sbr-${role}`, title: label,
            'aria-label': label, 'aria-haspopup': 'dialog',
            onClick: () => flow.open({ role, sessionId, messageId, inputActions }),
          }, h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('path', { d: 'M3 5v5h5 M3.4 10a8.7 8.7 0 1 1 1.7 7.6 M12 7.5V12l3.2 2' })))
        }))
    }

    ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: NS, locale: NS, order: 90 },
      function RewindOverlay({ t }) {
        const state = React.useSyncExternalStore(flow.subscribe, flow.get)
        const settings = React.useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
        return h(React.Fragment, null, h('style', null, css), state && (state.phase === 'toast'
          ? h('div', { role: 'status', className: 'sbr-toast' }, successLabel(t, state))
          : h(RewindDialog, { state, flow, t, settings })))
      }))
  },
}
