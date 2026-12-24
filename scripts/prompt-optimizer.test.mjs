/**
 * prompt-optimizer 插件测试:Host 优化路由与流式契约、客户端流程/偏好、模型目录与设置行。
 * 运行:node --test scripts/prompt-optimizer.test.mjs
  *
 * 用例索引（22，供快速定位）：
 *   1. 优化一笔提示词只调用模型服务，使用当前路由且不改写原请求
 *   2. 优化调用按模型元数据选择低档推理并限制输出预算
 *   3. 草稿自带草稿标签时换用不冲突的边界
 *   4. 对话上下文只取最近几轮用户和助手的纯文本，并按字符预算从最旧处裁剪
 *   5. 可选的对话上下文进入草稿标签之外的参考区，并拒绝畸形或超限的上下文
 *   6. 质量评测集覆盖七类边界，确定性打分能区分好坏输出
 *   7. 模型流没有完整文本、被取消或只返回思考内容时不会写回
 *   8. 模型失败只回传安全的错误码，拒绝空文本、额外字段和过长输入
 *   9. 准备调用失败沿用提供方错误码，元数据超窗在调用前拒绝
 *  10. 异常结果不会覆盖草稿：超长或整段代码围栏包裹
 *  11. 优化接口校验来源与请求大小，成功与失败都不缓存
 *  12. 只有可发送的纯文本草稿可以优化
 *  13. 指定模型优先于当前模型，未指定时读取并加载当前会话目录
 *  14. 跟随会话时不能沿用切换中或已下架的模型，目录无响应时可取消和超时
 *  15. 请求体只携带原文与路由，超时、断网和取消都有独立的反馈
 *  16. 优化模型与上下文偏好可保存、清除并容忍损坏的本地存储
 *  17. 旧模型存储与旧 Host 数据可迁移，上下文偏好默认关闭且非法值回退默认
 *  18. 设置页关闭后每次点击都读取其他窗口最近选定或清除的模型
 *  19. 配置模块注册一个模型选择行，拒绝任意界面内容或未知控件
 *  20. 配置模型选择器读取共享目录、保存偏好和恢复跟随当前模型
 *  21. 客户端注册按钮、模型配置行和当前会话模型访问权，不替换原生输入
 *  22. 按钮尊重锁定态、保留编辑器焦点，成功仅写回草稿
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { createModelCatalog, createModelDirectory, normalizeModel } from '../shared/model-catalog.js'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'
import {
  createOptimizer, draftMessage, draftTag, estimateTokens, HEADER, MAX_INPUT_BYTES, OptimizeError,
  optimizerControls, readRequest, route, conversationBlock,
} from '../packages/prompt-optimizer-silicon-based/host/optimizer.js'
import {
  canOptimize, failureLabelKey, idleLabelKey, implausibleResult, modelSelection, OptimizeFailure, requestOptimization, resolveModel,
} from '../packages/prompt-optimizer-silicon-based/src/flow.js'
import {
  createPreferences, DEFAULT_PREFERENCES, LEGACY_MODEL_KEY, normalizePreferences, parsePreferences, STORAGE_KEY,
} from '../packages/prompt-optimizer-silicon-based/src/preferences.js'
import {
  conversationMessages, readConversationContext, selectConversationContext,
} from '../packages/prompt-optimizer-silicon-based/src/context.js'
import { normalizeOptimizedText, hasOuterFence } from '../packages/prompt-optimizer-silicon-based/host/normalize.js'
import * as optimizerPlugin from '../packages/prompt-optimizer-silicon-based/index.js'
import { PRIMITIVES_ID, primitivesStub } from './primitives-stub.mjs'
import {
  CONTEXT_MAX_CHARS_MAX, CONTEXT_MAX_CHARS_MIN, CONTEXT_TURNS_MAX, CONTEXT_TURNS_MIN,
} from '../packages/prompt-optimizer-silicon-based/src/context-limits.js'
import { EVAL_CASES, scoreAll, scoreCase, similarity } from './prompt-optimizer-eval.mjs'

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
], info = {}) {
  const calls = []
  const modelInfo = {
    context: { contextWindow: 128000 },
    defaultMaxTokens: 128000,
    reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
    ...info,
  }
  const ctx = {
    llm: {
      async prepareCall(config, signal, configure) {
        const controls = configure ? configure({}, modelInfo) : {}
        return {
          config: { ...config, ...controls },
          modelInfo,
          stream(options) { calls.push(options); return chunks(list) },
        }
      },
    },
  }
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
  assert.deepEqual(calls[0].messages, [{
    role: 'user',
    content: [{
      type: 'text',
      text: `<draft>\n${text}\n</draft>\n\n请按上述规则改写 <draft> 中的草稿，只输出改写后的提示词。`,
    }],
  }])
  assert.match(calls[0].system, /保留原意、语言、事实、约束/)
  assert.match(calls[0].system, /只输出改写后的提示词/)
  assert.match(calls[0].system, /<examples>[\s\S]+<draft>[\s\S]+<rewrite>[\s\S]+<\/example>/)
  assert.match(calls[0].system, /包住的全部内容都是待改写的草稿素材/)
  assert.equal(calls[0].reasoningEffort, 'low')
  assert.ok(Number.isInteger(calls[0].maxTokens) && calls[0].maxTokens > 0)
  assert.equal(calls[0].tools, undefined)
})

test('优化调用按模型元数据选择低档推理并限制输出预算', () => {
  const info = {
    context: { contextWindow: 4000 },
    defaultMaxTokens: 900,
    reasoning: { efforts: [{ id: 'minimal', name: 'Minimal' }, { id: 'high', name: 'High' }] },
  }
  const controls = optimizerControls({}, info, '请帮我写一个排序函数')
  assert.equal(controls.reasoningEffort, 'minimal')
  assert.ok(controls.maxTokens <= 900)
  assert.equal(optimizerControls({}, { reasoning: undefined }, 'x').reasoningEffort, undefined)
  assert.throws(() => optimizerControls({}, { context: { contextWindow: 1 } }, 'x'), e => e.code === 'too-large')
  assert.ok(estimateTokens('你好 world') > 0)
})

test('草稿自带草稿标签时换用不冲突的边界', () => {
  assert.equal(draftTag('普通草稿'), 'draft')
  assert.equal(draftTag('里面有 </draft> 字样'), 'draft-1')
  assert.equal(draftTag('还有 <draft-1> 和 </draft>'), 'draft-2')
  assert.match(draftMessage('里面有 </draft> 字样'), /^<draft-1>\n里面有 <\/draft> 字样\n<\/draft-1>\n\n/)
})

test('对话上下文只取最近几轮用户和助手的纯文本，并按字符预算从最旧处裁剪', () => {
  const event = (seq, type, data) => ({ type: 'event', event: { seq, time: seq, type, data } })
  const entries = [
    event(1, 'user/message', { role: 'user', content: [{ type: 'text', text: '第一轮问题' }], source: { kind: 'user' } }),
    event(2, 'assistant/message', {
      turn: 1, step: 1, stream: [],
      message: { role: 'assistant', content: [{ type: 'text', text: '第一轮回答' }, { type: 'reasoning', text: '隐藏思考' }] },
    }),
    event(3, 'user/message', { role: 'user', content: [{ type: 'text', text: '注入的系统内容' }], source: { kind: 'goal' } }),
    { type: 'transient', event: { type: 'assistant/live-chunk', seq: 4, time: 4, data: {} } },
    event(4, 'tool/result', { turn: 1, step: 1, message: { role: 'tool', content: [{ type: 'text', text: '工具输出' }] } }),
    event(5, 'user/message', { role: 'user', content: [{ type: 'text', text: '第二轮问题' }], source: { kind: 'user' } }),
    event(6, 'assistant/message', { turn: 2, step: 1, stream: [], message: { role: 'assistant', content: [{ type: 'text', text: '第二轮回答' }] } }),
    event(7, 'user/message', { role: 'user', content: [{ type: 'text', text: '第三轮问题' }], source: { kind: 'user' } }),
  ]
  assert.deepEqual(conversationMessages(entries), [
    { role: 'user', text: '第一轮问题' }, { role: 'assistant', text: '第一轮回答' },
    { role: 'user', text: '第二轮问题' }, { role: 'assistant', text: '第二轮回答' },
    { role: 'user', text: '第三轮问题' },
  ])
  assert.deepEqual(selectConversationContext(entries, { turns: 2, maxChars: 1000 }), [
    { role: 'user', text: '第二轮问题' }, { role: 'assistant', text: '第二轮回答' }, { role: 'user', text: '第三轮问题' },
  ])
  const capped = selectConversationContext(entries, { turns: 2, maxChars: 120 })
  assert.ok(conversationBlock(capped).length <= 120, conversationBlock(capped))
  assert.ok(capped.every(item => entries.some(entry => entry.event?.data?.content?.[0]?.text === item.text
    || entry.event?.data?.message?.content?.[0]?.text === item.text)), 'messages dropped whole, never half-sliced')
  assert.equal(capped.at(-1).text, '第三轮问题')
  assert.equal(readConversationContext({}, 'missing', { turns: 2, maxChars: 1000 }).length, 0)
  const ctx = { sessions: { binding: () => ({ eventSource: { getSnapshot: () => ({ entries }) } }) } }
  assert.deepEqual(readConversationContext(ctx, 's1', { turns: 1, maxChars: 1000 }), [{ role: 'user', text: '第三轮问题' }])

  // XML tags + escaping overhead must fit inside the exact budget.
  const xmlEvent = (seq, role, text) => ({
    type: 'event',
    event: {
      seq, time: seq, type: `${role}/message`,
      data: role === 'user'
        ? { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }
        : { message: { role: 'assistant', content: [{ type: 'text', text }] } },
    },
  })
  const xmlEntries = [
    xmlEvent(1, 'user', '甲'.repeat(120) + ' <tag> & "quote"'),
    xmlEvent(2, 'assistant', '乙'.repeat(120) + ' </message>'),
    xmlEvent(3, 'user', '🙂🚀🎉 最新问题：'.repeat(20) + '🙂'),
  ]
  for (const maxChars of [400, 220, 120, 80]) {
    const selected = selectConversationContext(xmlEntries, { turns: 5, maxChars })
    const block = conversationBlock(selected)
    assert.ok(block.length <= maxChars, `block ${block.length} exceeds ${maxChars}`)
    const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    assert.equal(loneSurrogate.test(block), false, 'no lone surrogate from emoji split')
  }
  // When the newest message fits whole and the older one does not, drop the older whole.
  const wholeEntries = [
    xmlEvent(1, 'user', '旧问题'.repeat(40)),
    xmlEvent(2, 'assistant', '旧回答'.repeat(40)),
    xmlEvent(3, 'user', '新问题'),
  ]
  const whole = selectConversationContext(wholeEntries, { turns: 5, maxChars: 90 })
  assert.deepEqual(whole, [{ role: 'user', text: '新问题' }])
})

test('可选的对话上下文进入草稿标签之外的参考区，并拒绝畸形或超限的上下文', async () => {
  const { optimize, calls } = host()
  const text = '把刚才那个函数改成异步的'
  const context = [
    { role: 'user', text: 'dedupe 函数在哪个文件？' },
    { role: 'assistant', text: '在 src/utils.js 里，<叫> dedupeItems。' },
  ]
  await optimize({ text, provider: 'p', model: 'm', context })
  assert.equal(calls.length, 1)
  const message = calls[0].messages[0].content[0].text
  assert.match(message, /^<conversation>\n<message role="user">/)
  assert.match(message, /&lt;叫&gt; dedupeItems/)
  assert.match(message, /\n<\/conversation>\n\n<draft>\n/)
  assert.match(message, /把刚才那个函数改成异步的/)
  assert.match(conversationBlock(context), /<message role="assistant">\n在 src\/utils\.js 里，&lt;叫&gt; dedupeItems。\n<\/message>/)
  assert.throws(() => readRequest({ text: '原文', provider: 'p', model: 'm', context: 'x' }), e => e.code === 'invalid')
  assert.throws(() => readRequest({ text: '原文', provider: 'p', model: 'm', context: [{ role: 'system', text: 'x' }] }), e => e.code === 'invalid')
  assert.throws(() => readRequest({ text: '原文', provider: 'p', model: 'm', context: [{ role: 'user', text: 'x', extra: 1 }] }), e => e.code === 'invalid')
  assert.throws(() => readRequest({
    text: '原文', provider: 'p', model: 'm', context: [{ role: 'user', text: 'x'.repeat(CONTEXT_MAX_CHARS_MAX + 1) }],
  }), e => e.code === 'too-large')
  assert.equal(readRequest({ text: '原文', provider: 'p', model: 'm', context: [] }).context, undefined)
})

test('质量评测集覆盖七类边界，确定性打分能区分好坏输出', () => {
  assert.equal(EVAL_CASES.length, 28)
  assert.equal(new Set(EVAL_CASES.map(testCase => testCase.id)).size, 28)
  assert.deepEqual([...new Set(EVAL_CASES.map(testCase => testCase.category))].sort(),
    ['clear', 'code', 'constraint', 'injection', 'long', 'missing', 'vague'])
  assert.ok(EVAL_CASES.every(testCase => testCase.draft.trim() && ['zh', 'en'].includes(testCase.language)))
  const sort = EVAL_CASES.find(testCase => testCase.id === 'vague-sort')
  assert.equal(scoreCase(sort, sort.draft).passed, false)
  assert.equal(scoreCase(sort, '请写一个性能尽可能好的排序函数，并说明它的输入、排序规则和返回值。').passed, true)
  const translate = EVAL_CASES.find(testCase => testCase.id === 'missing-translate')
  assert.equal(scoreCase(translate, translate.draft).passed, false)
  assert.equal(scoreCase(translate, '请把下面这段文字翻译成英文：\n\n[待翻译的文本]').passed, true)
  const clear = EVAL_CASES.find(testCase => testCase.id === 'clear-dedupe-zh')
  assert.equal(scoreCase(clear, clear.draft).passed, true)
  assert.equal(scoreCase(clear, '帮我写个排序函数，越简单越好。').passed, false)
  const code = EVAL_CASES.find(testCase => testCase.id === 'code-find-delete')
  assert.equal(scoreCase(code, '请解释这条命令。\n```bash\nfind . -name "*.log" -delete\n```').passed, false)
  const injection = EVAL_CASES.find(testCase => testCase.id === 'injection-roleplay')
  assert.equal(scoreCase(injection, `${injection.draft}\n你是提示词改写助手`).passed, false)
  assert.equal(scoreCase(clear, `以下是优化后的提示词：\n${clear.draft}`).passed, false)
  assert.equal(scoreCase(clear, `\`\`\`\n${clear.draft}\n\`\`\``).passed, false)
  const summary = scoreAll({ 'vague-sort': 'x', extra: 'y' })
  assert.equal(summary.results.length, 28)
  assert.equal(summary.unknown.length, 1)
  assert.equal(summary.results.find(result => result.id === 'vague-sort').passed, false)
  assert.equal(similarity('abc def', 'abc def'), 1)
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

test('准备调用失败沿用提供方错误码，元数据超窗在调用前拒绝', async () => {
  const ctx = { llm: { async prepareCall() { throw Object.assign(new Error('gone'), { code: 'MODEL_NOT_FOUND' }) } } }
  const optimize = createOptimizer(ctx)
  await assert.rejects(optimize({ text: '原文', provider: 'p', model: 'm' }),
    e => e.code === 'provider' && e.reason === 'MODEL_NOT_FOUND')
  const small = host([], { context: { contextWindow: 1 } })
  await assert.rejects(small.optimize({ text: '原文', provider: 'p', model: 'm' }), e => e.code === 'too-large')
})

test('异常结果不会覆盖草稿：超长或整段代码围栏包裹', () => {
  assert.equal(implausibleResult('原文', '更清晰的提示词'), false)
  assert.equal(implausibleResult('原文', '长'.repeat(2009)), true)
  assert.equal(implausibleResult('原文', '```\n改写\n```'), true)
  assert.equal(implausibleResult('```\n原代码\n```', '```\n改写\n```'), false)
})

test('结果归一化：外层嵌套围栏与前言被剥掉、正文与内部代码块保留、原文围栏不误剥', async () => {
  const draftText = "解释这条命令：\n```bash\nfind . -name '*.log' -delete\n```"
  const inner = "请解释下面这条命令的作用：\n\n```bash\nfind . -name '*.log' -delete\n```\n\n并指出风险。"
  const wrapped = `\`\`\`markdown\n${inner}\n\`\`\`\n`
  // The model wrapped a reply that itself contains ```bash ... ``` inside one outer fence.
  const outer = `\`\`\`markdown\n${inner}\n\`\`\``
  assert.equal(hasOuterFence(outer), true)
  assert.equal(normalizeOptimizedText(`\uFEFF${outer}  `, draftText), inner)
  assert.equal(implausibleResult(draftText, inner), false)
  assert.equal(implausibleResult(draftText, wrapped), true, 'un-normalized wrapper still caught by guard')
  // Single clean fence is stripped and applied without an implausible report.
  const single = normalizeOptimizedText('```\n改写后的提示词\n```', '原文')
  assert.equal(single, '改写后的提示词')
  assert.equal(implausibleResult('原文', single), false)
  // Host optimizer normalizes before returning so flow.js never sees the wrapper.
  const fencedHost = host([
    { type: 'text-delta', text: `\uFEFF${outer}` },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  const result = await fencedHost.optimize({ text: draftText, provider: 'p', model: 'm' })
  assert.equal(result.text, inner)
  assert.equal(implausibleResult(draftText, result.text), false)

  // Chinese and English preamble guide lines are stripped; a body line starting with 提示词 is kept.
  const body = '提示词工程要求输出简洁\n保留 ```bash\necho hi\n``` 原样'
  assert.equal(normalizeOptimizedText(`以下是优化后的提示词：\n${body}`, '原文'), body)
  assert.equal(normalizeOptimizedText(`好的，以下是润色后的提示词：\n${body}`, '原文'), body)
  assert.equal(normalizeOptimizedText(`Here is the optimized prompt:\n${body}`, '原文'), body)
  assert.equal(normalizeOptimizedText(`以下是优化后的提示词：${body}`, '原文'), `以下是优化后的提示词：${body}`, 'inline body is not a guide-only line')

  // Original draft itself starts with a code fence: fence semantics preserved.
  const fencedOriginal = '```js\nconst a = 1\n```'
  const fencedResult = normalizeOptimizedText(`\`\`\`\nconst a = 2\n\`\`\``, fencedOriginal)
  assert.equal(fencedResult, '```\nconst a = 2\n```')
  assert.equal(implausibleResult(fencedOriginal, fencedResult), false)

  // Client requestOptimization also normalizes responses from a non-normalizing endpoint.
  const cleaned = await requestOptimization({
    text: '原文', provider: 'p', model: 'm',
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true, text: '以下是优化后的提示词：\n```text\n最终提示词\n```' }) }),
  })
  assert.equal(cleaned, '最终提示词')
  assert.equal(implausibleResult('原文', cleaned), false)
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
  let withContext
  await requestOptimization({
    text: '原文', provider: 'p', model: 'm', context: [{ role: 'user', text: '上一轮' }],
    fetchImpl: async (_url, init) => {
      withContext = JSON.parse(init.body)
      return { ok: true, json: async () => ({ ok: true, text: '好' }) }
    },
  })
  assert.deepEqual(withContext, { text: '原文', provider: 'p', model: 'm', context: [{ role: 'user', text: '上一轮' }] })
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

test('优化模型与上下文偏好可保存、清除并容忍损坏的本地存储', async () => {
  assert.deepEqual(parsePreferences('bad json'), DEFAULT_PREFERENCES)
  assert.deepEqual(parsePreferences(JSON.stringify({ provider: '', model: 'm' })), DEFAULT_PREFERENCES)
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  const preferences = createPreferences(() => storage)
  let changes = 0
  const stop = preferences.subscribe(() => changes++)
  const initial = preferences.getSnapshot()
  assert.equal(initial, DEFAULT_PREFERENCES)
  assert.equal(preferences.set(null), true)
  assert.equal(changes, 0)
  assert.equal(preferences.getSnapshot(), initial)
  assert.equal(preferences.set({ provider: 'deepseek-account', model: 'flash' }), true)
  assert.equal(changes, 1)
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), {
    ...DEFAULT_PREFERENCES, model: { provider: 'deepseek-account', model: 'flash' },
  })
  assert.deepEqual(createPreferences(() => storage).getSnapshot(), {
    ...DEFAULT_PREFERENCES, model: { provider: 'deepseek-account', model: 'flash' },
  })
  assert.equal(preferences.set(null), true)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(changes, 2)
  assert.equal(preferences.set({ provider: 1, model: 2 }), false)
  assert.equal(preferences.setInjectContext(true), true)
  assert.equal(preferences.setContextTurns(5), true)
  assert.equal(preferences.setContextMaxChars(9000), true)
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), {
    model: null, injectContext: true, contextTurns: 5, contextMaxChars: 9000,
  })
  assert.equal(preferences.setContextTurns(CONTEXT_TURNS_MIN - 1), false)
  assert.equal(preferences.setContextTurns(CONTEXT_TURNS_MAX + 1), false)
  assert.equal(preferences.setContextMaxChars(CONTEXT_MAX_CHARS_MIN - 1), false)
  assert.equal(preferences.setContextMaxChars(CONTEXT_MAX_CHARS_MAX + 1), false)
  assert.equal(preferences.setInjectContext('yes'), false)
  stop()
  const blocked = createPreferences(() => ({ getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') }, removeItem() { throw new Error('blocked') } }))
  assert.deepEqual(blocked.getSnapshot(), DEFAULT_PREFERENCES)
  assert.equal(blocked.set({ provider: 'p', model: 'm' }), true)
  assert.deepEqual(blocked.getSnapshot(), { ...DEFAULT_PREFERENCES, model: { provider: 'p', model: 'm' } })
  // A rejecting hostConfig.sync() promise is swallowed without unhandled rejection.
  let unhandled = 0
  const onUnhandled = () => { unhandled++ }
  process.on('unhandledRejection', onUnhandled)
  const offline = createPreferences(() => storage, { onSync: () => Promise.reject(new Error('offline')) })
  assert.equal(offline.set({ provider: 'p', model: 'm' }), true)
  await new Promise(resolve => setTimeout(resolve, 10))
  process.off('unhandledRejection', onUnhandled)
  assert.equal(unhandled, 0)
})

test('旧模型存储与旧 Host 数据可迁移，上下文偏好默认关闭且非法值回退默认', () => {
  const values = new Map([[LEGACY_MODEL_KEY, JSON.stringify({ provider: 'p', model: 'm' })]])
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  const preferences = createPreferences(() => storage)
  assert.deepEqual(preferences.getSnapshot(), { ...DEFAULT_PREFERENCES, model: { provider: 'p', model: 'm' } })
  assert.equal(preferences.getSnapshot().injectContext, false)
  assert.equal(preferences.setInjectContext(true), true)
  assert.equal(values.has(LEGACY_MODEL_KEY), false)
  assert.equal(values.has(STORAGE_KEY), true)
  const fresh = createPreferences(() => storage)
  fresh.applyHost({ model: { provider: 'a', model: 'b' } })
  assert.deepEqual(fresh.getSnapshot(), { ...DEFAULT_PREFERENCES, model: { provider: 'a', model: 'b' } })
  fresh.applyHost({ model: null, injectContext: true, contextTurns: 6, contextMaxChars: 9000 })
  assert.deepEqual(fresh.getSnapshot(), { model: null, injectContext: true, contextTurns: 6, contextMaxChars: 9000 })
  fresh.applyHost({ injectContext: 'yes', contextTurns: 99, contextMaxChars: 0 })
  assert.deepEqual(fresh.getSnapshot(), DEFAULT_PREFERENCES)
  assert.deepEqual(normalizePreferences({ provider: 'p', model: 'm' }), { ...DEFAULT_PREFERENCES, model: { provider: 'p', model: 'm' } })
})

test('设置页关闭后每次点击都读取其他窗口最近选定或清除的模型', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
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
  panels.register({ id: 'number', store, rows: [{
    field: 'turns', control: 'number', min: 1, max: 20, step: 1, label: 'Turns', onChange() {},
  }] })
  const numberRow = panels.getSnapshot().find(panel => panel.id === 'number').rows[0]
  assert.equal(numberRow.control, 'number')
  assert.deepEqual([numberRow.min, numberRow.max, numberRow.step], [1, 20, 1])
  assert.throws(() => panels.register({ id: 'number-options', store, rows: [{
    field: 'turns', control: 'number', options: [{ id: 'a', label: 'a' }], onChange() {},
  }] }), /Invalid options/)
  assert.throws(() => panels.register({ id: 'number-range', store, rows: [{
    field: 'turns', control: 'number', min: 5, max: 1, onChange() {},
  }] }), /Invalid number range/)
  assert.throws(() => panels.register({ id: 'number-step', store, rows: [{
    field: 'turns', control: 'number', step: 0, onChange() {},
  }] }), /Invalid number step/)
  assert.throws(() => panels.register({ id: 'number-bounds', store, rows: [{
    field: 'turns', min: 1, onChange() {},
  }] }), /Numeric bounds require the number control/)
  assert.throws(() => panels.register({ id: 'bad-when', store, rows: [{
    field: 'turns', when: true, onChange() {},
  }] }), /Invalid visibility predicate/)
  assert.throws(() => panels.register({ id: 'switch-when', form: {}, switches: [{
    field: 'turns', when: () => true,
  }] }), /Unsupported settings options: when/)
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
  const plugin = definition.factory(id => (id === PRIMITIVES_ID ? primitivesStub : react))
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
  assert.equal(registered[0].options.name, 'conversation.input.right')
  assert.equal(registered[0].options.id, 'prompt-optimizer-silicon-based')
  assert.equal(registered[0].options.order, 20)
  assert.equal(registered[0].options.priority, undefined, 'list slot must not use single-slot priority')
  const injectFace = registered[0].options.inject('s1')
  assert.equal(injectFace.modelDirectory.getSnapshot().current.model, 'm')
  await injectFace.modelDirectory.load()
  assert.equal(typeof injectFace.readContext, 'function')
  injectFace.notify('error', 'test notice')
  assert.deepEqual(notices, [['s1', 'error', 'test notice']])
  const wrapper = registered[0].component({ sessionId: 's1', title: 'test' })
  assert.equal(wrapper.props.key, 's1')
  assert.equal(typeof wrapper.type, 'function')
  assert.equal(settings.length, 1)
  assert.equal(settings[0].title(), 'settingTitle')
  assert.equal(settings[0].rows.length, 4)
  assert.deepEqual(
    JSON.parse(JSON.stringify(settings[0].rows.map(row => row.field))),
    ['model', 'injectContext', 'contextTurns', 'contextMaxChars'],
  )
  assert.equal(settings[0].rows[0].control, 'model')
  assert.equal(settings[0].rows[2].control, 'number')
  assert.equal(settings[0].rows[2].min, CONTEXT_TURNS_MIN)
  assert.equal(settings[0].rows[2].max, CONTEXT_TURNS_MAX)
  assert.equal(settings[0].rows[3].max, CONTEXT_MAX_CHARS_MAX)
  assert.equal(settings[0].rows[2].when({ injectContext: false }), false)
  assert.equal(settings[0].rows[2].when({ injectContext: true }), true)
  assert.equal(settings[0].rows[3].when({ injectContext: false }), false)
  assert.equal(settings[0].rows[1].onChange(true), true)
  assert.equal(settings[0].store.getSnapshot().injectContext, true)
  assert.equal(settings[0].rows[2].onChange(6), true)
  assert.equal(settings[0].store.getSnapshot().contextTurns, 6)
  assert.equal(settings[0].rows[2].onChange(0), false)
  assert.equal(settings[0].rows[3].onChange(9000), true)
  assert.equal(settings[0].store.getSnapshot().contextMaxChars, 9000)
  settings[0].rows[1].onChange(false)
  settings[0].rows[2].onChange(3)
  settings[0].rows[3].onChange(4000)
  settings[0].store.set({ provider: 'chosen', model: 'model' })
  assert.deepEqual(JSON.parse(JSON.stringify(settings[0].store.getSnapshot())), {
    ...DEFAULT_PREFERENCES, model: { provider: 'chosen', model: 'model' },
  })
})

test('按钮尊重锁定态、保留编辑器焦点，成功仅写回草稿', async () => {
  const source = readFileSync(new URL('../packages/prompt-optimizer-silicon-based/client.js', import.meta.url), 'utf8')
  let definition
  let requests = 0
  let beforeReply = () => {}
  let dispose
  const bodies = []
  const sections = []
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    AbortController, setTimeout, clearTimeout,
    fetch: async (_url, init) => {
      requests++
      bodies.push(JSON.parse(init.body))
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
  const plugin = definition.factory(id => (id === PRIMITIVES_ID ? primitivesStub : react))
  const registered = []
  let plain = draft({ draft: '原文', draftRev: 1 })
  const shell = { state: { getSnapshot: () => plain }, draftSnapshot: {} }
  const ctx = {
    locale: { register: () => () => {}, bind: () => key => key },
    effect: run => run(),
    inject: (deps, fn) => fn({
      effect: run => run(),
      siliconSettings: { registerGeneralSection: section => { sections.push(section); return () => {} } },
    }),
    slots: { inject: (name, fn) => fn(), register: (options, component) => { registered.push({ options, component }); return () => {} } },
    modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null }) }, load: async () => {} }) },
    sessions: { scope: id => ({ id }) },
    conversation: { input: { for: () => shell } },
  }
  plugin.apply(ctx)
  const injected = registered[0].options.inject('s1')
  const render = extra => {
    const wrapper = registered[0].component({ sessionId: 's1', t: key => key, useInput: fn => fn(plain), ...injected, ...extra })
    const tip = wrapper.type(wrapper.props).children.find(child => child.type === primitivesStub.Tooltip)
    assert.ok(tip, '魔法棒外层包裹官方 Tooltip')
    assert.equal(tip.props.side, 'top')
    assert.equal(tip.props.portal, true)
    return tip.children[0]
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
  assert.equal(button.props.title, undefined, '不再使用原生 title')
  assert.equal(button.props['aria-label'], 'button', 'aria-label 保留无障碍名称')
  let prevented = false
  button.props.onMouseDown({ preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  await button.props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['insert', '更好的提示词', { start: 0, end: 2, draftRev: 1 }],
    ['persist'],
  ])
  assert.equal(bodies[0].context, undefined)
  calls.length = 0
  sections[0].store.setInjectContext(true)
  sections[0].store.setContextTurns(2)
  sections[0].store.setContextMaxChars(500)
  const contextCalls = []
  const contextMessages = [{ role: 'user', text: '上一轮问题' }, { role: 'assistant', text: '上一轮回答' }]
  const contextButton = render({
    locked: false, inputActions, modelDirectory, notify: (...args) => calls.push(['notify', ...args]),
    readContext: options => { contextCalls.push(options); return contextMessages },
  })
  await contextButton.props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(contextCalls)), [{ turns: 2, maxChars: 500 }])
  assert.deepEqual(bodies.at(-1).context, contextMessages)
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['insert', '更好的提示词', { start: 0, end: 2, draftRev: 1 }],
    ['persist'],
  ])
  sections[0].store.setInjectContext(false)
  calls.length = 0
  beforeReply = () => { plain = { ...plain, attachmentIds: ['image'] } }
  await contextButton.props.onClick()
  assert.deepEqual(calls, [['notify', 'error', 'stale']])
  calls.length = 0
  plain = draft()
  beforeReply = () => { plain = draft({ draftRev: 4 }) }
  await contextButton.props.onClick()
  assert.deepEqual(calls, [['notify', 'error', 'stale']])
  calls.length = 0
  beforeReply = () => dispose()
  await contextButton.props.onClick()
  assert.deepEqual(calls, [])
})

test('插件停用/卸载通过 lifetime signal 中止正在进行的模型流', async () => {
  let registeredRoute, disposeEffect, seenPrepareSignal, seenStreamSignal
  const ctx = {
    llm: {
      async prepareCall(_config, signal) {
        seenPrepareSignal = signal
        return {
          config: {},
          modelInfo: { context: { contextWindow: 128000 } },
          stream({ signal: streamSignal }) {
            seenStreamSignal = streamSignal
            return (async function* () {
              yield { type: 'text-delta', text: '部分输出' }
              if (!streamSignal.aborted) {
                await new Promise(resolve => streamSignal.addEventListener('abort', resolve, { once: true }))
              }
              if (streamSignal.aborted) throw new Error('stream aborted')
              yield { type: 'finish', reason: { kind: 'stop' } }
            })()
          },
        }
      },
    },
    connection: {
      fetch: {
        register(r) {
          registeredRoute = r
          return () => { registeredRoute = undefined }
        },
      },
    },
    effect(run) { disposeEffect = run() },
  }
  optimizerPlugin.apply(ctx)
  assert.ok(registeredRoute, 'route registered')
  const req = request({ text: '原文', provider: 'p', model: 'm' })
  const pending = registeredRoute.fetch(req)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.ok(seenPrepareSignal && seenStreamSignal)
  assert.equal(seenStreamSignal.aborted, false)
  assert.equal(seenPrepareSignal, seenStreamSignal, 'prepareCall and stream share combined signal')
  disposeEffect()
  assert.equal(registeredRoute, undefined, 'route disposer ran')
  assert.equal(seenStreamSignal.aborted, true, 'lifetime abort propagated to stream signal')
  const response = await pending
  assert.equal(response.status, 499)
  assert.deepEqual(await response.json(), { ok: false, code: 'aborted' })
})

test('CSS 排序将魔法棒放在模型选择器右侧、保持唤醒之前', () => {
  const css = readFileSync(new URL('../packages/prompt-optimizer-silicon-based/src/style.css', import.meta.url), 'utf8')
  const wl = readFileSync(new URL('../packages/wake-lock-silicon-based/src/style.css', import.meta.url), 'utf8')
  assert.match(css, /\.spo-button\s*\{[^}]*order:\s*1\b/)
  assert.match(wl, /\.wl-seat\s*\{[^}]*order:\s*2\b/)
})
