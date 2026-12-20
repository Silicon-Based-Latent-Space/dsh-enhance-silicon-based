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

function delegation(ctx, registry, setup, inherited, provider) {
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
    const agentOptions = childOptions(ctx, parent, args, template, selectable)
    const maxDepth = ctx.subagents.resolveMaxDepth()
    const spec = {
      provider, parent, delivery: 'parent', signal: exec.signal,
      label: args.description || template?.description || template?.name || inherited.name,
      prompt: text(args.prompt),
      ...(args.name !== undefined ? { name: args.name } : {}),
      ...(agentOptions ? { agentOptions } : {}),
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...(args.agent_preset ? { agentPreset: args.agent_preset } : {}),
    }
    if (template?.systemPrompt || template?.permission) spec.childId = randomUUID()
    const activation = await setup.start(spec, spec.childId ? template : undefined)
    return { kind: 'activation', name: activation.name }
  })
}

function inheritedTools(ctx, agent) {
  // A custom composition can bind the same names to different providers,
  // preset choices, agent options or depth limits. Those are private to its
  // executors and cannot be recovered safely from a tool's JSON schema.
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
  // A PTC root exposes only run_code. rc.4's scoped registration lookup
  // sees the bindings after restrictions. Never guess them if unavailable.
  if (byName.size === 1 && byName.has('run_code') && typeof ctx.tools.registered === 'function') {
    return name => byName.get(name) ?? ctx.tools.registered(name, agent)
  }
  return name => byName.get(name)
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
  function replacement(original, create) {
    if (!replacements.has(original)) replacements.set(original, create())
    return replacements.get(original)
  }
  const off = []

  function attach(agent) {
    if (agents.has(agent) || lifetime.signal.aborted) return
    const get = inheritedTools(ctx, agent)
    const tools = []
    for (const [name, provider] of [['subagent', 'spawn'], ['subagent_fork', 'fork']]) {
      const inherited = get(name)
      if (!inherited || !ctx.subagents.getProvider(provider)?.continuable) continue
      tools.push(replacement(inherited, () => delegation(ctx, registry, setup, inherited, provider)))
    }
    if (tools.length && !get(templateTool)) tools.push(listTemplates)
    const discovery = get('list_subagent_models')
    if (discovery) tools.push(replacement(discovery, () => checked(discovery, (args, exec) => discoverModels(ctx, args, exec))))
    for (const [name, execute] of Object.entries(controls)) {
      const inherited = get(name)
      if (inherited) tools.push(replacement(inherited, () => checked(inherited, execute)))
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
