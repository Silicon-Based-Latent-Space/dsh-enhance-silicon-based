import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LayoutFailure, createLayoutStore, failureLabelKey, fencedBlocks, findAssistantMessage, hashText,
  hasRenderedOpenUi, inspectLayoutResult, layoutStore, modelSelection, runLayout,
} from '../packages/gen-ui-silicon-based/src/openui/manual.js'
import { OPENUI_LIBRARY_VERSION } from '../packages/gen-ui-silicon-based/src/openui/library.js'

const valid = 'root = Col([Title("概览")])'
const directory = (state = {}) => ({
  loaded: 0,
  getSnapshot: () => ({ pending: false, status: 'ready', routable: true, current: { provider: 'p', model: 'm' }, ...state }),
  async load() { this.loaded += 1 },
})

function entriesOf(messages) {
  return messages.map((message, index) => ({
    type: 'event',
    event: { seq: index, type: 'assistant/message', data: { turn: message.turn, step: 1, message } },
  }))
}

test('围栏扫描按 CommonMark 识别语言、波浪线、信息串与未闭合块', () => {
  const markdown = [
    '文字',
    '```openui',
    valid,
    '```',
    '',
    '```Openui title="x"',
    'root = Col([])',
    '```',
    '~~~',
    'plain',
    '~~~',
    '  ```mermaid',
    'graph LR',
    '```',
    '```js',
    'console.log(1)',
  ].join('\n')
  assert.deepEqual(fencedBlocks(markdown), [
    { lang: 'openui', code: valid },
    { lang: 'openui', code: 'root = Col([])' },
    { lang: '', code: 'plain' },
    { lang: 'mermaid', code: 'graph LR' },
    { lang: 'js', code: 'console.log(1)' },
  ])
  assert.deepEqual(fencedBlocks('`code` 与 `` ` `` 都是内联'), [])
  assert.deepEqual(fencedBlocks(''), [])
  assert.deepEqual(fencedBlocks('```js\nconsole.log(1)'), [{ lang: 'js', code: 'console.log(1)' }])
  assert.deepEqual(fencedBlocks('````\n```\n````'), [{ lang: '', code: '```' }])
})

test('排版结果只在全部 openui 程序完整可用时接受', () => {
  const original = '一段很长的回复'
  assert.deepEqual(inspectLayoutResult(original, ''), { status: 'empty' })
  assert.deepEqual(inspectLayoutResult(original, `  ${original}\n`), { status: 'unchanged' })
  assert.deepEqual(inspectLayoutResult(original, '```\nroot = Col([Title("x")])\n```'), { status: 'wrapped' })
  assert.deepEqual(inspectLayoutResult('```\ncode\n```', '```\ncode\n```'), { status: 'unchanged' })
  assert.deepEqual(inspectLayoutResult(original, '## 标题\n\n正文'), { status: 'ok', openuiBlocks: 0 })
  assert.deepEqual(inspectLayoutResult(original, `## 标题\n\n\`\`\`openui\n${valid}\n\`\`\`\n\n\`\`\`mermaid\ngraph LR\n\`\`\``), {
    status: 'ok', openuiBlocks: 1,
  })
  assert.deepEqual(inspectLayoutResult(original, `## 标题\n\n\`\`\`openui\n${valid}\n\`\`\`\n\n\`\`\`openui\nroot = Col([Unknown("x")])\n\`\`\``), {
    status: 'invalid', reason: 'unknown-component',
  })
  assert.deepEqual(inspectLayoutResult(original, '```openui\nroot = Col([Link("x", "https://example.com")])\n```'), {
    status: 'ok', openuiBlocks: 1,
  })
  assert.deepEqual(inspectLayoutResult(original, '```openui\nroot = Col([])\n```'), { status: 'invalid', reason: 'empty' })
  assert.deepEqual(inspectLayoutResult(original, '```openui\nroot = Col([Title("Hi")\n```'), { status: 'invalid', reason: 'incomplete' })
})

test('已有可渲染 OpenUI 的回复不再触发手动排版，无效 OpenUI 仍保留修复入口', () => {
  assert.equal(hasRenderedOpenUi('普通 Markdown 回复'), false)
  assert.equal(hasRenderedOpenUi('```openui\nroot = Col([Title("Hi")])\n```'), true)
  assert.equal(hasRenderedOpenUi('```openui\nroot = Col([Unknown("x")])\n```'), false)
  assert.equal(hasRenderedOpenUi('```mermaid\ngraph LR\n```'), false)
  assert.equal(hasRenderedOpenUi(null), false)
})

test('从事件窗口按消息 id 找到回复正文与轮次', () => {
  const entries = [
    ...entriesOf([{ id: 'm1', content: [{ type: 'text', text: '第一' }] }]),
    { type: 'transient', event: { type: 'assistant/live-chunk' } },
    {
      type: 'event',
      event: { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问题' }] } },
    },
    ...entriesOf([{ id: 'm2', content: [{ type: 'reasoning', text: '思考' }, { type: 'text', text: '第二段' }, { type: 'text', text: '续' }] }]),
  ]
  entries[0].event.data.turn = 1
  entries[3].event.data.turn = 2
  assert.deepEqual(findAssistantMessage(entries, 'm2'), { turn: 2, text: '第二段\n续' })
  assert.deepEqual(findAssistantMessage(entries, 'm1'), { turn: 1, text: '第一' })
  assert.equal(findAssistantMessage(entries, 'missing'), null)
  assert.equal(findAssistantMessage(null, 'm1'), null)
  assert.equal(findAssistantMessage(entries, null), null)
})

test('缓存按会话与轮次索引，内容或库版本变化后失效，且有界并随卸载清理', () => {
  const store = createLayoutStore(2)
  const notified = []
  store.subscribe(() => notified.push(store.getSnapshot().size))
  const key = store.keyOf('s', 3)
  assert.equal(key, 's|3')
  const controller = new AbortController()
  store.begin(key, { hash: 'a', controller })
  assert.equal(store.read(key, 'a').phase, 'pending')
  assert.equal(store.read(key, 'b'), null)
  store.complete(key, '排版后')
  assert.equal(store.read(key, 'a').phase, 'done')
  // The panel reads the finished entry for the turn without knowing its hash.
  assert.equal(store.read(key).text, '排版后')
  assert.equal(store.read(key, 'b'), null)
  assert.equal(store.read(key, 'a').text, '排版后')
  assert.equal(store.read(key, 'a').open, true)
  assert.equal(store.read(key, 'a').version, OPENUI_LIBRARY_VERSION)
  store.toggle(key)
  assert.equal(store.read(key, 'a').open, false)
  store.toggle(key)
  assert.equal(store.read(key, 'a').open, true)
  assert.equal(notified.at(-1), 1)

  store.begin(store.keyOf('s', 4), { hash: 'b', controller: new AbortController() })
  store.complete(store.keyOf('s', 4), '第二次')
  store.begin(store.keyOf('s', 5), { hash: 'c', controller: new AbortController() })
  store.complete(store.keyOf('s', 5), '第三次')
  assert.equal(store.getSnapshot().size, 2)
  assert.equal(store.read(store.keyOf('s', 3), 'a'), null)
  assert.equal(store.read(store.keyOf('s', 5), 'c').text, '第三次')

  const pendingController = new AbortController()
  store.begin(store.keyOf('s', 6), { hash: 'd', controller: pendingController })
  store.cancel(store.keyOf('s', 6))
  assert.equal(pendingController.signal.aborted, true)
  assert.equal(store.read(store.keyOf('s', 6), 'd'), null)
  const kept = new AbortController()
  store.begin(store.keyOf('s', 7), { hash: 'e', controller: kept })
  store.complete(store.keyOf('s', 8), 'never started')
  assert.equal(store.read(store.keyOf('s', 8), 'x'), null)
  store.clear()
  assert.equal(kept.signal.aborted, true)
  assert.equal(store.getSnapshot().size, 0)
  assert.equal(layoutStore.getSnapshot().size, 0)
  assert.ok(hashText('a') !== hashText('b'))
  assert.equal(hashText(''), hashText(''))
})

test('模型解析优先固定偏好，其次当前会话模型，缺失或切换中时拒绝', async () => {
  const routed = []
  const request = async (body) => { routed.push(`${body.provider}/${body.model}`); return '## 排版后' }
  const run = (preference, dir, signal, timeoutMs) => runLayout({
    store: createLayoutStore(), sessionId: 's', messageId: 'm', turn: 1, text: '原文',
    preference, directory: dir, signal, request, timeoutMs,
  }).catch((error) => error)

  assert.equal((await run({ provider: 'fixed', model: 'one' }, directory())).status, 'done')
  assert.deepEqual(routed, ['fixed/one'])

  const current = directory()
  assert.equal((await run(null, current)).status, 'done')
  assert.deepEqual(routed, ['fixed/one', 'p/m'])
  assert.equal(current.loaded, 0)

  const late = directory({ routable: null, current: null })
  let state = { routable: null, current: null }
  late.getSnapshot = () => state
  late.load = async function () { this.loaded += 1; state = { pending: false, routable: true, current: { provider: 'late', model: 'model' } } }
  assert.equal((await run(null, late)).status, 'done')
  assert.deepEqual(routed.at(-1), 'late/model')
  assert.equal(late.loaded, 1)

  const stuck = directory({ routable: null, current: null })
  stuck.load = () => new Promise(() => {})
  assert.equal((await run(null, stuck, undefined, 5)).code, 'timeout')
  assert.equal((await run(null, directory({ pending: true }))).code, 'switching')
  assert.equal((await run(null, directory({ status: 'selecting' }))).code, 'switching')
  assert.equal((await run(null, directory({ routable: false, current: null }))).code, 'no-model')
  assert.equal(routed.length, 3)

  const controller = new AbortController()
  controller.abort()
  assert.deepEqual(await run(null, directory(), controller.signal), { status: 'cancelled' })
  assert.deepEqual(modelSelection({ provider: 'x' }, { provider: 'p', model: 'm' }), { provider: 'p', model: 'm' })
  assert.equal(modelSelection(null, null), null)
  assert.deepEqual(modelSelection({ provider: 'a', model: 'b' }, null), { provider: 'a', model: 'b' })
})

test('手动排版只发起一次请求，复用缓存，取消待处理请求并拒绝无效结果', async () => {
  const store = createLayoutStore()
  const calls = []
  const request = async (body) => { calls.push(body); return `## 排版后\n\n\`\`\`openui\n${valid}\n\`\`\`` }
  const base = {
    store, sessionId: 's', messageId: 'm', turn: 7, text: '原文', preference: null, directory: directory(), request,
  }
  const first = await runLayout(base)
  assert.equal(first.status, 'done')
  assert.match(first.text, /排版后/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, '原文')
  assert.equal(calls[0].provider, 'p')
  assert.equal(calls[0].model, 'm')
  const key = store.keyOf('s', 7)
  assert.equal(store.read(key, hashText('原文')).open, true)

  const second = await runLayout(base)
  assert.equal(second.status, 'done')
  assert.equal(second.text, first.text)
  assert.equal(calls.length, 1)

  store.clear()
  let release
  const pendingRequest = ({ signal }) => new Promise((resolve, reject) => {
    release = resolve
    signal.addEventListener('abort', () => reject(new Error('aborted')))
  })
  const slow = runLayout({ ...base, request: pendingRequest })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(store.read(key, hashText('原文')).phase, 'pending')
  const cancelled = await runLayout({ ...base, request: pendingRequest })
  assert.equal(cancelled.status, 'cancelled')
  assert.equal((await slow).status, 'cancelled')
  assert.equal(store.read(key, hashText('原文')), null)
  release('ignored')

  const failed = await runLayout({ ...base, request: async () => { throw new LayoutFailure('network') } })
    .catch((error) => error)
  assert.equal(failed.code, 'network')
  assert.equal(store.getSnapshot().size, 0)

  const invalid = await runLayout({ ...base, request: async () => '```openui\nroot = Col([Unknown("x")])\n```' })
    .catch((error) => error)
  assert.equal(invalid.code, 'invalid')
  assert.equal(store.getSnapshot().size, 0)
  const unchanged = await runLayout({ ...base, request: async () => ' 原文 ' }).catch((error) => error)
  assert.equal(unchanged.code, 'unchanged')

  const controller = new AbortController()
  const abortedRequest = ({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')))
  })
  const aborted = runLayout({ ...base, signal: controller.signal, request: abortedRequest })
  controller.abort()
  assert.equal((await aborted).status, 'cancelled')
  assert.equal(store.getSnapshot().size, 0)
})

test('模型目录加载期间再次触发只取消原请求，不会并发第二次请求', async () => {
  const store = createLayoutStore()
  const key = store.keyOf('s', 9)
  let releaseLoad
  let requests = 0
  const directoryPending = {
    loaded: 0,
    getSnapshot: () => ({ pending: false, status: 'ready', routable: null, current: null }),
    load() {
      this.loaded += 1
      return new Promise((resolve) => { releaseLoad = resolve })
    },
  }
  const request = async () => { requests += 1; return valid }
  const base = {
    store, sessionId: 's', messageId: 'm', turn: 9, text: '原文',
    preference: null, directory: directoryPending, request,
  }
  const first = runLayout(base)
  assert.equal(store.read(key, hashText('原文')).phase, 'pending')
  const second = await runLayout(base)
  assert.equal(second.status, 'cancelled')
  assert.equal((await first).status, 'cancelled')
  assert.equal(requests, 0)
  assert.equal(store.getSnapshot().size, 0)
  releaseLoad?.()
})

test('外部 signal 在模型目录加载阶段中止时清理待处理条目', async () => {
  const store = createLayoutStore()
  const controller = new AbortController()
  let releaseLoad
  const directoryPending = {
    getSnapshot: () => ({ pending: false, status: 'ready', routable: null, current: null }),
    load: () => new Promise((resolve) => { releaseLoad = resolve }),
  }
  const pending = runLayout({
    store, sessionId: 's', messageId: 'm', turn: 10, text: '原文', preference: null,
    directory: directoryPending, signal: controller.signal, request: async () => valid,
  })
  assert.equal(store.read(store.keyOf('s', 10), hashText('原文')).phase, 'pending')
  controller.abort()
  assert.equal((await pending).status, 'cancelled')
  assert.equal(store.getSnapshot().size, 0)
  releaseLoad?.()
})

test('失败文案映射覆盖供应商、模型、输入与网络错误', () => {
  assert.equal(failureLabelKey({ code: 'provider', reason: 'RATE_LIMIT' }), 'rateLimit')
  assert.equal(failureLabelKey({ code: 'provider', reason: 'CONTEXT_WINDOW_EXCEEDED' }), 'tooLong')
  assert.equal(failureLabelKey({ code: 'provider', reason: 'MYSTERY' }), 'failed')
  assert.equal(failureLabelKey({ code: 'no-model' }), 'noModel')
  assert.equal(failureLabelKey({ code: 'too-large' }), 'tooLong')
  for (const code of ['empty', 'unchanged', 'invalid', 'disabled', 'switching', 'incomplete', 'timeout', 'network', 'aborted', 'rateLimit', 'credentials', 'modelUnavailable']) {
    assert.equal(failureLabelKey({ code }), code)
  }
  assert.equal(failureLabelKey({ code: 'wrapped' }), 'invalid')
  assert.equal(failureLabelKey(new Error('x')), 'failed')
  assert.equal(failureLabelKey(null), 'failed')
})
