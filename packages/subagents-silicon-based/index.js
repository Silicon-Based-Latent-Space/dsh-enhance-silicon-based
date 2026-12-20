// Host half: owns the user-defined subagent template registry (storage-backed)
// and exposes it over a local CRUD route plus a service for delegation tools.
import { createTemplateRegistry, route } from './host/templates.js'
import { registerToolsPerAgent } from './host/tools.js'

export const inject = ['connection', 'storage', 'tools', 'subagents', 'agents', 'systemPrompt']

export function apply(ctx) {
  const registry = createTemplateRegistry(ctx)
  ctx.effect(() => () => registry.dispose(), 'subagents: template registry')
  ctx.effect(() => ctx.connection.fetch.register(route(registry)), 'subagents: templates API')
  ctx.provide('siliconSubagentTemplates', registry)
  ctx.effect(() => registerToolsPerAgent(ctx, registry), 'subagents: scoped tools')
}
