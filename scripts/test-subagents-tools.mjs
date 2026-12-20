import test from 'node:test'
import assert from 'node:assert/strict'
import { registerToolsPerAgent } from '../packages/subagents-silicon-based/host/tools.js'

const parentRoute = { provider: 'one', model: 'parent' }
const route = { provider: 'two', model: 'review' }
const task = { prompt: 'Check the diff', description: 'Review changes' }
const reviewer = { id: 'tpl-1', name: 'Reviewer', description: 'review', systemPrompt: 'Literal {{model}}', model: route, permission: 'workspace-write' }
const other = { id: 'tpl-2', name: 'Writer', description: 'write', systemPrompt: 'Write', model: null, permission: null }
const schema = (required, optional = []) => ({
  type: 'object', required,
  properties: Object.fromEntries([...required, ...optional].map(key => [key, { type: key === 'timeout_ms' ? 'integer' : 'string' }])),
})
const schemas = {
  subagent: schema(['description', 'prompt'], ['name', 'provider', 'model', 'reasoning_effort']),
  subagent_fork: schema(['description', 'prompt'], ['name']),
  list_subagent_models: schema([], ['provider', 'model']),
  send_message: schema(['agent', 'message']), interrupt_agent: schema(['agent']),
  wait_agent: schema([], ['timeout_ms']), list_agents: schema([]),
}
const inherited = Object.entries(schemas).map(([name, parameters]) => ({ name, parameters, output: {}, host: 'independent' }))

function setup(t, { templates = [reviewer, other], allowed, defaultRoute, mode = 'danger-full-access', preset = mode } = {}) {
  const handlers = new Map()
  const live = new Map()
  const starts = [], sent = [], interrupted = [], loaded = []
  const emit = async (name, ...args) => {
    for (const handler of [...(handlers.get(name) ?? [])]) await handler(...args)
  }
  function agent(id, header = {}, visible = inherited) {
    const own = new Map(), sections = new Map(), effects = new Set(), events = []
    const services = {
      tools: { register(definition) {
        assert.equal(own.has(definition.name), false)
        own.set(definition.name, definition)
        return () => own.delete(definition.name)
      } },
      systemPrompt: { getSectionOrder: () => 100, section(section) {
        sections.set(section.name, section)
        return () => sections.delete(section.name)
      } },
    }
    const value = {
      id, own, visible, sections, events, inbox: { nextStep: [] }, model: { current: () => parentRoute },
      session: { id, header, surface: { systemNodes: [] }, append(type, data) { events.push([type, data]) } },
      ctx: {
        get: key => services[key],
        effect(factory) {
          const cleanups = [...factory()].reverse()
          function dispose() { if (effects.delete(dispose)) cleanups.forEach(remove => remove()) }
          effects.add(dispose)
          return dispose
        },
      },
      dispose() { for (const remove of effects) remove(); live.delete(id) },
    }
    live.set(id, value)
    return value
  }
  const parent = agent('parent')
  parent.status = 'running'
  const services = {
    subagentModelSelection: { allowedRoutes: () => allowed, defaultRoute: () => defaultRoute },
    sandboxPolicy: { resolve: () => ({ mode }) },
    permissionPresets: {
      current: () => preset,
      resolve: name => ({ sandbox: name === 'auto' ? 'danger-full-access' : name, approval: name === 'danger-full-access' ? 'never' : 'ask' }),
      set: (session, name) => session.append('permission/preset', { preset: name }),
    },
    llm: {
      listProviders: () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
      listModels: async () => [{ id: 'review', name: 'Review' }, { id: 'other', name: 'Other' }],
      resolveModelInfo: async (provider, model) => ({ id: model, name: 'Name', reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }] } }),
    },
  }
  const registry = {
    async load() { loaded.push(true) }, get: id => templates.find(item => item.id === id), list: () => templates,
  }
  const ctx = {
    get: key => services[key],
    agents: { get: id => live.get(id), list: () => [...live.values()] },
    tools: { getAll: agent => agent.visible },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, new Set())
      handlers.get(name).add(handler)
      return () => handlers.get(name).delete(handler)
    },
    subagents: {
      getProvider: name => ({ name, continuable: true }), resolveMaxDepth: () => 2,
      async startActivation(spec) {
        starts.push(spec)
        await Promise.resolve()
        const child = agent(spec.childId ?? `child-${starts.length}`, { origin: 'subagent' })
        await emit('agent/created', { agent: child, source: 'startup' })
        return { name: spec.name ?? 'agent-1', childId: child.id }
      },
      rootOf: () => parent, capacityOf: () => ({ running: 1, limit: 8 }),
      listDescendants: async () => [
        { kind: 'child', id: 'one', path: 'a/b', label: 'review', mode: 'continuable' },
        { kind: 'child', id: 'two', mode: 'one-shot' },
        { kind: 'diagnostic', id: 'lost', reason: 'corrupt' },
      ],
      resolveName: async (_, name) => `id-${name}`,
      async sendMessage(...args) { sent.push(args); return 'message-id' },
      interrupt(...args) { interrupted.push(args) },
    },
  }
  const dispose = registerToolsPerAgent(ctx, registry)
  t.after(dispose)
  const call = (name, args = {}, more = {}) => parent.own.get(name).execute(args, {
    agent: parent, signal: new AbortController().signal, rootCallId: 'call', ...more,
  })
  return { parent, agent, services, handlers, live, emit, starts, sent, interrupted, loaded, call, dispose }
}

test('接管已有和新建会话，遵守预设、作用域和生命周期', async t => {
  const f = setup(t)
  assert.deepEqual([...f.parent.own.keys()].sort(), [...Object.keys(schemas), 'list_subagent_templates'].sort())
  assert.equal(f.parent.own.get('subagent').output, inherited[0].output)
  assert.equal(schemas.subagent.properties.template, undefined)
  const chat = f.agent('chat', {}, [])
  await f.emit('agent/created', { agent: chat })
  assert.equal(chat.own.size, 0)
  chat.visible = [inherited[0]]
  await f.emit('agent-preset/selected', chat.id, 'standard')
  assert.ok(chat.own.get('subagent').parameters.properties.template)
  assert.equal(chat.own.has('interrupt_agent'), false)
  chat.visible = []
  await f.emit('agent-preset/selected', chat.id, 'chat')
  assert.equal(chat.own.size, 0)
  chat.visible = inherited
  f.services.agentPresets = { composedPreset: () => 'custom-with-private-limits' }
  await f.emit('agent-preset/selected', chat.id, 'custom-with-private-limits')
  assert.equal(chat.own.size, 0)
  chat.dispose()
  f.dispose()
  assert.equal(f.parent.own.size, 0)
  assert.ok([...f.handlers.values()].every(set => !set.size))
})

test('模板按需读取，发现结果只含公开字段，旧重名数据须按 id 选择', async t => {
  const f = setup(t, { templates: [reviewer, { ...other, name: reviewer.name }] })
  assert.deepEqual(f.loaded, [])
  const rows = await f.call('list_subagent_templates')
  assert.deepEqual(rows[0], { id: 'tpl-1', name: 'Reviewer', description: 'review' })
  for (const template of ['Reviewer', 'missing', '__proto__']) {
    await assert.rejects(f.call('subagent', { ...task, template }), /Unknown or ambiguous/)
  }
  assert.equal(f.starts.length, 0)
  await f.call('subagent', { ...task, template: reviewer.id })
})

test('省略模板和指定 default 都使用默认项，显式专用模板独立，拼错名称仍拒绝', async t => {
  const fallback = { ...other, id: 'default', name: 'General', systemPrompt: 'Fallback' }
  const f = setup(t, { templates: [fallback, reviewer], defaultRoute: route })
  for (const [name, template] of [['subagent', undefined], ['subagent_fork', 'default'], ['subagent', 'General'], ['subagent', reviewer.id]]) {
    await f.call(name, template === undefined ? task : { ...task, template })
    const spec = f.starts.at(-1)
    const prompt = [...f.live.get(spec.childId).sections.values()][0].text
    assert.equal(prompt, template === reviewer.id ? reviewer.systemPrompt : fallback.systemPrompt)
    assert.equal(spec.agentOptions?.model, name === 'subagent' ? route.model : undefined)
  }
  await assert.rejects(f.call('subagent', { ...task, template: 'typo' }), /Unknown/)
  assert.equal(f.starts.length, 4)
})

test('并发启动按子会话隔离，启动前写入字面提示词和非交互权限', async t => {
  const f = setup(t)
  const result = await Promise.all([
    f.call('subagent', { ...task, template: reviewer.name, name: 'reviewer' }),
    f.call('subagent_fork', { ...task, template: other.id }),
  ])
  assert.deepEqual(result, [{ kind: 'activation', name: 'reviewer' }, { kind: 'activation', name: 'agent-1' }])
  const [first, second] = f.starts
  assert.notEqual(first.childId, second.childId)
  assert.equal(first.provider, 'spawn')
  assert.equal(first.delivery, 'parent')
  assert.equal(first.parent, f.parent)
  assert.equal(first.maxDepth, 2)
  assert.deepEqual(first.prompt, [{ type: 'text', text: task.prompt }])
  assert.deepEqual(first.agentOptions, { ...route, reasoningEffort: undefined })
  assert.equal(second.provider, 'fork')
  assert.equal(second.agentOptions, undefined)
  const child = f.live.get(first.childId), fork = f.live.get(second.childId)
  assert.deepEqual(child.events, [
    ['permission/preset', { preset: 'workspace-write' }], ['approval/policy', { policy: 'never', source: 'delegation' }],
  ])
  assert.deepEqual(fork.events, [])
  const section = [...child.sections.values()][0]
  assert.equal(section.text, reviewer.systemPrompt)
  assert.equal(section.interpolate, false)
  assert.equal([...fork.sections.values()][0].text, other.systemPrompt)
  child.dispose()
  assert.equal(child.sections.size, 0)
  f.dispose()
  assert.equal(fork.sections.size, 0)
})

test('模板不得超出父会话权限，自动审查和完全权限即使沙箱相同也不可互换升级', async t => {
  for (const [mode, preset, permission] of [
    ['read-only', 'custom', 'workspace-write'], ['workspace-write', 'custom', 'auto-review'],
    ['danger-full-access', 'auto', 'danger-full-access'], ['workspace-write', 'custom', 'danger-full-access'],
  ]) {
    const f = setup(t, { mode, preset, templates: [{ ...reviewer, permission }] })
    await assert.rejects(f.call('subagent', { ...task, template: reviewer.id }), /exceeds/)
    assert.deepEqual(f.live.get(f.starts[0].childId).events, [])
  }
  const f = setup(t, { templates: [{ ...reviewer, permission: 'auto-review' }] })
  await f.call('subagent', { ...task, template: reviewer.id })
  assert.deepEqual(f.live.get(f.starts[0].childId).events.map(([, data]) => data.preset ?? data.policy), ['auto', 'never'])
})

test('冷恢复只取本会话已提交的提示词，忽略继承前缀与已退休内容', async t => {
  const f = setup(t)
  for (const state of ['active', 'retired', 'inherited']) {
    const agent = f.agent(state, { origin: 'subagent' })
    const section = { name: 'subagents-silicon-based:persona', state, contentIndex: 1 }
    agent.session.surface.systemNodes = [{ seq: 3 }, { seq: 8 }]
    agent.session.isOwnSeq = seq => state !== 'inherited' && seq >= 3
    agent.session.readEvents = async (seq, to) => {
      assert.equal(to, seq + 1)
      assert.notEqual(state, 'inherited')
      return [{ data: { message: { source: { kind: 'system-prompt', sections: seq === 8 ? [] : [section] }, content: [{}, { text: 'Saved' }] } } }]
    }
    await f.emit('agent/created', { agent, source: 'resume' })
    assert.equal(agent.sections.get(section.name)?.text, state === 'active' ? 'Saved' : undefined)
    assert.deepEqual(agent.events, [])
  }
})

test('保留参数校验与取消，不允许缺失、额外或不匹配的委派参数', async t => {
  const f = setup(t)
  for (const args of [{}, { ...task, template: {} }, { ...task, childId: 'x' }, { ...task, provider: 'p' }, { ...task, reasoning_effort: 'high' }]) {
    await assert.rejects(f.call('subagent', args))
  }
  await assert.rejects(f.call('subagent', task, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  await assert.rejects(f.call('subagent_fork', { ...task, ...route }), /Unknown argument/)
  assert.equal(f.starts.length, 0)
})

test('模型选择关闭时只允许显式选择父路由，独立新建用默认，继承对话保留父模型', async t => {
  const f = setup(t, { defaultRoute: route })
  await assert.rejects(f.call('subagent', { ...task, ...route }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await f.call('subagent', task)
  await f.call('subagent_fork', task)
  await f.call('subagent', { ...task, ...parentRoute, reasoning_effort: 'low' })
  assert.deepEqual(f.starts.map(item => item.agentOptions), [{ ...route, reasoningEffort: undefined }, undefined, { ...parentRoute, reasoningEffort: 'low' }])
  assert.equal(f.loaded.length, 4)
  assert.equal(await f.call('list_subagent_models'), 'one — One')
  assert.match(await f.call('list_subagent_models', { provider: 'one' }), /one\/parent/)
})

test('授权清单同时约束模板、显式路由和按级发现，默认路由独立', async t => {
  const f = setup(t, { allowed: [route], defaultRoute: parentRoute, templates: [{ ...reviewer, model: parentRoute }] })
  for (const name of ['subagent', 'subagent_fork']) {
    await assert.rejects(f.call(name, { ...task, template: reviewer.id }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  }
  await assert.rejects(f.call('subagent', { ...task, ...parentRoute }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await assert.rejects(f.call('list_subagent_models', parentRoute), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  assert.equal(await f.call('list_subagent_models'), 'two — Two')
  assert.equal(await f.call('list_subagent_models', { provider: 'two' }), 'two/review — Review')
  assert.match(await f.call('list_subagent_models', route), /high \(default\)/)
  await f.call('subagent', task)
  await f.call('subagent', { ...task, ...route, template: reviewer.id })
  assert.deepEqual(f.starts.map(item => item.agentOptions.model), ['parent', 'review'])
})

test('会话树保留容量和诊断行，消息和中断传递真实发起者', async t => {
  const f = setup(t)
  assert.deepEqual(await f.call('list_agents'), { running: 1, limit: 8, agents: [
    { name: 'lead', description: 'root agent', status: 'running' },
    { name: 'a/b', description: 'review', status: 'inactive' }, { name: 'lost', status: 'corrupt' },
  ] })
  assert.deepEqual(await f.call('send_message', { agent: 'a/b', message: 'hi' }), { messageId: 'message-id' })
  assert.deepEqual(f.sent[0].slice(0, 3), [f.parent, 'id-a/b', [{ type: 'text', text: 'hi' }]])
  assert.deepEqual(await f.call('interrupt_agent', { agent: 'a/b' }), { accepted: true })
  assert.deepEqual(f.interrupted, [['id-a/b', { kind: 'ancestor', agent: f.parent }]])
})

test('等待收件箱不消费消息，一次程序调用不重复唤醒，超时释放监听', async t => {
  const f = setup(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await assert.rejects(f.call('wait_agent', { timeout_ms: 9999 }), { code: 'WAIT_INVALID_TIMEOUT' })
  f.parent.inbox.nextStep.push({ id: 'one' })
  assert.deepEqual(await f.call('wait_agent'), { timedOut: false })
  const next = f.call('wait_agent')
  t.mock.timers.tick(30000)
  assert.deepEqual(await next, { timedOut: true })
  const later = f.call('wait_agent')
  f.parent.inbox.nextStep.push({ id: 'two' })
  await f.emit('agent/inbox/inserted', { agent: f.parent })
  assert.deepEqual(await later, { timedOut: false })
  assert.equal(f.parent.inbox.nextStep.length, 2)
  assert.equal(f.handlers.get('agent/inbox/inserted').size, 0)
})

test('取消、销毁和卸载均结束等待且清除监听', async t => {
  const f = setup(t)
  const controller = new AbortController()
  const pending = f.call('wait_agent', {}, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  const disposed = f.call('wait_agent')
  await f.emit('agent/disposed', { agent: f.parent })
  await assert.rejects(disposed, { code: 'WAIT_UNAVAILABLE' })
  const unloaded = f.call('wait_agent')
  f.dispose()
  await assert.rejects(unloaded, /unloaded/)
  assert.ok([...f.handlers.values()].every(set => !set.size))
})
