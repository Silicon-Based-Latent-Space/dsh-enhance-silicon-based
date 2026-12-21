/**
 * prompt-optimizer 插件测试:Host 优化路由与流式契约、客户端流程/偏好、模型目录与设置行。
 * 运行:node --test scripts/prompt-optimizer.test.mjs
  *
 * 用例索引（14，供快速定位）：
 *   1. 优化一笔提示词只调用模型服务，使用当前路由且不改写原请求
 *   2. 模型流没有完整文本、被取消或只返回思考内容时不会写回
 *   3. 模型失败只回传安全的错误码，拒绝空文本、额外字段和过长输入
 *   4. 优化接口校验来源与请求大小，成功与失败都不缓存
 *   5. 只有可发送的纯文本草稿可以优化
 *   6. 指定模型优先于当前模型，未指定时读取并加载当前会话目录
 *   7. 跟随会话时不能沿用切换中或已下架的模型，目录无响应时可取消和超时
 *   8. 请求体只携带原文与路由，超时、断网和取消都有独立的反馈
 *   9. 优化模型偏好可保存、清除并容忍损坏的本地存储
 *  10. 设置页关闭后每次点击都读取其他窗口最近选定或清除的模型
 *  11. 配置模块注册一个模型选择行，拒绝任意界面内容或未知控件
 *  12. 配置模型选择器读取共享目录、保存偏好和恢复跟随当前模型
 *  13. 客户端注册按钮、模型配置行和当前会话模型访问权，不替换原生输入
 *  14. 按钮尊重锁定态、保留编辑器焦点，成功仅写回草稿
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { createModelCatalog, createModelDirectory, normalizeModel } from '../packages/settings-silicon-based/src/model-catalog.js'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'
import { createOptimizer, HEADER, MAX_INPUT_BYTES, OptimizeError, readRequest, route } from '../packages/prompt-optimizer-silicon-based/host/optimizer.js'
import {
  canOptimize, failureLabelKey, idleLabelKey, modelSelection, OptimizeFailure, requestOptimization, resolveModel,
} from '../packages/prompt-optimizer-silicon-based/src/flow.js'
import { createPreferences, parsePreference, STORAGE_KEY } from '../packages/prompt-optimizer-silicon-based/src/preferences.js'

const draft = (overrides = {}) => ({
  draft: '帮我写一个排序函数', draftRev: 3, phase: 'plain', attachmentIds: [], occurrences: [], ...overrides,
})

function request(body, headers = {}) {
  return {
    method: 'POST',
    headers: new Headers({ 'content-type': 'application/json', [HEADER]: '1', ...headers }),
    text: async () => JSON.stringify(body),
  }
}

async function* chunks(list) {
  for (const chunk of list) yield chunk
}

function host(list = [
  { type: 'text-delta', text: '优化后的' },
  { type: 'text-delta', text: '提示词' },
  { type: 'block-end', block: { type: 'text', text: '优化后的提示词' } },
  { type: 'finish', reason: { kind: 'stop' } },
]) {
  const calls = []
  const ctx = { llm: { stream(options) { calls.push(options); return chunks(list) } } }
  return { optimize: createOptimizer(ctx), calls }
}

test('优化一笔提示词只调用模型服务，使用当前路由且不改写原请求', async () => {
  const { optimize, calls } = host()
  const text = '  请帮我写排序函数\n保留缩进  '
  const result = await optimize({ text, provider: 'provider-a', model: 'model-b' })
  assert.deepEqual(result, { text: '优化后的提示词' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'provider-a')
  assert.equal(calls[0].model, 'model-b')
  assert.deepEqual(calls[0].messages, [{ role: 'user', content: [{ type: 'text', text }] }])
  assert.match(calls[0].system, /保留原意、语言、事实、约束/)
  assert.match(calls[0].system, /只输出优化后的提示词/)
  assert.equal(calls[0].tools, undefined)
})

test('模型流没有完整文本、被取消或只返回思考内容时不会写回', async () => {
  const error = async (list, code, reason) => {
    const { optimize } = host(list)
    await assert.rejects(optimize({ text: '原文', provider: 'p', model: 'm' }), failure => failure instanceof OptimizeError && failure.code === code
      && (reason === undefined || failure.reason === reason))
  }
  await error([{ type: 'finish', reason: { kind: 'max-tokens' } }], 'incomplete')
  await error([{ type: 'text-delta', text: '   ' }, { type: 'finish', reason: { kind: 'stop' } }], 'empty')
  await error([{ type: 'reasoning-delta', text: '内部思考' }, { type: 'finish', reason: { kind: 'stop' } }], 'empty')
  await error([{ type: 'block-end', block: { type: 'tool-call', name: 'x' } }, { type: 'finish', reason: { kind: 'stop' } }], 'failed')
  await error([{ type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT' } } }], 'provider', 'RATE_LIMIT')
  await error([{ type: 'finish', reason: { kind: 'error', failure: { code: 'AUTH' } } }], 'provider', 'AUTH')
  await error([{ type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED' } } }], 'aborted')
  const aborted = new AbortController()
  aborted.abort()
  const { optimize } = host([])
  await assert.rejects(optimize({ text: '原文', provider: 'p', model: 'm' }, aborted.signal), e => e.code === 'aborted')
})

test('模型失败只回传安全的错误码，拒绝空文本、额外字段和过长输入', async () => {
  assert.throws(() => readRequest({ text: ' ', provider: 'p', model: 'm' }), e => e.code === 'invalid')
  assert.throws(() => readRequest({ text: '原文', provider: 'p', model: 'm', sessionId: 'private' }), e => e.code === 'invalid')
  assert.throws(() => readRequest({ text: '原文', provider: 'p' }), e => e.code === 'no-model')
  assert.throws(() => readRequest({ text: 'x'.repeat(MAX_INPUT_BYTES + 1), provider: 'p', model: 'm' }), e => e.code === 'too-large')
  const { optimize } = host([{ type: 'finish', reason: { kind: 'error', failure: { code: 'bad secret detail', message: 'PRIVATE' } } }])
  await assert.rejects(optimize({ text: '原文', provider: 'p', model: 'm' }), e => e.code === 'provider' && e.reason === 'unknown')
})

test('优化接口校验来源与请求大小，成功与失败都不缓存', async () => {
  const ok = route(async body => {
    assert.equal(body.text, '原文')
    return { text: '优化结果' }
  })
  assert.equal(ok.path, '/api/prompt-optimizer-silicon-based')
  const success = await ok.fetch(request({ text: '原文', provider: 'p', model: 'm' }))
  assert.equal(success.status, 200)
  assert.equal(success.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await success.json(), { ok: true, text: '优化结果' })
  assert.equal((await ok.fetch(request({ text: '原文', provider: 'p', model: 'm' }, { [HEADER]: '0' }))).status, 400)
  assert.equal((await ok.fetch(request({ text: '原文', provider: 'p', model: 'm' }, { 'content-type': 'text/plain' }))).status, 400)
  const bad = route(async () => { throw new OptimizeError('provider', 'AUTH') })
  const denied = await bad.fetch(request({ text: '原文', provider: 'p', model: 'm' }))
  assert.equal(denied.status, 502)
  assert.deepEqual(await denied.json(), { ok: false, code: 'provider', reason: 'AUTH' })
})

test('只有可发送的纯文本草稿可以优化', () => {
  assert.equal(canOptimize(draft()), true)
  assert.equal(canOptimize(draft({ draft: ' \n ' })), false)
  assert.equal(canOptimize(draft({ phase: 'sending' })), false)
  assert.equal(canOptimize(draft({ attachmentIds: ['a'] })), false)
  assert.equal(canOptimize(draft({ occurrences: [{}] })), false)
  assert.equal(canOptimize(draft({ quotes: [{ text: '引用原文' }] })), false)
  assert.equal(idleLabelKey(draft({ draft: ' ' })), 'empty')
  assert.equal(idleLabelKey(draft({ occurrences: [{}] })), 'unsupported')
  assert.equal(idleLabelKey(draft()), 'button')
})

test('指定模型优先于当前模型，未指定时读取并加载当前会话目录', async () => {
  const preferred = { provider: 'other', model: 'chosen' }
  const current = { provider: 'current', model: 'now' }
  assert.equal(modelSelection(preferred, current), preferred)
  assert.equal(modelSelection(null, current), current)
  assert.equal(modelSelection(null, null), null)
  let loads = 0
  let available = null
  const directory = {
    getSnapshot: () => ({ current: available }),
    load: async () => { loads++; available = current },
  }
  assert.equal(await resolveModel(null, directory), current)
  assert.equal(loads, 1)
  available = null
  assert.equal(await resolveModel(preferred, directory), preferred)
  assert.equal(loads, 1)
  const aborted = new AbortController()
  aborted.abort()
  assert.equal(await resolveModel(null, directory, aborted.signal), null)
})

test('跟随会话时不能沿用切换中或已下架的模型，目录无响应时可取消和超时', async () => {
  const current = { provider: 'old', model: 'old' }
  const pending = { provider: 'new', model: 'new' }
  let state = { current, pending, status: 'selecting' }
  const directory = { getSnapshot: () => state, load: async () => {} }
  await assert.rejects(resolveModel(null, directory), e => failureLabelKey(e) === 'switching')
  assert.equal(await resolveModel(pending, directory), pending)
  state = { current, routable: false }
  assert.equal(await resolveModel(null, directory), null)
  state = { current, routable: null }
  directory.load = () => new Promise(() => {})
  await assert.rejects(resolveModel(null, directory, undefined, 5), e => e.code === 'timeout')
  const controller = new AbortController()
  const waiting = resolveModel(null, directory, controller.signal)
  controller.abort()
  assert.equal(await waiting, null)
})

test('请求体只携带原文与路由，超时、断网和取消都有独立的反馈', async () => {
  let seen
  const optimized = await requestOptimization({
    text: '原文', provider: 'p', model: 'm', timeoutMs: 500,
    fetchImpl: async (url, init) => {
      seen = { url, init }
      return { ok: true, status: 200, json: async () => ({ ok: true, text: '更好的提示词' }) }
    },
  })
  assert.equal(optimized, '更好的提示词')
  assert.equal(seen.url, 'api/prompt-optimizer-silicon-based')
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.headers[HEADER], '1')
  assert.equal(seen.init.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(seen.init.body), { text: '原文', provider: 'p', model: 'm' })
  const code = async (options, expected) => {
    await assert.rejects(requestOptimization({ text: '原文', provider: 'p', model: 'm', ...options }), e => e.code === expected)
  }
  await code({ fetchImpl: async () => ({ ok: false, json: async () => ({ ok: false, code: 'provider', reason: 'AUTH' }) }) }, 'provider')
  await code({ fetchImpl: async () => ({ ok: true, json: async () => { throw new Error('not json') } }) }, 'failed')
  await code({ fetchImpl: async () => { throw new Error('offline') } }, 'network')
  await code({ fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true, text: '' }) }) }, 'empty')
  await code({ provider: '' }, 'no-model')
  assert.equal(failureLabelKey(new OptimizeFailure('no-model')), 'noModel')
  await code({
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  }, 'timeout')
  const abort = new AbortController()
  const pending = requestOptimization({
    text: '原文', provider: 'p', model: 'm', signal: abort.signal, timeoutMs: 1000,
    fetchImpl: (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
  })
  abort.abort()
  await assert.rejects(pending, e => e.code === 'aborted')
  await code({ timeoutMs: 5, fetchImpl: async (_, { signal }) => ({
    ok: true, json: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  }) }, 'timeout')
  assert.equal(failureLabelKey(new OptimizeFailure('provider', 'RATE_LIMIT')), 'rateLimit')
  assert.equal(failureLabelKey(new OptimizeFailure('provider', 'AUTH')), 'credentials')
  assert.equal(failureLabelKey(new OptimizeFailure('provider', 'CONTEXT_WINDOW_EXCEEDED')), 'tooLong')
  assert.equal(failureLabelKey(new OptimizeFailure('too-large')), 'tooLong')
  assert.equal(failureLabelKey(new OptimizeFailure('incomplete')), 'incomplete')
  assert.equal(failureLabelKey(new OptimizeFailure('empty')), 'empty')
})

test('优化模型偏好可保存、清除并容忍损坏的本地存储', () => {
  assert.equal(parsePreference('bad json'), null)
  assert.equal(parsePreference(JSON.stringify({ provider: '', model: 'm' })), null)
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  const preferences = createPreferences(() => storage)
  let changes = 0
  const stop = preferences.subscribe(() => changes++)
  const initial = preferences.getSnapshot()
  assert.deepEqual(initial, { model: null })
  assert.equal(preferences.set(null), true)
  assert.equal(changes, 0)
  assert.equal(preferences.getSnapshot(), initial)
  assert.equal(preferences.set({ provider: 'deepseek-account', model: 'flash' }), true)
  assert.equal(changes, 1)
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), { provider: 'deepseek-account', model: 'flash' })
  assert.deepEqual(createPreferences(() => storage).getSnapshot(), { model: { provider: 'deepseek-account', model: 'flash' } })
  assert.equal(preferences.set(null), true)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(changes, 2)
  assert.equal(preferences.set({ provider: 1, model: 2 }), false)
  stop()
  const blocked = createPreferences(() => ({ getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') }, removeItem() { throw new Error('blocked') } }))
  assert.deepEqual(blocked.getSnapshot(), { model: null })
  assert.equal(blocked.set({ provider: 'p', model: 'm' }), true)
  assert.deepEqual(blocked.getSnapshot(), { model: { provider: 'p', model: 'm' } })
})

test('设置页关闭后每次点击都读取其他窗口最近选定或清除的模型', () => {
  let raw = null
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value }, removeItem: () => { raw = null } }
  const first = createPreferences(() => storage)
  const second = createPreferences(() => storage)
  first.set({ provider: 'old', model: 'a' })
  assert.equal(first.getSnapshot().model.provider, 'old')
  second.set({ provider: 'new', model: 'b' })
  assert.deepEqual(first.getSnapshot(), second.getSnapshot())
  assert.equal(first.getSnapshot(), first.getSnapshot())
  second.set(null)
  assert.equal(first.getSnapshot().model, null)
})

test('配置模块注册一个模型选择行，拒绝任意界面内容或未知控件', () => {
  const panels = createPanelRegistry()
  const store = { subscribe: () => () => {}, getSnapshot: () => ({ model: null }) }
  panels.register({ id: 'prompt', store, rows: [{
    field: 'model', control: 'model', label: '优化模型', onChange() {},
  }] })
  assert.equal(panels.getSnapshot()[0].rows[0].control, 'model')
  assert.throws(() => panels.register({ id: 'bad-control', store, rows: [{ field: 'x', control: 'slider', onChange() {} }] }), /Invalid control/)
  assert.throws(() => panels.register({ id: 'bad-options', store, rows: [{ field: 'x', control: 'model', options: [{ id: 'a', label: 'a' }], onChange() {} }] }), /Invalid options/)
  assert.throws(() => panels.register({ id: 'custom', store, rows: [{ field: 'x', control: 'model', render: () => null, onChange() {} }] }), /Unsupported settings/)
  assert.throws(() => panels.register({ id: 'host', form: {}, switches: [{ field: 'x', control: 'model' }] }), /Invalid control/)
})

test('配置模型选择器读取共享目录、保存偏好和恢复跟随当前模型', async () => {
  let resolveCatalog
  const catalogRequests = []
  const models = { catalog: () => new Promise(resolve => { catalogRequests.push(resolve) }) }
  const shared = createModelCatalog(() => models)
  assert.equal(shared.getSnapshot().status, 'idle')
  const firstLoad = shared.load()
  const secondLoad = shared.load()
  assert.equal(firstLoad, secondLoad)
  assert.equal(shared.getSnapshot().status, 'loading')
  assert.equal(catalogRequests.length, 1)
  resolveCatalog = catalogRequests[0]
  const catalogValue = { groups: [{ id: 'acct', name: 'Account', models: [{ id: 'flash', name: 'Flash' }] }], failures: [] }
  resolveCatalog({ ok: true, value: catalogValue })
  await firstLoad
  assert.equal(shared.getSnapshot().status, 'ready')
  assert.equal(shared.getSnapshot().value.groups[0].models[0].name, 'Flash')
  assert.equal((await createModelCatalog(() => null).load()), null)
  models.catalog = async () => ({ ok: true, value: catalogValue })
  assert.equal(await shared.load(), catalogValue)
  const model = { id: 'flash', name: 'Flash', reasoning: { efforts: [{ id: 'high', name: 'High' }] } }
  let catalogState = { status: 'ready', error: null, value: { groups: [{ id: 'acct', name: 'Account', models: [model] }], failures: [] } }
  const subscribers = new Set()
  let loads = 0
  const catalog = {
    getSnapshot: () => catalogState,
    subscribe: fn => { subscribers.add(fn); return () => subscribers.delete(fn) },
    load: async () => { loads++ },
  }
  let preference = null
  const changes = []
  const directory = createModelDirectory(catalog, {
    readValue: () => preference, onChange: next => { changes.push(next); preference = next; return true }, errorText: () => '无法加载',
  })
  let notified = 0
  const stop = directory.subscribe(() => notified++)
  const initial = directory.getSnapshot()
  assert.equal(initial.current, null)
  assert.equal(initial.status, 'ready')
  assert.equal(initial.groups[0].models[0].reasoning, undefined)
  assert.equal(directory.getSnapshot(), initial)
  assert.deepEqual(await directory.select({ provider: 'acct', model: 'flash', reasoningEffort: 'high' }), { ok: true, value: undefined })
  assert.deepEqual(changes, [{ provider: 'acct', model: 'flash' }])
  assert.equal(directory.getSnapshot().current.model, 'flash')
  assert.equal(directory.getSnapshot().routable, true)
  assert.ok(notified >= 1)
  assert.equal(directory.clear().ok, true)
  assert.equal(preference, null)
  assert.equal(directory.getSnapshot().current, null)
  assert.equal(directory.getSnapshot().routable, null)
  directory.load()
  assert.equal(loads, 1)
  catalogState = { status: 'error', error: 'down', value: catalogState.value }
  for (const notify of subscribers) notify()
  assert.equal(directory.getSnapshot().status, 'error')
  assert.equal(directory.getSnapshot().error, '无法加载')
  stop()
  assert.equal(subscribers.size, 0)
  assert.deepEqual(normalizeModel({ provider: 'a', model: 'b', extra: 1 }), { provider: 'a', model: 'b' })
  assert.equal(normalizeModel({ provider: '', model: 'b' }), null)
})

test('客户端注册按钮、模型配置行和当前会话模型访问权，不替换原生输入', async () => {
  const source = readFileSync(new URL('../packages/prompt-optimizer-silicon-based/client.js', import.meta.url), 'utf8')
  let definition
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load(value) { definition = value } } } })
  const react = { createElement: (type, props, ...children) => ({ type, props, children }) }
  const plugin = definition.factory(() => react)
  const registered = []
  const settings = []
  const notices = []
  const directory = { store: { getSnapshot: () => ({ current: { provider: 'current', model: 'm' } }) }, load: async () => {} }
  const ctx = {
    locale: { register: (ns, dictionaries) => { assert.equal(ns, 'prompt-optimizer-silicon-based'); assert.equal(dictionaries.zh.button, '优化提示词') }, bind: () => key => key },
    effect: run => run(), inject: (deps, fn) => { assert.equal(deps.length, 1); assert.equal(deps[0], 'siliconSettings'); fn({ effect: run => run(), siliconSettings: { registerGeneralSection: row => settings.push(row) } }) },
    slots: { inject: (name, fn) => fn(), register: (options, component) => { registered.push({ options, component }); return () => {} } },
    modelDirectories: { directoryFor: id => { assert.equal(id, 's1'); return directory } },
    sessions: { scope: id => { assert.equal(id, 's1'); return { id } } },
    conversation: { input: { for: scope => ({ notify: (...args) => notices.push([scope.id, ...args]) }) } },
  }
  plugin.apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'conversation.input.activity')
  const injectFace = registered[0].options.inject('s1')
  assert.equal(injectFace.modelDirectory.getSnapshot().current.model, 'm')
  await injectFace.modelDirectory.load()
  injectFace.notify('error', 'test notice')
  assert.deepEqual(notices, [['s1', 'error', 'test notice']])
  const wrapper = registered[0].component({ sessionId: 's1', title: 'test' })
  assert.equal(wrapper.props.key, 's1')
  assert.equal(typeof wrapper.type, 'function')
  assert.equal(settings.length, 1)
  assert.equal(settings[0].title(), 'settingTitle')
  assert.equal(settings[0].rows.length, 1)
  assert.equal(settings[0].rows[0].control, 'model')
  settings[0].store.set({ provider: 'chosen', model: 'model' })
  assert.deepEqual(JSON.parse(JSON.stringify(settings[0].store.getSnapshot())), { model: { provider: 'chosen', model: 'model' } })
})

test('按钮尊重锁定态、保留编辑器焦点，成功仅写回草稿', async () => {
  const source = readFileSync(new URL('../packages/prompt-optimizer-silicon-based/client.js', import.meta.url), 'utf8')
  let definition
  let requests = 0
  let beforeReply = () => {}
  let dispose
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    AbortController, setTimeout, clearTimeout,
    fetch: async () => {
      requests++
      beforeReply()
      return { ok: true, json: async () => ({ ok: true, text: '更好的提示词' }) }
    },
  })
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: initial => ({ current: initial }),
    useLayoutEffect: effect => { dispose = effect() },
  }
  const plugin = definition.factory(() => react)
  const registered = []
  let plain = draft({ draft: '原文', draftRev: 1 })
  const shell = { state: { getSnapshot: () => plain }, draftSnapshot: {} }
  const ctx = {
    locale: { register: () => () => {}, bind: () => key => key },
    effect: run => run(), inject: (deps, fn) => fn({ effect: run => run(), siliconSettings: { registerGeneralSection: () => () => {} } }),
    slots: { inject: (name, fn) => fn(), register: (options, component) => { registered.push({ options, component }); return () => {} } },
    modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null }) }, load: async () => {} }) },
    sessions: { scope: id => ({ id }) },
    conversation: { input: { for: () => shell } },
  }
  plugin.apply(ctx)
  const injected = registered[0].options.inject('s1')
  const render = extra => {
    const wrapper = registered[0].component({ sessionId: 's1', t: key => key, useInput: fn => fn(plain), ...injected, ...extra })
    return wrapper.type(wrapper.props).children.find(child => child.type === 'button')
  }
  assert.equal(render({ locked: true }).props.disabled, true)
  shell.draftSnapshot.quotes = [{ text: '不应传给模型的引文' }]
  const quoted = render({})
  assert.equal(quoted.props.disabled, true)
  await quoted.props.onClick()
  assert.equal(requests, 0)
  shell.draftSnapshot.quotes = []
  const calls = []
  const inputActions = {
    insertText: (text, span) => { calls.push(['insert', text, span]); return true },
    persistDraft: () => calls.push(['persist']),
  }
  const modelDirectory = { getSnapshot: () => ({ current: { provider: 'p', model: 'm' } }), load: async () => {} }
  const button = render({ locked: false, inputActions, modelDirectory, notify: (...args) => calls.push(['notify', ...args]) })
  assert.equal(button.props.disabled, false)
  let prevented = false
  button.props.onMouseDown({ preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  await button.props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['insert', '更好的提示词', { start: 0, end: 2, draftRev: 1 }],
    ['persist'],
  ])
  calls.length = 0
  beforeReply = () => { plain = { ...plain, attachmentIds: ['image'] } }
  await button.props.onClick()
  assert.deepEqual(calls, [['notify', 'error', 'stale']])
  calls.length = 0
  plain = draft()
  beforeReply = () => { plain = draft({ draftRev: 4 }) }
  await button.props.onClick()
  assert.deepEqual(calls, [['notify', 'error', 'stale']])
  calls.length = 0
  beforeReply = () => dispose()
  await button.props.onClick()
  assert.deepEqual(calls, [])
})
