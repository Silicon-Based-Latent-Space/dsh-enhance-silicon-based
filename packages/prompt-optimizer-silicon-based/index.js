import { Config, readSettings, registerHostSettings } from './host/settings.js'
import { createRoutes } from './host/optimize.js'

export { Config }
export const name = 'prompt-optimizer-silicon-based'
export const inject = ['connection', 'llm']

export function apply(ctx, config) {
  registerHostSettings(ctx)
  const routes = createRoutes(ctx, () => readSettings(config))
  ctx.effect(() => ctx.connection.fetch.register(routes.optimize), `${name}: optimize route`)
  ctx.effect(() => ctx.connection.fetch.register(routes.test), `${name}: connectivity route`)
}
