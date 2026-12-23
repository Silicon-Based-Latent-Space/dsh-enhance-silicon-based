import { ComposerEffects, ComposerEffectsSky } from './layers.js'
import { dictionaries } from './locale.js'
import { connectHolidaySettings } from './preference.js'
import { environmentSettings } from './setting.js'

const name = 'composer-effects-silicon-based'

export default {
  name,
  inject: ['slots', 'locale', 'configForms'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    const form = ctx.configForms.get(name)
    ctx.effect(() => connectHolidaySettings(form), `${name}: holiday preference`)
    ctx.inject(['siliconSettings'], child => {
      const t = ctx.locale.bind(name)
      const { registerGeneralSection } = child.siliconSettings
      // The atmosphere owns its Host Config, so the page edits its own form
      // instead of borrowing the settings plugin's config.
      child.effect(() => registerGeneralSection({
        id: name, order: 10, title: () => t('title'), form,
        switches: [{ field: 'holiday', label: () => t('holiday'), hint: () => t('holidayHint') }],
        ...environmentSettings(t),
      }))
    })
    ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
      name: 'conversation.input.overlay',
      id: name,
      order: -10, // Behind the built-in controls, including the slash menu (0).
      locale: name,
    }, ComposerEffects))
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: `${name}-sky`,
      order: 15, // Keep the falling layer above the queue (20), clear of its controls.
      locale: name,
    }, ComposerEffectsSky))
  },
}
