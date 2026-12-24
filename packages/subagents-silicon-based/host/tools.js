// DSH mounts the tools in preset scopes. Keep the preset's public schemas,
// guidance, presentation metadata and visibility, but own execution in each
// agent scope. No global tools leak into Chat, Minimal or filtered agents.
import { randomUUID } from 'node:crypto'
import { createControls } from './controls.js'
import { childOptions, discoverModels } from './models.js'
import { createChildSetup } from './child.js'
import { DEFAULT_ID } from './default.js'

const text = value => [{ type: 'text', text: value }]
const templateTool = 'list_subagent_templates'
const builtinPresets = new Set(['standard', 'cordis', 'ptc'])

async function resolveTemplate(registry, ref) {
  await registry.load()
  if (ref === undefined || ref === '') return registry.get(DEFAULT_ID)
  const key = ref.trim()
  const exact = registry.get(key)
  if (exact) return exact
  const matches = registry.list().filter(item => item.name === key)
  if (matches.length === 1) return matches[0]
  throw new Error(`Unknown or ambiguous template ${JSON.stringify(key)}. Use an id from ${templateTool}.`)
}

function templateDiscovery(registry) {
  return {
    name: templateTool,
    host: 'independent',
    description: 'List available subagent templates. Choose a specialist by id or unique name when it fits the task. Otherwise use the first entry, id "default".',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    isConcurrencySafe: () => true,
    output: {
      schema: { type: 'array', items: { type: 'object', properties: {
        id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' },
      }, required: ['id', 'name', 'description'], additionalProperties: false } },
      render: (_, rows) => text(JSON.stringify(rows)),
    },
    async execute(_, { signal }) {
      await registry.load()
      signal.throwIfAborted()
      return registry.list().map(({ id, name, description }) => ({ id, name, description }))
    },
  }
}

// Raw ToolDefinition.execute receives untrusted JSON. The original defineTool
// argument validator lives inside its executor and isn't invoked by a replacement.
function checked(definition, execute) {
  const { properties = {}, required = [] } = definition.parameters
  return {
    ...definition,
    async execute(args, exec) {
      if (!exec.agent) throw new Error(`${definition.name} requires a calling agent`)
      exec.signal.throwIfAborted()
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Expected an argument object')
      for (const key of required) {
        if (!Object.hasOwn(args, key)) throw new Error(`Missing argument ${key}`)
      }
      for (const [key, value] of Object.entries(args)) {
        if (!Object.hasOwn(properties, key)) throw new Error(`Unknown argument ${key}`)
        const spec = properties[key]
        const valid = spec.type === 'integer' ? Number.isSafeInteger(value) : typeof value === spec.type
        if (!valid || (spec.enum && !spec.enum.includes(value))) throw new Error(`Invalid argument ${key}`)
      }
      return execute(args, exec)
    },
  }
}

function delegation(ctx, registry, setup, inherited, provider, toolConfig) {
  const { parameters } = inherited
  const selectable = Object.hasOwn(parameters.properties, 'provider')
  const definition = {
    ...inherited,
    parameters: {
      ...parameters,
      properties: {
        ...parameters.properties,
        template: { type: 'string', description: `Choose a matching template id or name from ${templateTool}. If none fits, use "default" or omit this field. Applies the template prompt, model and permissions.` },
      },
    },
  }
  return checked(definition, async (args, exec) => {
    const template = await resolveTemplate(registry, args.template)
    const parent = exec.agent
    const agentOptions = childOptions(ctx, parent, args, template, selectable, toolConfig.agentOptions)
    // Honor the tool row's own depth policy: 0 disables recursion, a number caps
    // it, 'provider-managed' leaves it undefined, and only an unset value falls
    // back to the global setting (exact official dsh-tool-subagent semantics).
    const maxDepth = ctx.subagents.resolveMaxDepth(toolConfig.maxDepth)
    const agentPreset = args.agent_preset ?? toolConfig.agentPreset
    const spec = {
      provider, parent, delivery: 'parent', signal: exec.signal,
      label: args.description || template?.description || template?.name || inherited.name,
      prompt: text(args.prompt),
      ...(args.name !== undefined ? { name: args.name } : {}),
      ...(agentOptions ? { agentOptions } : {}),
      // Keep 0 in the spec: resolveChildDepth treats undefined as no cap, not 0.
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...(agentPreset !== undefined ? { agentPreset } : {}),
    }
    if (template?.systemPrompt || template?.permission) spec.childId = randomUUID()
    const activation = await setup.start(spec, spec.childId ? template : undefined)
    return { kind: 'activation', name: activation.name }
  })
}

function scopeKeyOf(context) {
  for (let value = context; value; value = Object.getPrototypeOf(value)) {
    for (const sym of Object.getOwnPropertySymbols(value)) {
      if (sym.description === 'dsh.scope') return value[sym]
    }
  }
  return undefined
}

const NO_LAYER = Symbol('no-layer')

// Scope key of the exact tools layer in which the preset tool is registered.
// undefined is a valid result (the global layer), distinguished by NO_LAYER.
function registrationScopeKey(tools, definition) {
  const layers = tools?.layers
  if (!layers) return NO_LAYER
  if (layers.global?.tools?.get?.(definition.name) === definition) return undefined
  if (layers.scoped && typeof layers.scoped[Symbol.iterator] === 'function') {
    for (const [key, layer] of layers.scoped) {
      if (layer.tools?.get?.(definition.name) === definition) return key
    }
  }
  return NO_LAYER
}

function validToolRowConfig(config, expectedProvider) {
  if (!config || typeof config !== 'object' || config.provider !== expectedProvider) return false
  const depth = config.maxDepth
  if (depth !== undefined && depth !== 'provider-managed'
    && (!Number.isSafeInteger(depth) || depth < 0)) return false
  if (config.agentPreset !== undefined && (typeof config.agentPreset !== 'string' || !config.agentPreset)) return false
  if (config.agentOptions !== undefined && (!config.agentOptions || typeof config.agentOptions !== 'object'
    || Array.isArray(config.agentOptions))) return false
  return true
}

// Recover the exact tool-subagent row config that produced `inherited` by
// matching the active plugin fiber owning that registration scope. Refuse to
// guess when the layer is unknown, custom-composed or ambiguous.
function toolRowConfig(ctx, agent, inherited, name, provider) {
  const preset = ctx.get('agentPresets')?.composedPreset(agent.ctx)
  if (preset !== undefined && !builtinPresets.has(preset)) return undefined
  const scopeKey = registrationScopeKey(ctx.tools, inherited)
  if (scopeKey === NO_LAYER || !ctx.registry || typeof ctx.registry.values !== 'function') return undefined
  const matches = []
  for (const runtime of ctx.registry.values()) {
    if (runtime?.name !== 'tool-subagent' || !Array.isArray(runtime.fibers) && !runtime.fibers?.[Symbol.iterator]) continue
    for (const fiber of runtime.fibers) {
      if (fiber?.state !== 2 || fiber.uid === null) continue
      if (scopeKeyOf(fiber.ctx) !== scopeKey) continue
      const config = fiber._effectiveConfig ?? fiber.config
      if (config && (config.toolName ?? 'subagent') === name) matches.push(config)
    }
  }
  if (matches.length !== 1 || !validToolRowConfig(matches[0], provider)) return undefined
  return matches[0]
}

function inheritedTools(ctx, agent) {
  const preset = ctx.get('agentPresets')?.composedPreset(agent.ctx)
  if (preset !== undefined && !builtinPresets.has(preset)) return () => undefined
  let entries
  try {
    entries = ctx.tools.getAll(agent)
  } catch (error) {
    if (error.code === 'TOOL_REGISTRY_UNAVAILABLE') return () => undefined
    throw error
  }
  const byName = new Map(entries.map(tool => [tool.name, tool]))
  // A PTC root exposes only run_code. The scoped registration lookup sees the
  // bindings after restrictions. Never guess them if unavailable.
  if (byName.size === 1 && byName.has('run_code') && typeof ctx.tools.getRegistration === 'function') {
    return name => byName.get(name) ?? ctx.tools.getRegistration(name, agent)
  }
  return name => byName.get(name)
}

// Own-layer registrations are exempt from tools.restrict() in DSH, whereas
// inherited preset tools are filtered by every restriction layer on the scope
// chain (including the viewing scope's own restrict() calls). Filter our
// replacement definitions out of `visible` and `getRegistration` the same way
// so they behave like the inherited preset tools they replace. A native root
// includes the service's `registrations` view, and that view reads exactly
// these two methods: `visible` for listings and `getRegistration` for lookups
// and dispatch. Cleaned on unload.
function applyRestrictionFilter(ctx, ownedDefinitions) {
  const service = ctx.tools
  if (!service || typeof service.visible !== 'function' || typeof service.getRegistration !== 'function'
    || typeof service.layers?.chainLayers !== 'function' || typeof service.layers.peek !== 'function') return () => {}
  const visibleOrig = service.visible
  const registrationOrig = service.getRegistration
  const admitted = (name, scope) => service.layers.chainLayers(scope).every(layer => layer.admits(name))
  const visible = function (scope) {
    const result = visibleOrig.call(this, scope)
    for (const [name, candidate] of result) {
      if (ownedDefinitions.has(candidate) && !admitted(name, scope)) result.delete(name)
    }
    return result
  }
  const getRegistration = function (name, scope) {
    const entry = registrationOrig.call(this, name, scope)
    return entry !== undefined && ownedDefinitions.has(entry) && !admitted(name, scope) ? undefined : entry
  }
  service.visible = visible
  service.getRegistration = getRegistration
  return () => {
    if (service.visible === visible) delete service.visible
    if (service.getRegistration === getRegistration) delete service.getRegistration
  }
}

export function registerToolsPerAgent(ctx, registry) {
  const agents = new Map()
  const lifetime = new AbortController()
  const setup = createChildSetup(ctx, lifetime.signal)
  const controls = createControls(ctx, lifetime.signal)
  const list = templateDiscovery(registry)
  const listTemplates = checked(list, list.execute)
  // Keep unaffected definitions stable across backend changes. DSH pins a
  // tool's identity to its declaration for the duration of a model step.
  const replacements = new WeakMap()
  const ownedDefinitions = new Set()
  const tracked = definition => { ownedDefinitions.add(definition); return definition }
  function replacement(original, create) {
    if (!replacements.has(original)) replacements.set(original, create())
    return replacements.get(original)
  }
  const off = []
  off.push(applyRestrictionFilter(ctx, ownedDefinitions))

  function attach(agent) {
    if (agents.has(agent) || lifetime.signal.aborted) return
    const get = inheritedTools(ctx, agent)
    const tools = []
    for (const [name, provider] of [['subagent', 'spawn'], ['subagent_fork', 'fork']]) {
      const inherited = get(name)
      if (!inherited || ownedDefinitions.has(inherited) || !ctx.subagents.getProvider(provider)?.continuable) continue
      const toolConfig = toolRowConfig(ctx, agent, inherited, name, provider)
      if (!toolConfig) continue
      tools.push(tracked(replacement(inherited, () => delegation(ctx, registry, setup, inherited, provider, toolConfig))))
    }
    if (tools.length && !get(templateTool)) tools.push(tracked(listTemplates))
    const discovery = get('list_subagent_models')
    if (discovery) tools.push(tracked(replacement(discovery, () => checked(discovery, (args, exec) => discoverModels(ctx, args, exec)))))
    for (const [name, execute] of Object.entries(controls)) {
      const inherited = get(name)
      if (inherited) tools.push(tracked(replacement(inherited, () => checked(inherited, execute))))
    }
    // The agent's owning fiber need not declare our plugin's injections.
    const scoped = agent.ctx.get('tools')
    const dispose = agent.ctx.effect(function* () {
      yield () => { agents.delete(agent) }
      for (const tool of tools) yield scoped.register(tool)
    }, 'subagents: agent tools')
    agents.set(agent, dispose)
  }

  function refresh(agent) {
    agents.get(agent)?.()
    attach(agent)
  }

  function providerChanged(provider) {
    if (provider !== 'spawn' && provider !== 'fork') return
    // Let the preset finish its provider-added/removed handlers first.
    queueMicrotask(() => {
      if (lifetime.signal.aborted) return
      for (const agent of [...agents.keys()]) refresh(agent)
    })
  }

  function dispose() {
    lifetime.abort(new Error('Subagent plugin unloaded'))
    for (const remove of off) remove()
    for (const remove of agents.values()) remove()
    agents.clear()
    ownedDefinitions.clear()
    setup.dispose()
  }

  try {
    off.push(ctx.on('agent/created', async ({ agent }) => {
      await setup.initialize(agent)
      attach(agent)
    }))
    off.push(ctx.on('agent-preset/selected', id => {
      const agent = ctx.agents.get(id)
      if (agents.has(agent)) refresh(agent)
    }))
    off.push(ctx.on('subagent/provider-added', provider => providerChanged(provider.name)))
    off.push(ctx.on('subagent/provider-removed', providerChanged))
    for (const agent of ctx.agents.list()) {
      attach(agent)
      void setup.initialize(agent).catch(error => ctx.logger.warn(`Could not restore subagent prompt: ${error.message}`))
    }
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}
