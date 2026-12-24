function parentRoute(parent) {
  const route = parent.model.current()
  if (!route?.provider || !route.model) throw new Error('Parent model is unavailable')
  return route
}

function denied(provider, model) {
  const route = model ? `${provider}/${model}` : provider
  return Object.assign(new Error(`Unauthorized subagent model route ${route}. Check list_subagent_models.`), {
    code: 'MODEL_ROUTE_NOT_ALLOWED',
  })
}

export function childOptions(ctx, parent, args, template, selectable, defaults) {
  const selection = ctx.get('subagentModelSelection')
  const explicit = args.provider || args.model || args.reasoning_effort
  if (explicit && (!selectable || !args.provider || !args.model)) {
    throw new Error('Explicit model selection requires both provider and model on a selectable tool')
  }
  // The Host default is independent of the allowlist. Fork normally keeps
  // the parent's exact selection. A saved template can set its own default.
  // The tool row's agentOptions only fills unset defaults below those inputs.
  const route = explicit ? args : template?.model ?? (selectable ? selection?.defaultRoute() : undefined)
  if (!route) {
    if (!defaults) return
    return { ...defaults, ...(args.reasoning_effort ? { reasoningEffort: args.reasoning_effort } : {}) }
  }
  const { provider, model } = route
  if (explicit || template?.model) {
    const allowed = selection?.allowedRoutes() ?? (explicit ? [parentRoute(parent)] : undefined)
    if (allowed && !allowed.some(item => item.provider === provider && item.model === model)) throw denied(provider, model)
  }
  // An explicit undefined clears inherited reasoning effort even on the same route.
  const effort = args.reasoning_effort || (explicit || template?.model ? undefined : defaults?.reasoningEffort)
  return { ...defaults, provider, model, reasoningEffort: effort || undefined }
}

function describe(item) {
  return `${item.id} — ${item.name}${item.description ? `: ${item.description}` : ''}`
}

export async function discoverModels(ctx, { provider, model }, { agent, signal }) {
  if (model && !provider) throw new Error('model requires provider')
  const allowed = ctx.get('subagentModelSelection')?.allowedRoutes()
  const routes = allowed ?? [parentRoute(agent)]
  const llm = ctx.get('llm')
  if (!llm) throw new Error('The LLM service is unavailable')
  const candidates = routes.filter(route => route.provider === provider)
  if (provider && (!candidates.length || (model && !candidates.some(route => route.model === model)))) {
    throw denied(provider, model)
  }
  const providers = llm.listProviders().filter(item => routes.some(route => route.provider === item.id))
  if (!provider) return providers.map(describe).join('\n') || '(no LLM providers)'
  if (!providers.some(item => item.id === provider)) throw new Error(`LLM provider ${provider} is unavailable`)
  if (!model && allowed) {
    const models = await llm.listModels(provider)
    signal.throwIfAborted()
    return models.filter(item => candidates.some(route => route.model === item.id))
      .map(item => `${provider}/${describe(item)}`).join('\n') || `(no advertised models for ${provider})`
  }
  const info = await llm.resolveModelInfo(provider, model || candidates[0].model, signal)
  signal.throwIfAborted()
  const line = `${provider}/${describe(info)}`
  if (!model) return line
  const efforts = info.reasoning?.efforts.map(item =>
    describe({ ...item, id: item.id === info.reasoning.defaultEffort ? `${item.id} (default)` : item.id }))
  return `${line}\nReasoning efforts:\n${efforts?.join('\n') || '(no advertised reasoning efforts)'}`
}
