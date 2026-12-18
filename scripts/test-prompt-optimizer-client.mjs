import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'
import vm from 'node:vm'
import { createPanelRegistry } from '../packages/config-silicon-based/src/registry.js'
import {
  DIRECTIONS, buildReplacePayload, captureReferences, createOptimizerController, draftSnapshot,
  extractContextTurns, parseDraft, shouldAutoClose,
} from '../packages/prompt-optimizer-silicon-based/src/controller.js'
import {
  CHOICE_FIELDS, DEFAULTS, createSettings, normalizeSettings, registerSiliconSettings,
} from '../packages/prompt-optimizer-silicon-based/src/settings.js'
import { NS, dictionaries } from '../packages/prompt-optimizer-silicon-based/src/locale.js'

const encoder = new TextEncoder()
const frame = event => `data: ${JSON.stringify(event)}\n\n`

function translate(language = 'zh') {
  return (key, params) => {
    const template = dictionaries[language][key] ?? key
    return params ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)) : template
  }
}

async function until(condition, timeoutMs = 2000) {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('condition timed out')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

function sseResponse(frames) {
  const stream = new ReadableStream({
    start(controller) {
      for (const item of frames) controller.enqueue(encoder.encode(typeof item === 'string' ? item : frame(item)))
      controller.close()
    },
  })
  return { ok: true, status: 200, headers: { get: name => (name === 'content-type' ? 'text/event-stream; charset=utf-8' : null) }, body: stream }
}

function jsonResponse(status, body) {
  return { ok: false, status, headers: { get: () => 'application/json' }, json: async () => body }
}

const baseValues = { ...DEFAULTS }

function controllerFixture(t, { settings: overrides = {}, fetchImpl, selection = { provider: 'p-session', model: 'm-session' }, entries } = {}) {
  const requests = []
  const values = { ...baseValues, ...overrides }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (route, init) => {
    const body = JSON.parse(init.body)
    requests.push({ route, init, body })
    if (fetchImpl) return fetchImpl(requests.length - 1, body, init)
    return sseResponse([
      { type: 'delta', text: '<<<OPTIMIZED>>>\n优化稿\n' },
      { type: 'done', analysis: '', optimized: '优化稿', wellFormed: true, truncated: false, provider: 'p1', model: 'm1', fallbackUsed: false, references: [], protectedLost: false },
    ])
  }
  t.after(() => { globalThis.fetch = originalFetch })
  const ctx = {
    modelDirectories: { directoryFor: () => ({ load: async () => ({ current: selection }) }) },
    sessions: {
      binding: id => (id === 's1' && entries ? { eventSource: { getSnapshot: () => ({ entries }) } } : undefined),
    },
  }
  const controller = createOptimizerController(ctx, { values: () => values }, translate())
  return { controller, requests, values }
}

test('parseDraft 拆分斜杠命令与正文并保留偏移，命令无正文时标记 commandOnly', () => {
  assert.deepEqual(parseDraft({ draft: '  帮我写个请假条  ' }), {
    draft: '  帮我写个请假条  ', empty: false, commandOnly: false, body: '帮我写个请假条',
    prefix: undefined, commandToken: undefined, bodyOffset: 2,
  })
  const slash = parseDraft({ draft: '/goal 帮我写周报' })
  assert.equal(slash.prefix, '/goal')
  assert.equal(slash.body, '帮我写周报')
  assert.equal(slash.commandToken, undefined)
  assert.equal(slash.draft.slice(slash.bodyOffset), '帮我写周报')
  assert.equal(parseDraft({ draft: '/goal' }).commandOnly, true)
  assert.equal(parseDraft({ draft: '/goal   ' }).commandOnly, true)
  assert.equal(parseDraft({ draft: '' }).empty, true)
  assert.equal(parseDraft({}).empty, true)
  const claimed = parseDraft({ draft: '/goal 帮我写周报', claim: { token: '/goal ' } })
  assert.equal(claimed.prefix, '/goal')
  assert.equal(claimed.commandToken, '/goal ')
  assert.equal(claimed.body, '帮我写周报')
  const claimOnly = parseDraft({ draft: '/goal', claim: { token: '/goal ' } })
  assert.equal(claimOnly.commandOnly, true)
  assert.equal(claimOnly.commandToken, '/goal ')
  // A path-like draft is not a slash command.
  assert.equal(parseDraft({ draft: '/path/to/file fix it' }).prefix, undefined)
})

test('captureReferences 把引用芯片重定位到正文坐标，draftSnapshot 保留原始偏移与命令', () => {
  const input = {
    draft: '/goal 看 @a.js 和 @b.js',
    claim: { token: '/goal ' },
    occurrences: [
      { occurrenceId: 7, source: 'file', ref: 'a.js', label: 'a.js', clipboardText: '@a.js', offset: 8, length: 5 },
      { occurrenceId: 8, source: 'file', ref: 'b.js', label: 'b.js', clipboardText: '@b.js', offset: 16, length: 5, appearance: 'file' },
    ],
  }
  const parsed = parseDraft(input)
  assert.equal(parsed.bodyOffset, 6)
  const references = captureReferences(input, parsed.bodyOffset, parsed.body.length)
  assert.deepEqual(references.map(reference => [reference.ref, reference.offset, reference.length]), [['a.js', 2, 5], ['b.js', 10, 5]])
  assert.equal(references[1].appearance, 'file')
  assert.equal(references[0].occurrenceId, undefined)
  assert.deepEqual(captureReferences({ draft: 'x', occurrences: [{ offset: 5, length: 2 }, { offset: 0, length: 2 }, null] }, 0, 1), [])
  const snapshot = draftSnapshot(input)
  assert.equal(snapshot.text, input.draft)
  assert.deepEqual(snapshot.command, { token: '/goal ' })
  assert.deepEqual(snapshot.references.map(reference => [reference.ref, reference.offset]), [['a.js', 8], ['b.js', 16]])
  assert.deepEqual(draftSnapshot({ draft: 'plain', occurrences: [] }), { text: 'plain', references: [] })
})

test('extractContextTurns 只取真实用户消息与助手回复，用户消息保底并限制总量', () => {
  const entries = [
    { type: 'event', event: { type: 'user/message', data: { source: { kind: 'agent' }, content: [{ type: 'text', text: '注入内容' }] } } },
    { type: 'event', event: { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '真实提问' }] } } },
    { type: 'transient', event: { type: 'assistant/live-chunk', data: { chunk: { type: 'text-delta', text: 'x' } } } },
    { type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '完整回复' }, { type: 'tool-call' }] } } } },
    { type: 'event', event: { type: 'assistant/message', data: { message: { content: [] } } } },
    null,
    { event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '长回复'.repeat(400) }] } } } },
    { type: 'event', event: { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '最后一句' }] } } },
  ]
  const turns = extractContextTurns(entries)
  assert.equal(turns.at(-1).text, '最后一句')
  assert.ok(turns.some(turn => turn.role === 'user' && turn.text === '真实提问'))
  assert.ok(turns.some(turn => turn.role === 'assistant' && turn.text === '完整回复'))
  assert.ok(turns.every(turn => turn.text !== '注入内容' && turn.text !== 'x'))
  assert.ok(turns.every(turn => turn.text.length <= 601))
  assert.deepEqual(extractContextTurns(undefined), [])
})

test('shouldAutoClose：加载中从不关闭，发送/清空/开始运行/入队增加才关闭', () => {
  const base = { open: true, status: 'done', draft: '有内容', phase: 'plain', prevRunning: false, running: false, prevQueued: 0, queued: 0 }
  assert.equal(shouldAutoClose(base), false)
  assert.equal(shouldAutoClose({ ...base, open: false }), false)
  assert.equal(shouldAutoClose({ ...base, status: 'loading', phase: 'sending' }), false)
  assert.equal(shouldAutoClose({ ...base, phase: 'sending' }), true)
  assert.equal(shouldAutoClose({ ...base, phase: 'submitting' }), true)
  assert.equal(shouldAutoClose({ ...base, draft: '  ' }), true)
  assert.equal(shouldAutoClose({ ...base, running: true }), true)
  assert.equal(shouldAutoClose({ ...base, prevRunning: true, running: true }), false)
  assert.equal(shouldAutoClose({ ...base, queued: 1 }), true)
  assert.equal(shouldAutoClose({ ...base, prevQueued: 1, queued: 1 }), false)
})

test('buildReplacePayload：草稿未变时保留引用与命令芯片，用户改过草稿则退回纯文本', () => {
  const last = {
    draft: '/goal 看 @a.js [ [x] ]',
    prefix: '/goal',
    commandToken: '/goal ',
    backup: { text: '/goal 看 @a.js [ [x] ]', references: [{ source: 'file', ref: 'a.js', offset: 9, length: 5, label: 'a.js', clipboardText: '@a.js' }], command: { token: '/goal ' } },
  }
  const result = { optimized: '请看 @a.js 并总结', references: [{ source: 'file', ref: 'a.js', label: 'a.js', clipboardText: '@a.js', offset: 3, length: 5 }] }
  const same = { draft: last.draft, claim: { token: '/goal ' }, occurrences: [{ source: 'file', ref: 'a.js', offset: 9, length: 5, label: 'a.js', clipboardText: '@a.js' }] }
  const unchanged = buildReplacePayload(last, result, same)
  assert.equal(unchanged.text, '/goal 请看 @a.js 并总结')
  assert.deepEqual(unchanged.payload, {
    text: '/goal 请看 @a.js 并总结',
    references: [{ source: 'file', ref: 'a.js', label: 'a.js', clipboardText: '@a.js', offset: 3 + 6, length: 5 }],
    command: { token: '/goal ' },
  })
  assert.deepEqual(unchanged.backup, last.backup)

  const edited = buildReplacePayload(last, result, { draft: '用户又改了', occurrences: [] })
  assert.deepEqual(edited.payload, '请看 @a.js 并总结')
  assert.equal(edited.text, '请看 @a.js 并总结')
  assert.deepEqual(edited.backup, { text: '用户又改了', references: [] })

  const editedClaim = buildReplacePayload(last, result, { draft: '/goal 用户又改了', claim: { token: '/goal ' }, occurrences: [] })
  assert.deepEqual(editedClaim.payload, { text: '/goal 请看 @a.js 并总结', references: [], command: { token: '/goal ' } })

  const plain = buildReplacePayload({ draft: '原稿', backup: { text: '原稿', references: [] } }, { optimized: '新稿', references: [] }, { draft: '原稿', occurrences: [] })
  assert.equal(plain.payload, '新稿')
  assert.equal(plain.text, '新稿')
  assert.equal(buildReplacePayload(null, { optimized: 'x' }, { draft: 'd', occurrences: [] }).payload, 'x')
})

test('控制器流式优化：请求体携带会话模型与方向，done 结果落地，取消与重试保留原稿', async t => {
  const fixture = controllerFixture(t)
  const { controller, requests } = fixture
  const draft = '帮我优化 @a.js 请假条'
  const at = draft.indexOf('@a.js')
  const input = { draft, occurrences: [{ source: 'file', ref: 'a.js', label: 'a.js', clipboardText: '@a.js', offset: at, length: 5 }] }
  await controller.optimize(input, 's1')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].route, `api/${NS}/optimize`)
  assert.equal(requests[0].init.method, 'POST')
  assert.equal(requests[0].body.text, draft)
  assert.equal(requests[0].body.sessionId, 's1')
  assert.equal(requests[0].body.provider, 'p-session')
  assert.equal(requests[0].body.model, 'm-session')
  assert.equal(requests[0].body.direction, 'default')
  assert.deepEqual(requests[0].body.references, [{ source: 'file', ref: 'a.js', label: 'a.js', clipboardText: '@a.js', offset: at, length: 5 }])
  const state = controller.getSnapshot()
  assert.equal(state.status, 'done')
  assert.equal(state.result.optimized, '优化稿')
  assert.equal(state.result.wellFormed, true)
  assert.equal(controller.getSnapshot(), state)

  // Retry after error reuses the stored input.
  globalThis.fetch = async (route, init) => {
    requests.push({ route, init, body: JSON.parse(init.body) })
    return jsonResponse(409, { ok: false, error: '未找到可用模型' })
  }
  const retryable = { draft: '另一个草稿', occurrences: [] }
  await controller.optimize(retryable, 's1')
  assert.equal(controller.getSnapshot().status, 'error')
  assert.match(controller.getSnapshot().error, /未找到可用模型/)
  assert.equal(controller.getSnapshot().last.input.draft, '另一个草稿')
  const before = requests.length
  controller.retry()
  await until(() => controller.getSnapshot().status === 'error' && requests.length > before)
  assert.equal(requests.length, before + 1)

  // Command-only drafts error without calling the model.
  const commandOnly = { draft: '/goal', claim: { token: '/goal ' }, occurrences: [] }
  await controller.optimize(commandOnly, 's1')
  assert.equal(controller.getSnapshot().status, 'error')
  assert.equal(controller.getSnapshot().error, translate()('errorCommandOnly'))

  // Pinned model skips the session model query.
  const pinned = controllerFixture(t, { settings: { model: 'p1/pinned' } })
  await pinned.controller.optimize({ draft: '草稿', occurrences: [] }, 's1')
  assert.equal(pinned.requests[0].body.provider, undefined)
  assert.equal(pinned.requests[0].body.model, undefined)
  assert.equal(pinned.values.model, 'p1/pinned')
})

test('控制器记忆链与上下文：改稿续接带 previous，同文重试不带，关闭上下文两者都不带', async t => {
  const entries = [
    { type: 'event', event: { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '早先的提问' }] } } },
  ]
  const f = controllerFixture(t, { entries })
  await f.controller.optimize({ draft: '第一版草稿', occurrences: [] }, 's1')
  assert.match(f.requests[0].body.context?.[0]?.text ?? '', /早先的提问/)
  assert.equal(f.requests[0].body.previous, undefined)
  await f.controller.optimize({ draft: '第二版草稿', occurrences: [] }, 's1')
  assert.equal(f.requests[1].body.previous, '优化稿')
  await f.controller.optimize({ draft: '第二版草稿', occurrences: [] }, 's1')
  assert.equal(f.requests[2].body.previous, undefined)

  const off = controllerFixture(t, { entries, settings: { includeContext: false } })
  await off.controller.optimize({ draft: '第一版', occurrences: [] }, 's1')
  await off.controller.optimize({ draft: '第二版', occurrences: [] }, 's1')
  assert.equal(off.requests[0].body.context, undefined)
  assert.equal(off.requests[1].body.previous, undefined)
})

test('控制器取消冻结已生成内容，关闭复位；方向切换重新请求并覆盖默认方向', async t => {
  const f = controllerFixture(t, {
    settings: { direction: 'concise' },
    fetchImpl: (index, body, init) => {
      if (index === 0) {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(frame({ type: 'delta', text: '<<<OPTIMIZED>>>\n半截' })))
            init.signal.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true })
          },
        })
        return Promise.resolve({ ok: true, status: 200, headers: { get: name => (name === 'content-type' ? 'text/event-stream' : null) }, body: stream })
      }
      return Promise.resolve(sseResponse([
        { type: 'done', analysis: '', optimized: '更详细结果', wellFormed: true, truncated: false, provider: 'p1', model: 'm1', fallbackUsed: false, references: [], protectedLost: false },
      ]))
    },
  })
  const pending = f.controller.optimize({ draft: '原始草稿', occurrences: [] }, 's1')
  await until(() => f.requests.length === 1)
  assert.equal(f.controller.getSnapshot().status, 'loading')
  assert.equal(f.requests[0].body.direction, 'concise')
  assert.equal(f.requests[0].init.signal.aborted, false)
  await until(() => f.controller.getSnapshot().live?.optimized === '半截')
  f.controller.cancel()
  assert.equal(f.controller.getSnapshot().status, 'cancelled')
  assert.equal(f.requests[0].init.signal.aborted, true)
  await pending
  assert.equal(f.controller.getSnapshot().live.optimized, '半截')

  f.controller.retry()
  await until(() => f.controller.getSnapshot().status === 'done')
  assert.equal(f.controller.getSnapshot().result.optimized, '更详细结果')
  assert.equal(f.requests[1].body.direction, 'concise')

  f.controller.changeDirection('detailed')
  await until(() => f.requests.length === 3 && f.controller.getSnapshot().status === 'done')
  assert.equal(f.requests[2].body.direction, 'detailed')
  assert.equal(f.controller.getSnapshot().direction, 'detailed')
  f.controller.changeDirection('detailed')
  assert.equal(f.requests.length, 3)
  f.controller.close()
  assert.deepEqual(f.controller.getSnapshot(), { open: false, status: 'idle', error: null, result: null, live: null, last: null, applied: null, direction: 'default' })
  assert.equal(DIRECTIONS.includes('structured'), true)
})

test('控制器客户端看门狗：Host 无响应时超时落错并中止请求', async t => {
  const f = controllerFixture(t, {
    fetchImpl: (index, body, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    }),
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = f.controller.optimize({ draft: '草稿', occurrences: [] }, 's1')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.requests.length, 1)
  t.mock.timers.tick(125_000)
  await pending
  const state = f.controller.getSnapshot()
  assert.equal(state.status, 'error')
  assert.ok(state.error.includes('请求超时(客户端 125 秒无响应'), state.error)
  assert.equal(f.requests[0].init.signal.aborted, true)
})

test('设置适配：菜单快照映射为字符串 id，写入还原为数字/字符串，目录加载后动态选项更新并给出提示', async () => {
  let snapshot = { status: 'loading' }
  const listeners = new Set()
  const writes = []
  let acceptWrites = true
  const form = {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async set(field, value) { writes.push([field, value]); return acceptWrites },
  }
  const update = next => { snapshot = next; for (const listener of listeners) listener() }
  const catalog = { ok: true, value: { groups: [{ id: 'p1', name: 'Provider', models: [{ id: 'm1', name: 'Model One' }] }] } }
  const remote = (() => { let calls = 0; return { models: { catalog: async () => { calls += 1; return catalog } }, calls: () => calls } })()
  let panel
  const ctx = {
    configForms: { get(id) { assert.equal(id, NS); return form } },
    locale: { bind: () => translate() },
    get: name => (name === 'remote' ? remote : undefined),
    inject(deps, run) {
      assert.deepEqual(deps, ['siliconSettings'])
      run({
        effect: fn => fn(),
        siliconSettings: {
          registerGeneralSection(value) {
            panel = value
            return () => { panel = undefined }
          },
        },
      })
    },
  }
  const settings = createSettings(ctx)
  registerSiliconSettings(ctx, settings)
  assert.equal(panel.id, NS)
  assert.equal(panel.title(), dictionaries.zh.title)
  assert.equal(panel.form, form)
  assert.deepEqual(panel.switches.map(item => item.field), ['autoMaxTokens', 'includeContext'])
  assert.deepEqual(panel.rows.map(row => row.field), ['direction', 'model', 'fallbackModel', 'language', 'mode', 'reasoningEffort', 'maxTokens', 'timeoutSeconds', 'temperature'])
  assert.deepEqual(settings.values(), DEFAULTS)
  assert.equal(settings.menuSnapshot().maxTokens, '8192')
  assert.equal(settings.menuSnapshot().model, 'follow')
  assert.equal(settings.menuSnapshot().fallbackModel, 'none')
  assert.equal(settings.menuSnapshot(), settings.menuSnapshot())

  update({ status: 'ready', writable: true, value: { maxTokens: 16384, temperature: 0.5, direction: 'structured', model: 'p9/other', autoMaxTokens: false } })
  assert.equal(settings.menuSnapshot().maxTokens, '16384')
  assert.equal(settings.menuSnapshot().temperature, '0.5')
  assert.equal(settings.menuSnapshot().direction, 'structured')
  assert.equal(settings.menuSnapshot().model, 'p9/other')
  assert.deepEqual(settings.values().autoMaxTokens, false)
  assert.equal(settings.values().mode, 'fast')
  update({ status: 'ready', writable: true, value: { maxTokens: 1234, direction: 'bogus' } })
  assert.equal(settings.menuSnapshot().maxTokens, '8192')
  assert.equal(settings.menuSnapshot().direction, 'default')
  assert.equal(normalizeSettings({ language: 'en', includeContext: false }).language, 'en')
  assert.deepEqual(Object.keys(CHOICE_FIELDS).sort(), ['direction', 'language', 'maxTokens', 'mode', 'reasoningEffort', 'temperature', 'timeoutSeconds'])

  // Rows write typed values back through the form.
  const row = field => panel.rows.find(item => item.field === field)
  panel.rows.find(item => item.field === 'maxTokens').onChange('32768')
  panel.rows.find(item => item.field === 'timeoutSeconds').onChange('300')
  panel.rows.find(item => item.field === 'temperature').onChange('0.5')
  panel.rows.find(item => item.field === 'direction').onChange('detailed')
  panel.rows.find(item => item.field === 'model').onChange('p1/m1')
  panel.rows.find(item => item.field === 'fallbackModel').onChange('none')
  await until(() => writes.length === 6)
  assert.deepEqual(writes, [['maxTokens', 32768], ['timeoutSeconds', 300], ['temperature', 0.5], ['direction', 'detailed'], ['model', 'p1/m1'], ['fallbackModel', '']])

  // Dynamic model options come from the loaded catalog and refresh subscribers; the stored value stays selectable.
  assert.ok(remote.calls() >= 1)
  update({ status: 'ready', writable: true, value: { model: 'p9/other' } })
  await until(() => row('model').options().some(option => option.id === 'p1/m1'))
  const modelOptions = row('model').options()
  assert.deepEqual(modelOptions.map(option => option.id), ['follow', 'p9/other', 'p1/m1'])
  assert.ok(modelOptions.some(option => option.id === 'p1/m1' && option.label().includes('Model One')))
  assert.deepEqual(row('fallbackModel').options().map(option => option.id), ['none', 'p1/m1'])
  assert.equal(modelOptions[0].label(), dictionaries.zh.modelFollow)
  assert.equal(row('fallbackModel').options()[0].label(), dictionaries.zh.modelNone)

  // Failed writes surface a hint.
  acceptWrites = false
  row('language').onChange('en')
  await until(() => row('language').hint() === dictionaries.zh.saveFailed)

  // Loading state forwards notifications to subscribers.
  let changes = 0
  const stop = settings.subscribe(() => { changes += 1 })
  update({ status: 'ready', writable: true, value: { language: 'en' } })
  assert.ok(changes >= 1)
  stop()
  assert.equal(panel.switches[0].label(), dictionaries.zh.settingsAutoMaxTokens)
  assert.match(panel.rows.find(item => item.field === 'timeoutSeconds').options[1].label(), /120/)
})

test('目录加载失败时模型行提示错误，选项仍保留当前值', async () => {
  let panel
  const form = { getSnapshot: () => ({ status: 'ready', writable: true, value: { model: 'p1/m1' } }), subscribe: () => () => {}, set: async () => true }
  const ctx = {
    configForms: { get: () => form },
    locale: { bind: () => translate() },
    get: () => ({ models: { catalog: async () => ({ ok: false, error: { code: 'AUTH', message: 'no access' } }) } }),
    inject(deps, run) { run({ effect: fn => fn(), siliconSettings: { registerGeneralSection(value) { panel = value; return () => {} } } }) },
  }
  const settings = createSettings(ctx)
  registerSiliconSettings(ctx, settings)
  const model = panel.rows.find(row => row.field === 'model')
  await until(() => model.hint().includes('no access'))
  assert.match(model.hint(), /no access/)
  assert.deepEqual(model.options().map(option => option.id), ['follow', 'p1/m1'])
})

test('设置菜单可直接注册进配置页注册表，选项函数返回双语选项并拒绝非法输入', async () => {
  const section = createPanelRegistry()
  const form = { getSnapshot: () => ({ status: 'ready', writable: true, value: {} }), subscribe: () => () => {}, set: async () => true }
  const ctx = {
    configForms: { get: () => form },
    locale: { bind: () => translate() },
    get: () => ({
      models: {
        catalog: async () => ({ ok: true, value: { groups: [{ id: 'p', name: 'P', models: [{ id: 'm', name: 'M' }] }] } }),
      },
    }),
    inject(deps, run) {
      run({ effect: fn => fn(), siliconSettings: { registerGeneralSection: section.register } })
    },
  }
  const settings = createSettings(ctx)
  registerSiliconSettings(ctx, settings)
  const [registered] = section.getSnapshot()
  await until(() => registered.rows.find(row => row.field === 'model').options().some(option => option.id === 'p/m'))
  const direction = registered.rows.find(row => row.field === 'direction')
  assert.deepEqual(direction.options.map(option => option.id), ['default', 'concise', 'detailed', 'structured'])
  assert.equal(direction.options[1].label(), dictionaries.zh.directionConcise)
  assert.equal(registered.store.getSnapshot().direction, 'default')
  assert.deepEqual(registered.store.getSnapshot(), registered.store.getSnapshot())
})
