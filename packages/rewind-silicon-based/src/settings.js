const name = 'rewind-silicon-based'
const switches = ['enabled', 'showButton', 'refill', 'trackFiles']
const MiB = 1024 ** 2
const choices = {
  defaultMode: ['conversation', 'both'],
  maxCheckpoints: [10, 25, 50, 100, 200, 500],
  maxBytes: [128, 256, 512, 1024, 2048, 4096].map(n => n * MiB),
}
export const dictionaries = {
  zh: {
    title: '回溯', enabled: '启用回溯', showButton: '在消息旁显示回溯按钮',
    refill: '将原消息填回输入框', trackFiles: '启用文件检查点',
    tracking: '在本机保存文件快照，用于回溯文件。',
    defaultMode: '默认回溯方式', conversation: '仅回溯对话', both: '回溯对话和代码',
    maxCheckpoints: '每个会话的检查点上限', maxBytes: '文件快照总容量上限',
    failed: '未能保存，请重试。',
  },
  en: {
    title: 'Rewind', enabled: 'Enable rewind', showButton: 'Show rewind button beside messages',
    refill: 'Put the original message back in the composer', trackFiles: 'Enable file checkpoints',
    tracking: 'Save local file snapshots so you can restore files later.',
    defaultMode: 'Default action', conversation: 'Conversation only', both: 'Conversation and code',
    maxCheckpoints: 'Checkpoints per conversation', maxBytes: 'Total file snapshot storage limit',
    failed: 'Couldn’t save changes. Try again.',
  },
}

function labelFor(field, value, t) {
  if (field === 'defaultMode') return t(value)
  if (field === 'maxBytes') return value < 1024 * MiB ? `${value / MiB} MB` : `${value / (1024 * MiB)} GB`
  return String(value)
}

// Settings menus use string ids. Keep DSH's numeric limits intact in the form
// and the message actions' snapshot, even when the settings tab is unmounted.
function menuPreferences(form, t) {
  const listeners = new Set()
  const failures = new Set()
  let previous, menu
  function invalidate() {
    previous = undefined
    for (const notify of listeners) notify()
  }
  const store = {
    getSnapshot() {
      const current = form.getSnapshot()
      if (previous !== current) {
        previous = current
        menu = {}
        if (current.status === 'ready' && current.writable) {
          for (const field of Object.keys(choices)) menu[field] = String(current.value[field])
        }
      }
      return menu
    },
    subscribe(notify) {
      listeners.add(notify)
      const unsubscribe = form.subscribe(notify)
      return () => { listeners.delete(notify); unsubscribe() }
    },
  }
  const rows = Object.entries(choices).map(([field, values]) => ({
    field, label: () => t(field),
    options: values.map(value => ({ id: String(value), label: () => labelFor(field, value, t) })),
    hint() {
      const current = form.getSnapshot()
      if (current.status === 'ready' && !current.writable) return labelFor(field, current.value[field], t)
      return failures.has(field) ? t('failed') : ''
    },
    async onChange(id) {
      const value = values.find(option => String(option) === id)
      const current = form.getSnapshot()
      if (value === undefined || current.status !== 'ready' || !current.writable) return
      let saved = false
      try {
        saved = await form.set(field, value)
      } catch {
        // The form still holds the last accepted value after a transport error.
      }
      // Successful value changes already arrive through the Host subscription.
      if (saved) {
        if (failures.delete(field)) invalidate()
      } else {
        failures.add(field)
        invalidate()
      }
    },
  }))
  return { store, rows }
}

export function registerSettings(ctx) {
  const form = ctx.configForms.get(name)
  ctx.inject(['siliconSettings'], child => {
    const ns = `${name}-settings`
    child.effect(() => ctx.locale.register(ns, dictionaries))
    const t = ctx.locale.bind(ns)
    child.effect(() => child.siliconSettings.registerTab({
      id: name, order: 30, title: () => t('title'), form,
      switches: switches.map(field => ({
        field, label: () => t(field), hint: field === 'trackFiles' ? () => t('tracking') : undefined,
      })),
      ...menuPreferences(form, t),
    }))
  })
  const pending = { enabled: false, showButton: false }
  return {
    getSnapshot: () => form.getSnapshot().value ?? pending,
    subscribe: notify => form.subscribe(notify),
  }
}
