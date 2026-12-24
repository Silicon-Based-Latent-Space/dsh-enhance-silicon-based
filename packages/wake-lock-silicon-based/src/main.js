import { dictionaries } from './locale.js'
import { WakeLockButton } from './WakeLockButton.js'

const name = 'wake-lock-silicon-based'
// Compact controls at the right of the composer tool row. The prompt optimizer
// owns the single `conversation.input.activity` seat, so the coffee control
// sits in the sibling list slot just before the model seat.
const slot = 'conversation.input.right'

export default {
  name,
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, order: 10, locale: name,
      inject: (sessionId) => {
        // Optional toast surface; inline menu status text works without it.
        try {
          const input = ctx.conversation?.input?.for?.(ctx.sessions?.scope?.(sessionId))
          return input ? { notify: (level, text) => input.notify(level, text) } : {}
        } catch {
          return {}
        }
      },
    }, WakeLockButton)) // Host is authoritative; never remount by sessionId.
  },
}
