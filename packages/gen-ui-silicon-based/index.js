import { createLayouter, route } from './host/layout.js'
import { registerOpenUiPrompt } from './host/prompt.js'

export { Config } from './host/config.js'
export const inject = ['agents', 'systemPrompt', 'connection', 'llm']

export function apply(ctx, config) {
  ctx.effect(() => registerOpenUiPrompt(ctx, config), 'gen-ui: OpenUI prompt')
  const layout = createLayouter(ctx, config)
  ctx.effect(() => ctx.connection.fetch.register(route(layout)), 'gen-ui: manual layout API')
}
