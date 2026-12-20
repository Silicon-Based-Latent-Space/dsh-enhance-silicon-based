// Optional integration test. Use the installed DSH runtime in a separate
// process, never the live profile. Simulate storage, sessions and activation.
// ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" scripts/test-subagents-runtime.mjs
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import * as plugin from '../packages/subagents-silicon-based/index.js'
import { DEFAULT_DESCRIPTION } from '../packages/subagents-silicon-based/host/default.js'
import { withRuntime } from './test-rewind-runtime.mjs'

const require = createRequire(import.meta.url)
const load = name => require(require.resolve(`@deepseek-ai/${name}`, { paths: [process.env.DSH_INSTALL_DIR] }))
const skip = !process.versions.electron || !process.env.DSH_INSTALL_DIR

test('DSH 0.3.0-rc.4 真实注册表和预设的加载、执行与卸载', { skip }, async t => {
  const { Context } = load('cordis')
  const { createScope, bindScopeParent } = load('dsh-scope')
  const root = new Context()
  const agents = new Map()
  let child
  const providers = ['spawn', 'fork'].map(name => ({
    name, continuable: true, inheritsParentContext: name === 'fork',
    capabilities: { depthLimit: true, agentOptions: true },
  }))
  const noop = () => () => {}
  root.provide('sessionProjections', {
    register: async () => ({ stateOf: () => ({ sections: [], complete: false, needsRebuild: false }) }),
  })
  const prompts = root.plugin(load('dsh-system-prompt').default, {})
  await setImmediate()
  t.after(() => prompts.dispose())
  root.provide('agents', { list: () => [...agents.values()], get: id => agents.get(id) })
  const template = { id: 'example', name: 'Test', systemPrompt: 'A literal {{prompt}}' }
  const unit = { loadAll: async () => ({ tables: { templates: { example: template } } }), close: noop }
  root.provide('storage', { backend: { get: () => ({ kv: { open: async () => unit } }) } })
  root.provide('connection', { fetch: { register: noop } })
  root.provide('subagents', {
    getProvider: name => providers.find(item => item.name === name), resolveMaxDepth: () => 1,
    rootOf: agent => agent, listDescendants: async () => [], capacityOf: () => ({ running: 0, limit: 8 }),
    resolveName: async () => 'child', sendMessage: async () => 'message',
    async startActivation(spec) {
      assert.equal(spec.provider, 'spawn')
      assert.equal(spec.delivery, 'parent')
      assert.deepEqual(spec.prompt, [{ type: 'text', text: 'test' }])
      child = await createAgent(spec.childId, { origin: 'subagent' })
      const prompt = await root.systemPrompt.assemble({ scope: child, session: child.session })
      assert.ok(prompt.sections.some(item => item.name === 'harness:identity'))
      assert.ok(prompt.sections.some(item => item.text === template.systemPrompt && item.interpolate === false))
      const updates = prompt.systemUpdates(false)
      assert.ok(updates.some(({ message }) => message.content.some(block => block.text === template.systemPrompt)))
      return { name: 'agent-1' }
    },
  })
  const tools = root.plugin(load('dsh-tools').default)
  await setImmediate()
  t.after(() => tools.dispose())
  load('dsh-tool-registry-native').apply(root)
  const preset = {}
  const ps = createScope(root, preset)
  t.after(() => ps.dispose())
  ps.ctx.plugin(load('dsh-tool-subagent'), { provider: 'spawn', modelSelection: true, modelDiscovery: true })
  ps.ctx.plugin(load('dsh-tool-subagent'), { provider: 'fork', toolName: 'subagent_fork' })
  ps.ctx.plugin(load('dsh-tool-subagent-control'), { interrupt: false })
  await setImmediate()
  async function createAgent(id, header = {}, presetKey = preset, deny) {
    const agent = { id, session: { header, surface: { nodes: [], systemNodes: [] } }, inbox: { nextStep: [{ id: 'pending' }] } }
    const scope = createScope(root, agent)
    t.after(() => scope.dispose())
    agent.ctx = scope.ctx
    bindScopeParent(agent, presetKey)
    if (deny) agent.ctx.get('tools').restrict({ deny })
    agents.set(id, agent)
    await root.serial('agent/created', { agent, source: 'startup' })
    return agent
  }
  const existing = await createAgent('existing')
  const get = (agent, name = 'subagent') => root.tools.get(name, agent)
  const original = get(existing)
  assert.ok(original)
  const fiber = root.plugin(plugin)
  await setImmediate()
  assert.ok(get(existing).parameters.properties.template)
  const parent = await createAgent('parent')
  assert.ok(get(parent).parameters.properties.template)
  assert.ok(get(parent, 'subagent_fork').parameters.properties.template)
  assert.equal(get(parent, 'interrupt_agent'), undefined)
  assert.equal(get(await createAgent('chat', {}, {})), undefined)
  const restricted = await createAgent('restricted', {}, preset, ['subagent', 'subagent_fork'])
  assert.equal(get(restricted), undefined)
  assert.equal(get(restricted, 'list_subagent_templates'), undefined)
  const signal = new AbortController().signal
  async function execute(name, args = {}) {
    const result = await root.tools.execute({ agent: parent, signal, calls: [{
      type: 'tool-call', id: 'call', name, arguments: JSON.stringify(args),
    }] })
    const output = result.results[0].result
    assert.ok(!output.isError, JSON.stringify(output))
    return output.content[0].text
  }
  assert.equal(await execute('subagent', { prompt: 'test', description: 'test', template: 'Test' }), 'started subagent agent-1')
  assert.deepEqual(JSON.parse(await execute('list_subagent_templates')), [
    { id: 'default', name: '默认子智能体', description: DEFAULT_DESCRIPTION }, { id: 'example', name: 'Test', description: '' },
  ])
  assert.match(await execute('list_agents'), /running=0, limit=8/)
  assert.match(await execute('send_message', { agent: 'test', message: 'hi' }), /delivered/)
  assert.deepEqual(JSON.parse(await execute('wait_agent')), { timedOut: false })
  const ptc = new (load('dsh-tool-registry-ptc').PtcToolRegistry)(root, { name: 'run_code' })
  const ptcKey = {}
  const ptcScope = createScope(root, ptcKey)
  t.after(() => ptcScope.dispose())
  bindScopeParent(ptcKey, preset)
  ptcScope.ctx.get('tools').setRoot(ptc)
  const program = await createAgent('program', {}, ptcKey)
  assert.deepEqual(root.tools.getAll(program).map(tool => tool.name), ['run_code'])
  assert.ok(ptc.bindings(program).find(tool => tool.name === 'subagent').parameters.properties.template)
  assert.ok(ptc.bindings(program).some(tool => tool.name === 'list_subagent_templates'))
  const forkBinding = get(parent, 'subagent_fork')
  const spawn = providers.shift()
  root.emit('subagent/provider-removed', 'spawn')
  await setImmediate()
  assert.equal(get(parent), undefined)
  assert.equal(get(parent, 'subagent_fork'), forkBinding)
  providers.unshift(spawn)
  root.emit('subagent/provider-added', spawn)
  await setImmediate()
  assert.ok(get(parent).parameters.properties.template)
  const remounted = get(preset)
  await fiber.dispose()
  assert.equal(get(parent), remounted)
  assert.equal(get(existing), remounted)
  assert.equal(ptc.bindings(program).find(tool => tool.name === 'subagent'), remounted)
  assert.equal(get(parent, 'list_subagent_templates'), undefined)
  const restored = await root.systemPrompt.assemble({ scope: child })
  assert.equal(restored.sections.some(item => item.text === template.systemPrompt), false)
})

test('实际子会话启动、权限、模型、日志和续聊', { skip, timeout: 10000 }, () => withRuntime(async ({ ctx, mount, create, cwd }) => {
  ctx.provide('workingDirectory', { get: () => cwd, ensure: async () => cwd, set: async () => {} })
  ctx.provide('connection', { fetch: { register: () => () => {} } })
  ctx.provide('shell', { sandboxMode: 'workspace-write' })
  await mount('user-approval', { policy: 'ask' })
  await mount('sandbox-policy', { mode: 'workspace-write', workspaceRoot: cwd })
  await mount('permission-presets')
  await mount('tool-registry-native')
  await mount('subagent', { maxDepth: 1, maxActiveSubagents: 2 })
  await mount('subagent-spawn-in-process')
  await mount('subagent-fork-in-process')
  await mount('tool-subagent', { provider: 'spawn', modelSelection: true, modelDiscovery: true })
  await mount('tool-subagent', { provider: 'fork', toolName: 'subagent_fork' })
  await mount('tool-subagent-control', { interrupt: false })
  const requests = []
  class LocalAdapter extends load('dsh-llm').LlmAdapter {
    async *stream(options) {
      requests.push(options)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'OK' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx.llm.registerAdapter(['local'], new LocalAdapter())
  const fiber = await ctx.plugin(plugin)
  assert.equal(fiber.state, 2)
  const registry = ctx.get('siliconSubagentTemplates')
  const template = await registry.create({ name: 'Review', permission: 'workspace-write', systemPrompt: 'Review {{literal}}', model: { provider: 'local', model: 'review' } })
  const parent = await create('parent', { agentOptions: { provider: 'local', model: 'parent' } })
  const agent = parent.agent
  ctx.permissionPresets.set(agent.session, 'danger-full-access')
  const childStates = []
  ctx.on('agent/created', async ({ agent: child }) => {
    if (child.session.header.origin !== 'subagent') return
    const session = child.session
    const events = await session.readEvents()
    const prompt = await ctx.systemPrompt.assemble({ scope: child, session })
    childStates.push({
      id: child.id, mode: ctx.sandboxPolicy.resolve({ session }).mode,
      approval: events.findLast(event => event.type === 'approval/policy')?.data.policy,
      prompt: prompt.sections.find(section => section.name === 'subagents-silicon-based:persona')?.text,
    })
  })
  const signal = AbortSignal.timeout(5000)
  const call = (name, args) => ctx.tools.get(name, agent).execute(args, { agent, signal })
  const started = await call('subagent', { name: 'reviewer', description: 'Review', prompt: 'test', template: template.id })
  assert.deepEqual(started, { kind: 'activation', name: 'reviewer' })
  const childId = await ctx.subagents.resolveName(agent, 'reviewer', signal)
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(requests[0]?.model, 'review')
  assert.ok(JSON.stringify(requests[0].messages).includes(template.systemPrompt))
  assert.equal(ctx.agents.get(childId), undefined)
  await registry.remove(template.id)
  await call('send_message', { agent: 'reviewer', message: 'continue' })
  await ctx.subagents.waitForTreeWork(agent)
  const reviews = requests.filter(request => request.model === 'review')
  assert.equal(reviews.length, 2, JSON.stringify(requests.map(request => request.model)))
  assert.ok(JSON.stringify(reviews[1].messages).includes(template.systemPrompt))
  const expected = { id: childId, mode: 'workspace-write', approval: 'never', prompt: template.systemPrompt }
  assert.deepEqual(childStates, [expected, expected])
  assert.equal(ctx.permissionPresets.current(agent.session), 'danger-full-access')
  const fork = await registry.create({ name: 'Fork', systemPrompt: 'Check fork', permission: null })
  await call('subagent_fork', { name: 'forked', description: 'Fork', prompt: 'test fork', template: fork.name })
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(childStates.at(-1).prompt, fork.systemPrompt)
  assert.equal(childStates.at(-1).mode, 'danger-full-access')
  assert.ok(requests.some(request => request.model === 'parent' && JSON.stringify(request.messages).includes(fork.systemPrompt)))
  ctx.permissionPresets.set(agent.session, 'workspace-write')
  const blocked = await registry.create({ name: 'Blocked', permission: 'danger-full-access' })
  await assert.rejects(call('subagent', { description: 'Blocked', prompt: 'blocked', template: blocked.id }), /exceeds/)
  assert.equal(ctx.subagents.capacityOf(agent).running, 0)
  await registry.update('default', { name: 'General', systemPrompt: 'Default prompt', avatar: 'gold' })
  await call('subagent', { description: 'Fallback', prompt: 'general task' })
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(childStates.at(-1).prompt, 'Default prompt')
  assert.equal(childStates.at(-1).mode, 'workspace-write')
  await assert.rejects(registry.remove('default'), { code: 'protected' })
  await parent.dispose()
  await fiber.dispose()
}))
