const name = 'notifications-silicon-based'
const switches = ['enabled', 'completed', 'input', 'errors', 'whenFocused']
const soundOptions = [
  { id: 'off', key: 'soundOff' },
  { id: 'system', key: 'soundSystem' },
  { id: 'silicon', key: 'soundSilicon' },
]

const whenEnabled = snapshot => snapshot?.enabled === true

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
      switches: switches.map(field => ({
        field, label: () => t(field), ...(field === 'enabled' ? {} : { when: whenEnabled }),
      })),
      ...soundPreference(form, t),
    }))
  })
}

/** The sound menu reads and writes the Host form, and reports a refused write. */
function soundPreference(form, t) {
  const listeners = new Set()
  let previousForm
  let snapshot
  let failed = false

  function setFailed(next) {
    if (failed === next) return
    failed = next
    previousForm = undefined
    for (const notify of listeners) notify()
  }

  return {
    store: {
      getSnapshot() {
        const current = form.getSnapshot()
        if (current !== previousForm) {
          previousForm = current
          snapshot = current.status !== 'ready' ? undefined : {
            enabled: current.value?.enabled === true,
            // Without a value the settings page disables the menu.
            ...(current.writable ? { sound: current.value?.sound } : {}),
          }
        }
        return snapshot
      },
      subscribe(notify) {
        listeners.add(notify)
        const unsubscribe = form.subscribe(notify)
        return () => { listeners.delete(notify); unsubscribe() }
      },
    },
    rows: [{
      field: 'sound',
      label: () => t('sound'),
      hint() {
        const current = form.getSnapshot()
        if (current.status === 'ready' && !current.writable) {
          const option = soundOptions.find(({ id }) => id === current.value?.sound)
          return option ? t(option.key) : ''
        }
        return failed ? t('failed') : ''
      },
      when: whenEnabled,
      options: soundOptions.map(({ id, key }) => ({ id, label: () => t(key) })),
      async onChange(value) {
        let saved = false
        try {
          saved = await form.set('sound', value)
        } catch {
          // A transport error and a refused write show the same message.
        }
        setFailed(!saved)
      },
    }],
  }
}
