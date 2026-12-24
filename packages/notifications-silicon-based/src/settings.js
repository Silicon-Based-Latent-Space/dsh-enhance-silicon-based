import React from 'react'
import { PluginSettings } from './plugin-settings.js'

const name = 'notifications-silicon-based'
const switches = ['enabled', 'completed', 'input', 'errors', 'whenFocused']
const soundOptions = [
  { id: 'off', key: 'soundOff' },
  { id: 'system', key: 'soundSystem' },
  { id: 'silicon', key: 'soundSilicon' },
]
const h = React.createElement

/** Put the notifications settings on this bundle's own Plugins page. */
export function registerPluginSettings(ctx) {
  const form = ctx.configForms.get(name)
  ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
    name: 'plugins.bundle.settings',
    id: name,
    order: 10,
    locale: name,
    inject: () => ({ form }),
  }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
    ? h(PluginSettings, props)
    : null))
}

/** Legacy settings-tab registration kept as a unit-test helper. */
export function registerSettings(ctx) {
  const form = ctx.configForms.get(name)
  ctx.inject(['siliconSettings'], child => {
    const t = ctx.locale.bind(name)
    child.effect(() => child.siliconSettings.registerTab({
      id: name,
      order: 0,
      title: () => t('title'),
      form,
      switches: switches.map(field => ({ field, label: () => t(field) })),
      store: soundStore(form),
      rows: [{
        field: 'sound',
        label: () => t('sound'),
        options: soundOptions.map(({ id, key }) => ({ id, label: () => t(key) })),
        onChange: async (value) => {
          try {
            await form.set('sound', value)
          } catch {
            // The form keeps its last accepted value.
          }
        },
      }],
    }))
  })
}

function soundStore(form) {
  let previousForm
  let snapshot
  return {
    getSnapshot() {
      const current = form.getSnapshot()
      if (current !== previousForm) {
        previousForm = current
        snapshot = current.status === 'ready'
          ? { sound: current.value?.sound }
          : undefined
      }
      return snapshot
    },
    subscribe: notify => form.subscribe(notify),
  }
}
