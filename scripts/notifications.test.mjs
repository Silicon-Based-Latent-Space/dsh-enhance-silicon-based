/**
 * notifications 插件测试: 设置、通知文案、跨平台命令构造、事件观察与生命周期。
 * 运行: node --test scripts/notifications.test.mjs
 *
 * 用例索引（15，供快速定位）：
 *   1. 默认开关与实时 Host Config 读取
 *   2. 授权、选择、完成与出错文案只含本地展示文本
 *   3. 三个平台的系统通知命令构造与文本转义
 *   4. 通知器吞掉发送失败并且只警告一次
 *   5. 审批/选择请求在等待期内才通知，且不改变 waterfall 结果
 *   6. 完成通知依据顶层会话的 turn/end 结果与最后一条助手文本
 *   7. 子智能体、取消、关闭的开关与卸载都不会产生通知
 *   8. 真实 Cordis waterfall 中 prepend 观察者先于会认领请求的应答者运行
 *   9. 客户端在顶部注册通知标签页、五个开关和声音下拉框
 *  10. Host apply 把观察器与聚焦路由挂到当前插件生命周期
 *  11. 聚焦报告在本进程内生效并随时间失效，路由只接受规范请求
 *  12. 客户端聚焦上报在未聚焦时继续心跳，并始终使用 keepalive
 *  13. 自动续跑的目标只在真正停下时通知，中途每一轮不算完成
 *  14. 输出达到上限或用户消息被拦截时提示任务已停止
 *  15. Windows PowerShell 把任意通知文本当作数据载入，不执行其中的命令
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import {
  approvalNotice, cleanText, completionNotice, contentText, errorNotice,
  localizedText, questionNotice, stoppedNotice,
} from '../packages/notifications-silicon-based/host/content.js'
import {
  buildNotificationCommand, buildSiliconSoundCommand, buildTerminalNotifierCommand,
  createNotifier, findTerminalNotifier, normalizeSound,
} from '../packages/notifications-silicon-based/host/notify.js'
import { createFocusReporter, FOCUS_PATH } from '../packages/notifications-silicon-based/host/focus.js'
import { installNotificationObservers } from '../packages/notifications-silicon-based/host/observe.js'
import { Config, readSettings } from '../packages/notifications-silicon-based/host/settings.js'
import * as plugin from '../packages/notifications-silicon-based/index.js'
import { installFocusReporter } from '../packages/notifications-silicon-based/src/focus.js'

const allOn = { enabled: true, completed: true, input: true, errors: true, whenFocused: false, sound: 'system' }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function createBus({ services = {} } = {}) {
  const handlers = new Map()
  const warnings = []
  return {
    handlers,
    warnings,
    on(name, listener, options) {
      const list = handlers.get(name) ?? []
      if (options?.prepend) list.unshift(listener)
      else list.push(listener)
      handlers.set(name, list)
      return () => {
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
      }
    },
    emit(name, ...args) {
      for (const listener of [...(handlers.get(name) ?? [])]) listener(...args)
    },
    get(name) { return services[name] },
    logger: { warn(...args) { warnings.push(args) } },
  }
}

/** Cordis waterfall semantics: a listener that does not call next() claims the request. */
function runWaterfall(bus, name, request, terminal) {
  const hooks = [...(bus.handlers.get(name) ?? [])]
  let index = 0
  const next = () => {
    const hook = hooks[index++]
    if (!hook) return Promise.resolve(terminal)
    return hook(request, next)
  }
  return next()
}

function fixture(options = {}) {
  const bus = createBus(options)
  const notices = []
  const settings = { ...allOn, ...options.settings }
  const dispose = installNotificationObservers(bus, {
    notify(notice) { notices.push(notice); return Promise.resolve(true) },
    readSettings: () => settings,
    isWindowFocused: options.isWindowFocused ?? (() => false),
    logger: bus.logger,
    delayMs: options.delayMs ?? 5,
  })
  return { bus, notices, settings, dispose }
}

function session(origin) {
  return {
    id: 'session-12345678',
    header: origin === undefined ? {} : { origin },
  }
}

const decodeScript = command => Buffer.from(command.args.at(-1), 'base64').toString('utf16le')
const embeddedTexts = script => [...script.matchAll(/FromBase64String\('([A-Za-z0-9+/=]*)'\)/g)]
  .map(([, data]) => Buffer.from(data, 'base64').toString('utf8'))

test('1. 默认开关与实时 Host Config 读取', () => {
  assert.deepEqual(readSettings(undefined), allOn)
  assert.deepEqual(readSettings(Config({})), allOn)
  assert.deepEqual(readSettings(Config({ enabled: false, whenFocused: true, sound: 'silicon' })), {
    ...allOn, enabled: false, whenFocused: true, sound: 'silicon',
  })
  // A Schemastery volatile field is an object with get(); reading it live sees updates.
  const config = Config({ completed: false })
  assert.equal(readSettings(config).completed, false)
  assert.equal(normalizeSound(undefined), 'system')
  assert.equal(normalizeSound(false), 'off')
  assert.equal(normalizeSound(true), 'system')
  assert.equal(normalizeSound('silicon'), 'silicon')
})

test('2. 授权、选择、完成与出错文案只含本地展示文本', () => {
  assert.equal(cleanText('  a\n b  '), 'a b')
  assert.equal(cleanText('123456', 4), '123…')
  assert.equal(cleanText('ab😀cd', 4), 'ab😀…', '截断按字符计，不拆开 emoji')
  assert.equal(cleanText('\u001b[31mfail\u001b[0m\u0007 x\ud83d'), 'fail x')
  assert.equal(localizedText({ en: 'English', zh: '中文' }), '中文')
  assert.equal(localizedText({ en: 'English' }), 'English')
  assert.equal(localizedText(undefined), '')
  assert.equal(contentText([{ type: 'text', text: 'hello' }, { type: 'tool_use' }, { type: 'text', text: 'world' }]), 'hello\nworld')

  const approval = approvalNotice({ toolName: 'bash', reason: { zh: '需要写入文件', en: 'write' }, sessionTitle: '修复构建' })
  assert.equal(approval.title, '需要你的审批')
  assert.match(approval.body, /「修复构建」/)
  assert.match(approval.body, /bash/)
  assert.match(approval.body, /需要写入文件/)
  assert.doesNotMatch(approval.body, /English|write/)

  assert.ok(approvalNotice({ toolName: 'bash', reason: '长'.repeat(5000) }).body.length < 300)
  assert.deepEqual(stoppedNotice({ sessionTitle: '迁移', message: '已停下' }), {
    title: '任务已停止', body: '「迁移」\n已停下',
  })

  const question = questionNotice({
    questions: [
      { question: '使用哪个数据库？', intent: { display: { question: { zh: '选一个数据库', en: 'Pick a database' } } } },
      { question: '第二个问题' },
    ],
    sessionTitle: '迁移',
  })
  assert.equal(question.title, '需要你的选择')
  assert.match(question.body, /选一个数据库/)
  assert.match(question.body, /另有 1 个问题/)

  assert.deepEqual(completionNotice({ sessionTitle: '修复构建', summary: '已通过测试。' }), {
    title: '任务完成', body: '「修复构建」',
  })
  assert.deepEqual(errorNotice({ sessionTitle: '修复构建', message: 'boom' }), {
    title: '任务出错', body: '「修复构建」\nboom',
  })
})

test('3. 三个平台的系统通知命令构造与文本转义', () => {
  const notice = { title: '需要你的审批', body: '「会话」\n工具 bash', sound: 'system' }
  const mac = buildNotificationCommand('darwin', notice)
  assert.equal(mac.command, '/usr/bin/osascript')
  assert.equal(mac.args[0], '-e')
  assert.match(mac.args[1], /display notification \(item 2 of argv\) with title \(item 1 of argv\) sound name "default"/)
  assert.deepEqual(mac.args.slice(2), [notice.title, notice.body])
  assert.doesNotMatch(buildNotificationCommand('darwin', { ...notice, sound: 'off' }).args[1], /sound name/)
  assert.doesNotMatch(buildNotificationCommand('darwin', { ...notice, sound: 'silicon' }).args[1], /sound name/)

  const macSound = buildSiliconSoundCommand('darwin')
  assert.equal(macSound.command, '/usr/bin/afplay')
  assert.ok(macSound.args[0].endsWith(join('assets', 'silicon-based.wav')))
  assert.ok(existsSync(macSound.args[0]))
  assert.equal(buildSiliconSoundCommand('linux').command, 'paplay')

  const notifier = buildTerminalNotifierCommand('/opt/homebrew/bin/terminal-notifier', notice)
  assert.equal(notifier.command, '/opt/homebrew/bin/terminal-notifier')
  assert.deepEqual(notifier.args.slice(0, 6), [
    '-title', notice.title, '-message', notice.body, '-activate', 'com.deepseek.dsh',
  ])
  assert.deepEqual(notifier.args.slice(-2), ['-sound', 'default'])
  assert.equal(buildTerminalNotifierCommand('tn', { ...notice, sound: 'off' }).args.includes('-sound'), false)
  assert.equal(buildTerminalNotifierCommand('tn', { ...notice, sound: 'silicon' }).args.includes('-sound'), false)

  const linux = buildNotificationCommand('linux', notice)
  assert.equal(linux.command, 'notify-send')
  assert.deepEqual(linux.args.slice(-2), [notice.title, notice.body])
  assert.ok(linux.args.includes('--app-name'))
  assert.deepEqual(buildNotificationCommand('linux', { title: 'A & B', body: '<html> && <a>', sound: 'off' }).args.slice(-2),
    ['A & B', '&lt;html&gt; &amp;&amp; &lt;a&gt;'])

  const win = buildNotificationCommand('win32', { title: 'A&B <x>', body: "it's fine", sound: 'off' })
  assert.equal(win.command, 'powershell.exe')
  assert.ok(win.args.includes('-EncodedCommand'))
  const script = decodeScript(win)
  const [toast] = embeddedTexts(script)
  assert.match(script, /ToastNotificationManager/)
  assert.doesNotMatch(script, /\$toast\.(?:Tag|Group)/)
  assert.match(toast, /A&amp;B &lt;x&gt;/)
  assert.match(toast, /it&apos;s fine/)
  assert.match(toast, /<audio silent="true"\/>/)
  assert.doesNotMatch(embeddedTexts(decodeScript(buildNotificationCommand('win32', notice)))[0], /<audio silent="true"\/>/)
  assert.match(embeddedTexts(decodeScript(buildNotificationCommand('win32', { ...notice, sound: 'silicon' })))[0], /<audio silent="true"\/>/)
  const winSound = decodeScript(buildSiliconSoundCommand('win32'))
  assert.match(winSound, /System\.Media\.SoundPlayer/)
  assert.deepEqual(embeddedTexts(winSound), macSound.args)
  // PowerShell ends a single-quoted string at typographic quotes too, so text never reaches the script itself.
  for (const quote of ["'", '\u2018', '\u2019', '\u201a', '\u201b']) {
    const hostile = decodeScript(buildNotificationCommand('win32', { ...notice, body: `x${quote}); Write-Output INJECTED; (${quote}` }))
    assert.doesNotMatch(hostile, /INJECTED|[\u2018-\u201b]/)
  }

  assert.equal(buildNotificationCommand('aix', notice), null)
})

test('4. 通知器吞掉发送失败并且只警告一次', async () => {
  const warnings = []
  const calls = []
  const notify = createNotifier({
    platform: 'linux',
    logger: { warn: (...args) => warnings.push(args) },
    execFile(command, args, options, callback) {
      calls.push([command, args, options])
      callback(new Error('no notify-send'))
    },
  })
  assert.equal(await notify({ title: 't', body: 'b', sound: 'off' }), false)
  assert.equal(await notify({ title: 't', body: 'b', sound: 'off' }), false)
  assert.equal(calls.length, 2)
  assert.equal(calls[0][0], 'notify-send')
  assert.equal(calls[0][2].windowsHide, true)
  assert.equal(warnings.length, 1)
  assert.match(String(warnings[0][0]), /could not show a notification/)

  const ok = createNotifier({
    platform: 'darwin',
    notifierPath: null,
    execFile(_command, _args, _options, callback) { callback(null) },
  })
  assert.equal(await ok({ title: 't', body: 'b', sound: 'system' }), true)

  const soundCalls = []
  const withSound = createNotifier({
    platform: 'darwin',
    notifierPath: null,
    execFile(command, _args, _options, callback) {
      soundCalls.push(command)
      callback(null)
    },
  })
  assert.equal(await withSound({ title: 't', body: 'b', sound: 'silicon' }), true)
  assert.deepEqual(soundCalls, ['/usr/bin/afplay', '/usr/bin/osascript'])
  assert.equal(await createNotifier({ platform: 'aix' })({ title: 't', body: 'b' }), false)

  const preferred = []
  const preferNotifier = createNotifier({
    platform: 'darwin',
    notifierPath: '/opt/homebrew/bin/terminal-notifier',
    execFile(command, args, _options, callback) {
      preferred.push([command, args])
      callback(null)
    },
  })
  assert.equal(await preferNotifier({ title: 't', body: 'b', sound: 'system' }), true)
  assert.deepEqual(preferred.map(([command]) => command), ['/opt/homebrew/bin/terminal-notifier'])
  assert.ok(preferred[0][1].includes('-activate'))
  assert.ok(preferred[0][1].includes('com.deepseek.dsh'))

  const fallbackCalls = []
  const fallbackWarnings = []
  const fallback = createNotifier({
    platform: 'darwin',
    notifierPath: '/opt/homebrew/bin/terminal-notifier',
    logger: { warn: (...args) => fallbackWarnings.push(args) },
    execFile(command, _args, _options, callback) {
      fallbackCalls.push(command)
      if (command === '/opt/homebrew/bin/terminal-notifier') callback(Object.assign(new Error('denied'), { code: 3 }))
      else callback(null)
    },
  })
  assert.equal(await fallback({ title: 't', body: 'b', sound: 'off' }), true)
  assert.deepEqual(fallbackCalls, ['/opt/homebrew/bin/terminal-notifier', '/usr/bin/osascript'])
  assert.equal(fallbackWarnings.length, 0)
  assert.equal(typeof findTerminalNotifier, 'function')
})

test('5. 审批/选择请求在等待期内才通知，且不改变 waterfall 结果', async () => {
  const { bus, notices } = fixture()
  let releaseApproval
  const pending = new Promise(resolve => { releaseApproval = resolve })
  // A later answerer claims the request without delegating to the final next().
  bus.on('approval/request', () => pending)
  const request = {
    agent: { session: session() }, toolName: 'bash', reason: '需要写入工作区',
  }
  const result = runWaterfall(bus, 'approval/request', request, 'unavailable')
  await wait(20)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].title, '需要你的审批')
  assert.match(notices[0].body, /bash/)
  assert.match(notices[0].body, /需要写入工作区/)
  assert.equal(notices[0].sound, 'system')
  releaseApproval('allowed-once')
  assert.equal(await result, 'allowed-once')
  await wait(20)
  assert.equal(notices.length, 1)

  // A request answered inside the grace period stays silent.
  const quick = fixture()
  quick.bus.on('approval/request', () => Promise.resolve('rejected'))
  assert.equal(await runWaterfall(quick.bus, 'approval/request', request, 'unavailable'), 'rejected')
  await wait(20)
  assert.equal(quick.notices.length, 0)

  const question = fixture()
  let releaseQuestion
  const pendingQuestion = new Promise(resolve => { releaseQuestion = resolve })
  question.bus.on('user-questions/request', () => pendingQuestion)
  const q = runWaterfall(question.bus, 'user-questions/request', {
    agent: { session: session() },
    questions: [{ question: '继续吗？' }],
  }, '{}')
  await wait(20)
  assert.equal(question.notices.length, 1)
  assert.equal(question.notices[0].title, '需要你的选择')
  assert.match(question.notices[0].body, /继续吗？/)
  releaseQuestion('{}')
  assert.equal(await q, '{}')
})

test('6. 完成通知依据顶层会话的 turn/end 结果与最后一条助手文本', async () => {
  const { bus, notices, settings } = fixture({ services: { sessionTitle: { get: () => ({ title: '修复构建' }) } } })
  const s = session()
  const agent = { session: s }
  bus.emit('agent/status', { agent, status: 'running' })
  bus.emit('session/event', s, { type: 'user/message', data: { content: [{ type: 'text', text: '修复构建' }], source: { kind: 'user' } } })
  bus.emit('session/event', s, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '已修复并运行测试。' }] } } })
  bus.emit('session/event', s, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  bus.emit('agent/status', { agent, status: 'idle' })
  await Promise.resolve()
  assert.equal(notices.length, 1)
  assert.equal(notices[0].title, '任务完成')
  assert.equal(notices[0].body, '「修复构建」')
  assert.doesNotMatch(notices[0].body, /已修复并运行测试。/)

  // A repeated idle without an intervening running state is not a completion.
  bus.emit('agent/status', { agent, status: 'idle' })
  await Promise.resolve()
  assert.equal(notices.length, 1)

  // An errored turn has its own switch and copy.
  bus.emit('agent/status', { agent, status: 'running' })
  bus.emit('session/event', s, { type: 'turn/end', data: { reason: { kind: 'error', error: { message: 'boom' } } } })
  bus.emit('agent/status', { agent, status: 'idle' })
  await Promise.resolve()
  assert.equal(notices.length, 2)
  assert.equal(notices[1].title, '任务出错')
  assert.match(notices[1].body, /boom/)

  settings.errors = false
  bus.emit('agent/status', { agent, status: 'running' })
  bus.emit('session/event', s, { type: 'turn/end', data: { reason: { kind: 'error', error: { message: 'boom' } } } })
  bus.emit('agent/status', { agent, status: 'idle' })
  await Promise.resolve()
  assert.equal(notices.length, 2)
})

test('7. 子智能体、取消、关闭的开关与卸载都不会产生通知', async () => {
  const sub = fixture()
  const subSession = session('subagent')
  const subAgent = { session: subSession }
  sub.bus.emit('agent/status', { agent: subAgent, status: 'running' })
  sub.bus.emit('session/event', subSession, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  sub.bus.emit('agent/status', { agent: subAgent, status: 'idle' })
  await Promise.resolve()
  assert.equal(sub.notices.length, 0)

  const aborted = fixture()
  const abortedSession = session()
  const abortedAgent = { session: abortedSession }
  aborted.bus.emit('agent/status', { agent: abortedAgent, status: 'running' })
  aborted.bus.emit('session/event', abortedSession, { type: 'turn/end', data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  aborted.bus.emit('agent/status', { agent: abortedAgent, status: 'idle' })
  await Promise.resolve()
  assert.equal(aborted.notices.length, 0)

  const off = fixture({ settings: { completed: false } })
  const s = session()
  const agent = { session: s }
  off.bus.emit('agent/status', { agent, status: 'running' })
  off.bus.emit('session/event', s, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  off.bus.emit('agent/status', { agent, status: 'idle' })
  await Promise.resolve()
  assert.equal(off.notices.length, 0)

  const focusedWindow = fixture({ isWindowFocused: () => true })
  const focusedSession = session()
  const focusedAgent = { session: focusedSession }
  focusedWindow.bus.emit('agent/status', { agent: focusedAgent, status: 'running' })
  focusedWindow.bus.emit('session/event', focusedSession, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  focusedWindow.bus.emit('agent/status', { agent: focusedAgent, status: 'idle' })
  await Promise.resolve()
  assert.equal(focusedWindow.notices.length, 0)

  const focusedAllowed = fixture({ settings: { whenFocused: true }, isWindowFocused: () => true })
  const allowedSession = session()
  const allowedAgent = { session: allowedSession }
  focusedAllowed.bus.emit('agent/status', { agent: allowedAgent, status: 'running' })
  focusedAllowed.bus.emit('session/event', allowedSession, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  focusedAllowed.bus.emit('agent/status', { agent: allowedAgent, status: 'idle' })
  await Promise.resolve()
  assert.equal(focusedAllowed.notices.length, 1)

  const disabled = fixture({ settings: { enabled: false } })
  const disabledSession = session()
  const disabledAgent = { session: disabledSession }
  disabled.bus.emit('agent/status', { agent: disabledAgent, status: 'running' })
  disabled.bus.emit('session/event', disabledSession, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  disabled.bus.emit('agent/status', { agent: disabledAgent, status: 'idle' })
  await Promise.resolve()
  assert.equal(disabled.notices.length, 0)

  const disposed = fixture()
  disposed.bus.on('approval/request', () => new Promise(() => {}))
  runWaterfall(disposed.bus, 'approval/request', { agent: { session: session() }, toolName: 'bash' }, 'unavailable')
  disposed.dispose()
  await wait(20)
  assert.equal(disposed.notices.length, 0)

  const settingsOff = fixture({ settings: { input: false } })
  settingsOff.bus.on('approval/request', () => new Promise(() => {}))
  runWaterfall(settingsOff.bus, 'approval/request', { agent: { session: session() }, toolName: 'bash' }, 'unavailable')
  await wait(20)
  assert.equal(settingsOff.notices.length, 0)
})

const skipRuntime = !process.versions.electron || !process.env.DSH_INSTALL_DIR
test('8. 真实 Cordis waterfall 中 prepend 观察者先于会认领请求的应答者运行', { skip: skipRuntime }, async () => {
  const requireDsh = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const { Context } = requireDsh('@deepseek-ai/cordis')
  const ctx = new Context()
  const notices = []
  const dispose = installNotificationObservers(ctx, {
    notify(notice) { notices.push(notice); return Promise.resolve(true) },
    readSettings: () => allOn,
    delayMs: 1,
  })
  let release
  const pending = new Promise(resolve => { release = resolve })
  let claims = 0
  ctx.on('approval/request', () => { claims += 1; return pending })
  // Dispatch without an agent-scoped this: the observer itself must be first.
  const result = ctx.waterfall('approval/request', { toolName: 'bash' }, () => 'unavailable')
  await wait(20)
  assert.equal(notices.length, 1)
  assert.equal(claims, 1)
  release('allowed-once')
  assert.equal(await result, 'allowed-once')
  dispose()
  await ctx.fiber.dispose()
})

test('9. 客户端在顶部注册通知标签页、五个开关和声音下拉框', async () => {
  const source = readFileSync(new URL('../packages/notifications-silicon-based/client.js', import.meta.url), 'utf8')
  let definition
  const context = vm.createContext({
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    setTimeout, clearTimeout, AbortController,
  })
  new vm.Script(source, { filename: 'notifications-silicon-based/client.js' }).runInContext(context)
  assert.equal(definition.id, 'notifications-silicon-based')
  const mod = definition.factory(() => ({}))
  assert.equal(typeof mod.apply, 'function')

  let dictionaries
  let language = 'zh'
  let section
  const setCalls = []
  let formSnapshot = { status: 'ready', writable: true, value: { enabled: true, sound: 'system' } }
  let accept = true
  const form = {
    getSnapshot: () => formSnapshot,
    subscribe: () => () => {},
    set: async (field, value) => { setCalls.push([field, value]); return accept },
  }
  const ctx = {
    effect(fn) { return fn() },
    locale: {
      register(namespace, value) {
        assert.equal(namespace, 'notifications-silicon-based')
        dictionaries = value
        return () => {}
      },
      bind: () => key => dictionaries[language][key],
    },
    configForms: {
      get(id) {
        assert.equal(id, 'notifications-silicon-based')
        return form
      },
    },
    inject(services, run) {
      assert.deepEqual(Array.from(services), ['siliconSettings'])
      run({
        effect(fn) { return fn() },
        siliconSettings: {
          registerTab(panel) {
            section = panel
            return () => {}
          },
          registerGeneralSection() {
            assert.fail('通知设置应使用独立标签页，而不是通用设置分组')
          },
        },
      })
    },
  }
  mod.apply(ctx)
  assert.equal(section.id, 'notifications-silicon-based')
  assert.equal(section.order, 0)
  assert.equal(section.form, form)
  assert.equal(section.title(), '通知')
  assert.deepEqual(Array.from(section.switches, item => item.field),
    ['enabled', 'completed', 'input', 'errors', 'whenFocused'])
  assert.deepEqual(Array.from(section.switches, item => item.label()), [
    '启用通知', '智能体任务完成', '智能体需要输入', '任务出错', '聚焦时通知',
  ])
  assert.equal(section.rows.length, 1)
  assert.equal(section.rows[0].field, 'sound')
  assert.equal(section.rows[0].label(), '播放提示音')
  assert.deepEqual(Array.from(section.rows[0].options, item => item.label()),
    ['关闭', '系统默认值', '硅基'])
  assert.equal(section.store.getSnapshot().sound, 'system')
  assert.equal(section.store.getSnapshot(), section.store.getSnapshot())
  await section.rows[0].onChange('silicon')
  assert.deepEqual(setCalls, [['sound', 'silicon']])
  assert.equal(section.switches[0].hint, undefined)
  // Dependent settings follow the main switch.
  assert.equal(section.switches[0].when, undefined)
  for (const dependent of [...Array.from(section.switches).slice(1), section.rows[0]]) {
    assert.equal(dependent.when({ enabled: true }), true)
    assert.equal(dependent.when({ enabled: false }), false)
  }
  assert.equal(section.rows[0].when(undefined), false)

  // A refused write says so instead of silently keeping the old choice.
  let notified = 0
  const unsubscribe = section.store.subscribe(() => { notified += 1 })
  const before = section.store.getSnapshot()
  assert.equal(section.rows[0].hint(), '')
  accept = false
  await section.rows[0].onChange('off')
  assert.equal(section.rows[0].hint(), '未能保存，请重试。')
  assert.equal(notified, 1)
  assert.notEqual(section.store.getSnapshot(), before, '新快照让配置页重新渲染')
  accept = true
  await section.rows[0].onChange('off')
  assert.equal(section.rows[0].hint(), '')
  unsubscribe()

  // A read-only form disables the menu and still shows the current choice.
  formSnapshot = { status: 'ready', writable: false, value: { enabled: true, sound: 'silicon' } }
  assert.equal(section.store.getSnapshot().sound, undefined)
  assert.equal(section.rows[0].hint(), '硅基')
  formSnapshot = { status: 'loading', writable: false }
  assert.equal(section.store.getSnapshot(), undefined)
  language = 'en'
  assert.equal(section.title(), 'Notifications')
  assert.equal(section.switches[0].label(), 'Enable notifications')
  assert.deepEqual(Array.from(section.rows[0].options, item => item.label()),
    ['Off', 'System default', 'Silicon-based'])
})

test('10. Host apply 把观察器与聚焦路由挂到当前插件生命周期', () => {
  const listeners = []
  let effects = 0
  const routes = []
  const ctx = {
    effect(fn) { effects += 1; return fn() },
    on(name, listener, options) {
      listeners.push([name, options?.prepend === true])
      return () => {}
    },
    connection: { fetch: { register(route) { routes.push(route); return () => {} } } },
    get: () => undefined,
    logger: { warn() {} },
  }
  plugin.apply(ctx, Config({}))
  assert.equal(effects, 2)
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, FOCUS_PATH)
  assert.deepEqual(Array.from(routes[0].methods), ['POST'])
  assert.deepEqual(listeners, [
    ['approval/request', true],
    ['user-questions/request', true],
    ['session/event', false],
    ['agent/inbox/claimed', false],
    ['goal/changed', false],
    ['agent/status', false],
  ])
})

test('11. 聚焦报告在本进程内生效并随时间失效，路由只接受规范请求', async () => {
  let now = 0
  const focus = createFocusReporter({ now: () => now, freshMs: 100 })
  assert.equal(focus.isFocused(), false)
  assert.equal(focus.update(true), true)
  assert.equal(focus.isFocused(), true)
  now = 99
  assert.equal(focus.isFocused(), true)
  now = 100
  assert.equal(focus.isFocused(), false)
  assert.equal(focus.update('yes'), false)
  focus.update(false)
  assert.equal(focus.isFocused(), false)

  const post = (body, contentType = 'application/json') => new Request(`http://127.0.0.1${FOCUS_PATH}`, {
    method: 'POST', headers: { 'content-type': contentType }, body,
  })
  const accepted = await focus.route.fetch(post(JSON.stringify({ focused: true })))
  assert.equal(accepted.status, 200)
  assert.equal((await accepted.json()).focused, true)
  assert.equal(focus.isFocused(), true)

  assert.equal((await focus.route.fetch(post(JSON.stringify({ focused: true }), 'text/plain'))).status, 400)
  assert.equal((await focus.route.fetch(post(JSON.stringify({ focused: 'yes' })))).status, 400)
  assert.equal((await focus.route.fetch(post('not json'))).status, 400)
  assert.equal((await focus.route.fetch(post(JSON.stringify({ focused: true, client: 1 })))).status, 400)
  assert.equal((await focus.route.fetch(post(JSON.stringify({ focused: true, client: 'x'.repeat(65) })))).status, 400)
  assert.equal(focus.isFocused(), true)

  // A background window's heartbeat must not hide the focused window.
  const windows = createFocusReporter({ now: () => now, freshMs: 100 })
  windows.update(true, 'front')
  windows.update(false, 'back')
  assert.equal(windows.isFocused(), true)
  windows.update(true, 'back')
  windows.update(false, 'front')
  assert.equal(windows.isFocused(), true)
  windows.update(false, 'back')
  assert.equal(windows.isFocused(), false)
})

test('12. 客户端聚焦上报在未聚焦时继续心跳，并始终使用 keepalive', async () => {
  const original = {
    document: globalThis.document,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    fetch: globalThis.fetch,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  }
  const calls = []
  const timers = new Map()
  let nextTimer = 1
  let hasFocus = false
  let dispose

  try {
    globalThis.document = {
      visibilityState: 'visible',
      hasFocus: () => hasFocus,
      addEventListener() {},
      removeEventListener() {},
    }
    globalThis.addEventListener = () => {}
    globalThis.removeEventListener = () => {}
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options })
      return { ok: true }
    }
    globalThis.setTimeout = (callback) => {
      const id = nextTimer++
      timers.set(id, callback)
      return id
    }
    globalThis.clearTimeout = (id) => { timers.delete(id) }

    dispose = installFocusReporter()
    await Promise.resolve()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'api/notifications-silicon-based/focus')
    assert.equal(calls[0].options.keepalive, true)
    const { client, ...first } = JSON.parse(calls[0].options.body)
    assert.match(client, /^[a-z0-9]+-[a-z0-9]*$/)
    assert.ok(client.length <= 64)
    assert.deepEqual(first, { focused: false })
    assert.equal(timers.size, 1)

    // Even while unfocused, the next heartbeat must run and stay scheduled.
    const firstHeartbeat = [...timers.values()][0]
    firstHeartbeat()
    await Promise.resolve()
    assert.equal(calls.length, 2)
    assert.deepEqual(JSON.parse(calls[1].options.body), { client, focused: false })
    assert.equal(calls[1].options.keepalive, true)
    assert.equal(timers.size, 1)

    hasFocus = true
    const focusedHeartbeat = [...timers.values()][0]
    focusedHeartbeat()
    await Promise.resolve()
    assert.equal(calls.length, 3)
    assert.deepEqual(JSON.parse(calls[2].options.body), { client, focused: true })
    assert.equal(timers.size, 1)

    dispose()
    dispose = undefined
    await Promise.resolve()
    assert.equal(calls.length, 4)
    assert.deepEqual(JSON.parse(calls[3].options.body), { client, focused: false })
    assert.equal(calls[3].options.keepalive, true)
    assert.equal(timers.size, 0)
  } finally {
    dispose?.()
    globalThis.document = original.document
    globalThis.addEventListener = original.addEventListener
    globalThis.removeEventListener = original.removeEventListener
    globalThis.fetch = original.fetch
    globalThis.setTimeout = original.setTimeout
    globalThis.clearTimeout = original.clearTimeout
  }
})

/** One whole driver run: running, one turn with the given ending, then idle. */
function runTurn(bus, agent, reason, { source = 'user' } = {}) {
  bus.emit('agent/status', { agent, status: 'running' })
  bus.emit('session/event', agent.session, { type: 'turn/start', data: { turn: 1 } })
  bus.emit('agent/inbox/claimed', { agent, message: { source: { kind: source } }, turn: 1 })
  bus.emit('session/event', agent.session, { type: 'turn/end', data: { turn: 1, reason } })
  bus.emit('agent/status', { agent, status: 'idle' })
}

test('13. 自动续跑的目标只在真正停下时通知，中途每一轮不算完成', async () => {
  let goal = { phase: 'active', activation: 'armed' }
  const goals = { get: () => goal }
  const { bus, notices } = fixture({ services: { goals } })
  const agent = { session: session() }
  const completed = { kind: 'completed' }
  runTurn(bus, agent, completed)
  runTurn(bus, agent, completed, { source: 'goal' })
  assert.equal(notices.length, 0)

  // The model finishes the goal inside its last round.
  goal = { phase: 'complete', activation: 'disarmed' }
  runTurn(bus, agent, completed, { source: 'goal' })
  assert.deepEqual(notices.map(item => item.title), ['任务完成'])

  // DSH blocks an exhausted goal only after the agent has gone idle.
  notices.length = 0
  goal = { phase: 'active', activation: 'armed' }
  runTurn(bus, agent, completed, { source: 'goal' })
  const change = { operation: 'block', goal: { blockedReason: { code: 'round-limit', message: 'limit of 3 rounds' } } }
  bus.emit('goal/changed', { agent, change })
  assert.deepEqual(notices.map(item => item.title), ['任务已停止'])
  assert.match(notices[0].body, /limit of 3 rounds/)

  // A goal blocked during its round is reported once, not also as a completion.
  notices.length = 0
  bus.emit('agent/status', { agent, status: 'running' })
  goal = { phase: 'blocked', activation: 'disarmed' }
  bus.emit('goal/changed', { agent, change })
  bus.emit('session/event', agent.session, { type: 'turn/end', data: { reason: completed } })
  bus.emit('agent/status', { agent, status: 'idle' })
  assert.equal(notices.length, 1)

  // Pausing is the user's own action, and a later ordinary turn notifies again.
  notices.length = 0
  bus.emit('goal/changed', { agent, change: { operation: 'pause' } })
  assert.equal(notices.length, 0)
  runTurn(bus, agent, completed)
  assert.deepEqual(notices.map(item => item.title), ['任务完成'])

  // An unreadable goal service never hides a completion.
  const broken = fixture({ services: { goals: { get() { throw new Error('not live') } } } })
  runTurn(broken.bus, { session: session() }, completed)
  assert.equal(broken.notices.length, 1)

  const sub = fixture()
  sub.bus.emit('goal/changed', { agent: { session: session('subagent') }, change })
  assert.equal(sub.notices.length, 0)
})

test('14. 输出达到上限或用户消息被拦截时提示任务已停止', () => {
  const { bus, notices, settings } = fixture()
  const agent = { session: session() }
  runTurn(bus, agent, { kind: 'max-tokens' })
  assert.equal(notices.length, 1)
  assert.equal(notices[0].title, '任务已停止')
  assert.match(notices[0].body, /token 上限/)
  runTurn(bus, agent, { kind: 'blocked' })
  assert.equal(notices.length, 2)
  assert.match(notices[1].body, /拦截/)

  // DSH drops and reschedules stale goal rounds itself.
  runTurn(bus, agent, { kind: 'blocked' }, { source: 'goal' })
  assert.equal(notices.length, 2)
  settings.errors = false
  runTurn(bus, agent, { kind: 'max-tokens' })
  assert.equal(notices.length, 2)
})

test('15. Windows PowerShell 把任意通知文本当作数据载入，不执行其中的命令', { skip: process.platform !== 'win32' }, () => {
  const text = `it's \u2018a\u2019); Write-Output INJECTED; (\u2019 $(1+1) \`n 😀 <b>&`
  const { args } = buildNotificationCommand('win32', { title: '标题', body: text, sound: 'off' })
  // Keep only the lines that load the document: a test must not raise a toast or touch the registry.
  const lines = decodeScript({ args }).split('\n').filter(line => line.startsWith('[Windows.Data.') || line.startsWith('$xml'))
  assert.equal(lines.length, 3)
  const script = ['$ErrorActionPreference = "Stop"', ...lines,
    '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($xml.InnerText))'].join('\n')
  const output = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
  ], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  assert.equal(Buffer.from(output.trim(), 'base64').toString('utf8'), `标题${text}`)
})
