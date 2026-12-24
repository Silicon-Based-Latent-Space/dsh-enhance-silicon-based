import { installFocusReporter } from './focus.js'
import { dictionaries } from './locale.js'
import { registerPluginSettings } from './settings.js'

const name = 'notifications-silicon-based'

export default {
  name,
  inject: ['slots', 'locale', 'configForms'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries), `${name}: dictionaries`)
    ctx.effect(() => installFocusReporter(), `${name}: focus reports`)
    registerPluginSettings(ctx)
  },
}
