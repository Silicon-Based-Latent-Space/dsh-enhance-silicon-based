/**
 * rewind 插件测试:客户端流程与弹窗、文件历史、设置行、真实 DSH 运行时集成与生命周期。
 * 运行:node --test scripts/rewind.test.mjs;运行时用例另需
 * ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/rewind.test.mjs
  *
 * 部分用例索引（供快速定位）：
 *   1. 仅注册两种消息操作和弹窗，不注册历史选择器、命令或快捷键
 *   2. 弹窗仅保留两种回溯，按操作显示风险和文件差异
 *   3. 拒绝角色不匹配、缺少权限字段或令牌的预览
 *   4. 仅允许对话和联合回溯，拒绝其它模式
 *   5. 部分冲突必须主动跳过，全部冲突禁止恢复，不能误动会话
 *   6. 确认区从正向差异计算逆向操作，完成时仅统计实际恢复和跳过的文件
 *   7. 重复确认仅提交一次，刷新目录，切换会话，回填后聚焦，同步消息仅含 ID
 *   8. 有草稿时用原消息覆盖，成功后清空原草稿
 *   9. 目标已有草稿时也用原消息覆盖
 *  10. 无法填入原消息时给出可复制的恢复文本
 *  11. 覆盖草稿后回填失败时恢复文本同时包含原消息和草稿
 *  12. 从助手消息回溯时迁移草稿，不丢失未发送文字
 *  13. 预览后修改草稿或添加附件时停止写入
 *  14. 过期预览和丢失的写入响应均不得重试写入
 *  15. 写入无响应时解除等待，状态为待核实，不重复发送
 *  16. 成功写入后刷新超时只能显示完成提示，不可误报写入失败
 *  17. 从助手消息回溯后切换会话且不回填助手文本
 *  18. 跨窗口更新先核对会话目录，切换后不再干扰其他窗口，卸载时关闭通道
 *  19. installed DSH apply_patch commits move, add, edit and delete through real intent and observation hooks
 *  20. multi-target patch, subagent, partial failure, migration and net diff
 *  21. restore add/delete, raw bytes and permissions, rollback and repeat file-only
 *  22. reject stale preview, refuse conflicts and preserve external edits between changes
 *  23. reject links, outside paths, switched workspaces, sandbox denial and remote actors
 *  24. shell and concurrent workspace changes are warnings, never restoration candidates
 *  25. checkpoint limits, shared content storage, pruning and disabled recording
 *  26. failure mid-restore rolls back, restart resolves a pending rollback
 *  27. 回溯配置以宿主实时字段为准，禁用自动配置页并在卸载时清理
 *  28. 回溯独立运行仍订阅配置，加载期间不显示操作，停用时保留用户偏好
 *  29. 回溯只注册七项双语设置，所有选项经宿主校验并保留正确类型
 *  30. 回溯菜单处理只读、写入失败和重试，拒绝未知选项并清理订阅
 *  31. queued input cannot leak backward across the retained reply
 *  32. exact owner route rejects invalid writes and sanitizes failure details
 *  33. rewind ${messageId} permanently replaces the ${compression} log and reopens
 *  34. stale selection and cancellation during combined restore preserve the original log
 *  35. registered route rejects retired modes and restores files only with conversation rewind
 *  36. restart before deletion removes only the unchanged provisional session
 *  37. restart after deletion finalizes checkpoint migration without replaying any writes
 *  38. rewind releases one loaded Agent and its JSONL writer
 *  39. rewind closes an Agent from a separate owner fiber and waits for scoped effects
 *  40. rewind refuses ambiguous, unsupported and busy lifecycles
 *  41. running background jobs do not block rewind and are stopped before the snapshot
 *  42. other session activity still blocks rewind as busy
 */
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import vm from 'node:vm'
import { build } from 'esbuild'
import * as plugin from '../packages/rewind-silicon-based/index.js'
import { locate, retainedSeed } from '../packages/rewind-silicon-based/host/boundary.js'
import { createFileHistory } from '../packages/rewind-silicon-based/host/files.js'
import { findDisposer } from '../packages/rewind-silicon-based/host/lifecycle.js'
import { eraseClosed } from '../packages/rewind-silicon-based/host/logs.js'
import { createRewind, route } from '../packages/rewind-silicon-based/host/rewind.js'
import { isTemporaryTarget, recover, stopJobs } from '../packages/rewind-silicon-based/host/session.js'
import { Config, readSettings, registerHostSettings } from '../packages/rewind-silicon-based/host/settings.js'
import { applyBody, createFlow, fileImpact, finish, MODES, NS, unavailable, validPreview } from '../packages/rewind-silicon-based/src/flow.js'
import { dictionaries, impactLabel, successLabel } from '../packages/rewind-silicon-based/src/locale.js'
import { registerSettings } from '../packages/rewind-silicon-based/src/settings.js'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'
import { withRuntime } from './runtime-fixture.mjs'

// ---- 合并自 scripts/test-rewind-client.mjs ----
{
const settings = { enabled: true, showButton: true, refill: true, defaultMode: 'conversation', trackFiles: true }
const file = { path: 'a.js', kind: 'modify', added: 3, removed: 1, conflict: false, diff: '+hello' }
const preview = { text: 'hello', role: 'user', turns: 2, files: [file], token: 'exact',
  hasAttachments: false, incomplete: false, canRewind: true }
const message = { role: 'user', sessionId: 'old', messageId: 'msg' }
const request = { ...message, preview, draft: { text: '' } }

function fixture(t, { text = '', otherText = '', attachmentIds = [], respond } = {}) {
  const calls = [], opened = [], channels = [], sent = []
  let current = 'old', refreshed = 0, persisted = 0, focused = 0
  const state = value => ({ draft: value, draftRev: 0, attachmentIds: [], occurrences: [], phase: 'plain' })
  const drafts = { old: { ...state(text), attachmentIds }, target: state(otherText) }
  const session = { getSnapshot: () => ({ removed: false }) }
  const bindings = Object.fromEntries(Object.keys(drafts).map(id => [id, { session, sessionId: id, ctx: id }]))
  const ctx = {
    sessions: {
      binding: id => bindings[id],
      refresh: async () => { refreshed++ },
      list: { getSnapshot: () => ({ ids: ['target'] }) },
      retainInfo: id => ({ getSnapshot: () => ({ retainedBy: { mainView: Number(id === current) } }) }),
    },
    uiWorkspace: { openSession(id) { opened.push(id); current = id } },
    conversation: { input: {
      for: id => ({ state: { getSnapshot: () => drafts[id] }, setDraft: value => { drafts[id].draft = value }, focus() { focused++ } }),
      requestDraftInitialization(binding, { prompt, whenDraftExists }) {
        const target = drafts[binding.sessionId]
        assert.equal(whenDraftExists, 'replace')
        target.draft = prompt ?? ''
        return 'applied'
      },
    } },
  }
  const original = { fetch: globalThis.fetch, channel: globalThis.BroadcastChannel, raf: globalThis.requestAnimationFrame }
  globalThis.BroadcastChannel = class {
    constructor(name) { assert.equal(name, NS); channels.push(this) }
    postMessage(value) { sent.push(value) }
    close() { this.closed = true }
  }
  globalThis.requestAnimationFrame = callback => callback()
  globalThis.fetch = async (route, options) => {
    const body = JSON.parse(options.body)
    calls.push({ route, options, body })
    const payload = respond ? await respond(body) : body.action === 'preview'
      ? { ok: true, preview } : { ok: true, sessionId: 'target', draft: 'original message' }
    return { ok: payload.ok, json: async () => payload }
  }
  const flow = createFlow(ctx, { getSnapshot: () => settings })
  const dispose = flow.start()
  t.after(() => {
    dispose()
    globalThis.fetch = original.fetch
    globalThis.BroadcastChannel = original.channel
    if (original.raf === undefined) delete globalThis.requestAnimationFrame
    else globalThis.requestAnimationFrame = original.raf
  })
  const open = () => flow.open({ ...message, inputActions: { persistDraft() { persisted++ } } })
  return { ctx, flow, open, calls, drafts, opened, channels, sent, dispose,
    counts: () => ({ refreshed, persisted, focused }) }
}

test('仅注册两种消息操作和弹窗，不注册历史选择器、命令或快捷键', async () => {
  const bundle = await build({ write: false, bundle: true, external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'], format: 'iife', globalName: 'client',
    loader: { '.css': 'text' }, entryPoints: ['packages/rewind-silicon-based/src/main.js'] })
  const plugin = vm.runInNewContext(`${bundle.outputFiles[0].text}\nclient.default`, { clearTimeout, require: id => { assert.ok(id === 'react' || id === '@deepseek-ai/dsh-client-ui-primitives/client', id); return {} } })
  const names = [], cleanup = [], locales = []
  plugin.apply({
    effect: fn => cleanup.push(fn()), inject() {}, configForms: { get: () => ({}) },
    locale: { register(ns) { locales.push(ns) } },
    slots: { inject: (_, install) => install(), register: options => names.push(options.name) },
  })
  assert.deepEqual(names, ['plugins.bundle.settings', 'conversation.chat.user-actions', 'conversation.chat.assistant-actions', 'shell.overlay'])
  assert.deepEqual(locales, [NS, `${NS}-settings`])
  for (const dispose of cleanup) dispose?.()
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  for (const lang of Object.values(dictionaries)) for (const key of MODES) assert.ok(lang[key])
  assert.match(dictionaries.zh.permanent, /永久删除.*无法撤销/)
  assert.match(dictionaries.zh.attachments, /另存/)
})

test('弹窗仅保留两种回溯，按操作显示风险和文件差异', async () => {
  const bundle = await build({ write: false, bundle: true, external: ['react'], format: 'iife', globalName: 'dialog',
    entryPoints: ['packages/rewind-silicon-based/src/dialog.js'] })
  const react = {
    useId: () => 'test', useRef: () => ({}), useLayoutEffect() {}, useMemo: fn => fn(),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type(props)
      const text = children.flat(Infinity).filter(value => typeof value === 'string').join(' ')
      return type === 'small' ? `[${text}]` : text
    },
  }
  const render = vm.runInNewContext(`${bundle.outputFiles[0].text}\ndialog.RewindDialog`, { require: () => react })
  const show = (defaultMode, overrides, draft = '') => render({
    settings: { ...settings, defaultMode }, flow: {},
    state: { ...request, phase: 'ready', preview: { ...preview, untracked: true, ...overrides }, draft: { text: draft } },
    t: (key, args) => dictionaries.zh[key].replace('{count}', args?.count),
  })
  const first = show('conversation', { files: [] })
  for (const mode of MODES) assert.ok(first.includes(dictionaries.zh[mode]))
  assert.deepEqual(MODES, ['both', 'conversation'])
  assert.doesNotMatch(first, /仅回溯代码|回到发送前|回填原文|压缩|摘要|总结|收费/)
  assert.match(show('both', { files: [] }), /回溯对话和代码\s+\[没有可恢复的文件。\]\s+仅回溯对话/)
  assert.match(first, /永久删除 2 轮对话，无法撤销/)
  assert.doesNotMatch(first, /没有可恢复|命令行|检查点/)
  assert.doesNotMatch(show('conversation'), /文件变化/)
  assert.match(show('both', { hasAttachments: true }), /文件变化.*命令行.*还原修改.*另存.*永久删除/)
  const conflict = show('both', { files: [file, { ...file, path: 'b', conflict: true }] })
  assert.equal(conflict.match(/跳过/g).length, 1)
  assert.doesNotMatch(show('conversation', {}, 'existing'), /回到发送前|保留草稿/)
  const overwrite = show('conversation', {}, 'existing')
  assert.match(overwrite, /将用原消息覆盖当前草稿/)
  assert.match(overwrite, /复制草稿/)
  assert.doesNotMatch(show('conversation', {}, ''), /将用原消息覆盖当前草稿/)
  assert.doesNotMatch(show('conversation', { role: 'assistant' }, 'existing'), /将用原消息覆盖当前草稿/)
  assert.match(show('conversation', { role: 'assistant' }), /保留这条回复/)
})

test('拒绝角色不匹配、缺少权限字段或令牌的预览', () => {
  assert.ok(validPreview(preview, 'user'))
  assert.ok(!validPreview(preview, 'assistant'))
  for (const value of [{ canRewind: undefined }, { token: '' }, { turns: -1 }, { files: [{ ...file, conflict: null }] }]) {
    assert.ok(!validPreview({ ...preview, ...value }, 'user'))
  }
  assert.ok(validPreview({ ...preview, jobs: [{ id: 'bash-1', label: 'dev' }] }, 'user'))
  assert.ok(!validPreview({ ...preview, jobs: [{ id: 1 }] }, 'user'))
})

test('仅允许对话和联合回溯，拒绝其它模式', () => {
  for (const mode of ['files', 'before', 'after']) assert.equal(applyBody(request, { mode }, settings), null)
  for (const mode of MODES) {
    const result = applyBody(request, { mode, skipConflicts: true }, settings)
    const expected = { action: 'apply', sessionId: 'old', messageId: 'msg', mode, token: 'exact' }
    assert.deepEqual(result, expected)
  }
  const allow = (diff, prefs = {}, draft = {}) => MODES.filter(mode => !unavailable(mode, { ...preview, ...diff }, { ...settings, ...prefs }, draft))
  assert.deepEqual(allow({ incomplete: true }), ['conversation'])
  assert.deepEqual(allow({ files: [] }), ['conversation'])
  assert.deepEqual(allow({ canRewind: false }), [])
  assert.deepEqual(allow({}, { trackFiles: false }), ['conversation'])
  assert.deepEqual(allow({}, {}, { blocked: true }), [])
  assert.deepEqual(allow({}, { enabled: false }), [])
})

test('部分冲突必须主动跳过，全部冲突禁止恢复，不能误动会话', () => {
  const conflict = { ...file, path: 'b.js', conflict: true }
  const data = { ...request, preview: { ...preview, files: [file, conflict] } }
  assert.equal(applyBody(data, { mode: 'both' }, settings), null)
  assert.equal(applyBody(data, { mode: 'both', skipConflicts: true }, settings).skipConflicts, true)
  assert.equal(unavailable('both', { ...preview, files: [conflict] }, settings, {}), 'allConflicts')
})

test('确认区从正向差异计算逆向操作，完成时仅统计实际恢复和跳过的文件', () => {
  const t = (key, args) => dictionaries.zh[key].replace('{count}', args?.count)
  const impact = fileImpact([file, file, { ...file, kind: 'delete' }, { ...file, kind: 'add' }, { ...file, kind: 'add', conflict: true }])
  assert.equal(impactLabel(t, impact), '删除新增文件 1 个，还原修改 2 个，找回已删文件 1 个')
  assert.equal(successLabel(t, { impact }), '已回溯对话，已恢复 4 个文件，跳过 1 个冲突文件')
  assert.equal(successLabel(t, {}), '已回溯对话')
  assert.equal(impactLabel(t, fileImpact([file])), '还原修改 1 个')
})

test('重复确认仅提交一次，刷新目录，切换会话，回填后聚焦，同步消息仅含 ID', async t => {
  const f = fixture(t)
  await f.open()
  const ready = f.flow.get()
  assert.equal(ready.phase, 'ready')
  const first = f.flow.apply(ready, { mode: 'conversation' })
  f.flow.dismiss()
  assert.equal(f.flow.get().phase, 'applying')
  await Promise.all([first, f.flow.apply(ready, { mode: 'conversation' }), f.open()])
  assert.deepEqual(f.calls.map(item => item.body.action), ['preview', 'apply'])
  for (const { route, options } of f.calls) {
    assert.equal(route, `api/${NS}`)
    assert.equal(options.method, 'POST')
    assert.deepEqual(options.headers, { 'content-type': 'application/json', 'x-dsh-rewind': '1' })
  }
  assert.deepEqual(f.opened, ['target'])
  assert.equal(f.drafts.target.draft, 'original message')
  assert.deepEqual(f.counts(), { refreshed: 1, focused: 1, persisted: 0 })
  assert.deepEqual(f.sent, [{ from: 'old', to: 'target' }])
  assert.equal(f.flow.get().phase, 'toast')
})

test('有草稿时用原消息覆盖，成功后清空原草稿', async t => {
  const f = fixture(t, { text: 'unsent' })
  await f.open()
  await f.flow.apply(f.flow.get(), { mode: 'both' })
  assert.equal(f.drafts.target.draft, 'original message')
  assert.equal(f.drafts.old.draft, '')
  assert.equal(f.counts().persisted, 1)
})

test('目标已有草稿时也用原消息覆盖', async t => {
  const f = fixture(t, { text: 'unsent', otherText: 'protected' })
  await f.open()
  await f.flow.apply(f.flow.get(), { mode: 'conversation' })
  assert.equal(f.drafts.target.draft, 'original message')
  assert.equal(f.drafts.old.draft, '')
  assert.equal(f.flow.get().phase, 'toast')
})

test('无法填入原消息时给出可复制的恢复文本', async t => {
  const f = fixture(t)
  await f.open()
  f.ctx.conversation.input.requestDraftInitialization = () => 'blocked'
  await f.flow.apply(f.flow.get(), { mode: 'conversation' })
  assert.equal(f.flow.get().recovery, 'original message')
  assert.ok(f.flow.get().notices.includes('fillBlocked'))
})

test('覆盖草稿后回填失败时恢复文本同时包含原消息和草稿', async t => {
  const f = fixture(t, { text: 'unsent' })
  await f.open()
  f.ctx.conversation.input.requestDraftInitialization = () => 'blocked'
  await f.flow.apply(f.flow.get(), { mode: 'conversation' })
  assert.equal(f.flow.get().recovery, 'original message\n\nunsent')
  assert.ok(f.flow.get().notices.includes('fillBlocked'))
})

test('从助手消息回溯时迁移草稿，不丢失未发送文字', async t => {
  const f = fixture(t, { text: 'unsent' })
  await f.open()
  await finish(f.ctx, { ...f.flow.get(), preview: { ...preview, role: 'assistant' } }, { sessionId: 'target', draft: 'ignore' }, settings)
  assert.equal(f.drafts.target.draft, 'unsent')
})

test('预览后修改草稿或添加附件时停止写入', async t => {
  const f = fixture(t)
  await f.open()
  f.drafts.old.attachmentIds.push('attachment')
  await f.flow.apply(f.flow.get(), { mode: 'conversation' })
  assert.equal(f.flow.get().code, 'draft')
  assert.equal(f.calls.length, 1)
})

test('#51 上次恢复未完成与本次已回溯但清理未完使用不同提示', async t => {
  let attempts = 0
  const f = fixture(t, { respond: body => {
    if (body.action === 'apply') return { ok: true, sessionId: 'target', notice: 'cleanup' }
    return ++attempts === 1 ? { ok: false, code: 'recoveryPending' } : { ok: true, preview }
  } })
  await f.open()
  assert.equal(f.flow.get().code, 'recoveryPending')
  assert.deepEqual(f.opened, [])
  f.flow.dismiss()
  await f.open()
  await f.flow.apply(f.flow.get(), { mode: 'conversation' })
  assert.equal(f.flow.get().phase, 'notice')
  assert.deepEqual(f.flow.get().notices, ['cleanup'])
  assert.deepEqual(f.calls.map(call => call.body.action), ['preview', 'preview', 'apply'])
})

test('过期预览和丢失的写入响应均不得重试写入', async t => {
  const f = fixture(t, { respond: async body => {
    if (body.action === 'preview') return { ok: true, preview }
    throw Error('/private')
  } })
  const opening = f.open()
  f.flow.dismiss()
  await opening
  assert.equal(f.flow.get(), null)
  await f.open()
  const ready = f.flow.get()
  await f.flow.apply(ready, { mode: 'both' })
  assert.equal(f.flow.get().code, 'unconfirmed')
  await f.flow.apply(ready, { mode: 'both' })
  assert.equal(f.calls.length, 3)
  assert.deepEqual(f.opened, [])
})

test('写入无响应时解除等待，状态为待核实，不重复发送', async t => {
  const f = fixture(t, { respond: body => body.action === 'preview' ? { ok: true, preview } : new Promise(() => {}) })
  await f.open()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const applying = f.flow.apply(f.flow.get(), { mode: 'conversation' })
  t.mock.timers.tick(120_000)
  await applying
  assert.equal(f.flow.get().code, 'unconfirmed')
  assert.equal(f.calls.length, 2)
  assert.ok(f.calls[1].options.signal.aborted)
})

test('成功写入后刷新超时只能显示完成提示，不可误报写入失败', async t => {
  const f = fixture(t)
  await f.open()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  f.ctx.sessions.refresh = () => new Promise(() => {})
  const done = finish(f.ctx, f.flow.get(), { sessionId: 'target', draft: 'text' }, settings)
  t.mock.timers.tick(8000)
  assert.deepEqual((await done).notices, ['refreshFailed'])
  assert.equal(f.drafts.target.draft, 'text')
  assert.deepEqual(f.opened, ['target'])
})

test('从助手消息回溯后切换会话且不回填助手文本', async t => {
  const f = fixture(t)
  await f.open()
  await finish(f.ctx, { ...f.flow.get(), preview: { ...preview, role: 'assistant' } }, { sessionId: 'target', draft: 'ignore' }, settings)
  assert.deepEqual(f.opened, ['target'])
  assert.equal(f.counts().refreshed, 1)
  assert.equal(f.drafts.target.draft, '')
})

test('跨窗口更新先核对会话目录，切换后不再干扰其他窗口，卸载时关闭通道', async t => {
  const f = fixture(t)
  const [channel] = f.channels
  const update = to => channel.onmessage({ data: { from: 'old', to } })
  await update('unlisted')
  assert.deepEqual(f.opened, [])
  await f.open()
  await update('target')
  assert.equal(f.flow.get().code, 'stale')
  await update('target')
  assert.deepEqual(f.opened, ['target'])
  f.dispose()
  assert.ok(channel.closed)
})
}

// ---- 合并自 scripts/test-rewind-files.mjs ----
{
// Under DSH's Electron runtime, exercise its real local provider and Cordis dispatch.
// CI uses an equivalent small version-guarded filesystem over real temp files.
const actual = process.versions.electron && process.env.DSH_INSTALL_DIR
const require = actual && createRequire(join(actual, 'package.json'))
function provider(cwd) {
  if (actual) {
    const { Context } = require('@deepseek-ai/cordis')
    const { LocalFileSystem } = require('@deepseek-ai/dsh-fs-local')
    const bus = new Context()
    return { bus, fs: new LocalFileSystem(bus, { cwd, diffBasisMaxBytes: 65536 }) }
  }
  const hooks = new Map()
  const bus = {
    on: (key, listener) => hooks.set(key, listener),
    emit: (key, ...args) => hooks.get(key)?.(...args),
    waterfall: (key, ...args) => hooks.get(key)(...args),
  }
  const stat = ({ targetKey }) => {
    const info = statSync(targetKey, { throwIfNoEntry: false, bigint: true })
    if (info) return { type: 'file', version: `${info.ino}:${info.ctimeNs}:${info.size}` }
  }
  const fs = {
    resolve: path => ({ displayPath: path, targetKey: existsSync(path) ? realpathSync(path) : path }),
    processPath: target => target.targetKey,
    stat,
    readBytes: target => readFileSync(target.targetKey),
    writeBytes(target, data, expected) {
      assert.equal(expected.version, stat(target)?.version)
      writeFileSync(target.targetKey, data, { flag: expected.kind === 'createIfAbsent' ? 'wx' : 'w' })
      return stat(target)
    },
    deleteFile(target, expected) {
      assert.equal(expected.version, stat(target).version)
      unlinkSync(target.targetKey)
    },
  }
  return { bus, fs }
}

function fixture(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'rewind-files-')))
  const root = join(base, 'private')
  const cwd = join(base, 'work')
  mkdirSync(cwd)
  const options = { trackFiles: true, maxBytes: 1 << 20, maxCheckpoints: 20 }
  const session = { id: 'main', header: { cwd }, seq: 1 }
  const sessions = new Map([[session.id, session]])
  const state = { session, sessions, options, root, cwd }
  let close
  state.start = async () => {
    await close?.()
    const { fs, bus } = provider(cwd)
    const ctx = {
      fs, sessions,
      get: key => state[key],
      on: bus.on.bind(bus),
      effect: effect => { close = effect() },
    }
    state.ctx = ctx
    state.bus = bus
    state.history = createFileHistory(ctx, { root, settings: () => options })
  }
  t.after(async () => {
    await close?.()
    assert.equal(dirname(base), realpathSync(tmpdir()))
    assert.match(basename(base), /^rewind-files-[A-Za-z0-9]{6}$/)
    rmSync(base, { recursive: true, force: true })
  })
  state.preview = (seq = -1, id = 'main') => state.history.preview(id, seq)
  state.restore = (view, seq = -1, skip = false) => state.history.restore('main', seq, view.token, skip)
  state.path = name => resolve(cwd, name)
  state.text = name => readFileSync(state.path(name), 'utf8')
  state.user = seq => {
    session.seq = seq + 1
    state.bus.emit('session/event', session, { type: 'user/message', seq, data: { source: { kind: 'user' } } })
  }
  state.tool = (s = session) => ({ agent: { session: s }, name: 'apply_patch' })
  state.mutate = async (name, text, actor = state.tool(), action) => {
    const { fs } = state.ctx
    const target = await fs.resolve(state.path(name))
    const info = await fs.stat(target)
    const verb = action ?? (text === null ? 'delete' : info ? 'edit' : 'write')
    const guard = info ? { version: info.version } : { kind: 'createIfAbsent' }
    assert.equal(await state.bus.waterfall(`fs/${verb}-intent`, target, actor, () => guard), guard)
    if (text === undefined) return
    let observation = { kind: 'absent' }
    if (text === null) await fs.deleteFile(target, guard)
    else {
      const result = await fs.writeBytes(target, Buffer.from(text), info ? { kind: 'replaceIfVersion', ...guard } : guard)
      observation = { kind: 'present', version: result.version }
    }
    state.bus.emit('fs/observed', target, observation, actor)
    session.seq++
    await state.bus.waterfall('tools/post-execute', actor, {}, () => undefined)
  }
  return state
}

if (actual) test('installed DSH apply_patch commits move, add, edit and delete through real intent and observation hooks', async t => {
  const f = fixture(t)
  await f.start()
  const plugin = require('@deepseek-ai/dsh-tool-fs')
  let patch
  plugin.apply({
    fs: f.ctx.fs,
    emit: f.bus.emit.bind(f.bus),
    waterfall: f.bus.waterfall.bind(f.bus),
    workingDirectory: { ensure: () => f.cwd },
    tools: { register: tool => { patch = tool } },
    inject: () => {},
  }, plugin.Config({ read: false, readImage: false, write: false, edit: false, applyPatch: true }))
  writeFileSync(f.path('remove'), 'old\n')
  writeFileSync(f.path('change'), 'alpha\n')
  writeFileSync(f.path('move'), 'from\n')
  const actor = { ...f.tool(), signal: new AbortController().signal }
  const input = [
    '*** Begin Patch', '*** Add File: added', '+new',
    '*** Update File: move', '*** Move to: destination', '@@', '-from', '+to',
    '*** Update File: change', '@@', '-alpha', '+beta',
    '*** Delete File: remove', '*** End Patch',
  ].join('\n')
  await patch.execute({ input }, actor)
  await f.bus.waterfall('tools/post-execute', actor, {}, () => undefined)
  const preview = await f.preview()
  assert.equal(f.text('destination'), 'to\n')
  assert.deepEqual(preview.files.map(row => row.path).sort(), ['added', 'change', 'destination', 'move', 'remove'])
  await (await f.restore(preview)).commit()
  assert.equal(f.text('move'), 'from\n')
  assert.equal(f.text('change'), 'alpha\n')
  assert.equal(f.text('remove'), 'old\n')
  assert.equal(existsSync(f.path('destination')), false)
  assert.equal(existsSync(f.path('added')), false)
})

test('multi-target patch, subagent, partial failure, migration and net diff', async t => {
  const f = fixture(t)
  await f.start()
  const file = f.path('text')
  writeFileSync(file, 'a\nb\nc\nd\ne\n')
  f.user(4)
  await f.mutate('text', 'a\nintermediate\ne\n')
  f.user(18)
  const child = { id: 'child', header: { cwd: f.cwd, origin: 'subagent', parentSession: 'main' } }
  const actor = f.tool(child)
  await f.mutate('text', 'a\nB\nc\nD\ne\n', actor)
  await f.mutate('temp', 'ok', actor)
  await f.mutate('temp', null, actor)
  await f.mutate('failed', undefined, actor)
  f.bus.emit('tools/result', actor, { status: 'error' })
  const view = await f.preview()
  assert.equal(view.files.length, 1)
  const [edit] = view.files
  assert.deepEqual([edit.kind, edit.path, edit.added, edit.removed], ['modify', 'text', 2, 2])
  assert.match(edit.diff, /-b\n\+B\n c\n-d\n\+D/)
  const tx = await f.restore(await f.preview(12), 12)
  assert.equal(f.text('text'), 'a\nintermediate\ne\n')
  f.sessions.clear()
  await f.history.rewind('main', 'replaced', 12)
  await tx.commit()
  f.sessions.set('replaced', { ...f.session, id: 'replaced' })
  await f.start()
  assert.equal((await f.preview(-1, 'replaced')).files.length, 1)
  assert.equal((await f.preview()).files.length, 0)
  await f.history.rewind('replaced', 'replaced', -1)
  assert.equal((await f.preview(-1, 'replaced')).files.length, 0)
})

test('workspace deletion drops only deleted checkpoints and keeps pending rollback data', async t => {
  const f = fixture(t)
  await f.start()
  await f.mutate('a', 'shared')
  const other = { ...f.session, id: 'other' }
  f.sessions.set(other.id, other)
  await f.mutate('b', 'shared', f.tool(other))
  await f.mutate('c', 'private', f.tool(other))
  const survivor = { ...f.session, id: 'survivor' }
  f.sessions.set(survivor.id, survivor)
  await f.mutate('d', 'shared', f.tool(survivor))
  const tx = await f.restore(await f.preview())
  f.bus.emit('workspace/session-deleted', { sessionIds: ['main', 'other'] })
  assert.deepEqual((await f.preview(-1, 'other')).files, [])
  assert.deepEqual((await f.preview(-1, 'survivor')).files.map(file => file.path), ['d'])
  assert.equal(f.text('b'), 'shared')
  assert.equal(f.text('c'), 'private')
  await tx.rollback()
  assert.equal(f.text('a'), 'shared')
  assert.equal((await f.preview()).files.length, 1)
  const db = new DatabaseSync(join(f.root, 'files.sqlite'), { readOnly: true })
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM blobs').get().n, 1) }
  finally { db.close() }
})

test('restore add/delete, raw bytes and permissions, rollback and repeat file-only', async t => {
  const f = fixture(t)
  await f.start()
  writeFileSync(f.path('from'), 'data\r\n')
  chmodSync(f.path('from'), 0o700)
  const patch = f.tool()
  await f.mutate('to', 'data\r\n', patch)
  await f.mutate('from', null, patch, 'edit')
  const view = await f.preview()
  assert.deepEqual(view.files.map(item => item.kind), ['add', 'delete'])
  const tx = await f.restore(view)
  assert.equal(f.text('from'), 'data\r\n')
  if (process.platform !== 'win32') assert.equal(statSync(f.path('from')).mode & 0o777, 0o700)
  assert.equal(existsSync(f.path('to')), false)
  await tx.rollback()
  assert.equal(f.text('to'), 'data\r\n')
  assert.equal(existsSync(f.path('from')), false)
  await (await f.restore(await f.preview())).commit()
  assert.equal((await f.preview()).files.length, 0)
  assert.equal((await f.preview(2)).files.length, 2)
})

test('reject stale preview, refuse conflicts and preserve external edits between changes', async t => {
  const f = fixture(t)
  await f.start()
  await f.mutate('untouched', 'value')
  await f.mutate('mixed', 'one')
  writeFileSync(f.path('mixed'), 'user')
  await f.mutate('mixed', 'two')
  await f.mutate('stale', 'three')
  const first = await f.preview()
  writeFileSync(f.path('stale'), 'user')
  await assert.rejects(f.restore(first, -1, true), { code: 'files-stale' })
  const view = await f.preview()
  assert.deepEqual(view.files.filter(file => file.conflict).map(file => file.path), ['mixed', 'stale'])
  await assert.rejects(f.restore(view), { code: 'files-conflict' })
  await (await f.restore(view, -1, true)).commit()
  assert.equal(f.text('mixed'), 'two')
  assert.equal(f.text('stale'), 'user')
  assert.equal(existsSync(f.path('untouched')), false)
})

test('reject links, outside paths, switched workspaces, sandbox denial and remote actors', async t => {
  const f = fixture(t)
  await f.start()
  await f.mutate('../external', 'private')
  await f.mutate('remote', 'work', { ...f.tool(), host: {} })
  assert.equal((await f.preview()).files.length, 0)
  await f.mutate('original', 'test')
  f.workingDirectory = { get: () => dirname(f.cwd) }
  assert.equal((await f.preview()).incomplete, true)
  delete f.workingDirectory
  f.sandboxPolicy = { resolve: () => ({ mode: 'read-only' }) }
  await assert.rejects(f.restore(await f.preview()))
  assert.equal(f.text('original'), 'test')
  delete f.sandboxPolicy
  linkSync(f.path('original'), f.path('hard'))
  assert.equal((await f.preview()).files[0].conflict, true)
  if (process.platform !== 'win32') {
    unlinkSync(f.path('original'))
    symlinkSync(f.path('../external'), f.path('original'))
    assert.equal((await f.preview()).files[0].conflict, true)
    assert.equal(f.text('../external'), 'private')
  }
})

test('shell and concurrent workspace changes are warnings, never restoration candidates', async t => {
  const f = fixture(t)
  await f.start()
  f.user(2)
  await f.mutate('tracked', 'tool')
  writeFileSync(f.path('shell'), 'command')
  writeFileSync(f.path('manual'), 'manual')
  const history = [
    { type: 'turn/start', seq: 1 },
    { type: 'tool/call', seq: 5, data: { name: 'bash' } },
    { type: 'workspace/changes', seq: 6 },
  ]
  f.session.readEvents = async () => history
  f.workspaceChanges = { summary: () => ({
    cwd: f.cwd, total: 4,
    files: ['tracked', 'shell', 'manual', '../external'].map(path => ({ path })),
  }) }
  const view = await f.history.preview('main', -1, f.session, history)
  assert.equal(view.untracked, true)
  assert.deepEqual(view.untrackedFiles, ['shell', 'manual'])
  assert.deepEqual(view.files.map(file => file.path), ['tracked'])
  await (await f.restore(view)).commit()
  assert.equal(f.text('manual'), 'manual')
  assert.equal(f.text('shell'), 'command')
  assert.equal((await f.preview(6)).untracked, false)
  delete f.workspaceChanges
  assert.equal((await f.preview()).untracked, true)
})

test('checkpoint limits, shared content storage, pruning and disabled recording', async t => {
  const f = fixture(t)
  await f.start()
  f.user(5)
  await f.mutate('one', 'hello')
  await f.mutate('two', 'hello')
  f.user(15)
  await f.mutate('three', 'hello')
  const bytes = () => {
    const db = new DatabaseSync(join(f.root, 'files.sqlite'), { readOnly: true })
    try { return db.prepare('SELECT total(length(content)) AS size FROM blobs').get().size } finally { db.close() }
  }
  assert.equal((await f.preview()).files.length, 3)
  assert.equal(bytes(), 5)
  f.options.maxCheckpoints = 1
  assert.equal((await f.preview()).incomplete, true)
  assert.equal((await f.preview(10)).files.length, 1)
  f.options.maxBytes = 4
  assert.equal((await f.preview(10)).incomplete, true)
  assert.equal(bytes(), 0)
  f.options.trackFiles = false
  await f.mutate('four', 'ignored')
  assert.equal((await f.preview()).files.length, 0)
  f.options.trackFiles = true
  assert.equal((await f.preview(16)).incomplete, true)
})

test('failure mid-restore rolls back, restart resolves a pending rollback', async t => {
  const f = fixture(t)
  await f.start()
  await f.mutate('a', 'first')
  await f.mutate('b', 'second')
  const remove = f.ctx.fs.deleteFile.bind(f.ctx.fs)
  f.ctx.fs.deleteFile = (target, ...args) => {
    if (target.displayPath === f.path('b')) throw new Error('simulated I/O failure')
    return remove(target, ...args)
  }
  await assert.rejects(f.restore(await f.preview()), { code: 'files-failed' })
  assert.equal(f.text('a'), 'first')
  assert.equal(f.text('b'), 'second')
  f.ctx.fs.deleteFile = remove
  await f.restore(await f.preview())
  assert.equal(existsSync(f.path('a')), false)
  await f.start()
  await f.preview()
  assert.equal(f.text('a'), 'first')
  assert.equal(f.text('b'), 'second')
})
}

// ---- 合并自 scripts/test-rewind-settings.mjs ----
{
const name = 'rewind-silicon-based'
const defaults = {
  enabled: true, showButton: true, refill: true, trackFiles: true,
  defaultMode: 'conversation', maxCheckpoints: 100, maxBytes: 1024 ** 3,
}

test('回溯配置以宿主实时字段为准，禁用自动配置页并在卸载时清理', () => {
  const config = Config({})
  for (const field of Object.keys(defaults)) assert.equal(typeof config[field].get, 'function')
  assert.deepEqual(readSettings(config), defaults)
  assert.deepEqual(readSettings(), defaults)
  let enabled = false
  config.enabled = { get: () => enabled }
  assert.equal(readSettings(config).enabled, false)
  enabled = true
  assert.equal(readSettings(config).enabled, true)
  for (const input of [{ enabled: 'yes' }, { defaultMode: 'delete' }, { maxBytes: -1 }, { maxCheckpoints: '100' }]) {
    assert.throws(() => Config(input))
  }
  const fiber = {}
  let configured = false, dispose
  registerHostSettings({ fiber, inject(keys, register) {
    assert.deepEqual(keys, ['settings'])
    register({
      settings: { configure(options, owner) {
        assert.equal(owner, fiber)
        assert.deepEqual(options, { auto: false })
        configured = true
        return () => { configured = false }
      } },
      effect(run) { dispose = run() },
    })
  } })
  assert.equal(configured, true)
  dispose()
  assert.equal(configured, false)
})

function fixture(withTab = true) {
  const tabs = createPanelRegistry()
  const subscribers = new Set(), cleanup = [], writes = []
  let snapshot = { status: 'ready', writable: true, value: defaults }
  function publish(changes) {
    snapshot = { ...snapshot, ...changes }
    for (const notify of subscribers) notify()
  }
  const form = {
    getSnapshot: () => snapshot,
    subscribe(notify) { subscribers.add(notify); return () => subscribers.delete(notify) },
    async set(field, value) {
      writes.push([field, value])
      publish({ value: readSettings(Config({ ...snapshot.value, [field]: value })) })
      return true
    },
  }
  let language = 'zh', dictionary
  const store = registerSettings({
    configForms: { get(id) { assert.equal(id, name); return form } },
    locale: {
      register(ns, values) { dictionary = values; return () => { dictionary = undefined } },
      bind: () => key => dictionary[language][key],
    },
    inject(keys, register) {
      assert.deepEqual(keys, ['siliconSettings'])
      if (withTab) register({
        siliconSettings: { registerTab: tabs.register },
        effect(run) { cleanup.push(run()) },
      })
    },
  })
  return {
    tabs, tab: tabs.getSnapshot()[0], store, form, publish, subscribers, writes,
    setLocale(locale) { language = locale },
    unmount() { for (const remove of cleanup.reverse()) remove(); assert.equal(dictionary, undefined) },
  }
}

test('回溯独立运行仍订阅配置，加载期间不显示操作，停用时保留用户偏好', () => {
  const { store, subscribers, publish, tabs } = fixture(false)
  assert.deepEqual(tabs.getSnapshot(), [])
  assert.equal(store.getSnapshot(), defaults)
  const changes = []
  const stop = store.subscribe(() => changes.push(store.getSnapshot()))
  publish({ status: 'loading', value: undefined })
  assert.equal(store.getSnapshot().showButton, false)
  assert.equal(store.getSnapshot(), store.getSnapshot())
  const value = { ...defaults, enabled: false, defaultMode: 'both' }
  publish({ status: 'ready', value })
  assert.equal(changes.length, 2)
  assert.equal(changes[1], value)
  stop()
  assert.equal(subscribers.size, 0)
})

test('回溯只注册七项双语设置，所有选项经宿主校验并保留正确类型', async () => {
  const f = fixture()
  const { tab, store } = f
  assert.equal(tab.id, name)
  assert.equal(tab.form, f.form)
  assert.deepEqual(tab.switches.map(item => item.field), ['enabled', 'showButton', 'refill', 'trackFiles'])
  assert.deepEqual(tab.rows.map(item => item.field), ['defaultMode', 'maxCheckpoints', 'maxBytes'])
  assert.deepEqual(tab.rows[0].options.map(option => option.id), ['conversation', 'both'])
  assert.equal(tab.store.getSnapshot(), tab.store.getSnapshot())
  assert.deepEqual(tab.store.getSnapshot(), { defaultMode: 'conversation', maxCheckpoints: '100', maxBytes: '1073741824' })
  for (const [locale, title] of [['zh', '回溯'], ['en', 'Rewind']]) {
    f.setLocale(locale)
    assert.equal(tab.title(), title)
    for (const item of [...tab.switches, ...tab.rows]) {
      assert.ok(item.label().length)
      for (const option of item.options ?? []) assert.ok(option.label().length)
    }
    assert.equal(tab.rows[2].options.find(option => option.id === '1073741824').label(), '1 GB')
  }
  for (const { field } of tab.switches) {
    await tab.form.set(field, false)
    assert.equal(store.getSnapshot()[field], false)
  }
  for (const row of tab.rows) {
    for (const { id } of row.options) {
      await row.onChange(id)
      assert.equal(tab.store.getSnapshot()[row.field], id)
      assert.equal(store.getSnapshot()[row.field], row.field === 'defaultMode' ? id : Number(id))
    }
  }
  f.unmount()
  assert.deepEqual(f.tabs.getSnapshot(), [])
})

test('回溯菜单处理只读、写入失败和重试，拒绝未知选项并清理订阅', async () => {
  const { tab, form, publish, writes, subscribers } = fixture()
  const [mode] = tab.rows
  let changes = 0
  const stop = tab.store.subscribe(() => changes++)
  await mode.onChange('unknown')
  publish({ writable: false })
  assert.equal(tab.store.getSnapshot().defaultMode, undefined)
  assert.equal(mode.hint(), '仅回溯对话')
  await mode.onChange('both')
  assert.deepEqual(writes, [])
  publish({ writable: true })
  const set = form.set
  for (const reject of [async () => false, async () => { throw new Error('offline') }]) {
    form.set = reject
    const previous = changes
    await mode.onChange('both')
    assert.ok(changes > previous)
    assert.equal(mode.hint(), '未能保存，请重试。')
    assert.equal(tab.store.getSnapshot().defaultMode, 'conversation')
    form.set = set
    await mode.onChange('conversation')
    assert.equal(mode.hint(), '')
  }
  stop()
  assert.equal(subscribers.size, 0)
})
}

// ---- 合并自 scripts/test-rewind-integration.mjs ----
{
const skip = !process.versions.electron || !process.env.DSH_INSTALL_DIR
const text = text => [{ type: 'text', text }]
const human = id => ({ role: 'user', id, content: text(id), source: { kind: 'user' } })
const reply = id => ({ role: 'assistant', id, content: text(id), source: { kind: 'model', provider: 'test', model: 'local' } })

function addTurn(s, turn, queued = false) {
  const user = human(`input-${turn}`)
  const position = { turn, step: 1 }
  if (!queued) s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [user] })
  s.append('turn/start', { turn })
  s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
  s.append('step/start', position)
  s.append('user/message', user, { surfaceOp: 'append' })
  if (turn === 1) s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [human('input-2')] })
  const message = reply(`reply-${turn}`)
  s.append('assistant/message', { ...position, message, stream: [] }, { surfaceOp: 'append' })
  s.append('step/end', position)
  s.append('turn/end', { turn, reason: { kind: 'completed' } })
}

test('queued input cannot leak backward across the retained reply', () => {
  const events = []
  const s = { append(type, data, options) { events.push({ type, seq: events.length, data, ...options }) } }
  addTurn(s, 1)
  addTurn(s, 2, true)
  for (const id of ['reply-1', 'input-2']) {
    const point = locate(events, id)
    const kept = retainedSeed(events, point)
    assert.equal(point.turns, 1)
    assert.doesNotMatch(JSON.stringify(kept), /input-2|reply-2/)
    assert.equal(kept.at(-1).type, 'turn/end')
    assert.match(JSON.stringify(kept), /reply-1/)
  }
  assert.equal(locate(events, 'reply-2').turns, 0)
  assert.throws(() => locate(events, 'unknown'), { code: 'not-found' })
})

test('assistant tool-call messages rewind at their containing step boundary', () => {
  const events = []
  const s = { append(type, data, options) { events.push({ type, seq: events.length, data, ...options }) } }
  s.append('turn/start', { turn: 1 })
  s.append('step/start', { turn: 1, step: 1 })
  s.append('user/message', human('input-1'), { surfaceOp: 'append' })
  const toolOnly = { role: 'assistant', id: 'reply-tool-only', content: [
    { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{}' },
  ], source: { kind: 'model', provider: 'test', model: 'local' } }
  s.append('assistant/message', { turn: 1, step: 1, message: toolOnly, stream: [] }, { surfaceOp: 'append' })
  s.append('tool/call', { callId: 'call-1', name: 'read', arguments: '{}' })
  s.append('tool/result', { callId: 'call-1', content: [{ type: 'text', text: 'ok' }] })
  s.append('step/end', { turn: 1, step: 1 })

  s.append('step/start', { turn: 1, step: 2 })
  const toolText = { role: 'assistant', id: 'reply-tool-text', content: [
    { type: 'text', text: '继续检查' },
    { type: 'tool-call', id: 'call-2', name: 'grep', arguments: '{}' },
  ], source: { kind: 'model', provider: 'test', model: 'local' } }
  s.append('assistant/message', { turn: 1, step: 2, message: toolText, stream: [] }, { surfaceOp: 'append' })
  s.append('tool/result', { callId: 'call-2', content: [{ type: 'text', text: 'ok' }] })
  s.append('step/end', { turn: 1, step: 2 })

  s.append('step/start', { turn: 1, step: 3 })
  s.append('assistant/message', { turn: 1, step: 3, message: reply('reply-final'), stream: [] }, { surfaceOp: 'append' })
  s.append('step/end', { turn: 1, step: 3 })
  s.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  for (const id of ['reply-tool-only', 'reply-tool-text']) {
    const point = locate(events, id)
    assert.equal(point.role, 'assistant')
    assert.equal(point.partial, true)
    assert.ok(point.turns > 0)
    const seed = retainedSeed(events, point)
    const keptIds = seed.filter(e => e.type === 'assistant/message').map(e => e.data.message.id)
    assert.ok(keptIds.includes(id))
    assert.ok(!keptIds.includes('reply-final'))
    assert.equal(seed.at(-1).type, 'turn/end')
    assert.equal(seed.at(-1).data.reason.kind, 'interrupted')
  }
  const first = retainedSeed(events, locate(events, 'reply-tool-only'))
  assert.equal(first.filter(e => e.type === 'tool/result').length, 1)
  assert.ok(first.some(e => e.type === 'assistant/message' && e.data.message.id === 'reply-tool-only'))
  assert.ok(!JSON.stringify(first).includes('call-2'))
})

test('exact owner route rejects invalid writes and sanitizes failure details', async () => {
  const endpoint = route(async () => { throw new Error('private detail') })
  const post = headers => endpoint.fetch(new Request('http://localhost' + endpoint.path, {
    method: 'POST', headers, body: '{}',
  }))
  assert.equal((await post({})).status, 400)
  const result = await post({ 'content-type': 'application/json', 'x-dsh-rewind': '1' })
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await result.json(), { ok: false, code: 'failed' })
})

async function setup({ ctx, mount, root, create, resume }) {
  await mount('session-projection-cache', { writeEveryEvents: 50, writeIntervalMs: 5000 })
  ctx.provide('sessionController')
  ctx.set('sessionController', { resolveAgent: resume })
  const { agent } = await create('source')
  const settings = () => ({ enabled: true, showButton: true, refill: true, trackFiles: true })
  const options = { root: join(root, 'rewind'), settings }
  const files = createFileHistory(ctx, options)
  const run = createRewind(ctx, { ...options, files })
  ctx.sessionTitle.rename(agent.session, 'Example')
  addTurn(agent.session, 1)
  addTurn(agent.session, 2, true)
  await ctx.sessions.flush(agent.session)
  await ctx.workspaceRegistry.pinSession(agent.id)
  return { run, agent, files }
}

for (const [messageId, compression] of [['input-2', 'zstd'], ['reply-1', 'none'], ['input-1', 'none']]) {
  test(`rewind ${messageId} permanently replaces the ${compression} log and reopens`, { skip }, () => withRuntime(async runtime => {
    const { ctx, workspace, resume } = runtime
    const { run, agent } = await setup(runtime)
    const path = (await ctx.sessionPersistence.stat(agent.id)).location.path
    await runtime.mount('session-search-sqlite', { indexPath: ':memory:', warmup: false })
    const search = () => ctx.sessionSearch.search({ query: 'input-2' })
    assert.equal((await search()).items.length, 1)
    const input = { sessionId: agent.id, messageId }
    const { preview } = await run({ action: 'preview', ...input })
    assert.equal(preview.canRewind, true)
    const apply = { ...input, action: 'apply', mode: 'conversation', token: preview.token }
    const result = await run(apply)
    assert.equal(result.draft, messageId.startsWith('input') ? messageId : undefined)
    assert.equal(result.notice, undefined)
    assert.equal(existsSync(path), false)
    assert.equal(await ctx.sessionPersistence.stat(agent.id), undefined)
    assert.deepEqual(ctx.workspaceRegistry.archivedSessionIds, [])
    assert.deepEqual(ctx.workspaceRegistry.pinnedSessionIds, [result.sessionId])
    assert.deepEqual(workspace.sessionIds, [result.sessionId])
    assert.equal(ctx.sessionProjectionCache.table.get(agent.id), undefined)
    assert.deepEqual((await search()).items, [])
    await assert.rejects(run(apply), { code: 'stale' })
    await findDisposer(ctx, ctx.agents.get(result.sessionId))()
    const { agent: next } = await resume(result.sessionId)
    assert.equal(next.session.header.parentSession, undefined)
    assert.equal(next.inbox.hasPending, false)
    assert.equal(ctx.sessionTitle.get(next.session).title, 'Example')
    assert.doesNotMatch(JSON.stringify(await next.session.readEvents()), /input-2|reply-2/)
    assert.deepEqual(next.session.deriveMessages().map(m => m.id), messageId === 'input-1' ? [] : ['input-1', 'reply-1'])
  }, { compression }))
}

test('预览后换供应商使旧确认失效，重新回溯和冷启动均保留新模型与思考强度', { skip }, () => withRuntime(async runtime => {
  const { ctx, workspace, resume } = runtime
  const { run, agent } = await setup(runtime)
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const preview = async () => (await run({ ...input, action: 'preview' })).preview.token
  const apply = token => run({ ...input, action: 'apply', mode: 'conversation', token })
  agent.model.select({ provider: 'first', model: 'shared', reasoningEffort: 'low' })
  const stale = await preview()
  const selected = { provider: 'second', model: 'shared', reasoningEffort: 'high' }
  agent.model.select(selected)
  await assert.rejects(apply(stale), { code: 'stale' })
  assert.deepEqual(workspace.sessionIds, [agent.id])
  assert.deepEqual(agent.model.current(), selected)
  const { sessionId } = await apply(await preview())
  const next = ctx.agents.get(sessionId)
  assert.deepEqual(next.model.current(), selected)
  await findDisposer(ctx, next)()
  const reopened = await resume(sessionId)
  assert.deepEqual(reopened.agent.model.current(), selected)
  assert.deepEqual(reopened.agent.session.deriveMessages().map(m => m.id), ['input-1', 'reply-1'])
}))

test('rewind validates the retired log before deletion and releases a refused reservation', { skip }, () => withRuntime(async runtime => {
  const { ctx } = runtime
  const { agent } = await setup(runtime)
  const events = await agent.session.readEvents()
  const header = agent.session.header
  await findDisposer(ctx, agent)()
  await assert.rejects(eraseClosed(ctx, header, events.slice(1), () => assert.fail('stale log')), { code: 'stale' })
  await assert.rejects(eraseClosed(ctx, header, events, () => { throw Error('swap cancelled') }), /swap cancelled/)
  const writer = await ctx.sessionPersistence.open(agent.id, 'write')
  try { assert.deepEqual((await writer.read()).events, events) }
  finally { await writer.close() }
}))

test('native workspace deletion removes rewind history without touching the workspace file', { skip }, () => withRuntime(async runtime => {
  const { ctx, cwd, mount } = runtime
  await mount('fs-local', { cwd, diffBasisMaxBytes: 65536 })
  const { files, agent } = await setup(runtime)
  const actor = { agent, name: 'write' }
  const path = join(cwd, 'tracked.txt')
  const target = await ctx.fs.resolve(path)
  const guard = await ctx.waterfall('fs/write-intent', target, actor, () => ({ kind: 'createIfAbsent' }))
  const written = await ctx.fs.writeBytes(target, Buffer.from('tool bytes'), guard)
  ctx.emit('fs/observed', target, { kind: 'present', version: written.version }, actor)
  assert.equal((await files.preview(agent.id, -1)).files.length, 1)
  await findDisposer(ctx, agent)()
  await ctx.workspaceRegistry.deleteSession(agent.id)
  assert.deepEqual((await files.preview(agent.id, -1)).files, [])
  assert.equal(readFileSync(path, 'utf8'), 'tool bytes')
}))

test('failure after native deletion preserves the replacement and side conversations', { skip }, () => withRuntime(async runtime => {
  const { ctx, cwd, workspace } = runtime
  const { run, agent } = await setup(runtime)
  const side = await ctx.agents.create({ sessionId: 'side', meta: { cwd, parentSession: agent.id, origin: 'side' } })
  await side.dispose()
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  const store = ctx.sessionPersistence
  const reserve = store.reserveDeletion.bind(store)
  store.reserveDeletion = async id => {
    const reservation = await reserve(id)
    const remove = reservation.delete.bind(reservation)
    reservation.delete = async () => { await remove(); throw Error('failure after rename') }
    return reservation
  }
  const result = await run({ ...input, action: 'apply', mode: 'conversation', token: preview.token })
  assert.equal(result.notice, 'cleanup')
  assert.equal(await store.stat(agent.id), undefined)
  assert.ok(await store.stat('side'))
  assert.ok(await store.stat(result.sessionId))
  assert.deepEqual(workspace.sessionIds, [result.sessionId])
  assert.deepEqual(ctx.agents.get(result.sessionId).session.deriveMessages().map(m => m.id), ['input-1', 'reply-1'])
}))

test('stale selection and cancellation during combined restore preserve the original log', { skip }, () => withRuntime(async runtime => {
  const { ctx, workspace } = runtime
  const { run, agent, files } = await setup(runtime)
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  ctx.sessionTitle.rename(agent.session, 'New')
  await assert.rejects(run({ ...input, token: preview.token, action: 'apply', mode: 'conversation' }), { code: 'stale' })
  const abort = new AbortController()
  let rolledBack = false
  files.preview = async () => ({ files: [{}], token: 'file' })
  files.preflight = async () => {}
  files.restore = async () => {
    abort.abort()
    return { async rollback() { rolledBack = true } }
  }
  const { preview: fresh } = await run({ ...input, action: 'preview' })
  await assert.rejects(run({ ...input, action: 'apply', mode: 'both', token: fresh.token }, abort.signal), { name: 'AbortError' })
  assert.equal(rolledBack, true)
  assert.deepEqual(workspace.sessionIds, [agent.id])
  assert.equal(ctx.agents.get(agent.id), agent)
  assert.ok(await ctx.sessionPersistence.stat(agent.id))
}))

test('running background jobs do not block rewind and are stopped before the snapshot', { skip }, () => withRuntime(async runtime => {
  const { ctx, mount } = runtime
  await mount('jobs-local', {})
  const { run, agent } = await setup(runtime)
  ctx.jobs.attachController('test')
  let settle
  const outcome = new Promise(resolve => { settle = resolve })
  ctx.jobs.start({
    kind: 'bash', label: 'pnpm dev --port 5173', owner: agent.id,
    run: () => ({ cancel: () => settle({ status: 'killed' }), done: outcome }),
  })
  assert.equal(ctx.jobs.list(agent.id).length, 1)
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  assert.equal(preview.canRewind, true)
  assert.deepEqual(preview.jobs.map(job => job.label), ['pnpm dev --port 5173'])
  assert.equal(ctx.jobs.list(agent.id)[0].status, 'running')
  const result = await run({ ...input, action: 'apply', mode: 'conversation', token: preview.token })
  assert.ok(result.sessionId)
  assert.equal(await ctx.sessionPersistence.stat(agent.id), undefined)
  assert.equal(ctx.jobs.list(agent.id).length, 0)
}))

test('other session activity still blocks rewind as busy', { skip }, () => withRuntime(async runtime => {
  const { ctx } = runtime
  const { run, agent } = await setup(runtime)
  const stop = ctx.on('workspace/session-activity', async ({ sessionId }, next) => {
    const rest = await next()
    return sessionId === agent.id ? [{ kind: 'schedule', items: [{ id: 's', label: 'timed' }] }, ...rest] : rest
  })
  try {
    await assert.rejects(run({ sessionId: agent.id, messageId: 'input-2', action: 'preview' }), { code: 'busy' })
  } finally { await stop() }
}))

test('registered route rejects retired modes and restores files only with conversation rewind', { skip }, () => withRuntime(async ({ ctx, cwd, mount, requireDsh, workspace }) => {
  await mount('fs-local', { cwd, diffBasisMaxBytes: 65536 })
  const { Service } = requireDsh('@deepseek-ai/cordis')
  const owner = await ctx.plugin(class extends Service {
    static inject = ['agents']
    constructor(parent) { super(parent, 'sessionController') }
    resolveAgent(resumeSessionId) { return this.ctx.agents.resume({ resumeSessionId }) }
  })
  let endpoint
  ctx.provide('connection')
  ctx.set('connection', { fetch: { register(route) { endpoint = route; return () => { endpoint = undefined } } } })
  const mounted = await ctx.plugin(plugin)
  assert.equal(mounted.state, 2)
  assert.equal(endpoint.path, '/api/rewind-silicon-based')
  for (const mode of ['conversation', 'both']) {
    const { agent } = await owner.ctx.agents.create({ sessionId: mode, meta: { cwd } })
    await workspace.attachSession(agent.id)
    ctx.sessionTitle.rename(agent.session, 'Test')
    addTurn(agent.session, 1)
    addTurn(agent.session, 2, true)
    const actor = { agent, name: 'write' }
    const path = join(cwd, mode)
    const target = await ctx.fs.resolve(path)
    const guard = await ctx.waterfall('fs/write-intent', target, actor, () => ({ kind: 'createIfAbsent' }))
    const written = await ctx.fs.writeBytes(target, Buffer.from('from tool'), guard)
    ctx.emit('fs/observed', target, { kind: 'present', version: written.version }, actor)
    await ctx.sessions.flush(agent.session)
    const post = async fields => {
      const response = await endpoint.fetch(new Request('http://localhost' + endpoint.path, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-rewind': '1' },
        body: JSON.stringify({ ...fields, sessionId: mode, messageId: 'input-2' }),
      }))
      const result = await response.json()
      if (['files', 'before', 'after'].includes(fields.mode)) assert.deepEqual(result, { ok: false, code: 'invalid' })
      else assert.equal(result.ok, true, result.code)
      return result
    }
    const { preview } = await post({ action: 'preview' })
    assert.equal(preview.canRewind, true)
    assert.equal(preview.files[0]?.path, mode)
    assert.ok(!('canBefore' in preview) && !('canAfter' in preview))
    const originalSeq = agent.session.seq
    for (const retired of ['files', 'before', 'after']) {
      await post({ action: 'apply', mode: retired, token: preview.token })
      assert.equal(agent.session.seq, originalSeq)
    }
    assert.equal(existsSync(path), true)
    assert.equal(ctx.agents.get(mode), agent)
    const result = await post({ action: 'apply', mode, token: preview.token })
    assert.equal(existsSync(path), mode === 'conversation')
    assert.equal(result.draft, 'input-2')
    assert.equal(await ctx.sessionPersistence.stat(mode), undefined)
    assert.ok(ctx.agents.get(result.sessionId))
  }
  await mounted.dispose()
  assert.equal(endpoint, undefined)
}))

test('restart before deletion removes only the unchanged provisional session', { skip }, () => withRuntime(async runtime => {
  const { ctx, root, workspace } = runtime
  const { run, files, agent } = await setup(runtime)
  const folder = join(root, 'rewind')
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  // Exercise startup reconciliation while the journal and both logs still exist.
  let recovered = false
  const stop = ctx.on('workspace/session-activity', async ({ sessionId }, next) => {
    if (sessionId !== agent.id && ctx.agents.get(sessionId)) {
      const candidate = ctx.agents.get(sessionId)
      const journal = readdirSync(folder).find(file => file.startsWith('swap-'))
      assert.ok(journal)
      assert.doesNotMatch(readFileSync(join(folder, journal), 'utf8'), /input-2|reply-1/)
      await findDisposer(ctx, candidate)()
      await recover(ctx, files, folder)
      recovered = !await ctx.sessionPersistence.stat(sessionId) && !existsSync(join(folder, journal))
    }
    return next()
  })
  await assert.rejects(run({ ...input, action: 'apply', token: preview.token, mode: 'conversation' }))
  await stop()
  assert.equal(recovered, true)
  assert.deepEqual(workspace.sessionIds, ['source'])
  assert.ok(await ctx.sessionPersistence.stat(agent.id))
  assert.equal(readdirSync(folder).some(name => name.startsWith('swap-')), false)
}))

test('restart after deletion finalizes checkpoint migration without replaying any writes', { skip }, () => withRuntime(async runtime => {
  const { ctx, root, workspace } = runtime
  const { run, files, agent } = await setup(runtime)
  const folder = join(root, 'rewind')
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  const rewind = files.rewind
  files.rewind = async () => { throw Error('injected failure after deletion') }
  const result = await run({ ...input, action: 'apply', token: preview.token, mode: 'conversation' })
  assert.equal(result.notice, 'cleanup')
  assert.equal(await ctx.sessionPersistence.stat(agent.id), undefined)
  assert.ok(readdirSync(folder).some(name => name.startsWith('swap-')))
  files.rewind = rewind
  await recover(ctx, files, folder)
  await recover(ctx, files, folder)
  assert.deepEqual(workspace.sessionIds, [result.sessionId])
  assert.deepEqual(ctx.workspaceRegistry.pinnedSessionIds, [result.sessionId])
  assert.equal(readdirSync(folder).some(name => name.startsWith('swap-')), false)
  assert.equal(ctx.agents.get(result.sessionId).inbox.hasPending, false)
}))
}

// ---- 合并自 scripts/test-rewind-runtime.mjs(仅测试;withRuntime 已移至 runtime-fixture.mjs)----
{
  const skip = !process.env.DSH_INSTALL_DIR || !process.versions.electron
  test('rewind releases one loaded Agent and its JSONL writer', { skip }, () => withRuntime(async ({ ctx, create, resume }) => {
    const { agent } = await create('first')
    const other = await create('second')
    const disposed = []
    ctx.on('session/disposed', session => { disposed.push(session.id) })
    ctx.sessionTitle.rename(agent.session, 'Test session')
    await ctx.sessions.flush(agent.session)
    assert.equal(ctx.agents.get(agent.id), agent)
    const close = findDisposer(ctx, agent)
    assert.equal(typeof close, 'function')
    await close()
    assert.equal(ctx.agents.get(agent.id), undefined)
    assert.equal(ctx.sessions.get(agent.id), undefined)
    assert.equal(ctx.agents.get(other.agent.id), other.agent)
    assert.deepEqual(disposed, ['first'])
    assert.equal(ctx.fiber.getEffects().some(entry => entry.label === 'agentLoop.lifecycle(first)'), false)
    assert.equal(agent.loopCtx.fiber.getEffects().some(entry => entry.label === 'agentLoop.scope(first)'), false)
    const writer = await ctx.sessionPersistence.open(agent.id, 'write')
    await writer.close()
    const resumed = await resume(agent.id)
    assert.equal(findDisposer(ctx, agent), undefined)
    await assert.rejects(close(), /lifecycle changed/)
    assert.equal(ctx.agents.get(agent.id), resumed.agent)
    assert.equal(ctx.sessionTitle.get(resumed.agent.session).title, 'Test session')
    await findDisposer(ctx, resumed.agent)()
    await other.dispose()
  }))

  test('rewind closes an Agent from a separate owner fiber and waits for scoped effects', { skip }, () => withRuntime(async ({ ctx, requireDsh, cwd }) => {
    const { Service } = requireDsh('@deepseek-ai/cordis')
    // Reproduce the Controller's separate service-owned context, without a gateway.
    const owner = await ctx.plugin(class extends Service {
      static inject = ['agents']
      constructor(ownerCtx) { super(ownerCtx, 'sessionController') }
    })
    const consumer = await ctx.plugin(() => {})
    const { agent } = await owner.ctx.agents.create({ sessionId: 'owned', meta: { cwd } })
    // Check support before installing a teardown that waits for this test to release it.
    const close = findDisposer(consumer.ctx, agent)
    assert.equal(typeof close, 'function')
    const ready = Promise.withResolvers()
    const release = Promise.withResolvers()
    agent.ctx.effect(() => async () => {
      ready.resolve()
      await release.promise
    })
    let finished
    try {
      finished = close()
      await Promise.race([ready.promise, finished])
      assert.equal(ctx.sessions.get(agent.id), agent.session)
      assert.equal(findDisposer(consumer.ctx, agent), undefined)
    } finally {
      release.resolve()
      await finished
    }
    assert.equal(ctx.sessions.get(agent.id), undefined)
    assert.equal(owner.state, 2)
    assert.equal(owner.getEffects().some(entry => entry.label === 'agentLoop.lifecycle(owned)'), false)
  }, { compression: 'none' }))

  test('rewind refuses ambiguous, unsupported and busy lifecycles', { skip }, () => withRuntime(async ({ ctx, create, root }) => {
    const { agent, dispose } = await create('ambiguous')
    const close = findDisposer(ctx, agent)
    const otherHost = ctx.isolate('profileContext')
    otherHost.provide('profileContext')
    otherHost.set('profileContext', { installAnchor: join(root, 'missing', 'package.json') })
    assert.equal(findDisposer(otherHost, agent), undefined)
    for (const [fiber, label] of [[ctx.fiber, 'agentLoop.lifecycle(ambiguous)'], [agent.loopCtx.fiber, 'agentLoop.scope(ambiguous)']]) {
      const remove = fiber.effect(() => {}, label)
      assert.equal(findDisposer(ctx, agent), undefined)
      await assert.rejects(close(), /lifecycle changed/)
      await remove()
    }
    await agent.runMaintenance(async () => {
      assert.equal(agent.status, 'idle')
      await assert.rejects(close(), /lifecycle changed/)
    })
    assert.equal(ctx.agents.get(agent.id), agent)
    await dispose()
  }))
}

// ---- 审计修复回归：#8 文件预检先于停任务、#11 并行等待与取消、#12 原子 journal 与恢复 ----
{
const runtimeSkip = !process.env.DSH_INSTALL_DIR || !process.versions.electron
function localAddTurn(s, turn, queued = false) {
  const user = { role: 'user', id: `input-${turn}`, content: [{ type: 'text', text: `input-${turn}` }], source: { kind: 'user' } }
  const message = { role: 'assistant', id: `reply-${turn}`, content: [{ type: 'text', text: `reply-${turn}` }], source: { kind: 'model', provider: 'test', model: 'local' } }
  const position = { turn, step: 1 }
  if (!queued) s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [user] })
  s.append('turn/start', { turn })
  s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
  s.append('step/start', position)
  s.append('user/message', user, { surfaceOp: 'append' })
  if (turn === 1) s.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [{ ...user, id: 'input-2' }] })
  s.append('assistant/message', { ...position, message, stream: [] }, { surfaceOp: 'append' })
  s.append('step/end', position)
  s.append('turn/end', { turn, reason: { kind: 'completed' } })
}
async function runtimeSetup({ ctx, mount, root, create }) {
  await mount('session-projection-cache', { writeEveryEvents: 50, writeIntervalMs: 5000 })
  ctx.provide('sessionController')
  ctx.set('sessionController', { resolveAgent: resumeId => ctx.agents.resume({ resumeSessionId: resumeId }) })
  const { agent } = await create('source')
  const settings = () => ({ enabled: true, showButton: true, refill: true, trackFiles: true })
  const options = { root: join(root, 'rewind'), settings }
  const files = createFileHistory(ctx, options)
  const run = createRewind(ctx, { ...options, files })
  ctx.sessionTitle.rename(agent.session, 'Example')
  localAddTurn(agent.session, 1)
  localAddTurn(agent.session, 2, true)
  await ctx.sessions.flush(agent.session)
  await ctx.workspaceRegistry.pinSession(agent.id)
  return { run, agent, files }
}
const eventHash = events => {
  const hash = createHash('sha256')
  for (const event of events) hash.update(JSON.stringify(event)).update('\n')
  return hash.digest('hex')
}
const journalBase = (sourceCreated, target, created, atSeq) => ({
  version: 1, source: 'source', sourceCreated, target, created,
  reservedAt: Date.now(), atSeq,
})

function tempFolder(t, prefix) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  t.after(() => {
    assert.equal(dirname(base), realpathSync(tmpdir()))
    assert.ok(basename(base).startsWith(prefix))
    chmodSync(base, 0o700)
    rmSync(base, { recursive: true, force: true })
  })
  return base
}

// Lightweight local provider for driving real createFileHistory in any runtime.
function simpleFs(cwd) {
  const stat = ({ targetKey }) => {
    const info = statSync(targetKey, { throwIfNoEntry: false, bigint: true })
    if (info) return { type: 'file', version: `${info.ino}:${info.ctimeNs}:${info.size}` }
  }
  return {
    resolve: path => ({ displayPath: path, targetKey: existsSync(path) ? realpathSync(path) : path }),
    processPath: target => target.targetKey,
    stat,
    readBytes: target => readFileSync(target.targetKey),
    writeBytes(target, data, expected) {
      assert.equal(expected.version, stat(target)?.version)
      writeFileSync(target.targetKey, data, { flag: expected.kind === 'createIfAbsent' ? 'wx' : 'w' })
      return stat(target)
    },
    deleteFile(target, expected) {
      assert.equal(expected.version, stat(target).version)
      unlinkSync(target.targetKey)
    },
  }
}

function rewindUnitFixture(t, { autoSettle = true, beforeStartup } = {}) {
  // t.after runs in registration order. Close SQLite before removing the folder on Windows.
  let closeHistory
  t.after(async () => { await closeHistory?.() })
  const base = tempFolder(t, 'rewind-pf-')
  const cwd = join(base, 'work')
  mkdirSync(cwd)
  const fs = simpleFs(cwd)
  const hooks = new Map()
  const services = { workspaceRegistry: { archivedSessionIds: [], list: () => [] } }
  const events = []
  for (const turn of [1, 2]) {
    const push = (type, data) => events.push({ type, seq: events.length, time: 1, data })
    push('turn/start', { turn })
    push('step/start', { turn, step: 1 })
    push('user/message', { role: 'user', id: `input-${turn}`, content: [{ type: 'text', text: `m${turn}` }], source: { kind: 'user' } })
    push('assistant/message', { turn, step: 1, message: { role: 'assistant', id: `reply-${turn}`, content: [{ type: 'text', text: `r${turn}` }], source: { kind: 'model', provider: 'p', model: 'm' } } })
    push('step/end', { turn, step: 1 })
    push('turn/end', { turn, reason: { kind: 'completed' } })
  }
  const session = { id: 'main', header: { id: 'main', cwd, createdAt: 1000 }, seq: 30, readEvents: async () => events }
  const agent = { id: 'main', session, status: 'idle', phase: { kind: 'idle' }, inbox: { hasPending: false, nextTurn: [], nextStep: [] } }
  services.agents = new Map([['main', agent]])
  services.sessions = new Map([['main', session]])
  const jobList = [{ id: 'job-1', owner: 'main', status: 'running', label: 'dev server', cancelCalls: 0 }]
  const waitCalls = []
  services.jobs = {
    list: owner => jobList.filter(job => job.owner === owner),
    kill(id, caller, reason) {
      const job = jobList.find(item => item.id === id)
      assert.equal(caller, job.owner)
      assert.equal(reason, 'session stopped')
      job.cancelCalls++
      job.status = 'stopping'
      if (autoSettle) {
        events.push({ type: 'job/settled', seq: events.length, time: 2, data: { id: job.id } })
        session.seq++
        job.status = 'killed'
        job.finish?.('killed')
      }
    },
    wait(id, timeoutMs, caller, signal) {
      waitCalls.push({ id, timeoutMs, caller, signal })
      const job = jobList.find(item => item.id === id)
      if (['completed', 'killed', 'failed'].includes(job.status)) return Promise.resolve({ id, status: job.status })
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(Object.assign(new Error('wait aborted'), { name: 'AbortError' }))
        job.finish = status => {
          signal?.removeEventListener('abort', onAbort)
          job.status = status
          resolve({ id, status })
        }
        if (signal?.aborted) onAbort()
        else signal?.addEventListener('abort', onAbort, { once: true })
      })
    },
  }
  const counters = { stopJobsCalls: 0 }
  const ctx = {
    fs,
    sessions: services.sessions,
    get: key => services[key],
    on: (name, fn) => hooks.set(name, fn),
    effect: fn => { closeHistory = fn() },
    waterfall: async (name, payload, next) => {
      const rest = await next()
      if (name !== 'workspace/session-activity') return rest
      const running = jobList.filter(job => job.owner === payload.sessionId && (job.status === 'running' || job.status === 'stopping'))
      return [...(running.length ? [{ kind: 'job', items: running.map(job => ({ id: job.id, label: job.label })) }] : []), ...rest]
    },
  }
  const settings = () => ({ enabled: true, showButton: true, refill: true, trackFiles: true })
  const files = createFileHistory(ctx, { root: join(base, 'private'), settings })
  const historyReplaceSession = { calls: [] }
  beforeStartup?.(join(base, 'swaps'), services)
  const run = createRewind(ctx, {
    settings, files, root: join(base, 'swaps'),
    ops: {
      canReplace: async () => true,
      stopJobs: async (context, id, signal) => {
        counters.stopJobsCalls++
        return stopJobs(context, id, signal)
      },
      replaceSession: async (_context, args) => {
        historyReplaceSession.calls.push(args)
        if (historyReplaceSession.impl) return historyReplaceSession.impl(args)
        if (args.restore) {
          const tx = await args.restore()
          await tx.commit()
        }
        return { sessionId: 'replacement' }
      },
    },
  })
  const mutate = async (name, text, { external = false } = {}) => {
    if (external) { writeFileSync(join(cwd, name), text); return }
    const target = await fs.resolve(join(cwd, name))
    const info = await fs.stat(target)
    const verb = text === null ? 'delete' : info ? 'edit' : 'write'
    const guard = info ? { version: info.version } : { kind: 'createIfAbsent' }
    const actor = { agent, name: 'write' }
    await hooks.get(`fs/${verb}-intent`)(target, actor, () => guard)
    let observation = { kind: 'absent' }
    if (text === null) await fs.deleteFile(target, guard)
    else {
      const result = await fs.writeBytes(target, Buffer.from(text), info ? { kind: 'replaceIfVersion', ...guard } : guard)
      observation = { kind: 'present', version: result.version }
    }
    hooks.get('fs/observed')(target, observation, actor)
    session.seq++
    await hooks.get('tools/post-execute')(actor, {}, () => undefined)
  }
  return { base, cwd, fs, session, agent, events, jobList, waitCalls, services, counters,
    historyReplaceSession, files, run, mutate }
}

for (const scenario of [
  { name: '沙箱 read-only', code: 'files-unavailable' },
  { name: 'preview 后外部修改导致 files-stale', code: 'files-stale' },
  { name: '未跳过 files-conflict', code: 'files-conflict' },
  { name: '跳过全部冲突后无可恢复项 files-unavailable', code: 'files-unavailable' },
]) {
  test(`#8 文件预检拦截（${scenario.name}）时绝不调用 stopJobs，后台任务与日志保留`, async t => {
    const f = rewindUnitFixture(t)
    if (scenario.code !== 'files-unavailable' || scenario.name.startsWith('跳过')) {
      if (scenario.code === 'files-conflict' || scenario.name.startsWith('跳过')) {
        await f.mutate('a.txt', 'one')
        writeFileSync(join(f.cwd, 'a.txt'), 'external')
        await f.mutate('a.txt', 'two')
      } else await f.mutate('a.txt', 'changed')
    } else await f.mutate('a.txt', 'changed')
    const { preview } = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
    if (scenario.code === 'files-stale') writeFileSync(join(f.cwd, 'a.txt'), 'changed after preview')
    if (scenario.name.startsWith('沙箱')) f.services.sandboxPolicy = { resolve: () => ({ mode: 'read-only' }) }
    const skipConflicts = scenario.name.startsWith('跳过') ? true : undefined
    const eventsBefore = f.events.length
    await assert.rejects(f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1',
      mode: 'both', token: preview.token, skipConflicts }), { code: scenario.code })
    assert.equal(f.counters.stopJobsCalls, 0)
    assert.equal(f.jobList[0].status, 'running')
    assert.equal(f.jobList[0].cancelCalls, 0)
    assert.equal(f.events.length, eventsBefore)
    assert.equal(f.events.some(event => event.type === 'job/settled'), false)
    assert.equal(f.historyReplaceSession.calls.length, 0)
    assert.equal(f.jobList[0] && f.services.jobs.list('main').length, 1)
  })
}

test('#8 mode: conversation 不受只读沙箱或文件冲突误拦，正常停止后台任务并完成回溯', async t => {
  const f = rewindUnitFixture(t)
  await f.mutate('a.txt', 'one')
  writeFileSync(join(f.cwd, 'a.txt'), 'external')
  await f.mutate('a.txt', 'two')
  f.services.sandboxPolicy = { resolve: () => ({ mode: 'read-only' }) }
  const { preview } = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  const result = await f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1', mode: 'conversation', token: preview.token })
  assert.equal(result.sessionId, 'replacement')
  assert.equal(f.counters.stopJobsCalls, 1)
  assert.equal(f.jobList[0].status, 'killed')
  assert.equal(f.events.filter(event => event.type === 'job/settled').length, 1)
  assert.equal(f.historyReplaceSession.calls.length, 1)
  assert.equal(f.historyReplaceSession.calls[0].restore, undefined)
})

test('#8 mode: both 预检通过后正常恢复文件并停止后台任务；预检后 signal abort 则不停止任务', async t => {
  const f = rewindUnitFixture(t)
  await f.mutate('created.txt', 'from tool')
  const { preview } = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  const result = await f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1', mode: 'both', token: preview.token })
  assert.equal(result.sessionId, 'replacement')
  assert.equal(existsSync(join(f.cwd, 'created.txt')), false)
  assert.equal(f.counters.stopJobsCalls, 1)
  assert.equal(f.jobList[0].status, 'killed')

  const aborted = rewindUnitFixture(t)
  await aborted.mutate('a.txt', 'tracked')
  const first = await aborted.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  const controller = new AbortController()
  const realPreflight = aborted.files.preflight.bind(aborted.files)
  aborted.files.preflight = async (...args) => { await realPreflight(...args); controller.abort() }
  await assert.rejects(aborted.run({ action: 'apply', sessionId: 'main', messageId: 'input-1',
    mode: 'both', token: first.preview.token }, controller.signal), { name: 'AbortError' })
  assert.equal(aborted.counters.stopJobsCalls, 0)
  assert.equal(aborted.jobList[0].cancelCalls, 0)
  assert.equal(aborted.jobList[0].status, 'running')
  assert.equal(aborted.events.some(event => event.type === 'job/settled'), false)
})

test('#8 请求进入时 signal 已取消则不调用 stopJobs', async t => {
  const f = rewindUnitFixture(t)
  await f.mutate('a.txt', 'tracked')
  const { preview } = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1', mode: 'both', token: preview.token }, controller.signal), { name: 'AbortError' })
  assert.equal(f.counters.stopJobsCalls, 0)
  assert.equal(f.jobList[0].cancelCalls, 0)
  assert.equal(f.jobList[0].status, 'running')
})

test('#11 stopJobs 并行发起全部 jobs.wait 并传入 signal，总等待上限约 30s 而非 N×30s', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sessionId = 'main'
  const controller = new AbortController()
  const calls = []
  const killed = []
  const jobs = {
    list: () => [
      ...Array.from({ length: 5 }, (_, i) => ({ id: `job-${i}`, owner: sessionId, status: 'running' })),
      { id: 'other-owner', owner: 'someone-else', status: 'running' },
      { id: 'done-job', owner: sessionId, status: 'completed' },
    ],
    kill: (id, caller, reason) => killed.push([id, caller, reason]),
    wait: (id, timeoutMs, caller, signal) => {
      calls.push({ id, timeoutMs, caller, signal })
      return new Promise(resolve => setTimeout(() => resolve({ id, status: 'running' }), timeoutMs))
    },
  }
  let busyAfterTimeout = 0
  const ctx = {
    get: key => key === 'jobs' ? jobs : undefined,
    waterfall: async () => { busyAfterTimeout++; return [] },
  }
  let settled = false
  const pending = stopJobs(ctx, sessionId, controller.signal).then(() => { settled = true })
  await new Promise(setImmediate)
  assert.equal(calls.length, 5, '所有 running job 的 wait 必须同步并行发起')
  assert.deepEqual(killed, calls.map(({ id }) => [id, sessionId, 'session stopped']))
  for (const call of calls) {
    assert.equal(call.timeoutMs, 30_000)
    assert.equal(call.caller, sessionId)
    assert.equal(call.signal, controller.signal)
  }
  t.mock.timers.tick(29_999)
  await Promise.resolve()
  assert.equal(settled, false)
  t.mock.timers.tick(1)
  await pending
  assert.equal(settled, true, '30s 后所有并行 wait 同时超时返回，而非 5×30s')
  assert.equal(busyAfterTimeout, 1)
})

test('#11 外部 signal abort 立即打断 stopJobs（后台任务不响应 cancel）并释放全局 working 锁', async t => {
  const f = rewindUnitFixture(t, { autoSettle: false })
  const { preview } = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  f.jobList.push({ id: 'job-2', owner: 'main', status: 'running', label: 'second', cancelCalls: 0 })
  const controller = new AbortController()
  const applying = f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1',
    mode: 'conversation', token: preview.token }, controller.signal)
  const guard = setTimeout(() => controller.abort(), 2_000)
  // Give stopJobs a tick to cancel the jobs and enter jobs.wait.
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(f.jobList.filter(job => job.status === 'running' || job.status === 'stopping').length, 2)
  const began = Date.now()
  controller.abort()
  await assert.rejects(applying, error => error?.name === 'AbortError' && error?.code !== 'busy')
  clearTimeout(guard)
  assert.ok(Date.now() - began < 1_000, 'abort 后 stopJobs 必须立即拒绝而不是继续等待 30s')
  assert.equal(f.counters.stopJobsCalls, 1)

  // The global working flag must already be released: a new preview is not busy.
  const nextPreview = await f.run({ action: 'preview', sessionId: 'main', messageId: 'input-1' })
  assert.ok(nextPreview.preview.token)
  // Once jobs settle, an apply on the same unlocked coordinator succeeds.
  for (const job of f.jobList) job.finish?.('killed')
  const after = await f.run({ action: 'apply', sessionId: 'main', messageId: 'input-1',
    mode: 'conversation', token: nextPreview.preview.token })
  assert.equal(after.sessionId, 'replacement')
})

test('#11 后台任务 30s 超时后仍在运行则报 busy 而不是继续回溯', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sessionId = 'main'
  let waited = 0
  const jobs = {
    list: () => [{ id: 'stubborn', owner: sessionId, status: 'running' }],
    kill: () => {},
    wait: () => { waited++; return new Promise(resolve => setTimeout(() => resolve({ status: 'running' }), 30_000)) },
  }
  const ctx = {
    get: key => key === 'jobs' ? jobs : undefined,
    waterfall: async () => [{ kind: 'job', items: [{ id: 'stubborn', label: 'still running' }] }],
  }
  const pending = assert.rejects(stopJobs(ctx, sessionId), { code: 'busy' })
  await new Promise(setImmediate)
  t.mock.timers.tick(30_000)
  await pending
  assert.equal(waited, 1)
})

function pendingRecovery(t, failures) {
  const target = `rewind-tmp-${randomUUID()}`
  const stats = { attempts: 0, unpinned: [] }
  const f = rewindUnitFixture(t, { beforeStartup(root, services) {
    mkdirSync(root)
    writeFileSync(join(root, `swap-${target}.json`), JSON.stringify({
      ...journalBase(1000, target, Date.now(), 0), state: 'reserved', seedLength: 0, seedFingerprint: eventHash([]),
    }))
    services.workspaceRegistry.unpinSession = async id => { stats.unpinned.push(id) }
    services.sessionPersistence = { async stat(id) {
      if (id === target) return
      assert.equal(id, 'source')
      if (++stats.attempts <= failures) throw Error('temporary I/O failure')
      return { header: { id, createdAt: 1000 } }
    } }
  } })
  const input = { action: 'preview', sessionId: 'main', messageId: 'input-1' }
  return { ...f, input, stats, target }
}

test('#51 首次恢复失败单独提示，重开预览只重试一次，成功后不重复恢复', async t => {
  const f = pendingRecovery(t, 1)
  const response = await route(f.run).fetch(new Request('http://localhost/api/rewind-silicon-based', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-rewind': '1' }, body: JSON.stringify(f.input),
  }))
  assert.equal(response.status, 409)
  assert.deepEqual(await response.json(), { ok: false, code: 'recoveryPending' })
  assert.equal(f.stats.attempts, 1)
  await assert.rejects(f.run(f.input, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(f.stats.attempts, 1)
  const retry = f.run(f.input)
  await assert.rejects(f.run(f.input), { code: 'busy' })
  assert.ok((await retry).preview.token)
  assert.ok((await f.run(f.input)).preview.token)
  assert.deepEqual(f.stats, { attempts: 2, unpinned: [f.target] })
  assert.equal(f.counters.stopJobsCalls, 0)
  assert.equal(f.historyReplaceSession.calls.length, 0)
})

test('#51 持续故障阻止预览，保留恢复记录，不执行回溯', async t => {
  const f = pendingRecovery(t, Infinity)
  for (let attempt = 1; attempt <= 3; attempt++) {
    await assert.rejects(f.run(f.input), { code: 'recoveryPending' })
    assert.equal(f.stats.attempts, attempt)
  }
  delete f.services.sessionPersistence
  await assert.rejects(f.run(f.input), { code: 'recoveryPending' })
  assert.deepEqual(readdirSync(join(f.base, 'swaps')), [`swap-${f.target}.json`])
  assert.deepEqual(f.stats.unpinned, [])
  assert.equal(f.counters.stopJobsCalls, 0)
  assert.equal(f.historyReplaceSession.calls.length, 0)
})

function unitRecoverCtx({ snapshots = {}, sessions = new Map(), agents = new Map() } = {}) {
  const opened = []
  const cacheDeleted = []
  const workspaces = []
  const ctx = {
    get: key => ({
      sessionPersistence: {
        stat: async id => snapshots[id],
        open: async () => { opened.push('persistence.open'); throw Error('must not erase unowned session') },
      },
      sessions,
      agents,
      workspaceRegistry: { list: () => workspaces, unpinSession: async () => {} },
      sessionProjectionCache: { table: { delete: async id => { cacheDeleted.push(id) } } },
      sessionData: { open: async id => { opened.push(id); throw Error('unexpected sessionData.open') } },
    })[key],
  }
  return { ctx, opened, cacheDeleted }
}

test('#12 recover 隔离损坏/结构非法 journal，清理残留 .tmp，绝不误删普通会话', async t => {
  const root = tempFolder(t, 'rewind-recover-')
  const goodTarget = `rewind-tmp-${randomUUID()}`
  const userTarget = `rewind-tmp-${randomUUID()}`
  const created = Date.now()
  const corruptName = `swap-rewind-tmp-${randomUUID()}.json`
  const nonTmpName = 'swap-session-not-ours.json'
  writeFileSync(join(root, corruptName), '{"version":1,"source":')
  writeFileSync(join(root, nonTmpName), JSON.stringify({ version: 1, state: 'staged',
    ...journalBase(1000, 'session-normal-user', created, 1), fingerprint: '0'.repeat(64) }))
  writeFileSync(join(root, `swap-${goodTarget}.json`), 'not json either')
  writeFileSync(join(root, `swap-${goodTarget}.json.123.abc.tmp`), '{"partial":')
  writeFileSync(join(root, '.stray.1.xyz.tmp'), 'partial')
  writeFileSync(join(root, 'keep.sqlite'), 'untouched')

  // A valid-looking staged journal pointing at a session that is NOT our rewind copy
  // (wrong createdAt / missing rewind origin) must never trigger deletion.
  const mismatchedName = `swap-${userTarget}.json`
  writeFileSync(join(root, mismatchedName), JSON.stringify({ ...journalBase(1000, userTarget, created, 1),
    state: 'staged', fingerprint: eventHash([{ type: 'turn/start' }]) }))
  const userSession = { id: 'source', header: { id: 'source', createdAt: 1000 } }
  const { ctx, opened } = unitRecoverCtx({ snapshots: {
    source: { header: userSession.header },
    [userTarget]: { header: { id: userTarget, createdAt: created + 1, origin: 'rewind' } },
  } })

  await recover(ctx, { rewind: async () => { throw Error('must not finish from corrupt journal') } }, root)
  const names = readdirSync(root)
  assert.equal(names.includes(corruptName), false)
  assert.equal(names.includes(`swap-${goodTarget}.json`), false)
  assert.equal(names.includes(nonTmpName), false)
  assert.ok(names.filter(name => name.includes('.corrupt-')).length >= 3, '损坏与非法 journal 必须改名隔离而非永久留在原位')
  assert.equal(names.some(name => name.endsWith('.tmp')), false, '.tmp 残留必须被清理')
  assert.equal(names.includes('keep.sqlite'), true)
  assert.ok(names.includes(mismatchedName), '归属校验不匹配的有效结构 journal 保留且不误删')
  assert.deepEqual(opened, [], '绝不打开或擦除非本插件创建的会话日志')
})

test('#12 recover 对未创建成功的 reserved journal 直接清理 journal，对归属不符的 target 不动', async t => {
  const root = tempFolder(t, 'rewind-reserved-')
  const missingTarget = `rewind-tmp-${randomUUID()}`
  const created = Date.now()
  writeFileSync(join(root, `swap-${missingTarget}.json`), JSON.stringify({ ...journalBase(1000, missingTarget, created, 1),
    state: 'reserved', seedLength: 1, seedFingerprint: 'a'.repeat(64) }))
  const { ctx, opened } = unitRecoverCtx({ snapshots: { source: { header: { id: 'source', createdAt: 1000 } } } })
  await recover(ctx, {}, root)
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(opened, [])
})

// ---- 以下需要真实 DSH 运行时 ----
test('#12 候选会话写 journal 阶段失败：原子 journal 无半截文件、无孤儿 target 残留', { skip: runtimeSkip }, () => withRuntime(async runtime => {
  const { ctx, root, workspace } = runtime
  const { run, agent } = await runtimeSetup(runtime)
  const folder = join(root, 'rewind')
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })

  const sessionData = ctx.sessionData
  const originalCreate = sessionData.create.bind(sessionData)
  let createdId, targetSnapshot
  // Inject a real rename/open failure only for the staged journal update, then
  // restore directory permissions during data.close() so normal rollback can run.
  sessionData.create = async (id, ...rest) => {
    const handle = await originalCreate(id, ...rest)
    createdId = id
    chmodSync(folder, 0o500)
    const originalClose = handle.close.bind(handle)
    handle.close = async () => {
      chmodSync(folder, 0o700)
      return originalClose()
    }
    return handle
  }
  try {
    await assert.rejects(run({ ...input, action: 'apply', mode: 'conversation', token: preview.token }))
  } finally {
    chmodSync(folder, 0o700)
    sessionData.create = originalCreate
  }
  assert.ok(createdId && isTemporaryTarget(createdId), '候选 target 使用了专属临时前缀')
  targetSnapshot = await ctx.sessionPersistence.stat(createdId)
  assert.equal(targetSnapshot, undefined, '写 staged journal 失败后候选会话不得成为孤儿残留')
  assert.deepEqual(workspace.sessionIds, ['source'])
  assert.ok(await ctx.sessionPersistence.stat(agent.id), '原会话日志完整保留')
  const leftovers = readdirSync(folder).filter(name => name.endsWith('.json') || name.endsWith('.tmp'))
  assert.deepEqual(leftovers, [], '失败路径不得留下无主的最终 journal 或半截 tmp 文件')
}))

test('#12 recover 认领 reserved 状态残留的 target，但绝不删除仍在 sessions 中打开的会话', { skip: runtimeSkip }, () => withRuntime(async runtime => {
  const { ctx, root } = runtime
  const { files, agent } = await runtimeSetup(runtime)
  const folder = join(root, 'rewind')
  mkdirSync(folder, { recursive: true })
  const sourceCreated = agent.session.header.createdAt
  const sourceEvents = await agent.session.readEvents()
  const point = locate(sourceEvents, 'input-2')
  const seed = retainedSeed(sourceEvents, point)

  // Case 1: reserved journal + persisted target (crashed before staged update), target NOT open.
  const orphanId = `rewind-tmp-${randomUUID()}`
  const orphanCreated = Date.now()
  const data = await ctx.sessionData.create(orphanId, { cwd: agent.session.header.cwd, createdAt: orphanCreated, origin: 'rewind', isSeeded: false },
    { seed, inheritedEventCount: 0 })
  await data.flush()
  await data.close()
  assert.ok(await ctx.sessionPersistence.stat(orphanId))
  const reservedPath = join(folder, `swap-${orphanId}.json`)
  writeFileSync(reservedPath, JSON.stringify({ ...journalBase(sourceCreated, orphanId, orphanCreated, 0),
    source: agent.id, state: 'reserved', seedLength: seed.length, seedFingerprint: eventHash(seed) }))

  // Case 2: corrupt journal + real user session must leave that session intact.
  const normalId = `rewind-tmp-${randomUUID()}`
  const normalCreated = Date.now()
  const normalData = await ctx.sessionData.create(normalId, { cwd: agent.session.header.cwd, createdAt: normalCreated, isSeeded: false },
    { seed, inheritedEventCount: 0 })
  await normalData.flush()
  await normalData.close()
  writeFileSync(join(folder, `swap-${normalId}.json`), '{"corrupted":')
  writeFileSync(join(folder, 'orphan.tmp'), 'partial json')
  // Case 3: reserved journal for a target that never reached sessionData.create.
  const neverCreatedId = `rewind-tmp-${randomUUID()}`
  writeFileSync(join(folder, `swap-${neverCreatedId}.json`), JSON.stringify({ ...journalBase(sourceCreated, neverCreatedId, orphanCreated, 0),
    source: agent.id, state: 'reserved', seedLength: seed.length, seedFingerprint: eventHash(seed) }))

  await recover(ctx, files, folder)
  assert.equal(await ctx.sessionPersistence.stat(orphanId), undefined, 'reserved 残留临时会话已被清理')
  assert.equal(existsSync(reservedPath), false)
  assert.ok(await ctx.sessionPersistence.stat(normalId), '损坏 journal 对应的真实会话不被误删')
  assert.equal(await ctx.sessionPersistence.stat(neverCreatedId), undefined)
  assert.equal(readdirSync(folder).filter(name => name.endsWith('.json') || name.endsWith('.tmp')).length, 0)

  // Case 4: an OPEN reserved target must not be erased while open in sessions.
  const openId = `rewind-tmp-${randomUUID()}`
  const openCreated = Date.now()
  const openData = await ctx.sessionData.create(openId, { cwd: agent.session.header.cwd, createdAt: openCreated, origin: 'rewind', isSeeded: false },
    { seed, inheritedEventCount: 0 })
  await openData.flush()
  await openData.close()
  const { agent: openAgent } = await ctx.sessionController.resolveAgent(openId)
  assert.ok(ctx.sessions.get(openId))
  const openPath = join(folder, `swap-${openId}.json`)
  writeFileSync(openPath, JSON.stringify({ ...journalBase(sourceCreated, openId, openCreated, 0),
    source: agent.id, state: 'reserved', seedLength: seed.length, seedFingerprint: eventHash(seed) }))
  await recover(ctx, files, folder)
  assert.ok(await ctx.sessionPersistence.stat(openId), '打开的会话不得被 recover 删除')
  assert.equal(existsSync(openPath), true)
  await findDisposer(ctx, openAgent)()
  await recover(ctx, files, folder)
  assert.equal(await ctx.sessionPersistence.stat(openId), undefined, '关闭后 reserved 临时会话可被安全回收')
  assert.equal(existsSync(openPath), false)
}))

test('#12 正常回溯全程原子发布 staged journal，结束后无 tmp/journal 残留', { skip: runtimeSkip }, () => withRuntime(async runtime => {
  const { ctx, root, workspace } = runtime
  const { run, agent } = await runtimeSetup(runtime)
  const folder = join(root, 'rewind')
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  const seen = []
  const stop = ctx.on('workspace/session-activity', async ({ sessionId }, next) => {
    if (sessionId !== agent.id && isTemporaryTarget(sessionId)) {
      const names = readdirSync(folder)
      assert.equal(names.some(name => name.endsWith('.tmp')), false, 'staging 完成后目录中不应再有 tmp 文件')
      const journalName = names.find(name => name === `swap-${sessionId}.json`)
      assert.ok(journalName)
      const stat = statSync(join(folder, journalName))
      if (process.platform !== 'win32') assert.equal(stat.mode & 0o777, 0o600)
      const record = JSON.parse(readFileSync(join(folder, journalName), 'utf8'))
      seen.push(record)
    }
    return next()
  })
  try {
    const result = await run({ ...input, action: 'apply', mode: 'conversation', token: preview.token })
    assert.ok(isTemporaryTarget(result.sessionId))
    assert.equal(seen.length, 1)
    assert.equal(seen[0].state, 'staged')
    assert.equal(seen[0].origin, undefined)
    assert.equal(seen[0].source, agent.id)
    assert.deepEqual(workspace.sessionIds, [result.sessionId])
    const committed = await ctx.sessionPersistence.stat(result.sessionId)
    assert.equal(committed.header.origin, 'rewind')
    assert.equal(committed.header.createdAt, seen[0].created)
    assert.equal(readdirSync(folder).some(name => name.startsWith('swap-') || name.endsWith('.tmp')), false)
  } finally { await stop() }
}))

test('#8 真机后台任务：文件预检失败时 job 仍在运行，修复条件后回溯正常停止 job', { skip: runtimeSkip }, () => withRuntime(async runtime => {
  const { ctx, cwd, mount } = runtime
  await mount('jobs-local', {})
  await mount('fs-local', { cwd, diffBasisMaxBytes: 65536 })
  const { run, agent } = await runtimeSetup(runtime)
  ctx.jobs.attachController('test')
  let settle
  const outcome = new Promise(resolve => { settle = resolve })
  ctx.jobs.start({
    kind: 'bash', label: 'long dev task', owner: agent.id,
    run: () => ({ cancel: () => settle({ status: 'killed' }), done: outcome }),
  })
  const actor = { agent, name: 'write' }
  const target = await ctx.fs.resolve(join(cwd, 'tracked.txt'))
  const guard = await ctx.waterfall('fs/write-intent', target, actor, () => ({ kind: 'createIfAbsent' }))
  const written = await ctx.fs.writeBytes(target, Buffer.from('tool bytes'), guard)
  ctx.emit('fs/observed', target, { kind: 'present', version: written.version }, actor)
  const input = { sessionId: agent.id, messageId: 'input-2' }
  const { preview } = await run({ ...input, action: 'preview' })
  assert.ok(preview.jobs.length === 1 && preview.files.length === 1)
  ctx.provide('sandboxPolicy')
  ctx.set('sandboxPolicy', { resolve: () => ({ mode: 'read-only' }) })
  await assert.rejects(run({ ...input, action: 'apply', mode: 'both', token: preview.token }), { code: 'files-unavailable' })
  assert.equal(ctx.jobs.list(agent.id)[0].status, 'running')
  assert.equal((await agent.session.readEvents()).some(event => event.type === 'job/settled'), false)

  const { preview: fresh } = await run({ ...input, action: 'preview' })
  const result = await run({ ...input, action: 'apply', mode: 'conversation', token: fresh.token })
  assert.ok(result.sessionId)
  assert.equal(ctx.jobs.list(agent.id).length, 0)
}))
}
