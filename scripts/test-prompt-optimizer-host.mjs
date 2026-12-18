import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Config, readSettings, registerHostSettings } from '../packages/prompt-optimizer-silicon-based/host/settings.js'
import {
  buildSystemPrompt, buildUserPayload, capConversationContext, createThinkFilter, estimateTokens,
  parseOptimizerOutput, protectDraft, restoreProtected,
} from '../packages/prompt-optimizer-silicon-based/host/prompt.js'
import { createRoutes } from '../packages/prompt-optimizer-silicon-based/host/optimize.js'
import * as plugin from '../packages/prompt-optimizer-silicon-based/index.js'

const NAME = 'prompt-optimizer-silicon-based'
const defaults = {
  direction: 'default', language: 'zh', model: '', fallbackModel: '', mode: 'fast', reasoningEffort: 'lowest',
  maxTokens: 8192, timeoutSeconds: 120, temperature: 0.2, autoMaxTokens: true, includeContext: true,
}

function answer(text, { truncated = false } = {}) {
  return [
    { type: 'text-delta', index: 0, text },
    { type: 'finish', reason: { kind: truncated ? 'max-tokens' : 'stop' } },
  ]
}

function hangUntilAbort(options) {
  return (async function* () {
    if (!options.signal.aborted) {
      await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }))
    }
    yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'aborted' } } }
  })()
}

async function until(condition, timeoutMs = 3000) {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('condition timed out')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

function generator(chunks) {
  return (async function* () {
    for (const chunk of chunks) yield chunk
  })()
}

function createCtx({ chunks, script, providers = [{ id: 'p1' }, { id: 'p2' }], models, selection, efforts } = {}) {
  const calls = []
  const resolutionCalls = []
  const ctx = {
    llm: {
      stream(options) {
        calls.push(options)
        if (script) return script(options, calls.length - 1)
        const list = typeof chunks === 'function' ? chunks(options) : chunks ?? answer('ok')
        return generator(list)
      },
      listProviders: () => providers,
      listModels: async provider => models?.[provider] ?? [{ id: `${provider}-m1` }],
      resolveModelInfo: async (provider, model) => {
        resolutionCalls.push(`${provider}/${model}`)
        return { reasoning: efforts?.[`${provider}/${model}`] ? { efforts: efforts[`${provider}/${model}`] } : undefined }
      },
    },
    get(service) {
      if (service === 'agentDefaultModel') return selection === undefined ? undefined : { currentSelection: () => selection }
      return undefined
    },
  }
  return { ctx, calls, resolutionCalls }
}

function post(route, body, { raw, signal } = {}) {
  return route.fetch(new Request(`http://dsh.internal${route.path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw ?? JSON.stringify(body),
    signal,
  }))
}

async function events(response) {
  const text = await response.text()
  return text.split('\n\n')
    .map(frame => frame.split('\n').find(line => line.startsWith('data:')))
    .filter(Boolean)
    .map(line => JSON.parse(line.slice(5).trim()))
}

test('Config 提供全部默认值，拒绝非法枚举，readSettings 展开 volatile 单元', () => {
  assert.deepEqual(readSettings(Config({})), defaults)
  const configured = readSettings(Config({
    direction: 'structured', language: 'en', model: 'p1/m1', fallbackModel: 'p2/m2', mode: 'full',
    reasoningEffort: 'session', maxTokens: 16384, timeoutSeconds: 300, temperature: 1,
    autoMaxTokens: false, includeContext: false,
  }))
  assert.deepEqual(configured, {
    direction: 'structured', language: 'en', model: 'p1/m1', fallbackModel: 'p2/m2', mode: 'full',
    reasoningEffort: 'session', maxTokens: 16384, timeoutSeconds: 300, temperature: 1,
    autoMaxTokens: false, includeContext: false,
  })
  assert.equal(readSettings({ mode: { get: () => 'full' } }).mode, 'full')
  for (const invalid of [{ direction: 'shorter' }, { language: 'ja' }, { mode: 'turbo' }, { reasoningEffort: 'high' },
    { maxTokens: 1000 }, { timeoutSeconds: 30 }, { temperature: 3 }, { autoMaxTokens: 'yes' }]) {
    assert.throws(() => Config(invalid), JSON.stringify(invalid))
  }
})

test('Host 设置声明关闭原生表单；插件 apply 只注册两条 owner 路由', () => {
  const effects = []
  const configured = []
  registerHostSettings({
    fiber: 'fiber',
    inject(deps, run) {
      assert.deepEqual(deps, ['settings'])
      run({ effect: fn => fn(), settings: { configure: (options, fiber) => configured.push([options, fiber]) } })
    },
  })
  assert.deepEqual(configured, [[{ auto: false }, 'fiber']])
  const routes = []
  const ctx = {
    connection: { fetch: { register(route) { routes.push(route); return async () => {} } } },
    inject() {},
    effect(fn) { effects.push(fn()) },
  }
  plugin.apply(ctx, Config({}))
  assert.deepEqual(routes.map(route => route.path), [
    `/api/${NAME}/optimize`,
    `/api/${NAME}/test`,
  ])
  assert.ok(routes.every(route => route.methods.length === 1 && route.methods[0] === 'POST' && route.requestBody === 'buffered'))
  assert.equal(effects.length, 2)
  assert.deepEqual(plugin.inject, ['connection', 'llm'])
})

test('方向与占位符规则进入系统提示词，快速模式与完整模式结构正确', () => {
  const base = buildSystemPrompt('zh', 'fast', 'template', 'default')
  for (const [direction, marker] of [['concise', '更精简'], ['detailed', '更详细'], ['structured', '结构化']]) {
    assert.match(buildSystemPrompt('zh', 'fast', 'template', direction), new RegExp(marker))
  }
  assert.doesNotMatch(base, /优化方向/)
  assert.match(base, /\[\[PO1\]\]/)
  assert.doesNotMatch(base, /分析维度/)
  const full = buildSystemPrompt('en', 'full', 'intent', 'concise')
  assert.match(full, /Analysis dimensions/)
  assert.match(full, /distill intent/)
  assert.match(full, /Direction \(more concise\)/)
  assert.match(full, /Placeholder fidelity/)
  assert.doesNotMatch(buildSystemPrompt('en', 'fast', 'template', 'default'), /Analysis dimensions/)
})

test('保护引用与代码块为占位符，还原后更新引用偏移，缺失或重复时校正并标记', () => {
  const draft = '先看 @fileA 再改\n```js\nconst a = 1\n```\n然后处理 @fileB'
  const first = draft.indexOf('@fileA')
  const second = draft.indexOf('@fileB')
  const references = [
    { source: 'file', ref: 'a', label: 'fileA', clipboardText: '@fileA', offset: first, length: 6 },
    { source: 'file', ref: 'b', label: 'fileB', clipboardText: '@fileB', offset: second, length: 6 },
  ]
  const protectedDraft = protectDraft(draft, references)
  assert.equal(protectedDraft.items.length, 3)
  assert.equal(protectedDraft.text, '先看 [[PO1]] 再改\n[[PO2]]\n然后处理 [[PO3]]')
  assert.deepEqual(protectedDraft.items.map(item => item.kind), ['ref', 'code', 'ref'])

  const moved = restoreProtected('优化结果:[[PO3]] 先处理,再看 [[PO1]] 与代码:\n[[PO2]]', protectedDraft.items)
  assert.equal(moved.corrected, false)
  assert.equal(moved.text, '优化结果:@fileB 先处理,再看 @fileA 与代码:\n```js\nconst a = 1\n```')
  assert.deepEqual(moved.references.map(reference => [reference.ref, reference.offset, reference.length]), [
    ['b', '优化结果:'.length, 6],
    ['a', '优化结果:@fileB 先处理,再看 '.length, 6],
  ])

  const missing = restoreProtected('只剩 [[PO1]]', protectedDraft.items)
  assert.equal(missing.corrected, true)
  assert.match(missing.text, /只剩 @fileA\n```js\nconst a = 1\n```\n@fileB$/)
  assert.deepEqual(missing.references.map(reference => reference.ref), ['a', 'b'])
  assert.equal(missing.references[1].offset, missing.text.length - 6)

  const duplicated = restoreProtected('[[PO1]] [[PO1]] [[PO9]]', protectedDraft.items)
  assert.equal(duplicated.corrected, true)
  assert.equal((duplicated.text.match(/@fileA/g) ?? []).length, 1)
  assert.equal((duplicated.text.match(/@fileB/g) ?? []).length, 1)
  assert.doesNotMatch(duplicated.text, /\[\[PO/)
  assert.equal(restoreProtected('no placeholders', []).corrected, false)
  // References inside the body that exceed the text bounds are ignored, not trusted.
  assert.equal(protectDraft('short', [{ offset: 2, length: 99 }]).items.length, 0)
})

test('未闭合围栏与多段代码块保持原样，引用优先于重叠的代码块', () => {
  const draft = 'a\n```\nopen only'
  const closed = protectDraft(draft, [])
  assert.equal(closed.items.length, 1)
  assert.equal(closed.items[0].text, '```\nopen only')
  const nested = protectDraft('code:\n```js\nlet x = 1\n```\nend', [])
  assert.equal(restoreProtected(nested.text, nested.items).text, 'code:\n```js\nlet x = 1\n```\nend')
  const overlap = '```\n@file\n```'
  const withRef = protectDraft(overlap, [{ source: 'file', ref: 'f', label: 'f', clipboardText: '@file', offset: 4, length: 5 }])
  assert.deepEqual(withRef.items.map(item => item.kind), ['ref'])
})

test('标记解析容忍思考块、空白变体与乱序段落，流式过滤器与缓冲压缩保持语义', () => {
  const full = '<<< OPTIMIZED >>>\n新提示词\n<<<ANALYSIS>>>\n目标 | 明确 | -\n<<<END>>>'
  assert.deepEqual(parseOptimizerOutput(full, 'full'), { analysis: '目标 | 明确 | -', optimized: '新提示词', wellFormed: true })
  const thinking = '<think>复述 <<<OPTIMIZED>>>旧<<<END>>> 结束</think>' + full
  assert.equal(parseOptimizerOutput(thinking, 'full').optimized, '新提示词')
  assert.deepEqual(parseOptimizerOutput('<<<END>>>', 'fast'), { analysis: '', optimized: '', wellFormed: false })
  assert.deepEqual(parseOptimizerOutput('纯文本结果', 'fast'), { analysis: '', optimized: '纯文本结果', wellFormed: true })

  const filter = createThinkFilter()
  assert.equal(filter.push('<thi'), '')
  assert.equal(filter.push('nk>内部</think>正文'), '正文')
  assert.equal(filter.push('<'), '')
  assert.equal(filter.flush(), '<')

  const estimate = estimateTokens('中文abc')
  assert.equal(estimate, Math.ceil(2 + 3 / 4))
  const turns = [
    { role: 'user', text: '第一句' }, { role: 'assistant', text: '长回复'.repeat(400) }, { role: 'user', text: '第二句' },
  ]
  const capped = capConversationContext(turns)
  assert.ok(capped.some(turn => turn.role === 'user' && turn.text === '第二句'))
  assert.ok(capped.every(turn => turn.text.length <= 601))
  assert.match(buildUserPayload('draft', 'zh', [{ role: 'user', text: '上文' }], '上轮'), /conversation-context[\s\S]*previous-optimized[\s\S]*prompt-draft/)
})

test('优化路由流式返回结果，方向、会话标注、系统提示词与载荷都按请求组装', async () => {
  const { ctx, calls } = createCtx({
    chunks: answer('<<<OPTIMIZED>>>\n改好的提示词\n<<<END>>>'),
  })
  const routes = createRoutes(ctx, () => ({ ...defaults, direction: 'structured' }))
  const response = await post(routes.optimize, {
    text: '帮我写个请假条', sessionId: 's-1', provider: 'p2', model: 'm2', direction: 'concise',
  })
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  assert.equal(response.headers.get('cache-control'), 'no-cache, no-transform')
  const list = await events(response)
  assert.deepEqual(list.map(event => event.type), ['delta', 'done'])
  assert.equal(list[0].text, '<<<OPTIMIZED>>>\n改好的提示词\n<<<END>>>')
  assert.equal(list[1].optimized, '改好的提示词')
  assert.equal(list[1].wellFormed, true)
  assert.equal(list[1].truncated, false)
  assert.equal(list[1].provider, 'p2')
  assert.equal(list[1].model, 'm2')
  assert.equal(list[1].fallbackUsed, false)
  assert.deepEqual(list[1].references, [])
  assert.equal(list[1].protectedLost, false)

  assert.equal(calls.length, 1)
  const options = calls[0]
  assert.equal(options.provider, 'p2')
  assert.equal(options.model, 'm2')
  assert.equal(options.sessionId, 's-1')
  assert.equal(options.temperature, 0.2)
  assert.equal(options.maxTokens, 8192)
  assert.match(options.system, /更精简/)
  assert.equal(options.messages[0].role, 'user')
  assert.match(options.messages[0].content[0].text, /以下是我的提示词草稿[\s\S]*帮我写个请假条/)
  assert.equal(options.messages[0].source, undefined)

  // An invalid or missing direction falls back to the configured default.
  const custom = createCtx()
  const fallbackRoutes = createRoutes(custom.ctx, () => ({ ...defaults, direction: 'detailed' }))
  await events(await post(fallbackRoutes.optimize, { text: 'x', direction: 'nonsense', provider: 'p1', model: 'm1' }))
  assert.match(custom.calls[0].system, /更详细/)
})

test('路由解析顺序：固定模型优先，其次请求会话选择、宿主默认模型与首个提供方，最后 409', async () => {
  const pinned = createCtx()
  const pinnedRoutes = createRoutes(pinned.ctx, () => ({ ...defaults, model: 'p1/pinned' }))
  await events(await post(pinnedRoutes.optimize, { text: 'x', provider: 'p2', model: 'm2' }))
  assert.deepEqual([pinned.calls[0].provider, pinned.calls[0].model], ['p1', 'pinned'])

  const unlocked = createCtx()
  const unlockedRoutes = createRoutes(unlocked.ctx, () => ({ ...defaults, model: '' }))
  await events(await post(unlockedRoutes.optimize, { text: 'x', provider: 'p2', model: 'm2' }))
  assert.deepEqual([unlocked.calls[0].provider, unlocked.calls[0].model], ['p2', 'm2'])

  const hostDefault = createCtx({ selection: { provider: 'p2', model: 'host-default' } })
  const hostRoutes = createRoutes(hostDefault.ctx, () => ({ ...defaults }))
  await events(await post(hostRoutes.optimize, { text: 'x' }))
  assert.deepEqual([hostDefault.calls[0].provider, hostDefault.calls[0].model], ['p2', 'host-default'])
  assert.equal(hostDefault.calls[0].sessionId, 'prompt-optimizer-one-shot')

  const firstProvider = createCtx()
  const firstRoutes = createRoutes(firstProvider.ctx, () => ({ ...defaults }))
  await events(await post(firstRoutes.optimize, { text: 'x' }))
  assert.deepEqual([firstProvider.calls[0].provider, firstProvider.calls[0].model], ['p1', 'p1-m1'])

  const none = createCtx({ providers: [] })
  const noneRoutes = createRoutes(none.ctx, () => ({ ...defaults }))
  const missing = await post(noneRoutes.optimize, { text: 'x' })
  assert.equal(missing.status, 409)
  assert.equal((await missing.json()).ok, false)
  assert.equal(none.calls.length, 0)
})

test('非法请求体被拒绝：非 JSON、非对象、空文本', async () => {
  const routes = createRoutes(createCtx().ctx, () => ({ ...defaults }))
  const notJson = await post(routes.optimize, null, { raw: '{bad' })
  assert.equal(notJson.status, 400)
  assert.equal((await notJson.json()).ok, false)
  for (const raw of ['null', '[]', '"text"', '42']) {
    const response = await post(routes.optimize, null, { raw })
    assert.equal(response.status, 400, raw)
  }
  for (const body of [{}, { text: '' }, { text: '   ' }, { text: 12 }]) {
    const response = await post(routes.optimize, body)
    assert.equal(response.status, 400, JSON.stringify(body))
    assert.match((await response.json()).error, /提示词内容为空/)
  }
  const oversized = await post(routes.optimize, null, { raw: JSON.stringify({ text: 'x'.repeat(300 * 1024) }) })
  assert.equal(oversized.status, 413)
  assert.match((await oversized.json()).error, /256KB/)
})

test('流式错误、工具调用与截断分别进入 error 事件或 truncated 标记', async () => {
  const failing = createRoutes(createCtx({
    chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'slow down' } } }],
  }).ctx, () => ({ ...defaults }))
  const errorEvents = await events(await post(failing.optimize, { text: 'x', provider: 'p1', model: 'm1' }))
  assert.equal(errorEvents.length, 1)
  assert.equal(errorEvents[0].type, 'error')
  assert.match(errorEvents[0].error, /RATE_LIMIT/)
  assert.match(errorEvents[0].error, /slow down/)

  const toolCalls = createRoutes(createCtx({
    chunks: [{ type: 'finish', reason: { kind: 'tool-calls' } }],
  }).ctx, () => ({ ...defaults }))
  const toolEvents = await events(await post(toolCalls.optimize, { text: 'x', provider: 'p1', model: 'm1' }))
  assert.equal(toolEvents[0].type, 'error')
  assert.match(toolEvents[0].error, /工具调用/)

  const truncated = createRoutes(createCtx({
    chunks: [...answer('<<<OPTIMIZED>>>\n半截', { truncated: true })],
  }).ctx, () => ({ ...defaults }))
  const truncatedEvents = await events(await post(truncated.optimize, { text: 'x', provider: 'p1', model: 'm1' }))
  const done = truncatedEvents.find(event => event.type === 'done')
  assert.equal(done.truncated, true)
  assert.equal(done.optimized, '半截')
})

test('主路由零产出失败时切换回退模型并透传原因；已输出后失败不再回退', async () => {
  const script = (options, index) => index === 0
    ? generator([{ type: 'finish', reason: { kind: 'error', failure: { code: 'EMPTY_RESPONSE', message: 'empty' } } }])
    : generator(answer('<<<OPTIMIZED>>>\n回退结果\n<<<END>>>'))
  const f = createCtx({ script })
  const routes = createRoutes(f.ctx, () => ({ ...defaults, fallbackModel: 'p2/m2' }))
  const done = (await events(await post(routes.optimize, { text: 'x', provider: 'p1', model: 'm1' }))).find(event => event.type === 'done')
  assert.equal(done.provider, 'p2')
  assert.equal(done.model, 'm2')
  assert.equal(done.fallbackUsed, true)
  assert.match(done.fallbackReason, /EMPTY_RESPONSE/)
  assert.equal(f.calls.length, 2)

  const partial = createCtx({
    script: (options, index) => index === 0
      ? generator([{ type: 'text-delta', index: 0, text: '半段' }, { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: 'boom' } } }])
      : generator(answer('永不使用')),
  })
  const partialRoutes = createRoutes(partial.ctx, () => ({ ...defaults, fallbackModel: 'p2/m2' }))
  const eventsList = await events(await post(partialRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1' }))
  assert.equal(eventsList.at(-1).type, 'error')
  assert.equal(partial.calls.length, 1)
})

test('上下文、记忆链与开关：携带近期对话走意图策略，关闭后两者都被忽略', async () => {
  const context = [{ role: 'user', text: '我们在做插件' }, { role: 'assistant', text: '好的' }]
  const withCtx = createCtx()
  const withRoutes = createRoutes(withCtx.ctx, () => ({ ...defaults }))
  await events(await post(withRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', context, previous: '上一轮结果' }))
  assert.match(withCtx.calls[0].system, /提炼目的/)
  assert.match(withCtx.calls[0].messages[0].content[0].text, /<conversation-context>[\s\S]*我们在做插件[\s\S]*<previous-optimized>[\s\S]*上一轮结果[\s\S]*<prompt-draft>/)

  const off = createCtx()
  const offRoutes = createRoutes(off.ctx, () => ({ ...defaults, includeContext: false }))
  await events(await post(offRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', context, previous: '上一轮结果' }))
  assert.match(off.calls[0].system, /结构模板/)
  assert.doesNotMatch(off.calls[0].messages[0].content[0].text, /conversation-context|previous-optimized/)

  const longPrevious = 'x'.repeat(1600)
  const truncated = createCtx()
  const truncatedRoutes = createRoutes(truncated.ctx, () => ({ ...defaults }))
  await events(await post(truncatedRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', previous: longPrevious }))
  assert.match(truncated.calls[0].messages[0].content[0].text, /x{1500}…/)
  assert.doesNotMatch(truncated.calls[0].messages[0].content[0].text, /x{1501}/)

  // Bad context items are dropped; non-array context is ignored.
  const badContext = createCtx()
  const badRoutes = createRoutes(badContext.ctx, () => ({ ...defaults }))
  await events(await post(badRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', context: [{ role: 'system', text: 'drop' }, { role: 'user', text: 'keep' }, 'junk'] }))
  assert.match(badContext.calls[0].messages[0].content[0].text, /keep/)
  assert.doesNotMatch(badContext.calls[0].messages[0].content[0].text, /drop/)
})

test('推理强度钳到最低档并缓存，跟随会话时透传请求值；输出上限随草稿长度抬升', async () => {
  const efforts = { 'p1/m1': [{ id: 'high', name: 'High' }, { id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }] }
  const clamp = createCtx({ efforts })
  const routes = createRoutes(clamp.ctx, () => ({ ...defaults }))
  await events(await post(routes.optimize, { text: 'x', provider: 'p1', model: 'm1', reasoningEffort: 'high' }))
  await events(await post(routes.optimize, { text: 'y', provider: 'p1', model: 'm1', reasoningEffort: 'high' }))
  assert.equal(clamp.calls[0].reasoningEffort, 'low')
  assert.deepEqual(clamp.resolutionCalls, ['p1/m1'])

  const follow = createCtx({ efforts })
  const followRoutes = createRoutes(follow.ctx, () => ({ ...defaults, reasoningEffort: 'session' }))
  await events(await post(followRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', reasoningEffort: 'high' }))
  assert.equal(follow.calls[0].reasoningEffort, 'high')

  const unknownTier = createCtx({ efforts: { 'p1/m1': [{ id: 'alpha', name: 'Alpha' }] } })
  const unknownRoutes = createRoutes(unknownTier.ctx, () => ({ ...defaults }))
  await events(await post(unknownRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1', reasoningEffort: 'medium' }))
  assert.equal(unknownTier.calls[0].reasoningEffort, 'medium')

  const long = '长'.repeat(10000)
  const adaptive = createCtx()
  const adaptiveRoutes = createRoutes(adaptive.ctx, () => ({ ...defaults }))
  await events(await post(adaptiveRoutes.optimize, { text: long, provider: 'p1', model: 'm1' }))
  assert.equal(adaptive.calls[0].maxTokens, 15000)
  const adaptiveFull = createCtx()
  const adaptiveFullRoutes = createRoutes(adaptiveFull.ctx, () => ({ ...defaults, mode: 'full' }))
  await events(await post(adaptiveFullRoutes.optimize, { text: long, provider: 'p1', model: 'm1' }))
  assert.equal(adaptiveFull.calls[0].maxTokens, 20000)
  const fixed = createCtx()
  const fixedRoutes = createRoutes(fixed.ctx, () => ({ ...defaults, autoMaxTokens: false, maxTokens: 4096 }))
  await events(await post(fixedRoutes.optimize, { text: long, provider: 'p1', model: 'm1' }))
  assert.equal(fixed.calls[0].maxTokens, 4096)
})

test('引用与代码块端到端：模型看到占位符，结果还原原文并回传新引用偏移', async () => {
  const text = '帮我改 @src/app.js\n```js\nconst a = 1\n```'
  const ref = { source: 'file', ref: 'src/app.js', label: 'app.js', clipboardText: '@src/app.js', offset: text.indexOf('@src/app.js'), length: '@src/app.js'.length }
  const okCtx = createCtx({
    chunks: answer('<<<OPTIMIZED>>>\n请修改 [[PO1]] 中的逻辑:\n[[PO2]]\n<<<END>>>'),
  })
  const okRoutes = createRoutes(okCtx.ctx, () => ({ ...defaults }))
  const done = (await events(await post(okRoutes.optimize, { text, provider: 'p1', model: 'm1', references: [ref] }))).find(event => event.type === 'done')
  assert.match(okCtx.calls[0].messages[0].content[0].text, /\[\[PO1\]\][\s\S]*\[\[PO2\]\]/)
  assert.equal(done.optimized, '请修改 @src/app.js 中的逻辑:\n```js\nconst a = 1\n```')
  assert.equal(done.protectedLost, false)
  assert.deepEqual(done.references, [{ ...ref, offset: '请修改 '.length }])

  const lossCtx = createCtx({ chunks: answer('<<<OPTIMIZED>>>\n只保留了 [[PO1]]\n<<<END>>>') })
  const lossRoutes = createRoutes(lossCtx.ctx, () => ({ ...defaults }))
  const lossDone = (await events(await post(lossRoutes.optimize, { text, provider: 'p1', model: 'm1', references: [ref] }))).find(event => event.type === 'done')
  assert.equal(lossDone.protectedLost, true)
  assert.equal(lossDone.optimized, '只保留了 @src/app.js\n```js\nconst a = 1\n```')
})

test('并发上限为 3，超出返回 429；在途请求结束后恢复', async () => {
  const gates = []
  const { ctx } = createCtx({
    script: (options, index) => {
      if (index >= 3) return generator(answer('ok'))
      return (async function* () {
        await new Promise(resolve => {
          gates.push(resolve)
          if (!options.signal.aborted) options.signal.addEventListener('abort', resolve, { once: true })
        })
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  })
  const routes = createRoutes(ctx, () => ({ ...defaults }))
  const running = [
    post(routes.optimize, { text: 'a', provider: 'p1', model: 'm1' }),
    post(routes.optimize, { text: 'b', provider: 'p1', model: 'm1' }),
    post(routes.optimize, { text: 'c', provider: 'p1', model: 'm1' }),
  ]
  const responses = await Promise.all(running)
  assert.ok(responses.every(response => response.status === 200 && response.headers.get('content-type').startsWith('text/event-stream')))
  const rejected = await post(routes.optimize, { text: 'd', provider: 'p1', model: 'm1' })
  assert.equal(rejected.status, 429)
  assert.match((await rejected.json()).error, /上限\(3 个\)/)
  const bodies = responses.map(response => response.text())
  await until(() => gates.length === 3)
  assert.equal(gates.length, 3)
  for (const resolve of gates) resolve()
  const finished = await Promise.all(bodies)
  assert.ok(finished.every(text => text.includes('"type":"done"')))
  const after = await post(routes.optimize, { text: 'e', provider: 'p1', model: 'm1' })
  assert.equal(after.status, 200)
  await after.text()
})

test('超时中止模型调用并返回超时错误事件；客户端断开时静默中止', async () => {
  const hanging = createCtx({ script: hangUntilAbort })
  const timeoutRoutes = createRoutes(hanging.ctx, () => ({ ...defaults, timeoutSeconds: 0.02 }))
  const eventsList = await events(await post(timeoutRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1' }))
  assert.equal(eventsList.length, 1)
  assert.equal(eventsList[0].type, 'error')
  assert.match(eventsList[0].error, /优化超时/)
  assert.equal(hanging.calls[0].signal.aborted, true)

  const disconnected = createCtx({ script: hangUntilAbort })
  const disconnectRoutes = createRoutes(disconnected.ctx, () => ({ ...defaults, timeoutSeconds: 60 }))
  const controller = new AbortController()
  const pending = post(disconnectRoutes.optimize, { text: 'x', provider: 'p1', model: 'm1' }, { signal: controller.signal })
  const response = await pending
  controller.abort()
  const body = await response.text()
  assert.equal(body, '')
  assert.equal(disconnected.calls[0].signal.aborted, true)
})

test('连接测试路由：成功回传路由与耗时，失败在 ok 字段区分，无路由 409', async () => {
  const ok = createCtx({ chunks: answer('pong') })
  const okRoutes = createRoutes(ok.ctx, () => ({ ...defaults }))
  const okResponse = await post(okRoutes.test, {})
  assert.equal(okResponse.status, 200)
  const okBody = await okResponse.json()
  assert.equal(okBody.ok, true)
  assert.equal(okBody.provider, 'p1')
  assert.equal(okBody.model, 'p1-m1')
  assert.equal(okBody.reply, 'pong')
  assert.equal(typeof okBody.latencyMs, 'number')
  assert.equal(ok.calls[0].maxTokens, 32)
  assert.equal(ok.calls[0].sessionId, 'prompt-optimizer-connectivity-test')

  const failing = createCtx({ chunks: [{ type: 'finish', reason: { kind: 'error', failure: { code: 'AUTH', message: 'bad key' } } }] })
  const failRoutes = createRoutes(failing.ctx, () => ({ ...defaults }))
  const failBody = await (await post(failRoutes.test, {})).json()
  assert.equal(failBody.ok, false)
  assert.match(failBody.error, /AUTH/)
  assert.match(failBody.error, /bad key/)

  const none = createCtx({ providers: [] })
  const noneRoutes = createRoutes(none.ctx, () => ({ ...defaults }))
  const missing = await post(noneRoutes.test, {})
  assert.equal(missing.status, 409)
  assert.equal((await missing.json()).ok, false)

  const invalid = await post(okRoutes.test, null, { raw: 'not json' })
  assert.equal(invalid.status, 400)
})
