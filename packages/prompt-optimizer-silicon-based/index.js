import { createOptimizer, route } from './host/optimizer.js'

export const inject = ['connection', 'llm']

export function apply(ctx) {
  const lifetime = new AbortController()
  const optimize = createOptimizer(ctx, lifetime.signal)
  ctx.effect(() => {
    const remove = ctx.connection.fetch.register(route(optimize))
    return () => {
      lifetime.abort(new Error('Prompt optimizer unloaded'))
      remove?.()
    }
  }, 'prompt optimizer: model API')
}
