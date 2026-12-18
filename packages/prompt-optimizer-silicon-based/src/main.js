import { DIRECTIONS, createOptimizerController } from './controller.js'
import { createSettings, registerSiliconSettings } from './settings.js'
import { registerShortcut } from './shortcut.js'
import { createButton } from './button.js'
import { createDock } from './dock.js'
import { NS, dictionaries } from './locale.js'

export default {
  name: NS,
  inject: ['slots', 'locale', 'sessions', 'conversation', 'configForms', 'modelDirectories'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, dictionaries), `${NS}: dictionaries`)
    const t = ctx.locale.bind(NS)
    const settings = createSettings(ctx)
    const controller = createOptimizerController(ctx, settings, t)
    registerSiliconSettings(ctx, settings)
    registerShortcut(ctx, controller, t)
    ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
      name: 'conversation.input.right', id: NS, order: 30, locale: NS,
    }, createButton(controller)))
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
      name: 'conversation.input.dock', id: NS, order: 30, locale: NS,
    }, createDock(controller, DIRECTIONS)))
  },
}
