import React from 'react'
import { dictionaries } from './locale.js'
import { WakeLockButton } from './WakeLockButton.js'

const name = 'wake-lock-silicon-based'
// Compact controls at the right of the composer tool row. The prompt optimizer
// owns the single `conversation.input.activity` seat, so the coffee control
// sits in the sibling list slot just before the model seat.
const slot = 'conversation.input.right'
const h = React.createElement

export default {
  name,
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, order: 10, locale: name,
    }, props => h(WakeLockButton, { ...props, key: props.sessionId })))
  },
}
