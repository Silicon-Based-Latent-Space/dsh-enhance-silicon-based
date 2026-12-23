const name = 'notifications-silicon-based'
const switches = ['enabled', 'completed', 'input', 'errors', 'whenFocused']
const soundOptions = [
  { id: 'off', key: 'soundOff' },
  { id: 'system', key: 'soundSystem' },
  { id: 'silicon', key: 'soundSilicon' },
]

/**
 * Expose the Host Config form as one switch panel plus a sound dropdown.
 * The switches use the settings plugin's form-backed renderer; the dropdown
 * reads the same form through a small snapshot adapter.
 */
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
            // The form keeps its last accepted value; a failed write is visible
            // through the unchanged selection rather than a duplicated toast.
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
