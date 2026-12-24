/**
 * wake-lock 插件测试:Host 端休眠断言生命周期、退避与熔断、客户端按钮容错与竞态。
 * 运行:node --test scripts/wake-lock.test.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import {
  buildArgv, createWakeLock, normalizeMode, readRequest,
} from '../packages/wake-lock-silicon-based/host/controller.js'
import {
  applyResponse, DEFAULT_STATE, normalizeSaved, readSaved, writeSaved,
} from '../packages/wake-lock-silicon-based/src/transport.js'

const tick = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
}

function createFakeTimers() {
  let now = 0
  let nextId = 1
  const tasks = new Map()
  return {
    now: () => now,
    setTimeout(fn, delay) { const id = nextId++; tasks.set(id, { fn, at: now + delay }); return id },
    clearTimeout(id) { tasks.delete(id) },
    advance(ms) {
      const until = now + ms
      for (let guard = 0; guard < 1000; guard += 1) {
        let dueId = null
        for (const [id, task] of tasks) {
          if (task.at <= until && (dueId === null || task.at < tasks.get(dueId).at)) dueId = id
        }
        if (dueId === null) { now = until; return }
        const task = tasks.get(dueId)
        now = task.at
        tasks.delete(dueId)
        task.fn()
      }
      throw new Error('fake timer loop')
    },
  }
}

function fakeSubprocess({ settleOnTerminate = false } = {}) {
  const spawns = []
  return {
    spawns,
    spawn(spec) {
      let resolveDone, rejectDone
      const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject })
      const handle = {
        spec,
        terminated: false,
        done,
        resolveDone,
        rejectDone,
        terminate() {
          handle.terminated = true
          if (settleOnTerminate) resolveDone({ code: 0 })
        },
      }
      spawns.push(handle)
      return handle
    },
  }
}

test('模式与请求体校验', () => {
  assert.equal(normalizeMode('always'), 'always')
  assert.equal(normalizeMode('agent'), 'agent')
  assert.equal(normalizeMode('off'), 'off')
  assert.equal(normalizeMode('sleep'), undefined)

  assert.deepEqual(readRequest({ action: 'get' }), { action: 'get' })
  assert.deepEqual(readRequest({ action: 'set', mode: 'agent', display: true }), { action: 'set', mode: 'agent', display: true })
  assert.deepEqual(readRequest({ action: 'set', mode: 'off' }), { action: 'set', mode: 'off', display: false })
  assert.equal(readRequest({ action: 'set', mode: 'nap' }), undefined)
  assert.equal(readRequest({ action: 'set', mode: 'always', display: 'yes' }), undefined)
  assert.equal(readRequest({ action: 'get', extra: true }), undefined)
  assert.equal(readRequest(null), undefined)
})

test('caffeinate 参数随断言组合变化', () => {
  assert.deepEqual(buildArgv({ display: false, prevent: false }), ['/usr/bin/caffeinate'])
  assert.deepEqual(buildArgv({ display: false, prevent: true }), ['/usr/bin/caffeinate', '-i'])
  assert.deepEqual(buildArgv({ display: true, prevent: false }), ['/usr/bin/caffeinate', '-d'])
  assert.deepEqual(buildArgv({ display: true, prevent: true }), ['/usr/bin/caffeinate', '-d', '-i'])
})

test('控制器只在需要时持有子进程', () => {
  const subprocess = fakeSubprocess()
  const wake = createWakeLock({ subprocess, platform: 'darwin', cwd: '/tmp' })
  wake.init()
  assert.equal(subprocess.spawns.length, 0)
  assert.equal(wake.snapshot().active, false)

  wake.configure({ mode: 'always' })
  assert.equal(subprocess.spawns.length, 1)
  assert.deepEqual(subprocess.spawns[0].spec.argv, ['/usr/bin/caffeinate', '-i'])
  assert.equal(wake.snapshot().active, true)

  wake.configure({ display: true })
  assert.equal(subprocess.spawns.length, 2)
  assert.equal(subprocess.spawns[0].terminated, true)
  assert.deepEqual(subprocess.spawns[1].spec.argv, ['/usr/bin/caffeinate', '-d', '-i'])

  wake.configure({ mode: 'off', display: false })
  assert.equal(subprocess.spawns[1].terminated, true)
  assert.equal(wake.snapshot().active, false)

  wake.configure({ mode: 'agent' })
  assert.equal(subprocess.spawns.length, 2)
  wake.setAgent('session-1', true)
  assert.equal(subprocess.spawns.length, 3)
  assert.deepEqual(subprocess.spawns[2].spec.argv, ['/usr/bin/caffeinate', '-i'])
  wake.setAgent('session-1', false)
  assert.equal(subprocess.spawns[2].terminated, true)

  wake.dispose()
  assert.equal(wake.snapshot().active, false)
})

test('非 macOS 或缺少子进程服务时不启动', () => {
  const linux = createWakeLock({ subprocess: fakeSubprocess(), platform: 'linux', cwd: '/tmp' })
  linux.configure({ mode: 'always' })
  assert.equal(linux.snapshot().supported, false)
  assert.equal(linux.snapshot().active, false)

  const headless = createWakeLock({ subprocess: undefined, platform: 'darwin', cwd: '/tmp' })
  headless.configure({ mode: 'always' })
  assert.equal(headless.snapshot().supported, false)
})

test('持久化与 Host 响应映射', () => {
  assert.deepEqual(normalizeSaved(null), { ...DEFAULT_STATE })
  assert.deepEqual(normalizeSaved({ mode: 'agent', display: 1 }), { mode: 'agent', display: false })
  assert.deepEqual(normalizeSaved({ mode: 'bogus', display: true }), { mode: 'off', display: true })

  const saved = new Map()
  const storage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  }
  assert.deepEqual(readSaved(storage), { ...DEFAULT_STATE })
  writeSaved({ mode: 'always', display: true }, storage)
  assert.deepEqual(readSaved(storage), { mode: 'always', display: true })

  assert.deepEqual(applyResponse({ ok: true, mode: 'always', display: true, active: true, supported: true }), {
    mode: 'always', display: true, active: true, supported: true, failed: false, error: null,
  })
  assert.deepEqual(applyResponse({ ok: true, mode: 'agent', active: false, failed: true, error: 'boom' }), {
    mode: 'agent', display: false, active: false, supported: true, failed: true, error: 'boom',
  })
  assert.throws(() => applyResponse({ ok: false }))
})

test('主动 terminate 或 dispose 不触发重拉，退避定时器被清理', async () => {
  const subprocess = fakeSubprocess({ settleOnTerminate: true })
  const timers = createFakeTimers()
  const wake = createWakeLock({
    subprocess, platform: 'darwin', cwd: '/tmp',
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, now: timers.now,
  })
  wake.configure({ mode: 'always' })
  assert.equal(subprocess.spawns.length, 1)
  wake.configure({ mode: 'off' })
  subprocess.spawns[0].resolveDone({ code: 0 })
  subprocess.spawns[0].rejectDone(new Error('terminated'))
  await tick()
  timers.advance(60_000)
  assert.equal(subprocess.spawns.length, 1, '主动停止后无任何重启')

  // Pending backoff timer is cancelled by an off switch and by dispose.
  wake.configure({ mode: 'always' })
  subprocess.spawns[1].rejectDone(new Error('crash'))
  await tick()
  wake.configure({ mode: 'off' })
  timers.advance(60_000)
  assert.equal(subprocess.spawns.length, 2, '退避期内关闭不会补拉子进程')

  wake.configure({ mode: 'always' })
  subprocess.spawns[2].rejectDone(new Error('crash'))
  await tick()
  wake.dispose()
  timers.advance(60_000)
  assert.equal(subprocess.spawns.length, 3, 'dispose 后不再 spawn')
  assert.equal(wake.snapshot().active, false)
})

test('意外退出按 1s/2s/4s 指数退避重启，连续 5 次快速崩溃熔断，手动切换重置', async () => {
  const subprocess = fakeSubprocess()
  const timers = createFakeTimers()
  const wake = createWakeLock({
    subprocess, platform: 'darwin', cwd: '/tmp',
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, now: timers.now,
  })
  wake.configure({ mode: 'always' })
  assert.equal(subprocess.spawns.length, 1)

  // 1st crash -> retry after 1s (not 0ms storm).
  subprocess.spawns[0].rejectDone(new Error('exit 1'))
  await tick()
  assert.equal(wake.snapshot().active, false)
  assert.equal(wake.snapshot().failed, true)
  assert.ok(wake.snapshot().error)
  timers.advance(999)
  assert.equal(subprocess.spawns.length, 1)
  timers.advance(1)
  assert.equal(subprocess.spawns.length, 2)

  // 2nd crash -> 2s; 3rd -> 4s; 4th -> 8s; 5th -> circuit opens.
  subprocess.spawns[1].rejectDone({ code: 1 })
  await tick()
  timers.advance(1999)
  assert.equal(subprocess.spawns.length, 2)
  timers.advance(1)
  assert.equal(subprocess.spawns.length, 3)

  subprocess.spawns[2].rejectDone(new Error('exit 1'))
  await tick()
  timers.advance(3999)
  assert.equal(subprocess.spawns.length, 3)
  timers.advance(1)
  assert.equal(subprocess.spawns.length, 4)

  subprocess.spawns[3].resolveDone({ code: 1 })
  await tick()
  timers.advance(7999)
  assert.equal(subprocess.spawns.length, 4)
  timers.advance(1)
  assert.equal(subprocess.spawns.length, 5)

  // 5th failure trips the circuit breaker: no further automatic retries.
  subprocess.spawns[4].rejectDone(new Error('exit 1'))
  await tick()
  timers.advance(120_000)
  assert.equal(subprocess.spawns.length, 5, '熔断后停止自动重启')
  assert.equal(wake.snapshot().failed, true)
  assert.equal(wake.snapshot().active, false)

  // Manual user toggle resets failure count and tries again immediately.
  const snap = wake.configure({ mode: 'always', display: true })
  assert.equal(subprocess.spawns.length, 6)
  assert.equal(snap.failed, false)
  assert.equal(snap.error, null)

  // Long uptime (> STABLE_UPTIME_MS) before an exit resets the streak.
  timers.advance(6000)
  subprocess.spawns[5].rejectDone(new Error('killed'))
  await tick()
  timers.advance(999)
  assert.equal(subprocess.spawns.length, 6)
  timers.advance(1)
  assert.equal(subprocess.spawns.length, 7, '稳定运行后的单次退出按 1s 退避恢复')
})

test('spawn 同步抛错也走退避而非立即重试风暴', async () => {
  const timers = createFakeTimers()
  let calls = 0
  const subprocess = {
    spawn() { calls += 1; if (calls < 3) throw new Error('spawn failed'); return fakeSubprocess().spawn({}) },
  }
  const wake = createWakeLock({
    subprocess, platform: 'darwin', cwd: '/tmp',
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, now: timers.now,
  })
  wake.configure({ mode: 'always' })
  assert.equal(calls, 1)
  timers.advance(999)
  assert.equal(calls, 1)
  timers.advance(1)
  assert.equal(calls, 2)
  timers.advance(2000)
  assert.equal(calls, 3)
  assert.equal(wake.snapshot().active, true)
})

/* ------------------------- WakeLockButton (client.js) ------------------------- */

function createHookReact() {
  const hooks = []
  let index = 0
  let rendering = false
  let dirty = false
  let effectBucket = []
  let rerender = () => {}
  const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))

  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      const { key, ...rest } = props ?? {}
      return { type, key: key ?? null, props: { ...rest, ...(children.length ? { children: children.length === 1 ? children[0] : children } : {}) } }
    },
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { value: typeof initial === 'function' ? initial() : initial }
      const setValue = (next) => {
        const slot = hooks[i]
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        dirty = true
        if (!rendering) rerender()
      }
      return [hooks[i].value, setValue]
    },
    useRef(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { current: initial }
      return hooks[i]
    },
    useCallback(fn, deps) {
      const i = index++
      if (!(i in hooks) || !sameDeps(hooks[i].deps, deps)) hooks[i] = { deps, value: fn }
      return hooks[i].value
    },
    useEffect(fn, deps) {
      const i = index++
      const prev = hooks[i]
      if (!prev || !sameDeps(prev.deps, deps)) {
        hooks[i] = { deps, cleanup: prev?.cleanup ?? null }
        effectBucket.push({ slot: hooks[i], fn })
      }
    },
  }

  function mount(Component, initialProps) {
    let props = initialProps
    let tree = null
    let mounted = true
    rerender = () => {
      if (rendering || !mounted) return
      rendering = true
      try {
        do {
          dirty = false
          index = 0
          effectBucket = []
          tree = Component(props)
          const effects = effectBucket
          effectBucket = []
          for (const item of effects) {
            if (typeof item.slot.cleanup === 'function') item.slot.cleanup()
            const cleanup = item.fn()
            item.slot.cleanup = typeof cleanup === 'function' ? cleanup : null
          }
        } while (dirty)
      } finally {
        rendering = false
      }
    }
    rerender()
    return {
      update(patch) { props = { ...props, ...patch }; dirty = true; rerender() },
      unmount() {
        mounted = false
        for (const slot of hooks) if (typeof slot?.cleanup === 'function') slot.cleanup()
      },
      get tree() { return tree },
    }
  }
  return { React, mount }
}

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) { const hit = findNode(child, predicate); if (hit) return hit }
    return null
  }
  if (predicate(node)) return node
  return findNode(node.props?.children, predicate)
}

async function createButtonEnv({ saved = { mode: 'always', display: false } } = {}) {
  const savedMap = new Map([['dsh.silicon-based.wake-lock', JSON.stringify(saved)]])
  const storage = { getItem: k => savedMap.get(k) ?? null, setItem: (k, v) => savedMap.set(k, v), removeItem: k => savedMap.delete(k) }
  const requests = []
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    const entry = {
      url,
      body: JSON.parse(init.body),
      resolve(body) { resolve({ ok: true, status: 200, json: async () => body }) },
      reject(error = new Error('network down')) { reject(error) },
    }
    requests.push(entry)
  })
  const { React, mount } = createHookReact()
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } }, localStorage: storage },
    localStorage: storage,
    fetch: fetchImpl,
    Promise, AbortController,
    setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval: () => {},
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(readFileSync(new URL('../packages/wake-lock-silicon-based/client.js', import.meta.url), 'utf8'), sandbox)
  const mod = definition.factory(id => {
    if (id === 'react') return React
    return { Button: 'Button', Menu: 'Menu', Switch: 'Switch', Tooltip: 'Tooltip' }
  })
  const dict = (await import('../packages/wake-lock-silicon-based/src/locale.js')).dictionaries.zh
  const toasts = []
  let slotReg
  const ctx = {
    effect: fn => fn(),
    locale: { register() {} },
    slots: { inject: (_, fn) => fn(), register: (options, component) => { slotReg = { options, component } } },
  }
  mod.apply(ctx)
  const hostReply = extra => ({ ok: true, mode: 'off', display: false, active: false, supported: true, failed: false, error: null, ...extra })

  return {
    slotReg, requests, toasts, hostReply,
    mount(props = {}) {
      const component = slotReg.component
      const t = key => dict[key] ?? key
      const inst = mount(component, { sessionId: 's1', t, notify: (level, text) => toasts.push({ level, text }), ...props })
      const menu = () => findNode(inst.tree, node => node.type === 'Menu')
      const tooltip = () => menu()?.props.anchor
      const trigger = () => { const tip = tooltip(); return tip?.type === 'Tooltip' ? tip.props.children : tip }
      const displaySwitch = () => findNode(inst.tree, node => node.type === 'Switch')
      return { inst, menu, tooltip, trigger, displaySwitch, update: inst.update, unmount: inst.unmount }
    },
  }
}

test('按钮挂载只向 Host 拉取 get 不推 localStorage；请求失败保持 supported 可用；切 sessionId 不重推', async () => {
  const env = await createButtonEnv({ saved: { mode: 'always', display: true } })
  const locale = await import('../packages/wake-lock-silicon-based/src/locale.js')
  const t = key => locale.dictionaries.zh[key] ?? key
  assert.equal(env.slotReg.component.name, 'WakeLockButton', '直接注册组件，不按 sessionId 加 key 包装')
  const view = env.mount({ t })
  assert.equal(env.requests.length, 1)
  assert.deepEqual(env.requests[0].body, { action: 'get' }, '挂载只发 get，不向 Host 强推缓存')

  // Initial get fails: supported remains true and controls stay interactive.
  env.requests[0].reject()
  await tick()
  assert.ok(view.menu().props.items.every(item => item.disabled === false), '失败后菜单项不禁用')
  assert.equal(view.displaySwitch().props.disabled, false, '失败后 Switch 不禁用')

  assert.equal(view.tooltip().type, 'Tooltip')
  assert.equal(view.tooltip().props.label, view.trigger().props['aria-label'], '咖啡杯使用官方 Tooltip 文案')
  assert.equal(view.tooltip().props.side, 'top')
  assert.equal(view.tooltip().props.portal, true)
  assert.equal(view.tooltip().props.disabled, false)
  assert.equal(view.trigger().props.title, undefined, '不再叠加浏览器原生 title')

  // Host authoritative get on menu open succeeds and overrides localStorage cache.
  view.trigger().props.onClick()
  await tick()
  assert.equal(view.tooltip().props.disabled, true, '菜单展开期间抑制 Tooltip 避免重叠')
  assert.equal(env.requests.at(-1).body.action, 'get')
  env.requests.at(-1).resolve(env.hostReply({ mode: 'agent', display: false }))
  await tick()
  assert.equal(view.menu().props.selectedId, 'agent')

  // Changing sessionId prop must not send any `set` to overwrite Host mode.
  const before = env.requests.length
  view.update({ sessionId: 's2' })
  await tick()
  assert.equal(env.requests.length, before, '切会话不发送多余 set')
  view.unmount()
})

test('连续快速选择串行发送且乱序 get 不覆盖最新意图；commit 失败不锁死 supported', async () => {
  const env = await createButtonEnv({ saved: { mode: 'off', display: false } })
  const locale = await import('../packages/wake-lock-silicon-based/src/locale.js')
  const t = key => locale.dictionaries.zh[key] ?? key
  const view = env.mount({ t })
  env.requests[0].resolve(env.hostReply({ mode: 'off' }))
  await tick()
  const countAtOpen = env.requests.length
  view.trigger().props.onClick()
  await tick()

  view.menu().props.onSelect('always')
  view.menu().props.onSelect('off')
  await tick()
  // First set sent, second queued behind it.
  const setsSent = () => env.requests.filter(r => r.body.action === 'set')
  assert.equal(setsSent().length, 1)
  assert.equal(setsSent()[0].body.mode, 'always')
  assert.equal(view.menu().props.selectedId, 'off', '乐观 UI 立即反映最后一次选择')

  // Stale `get` from before the commits arrives late: must not overwrite selection.
  const staleGet = env.requests.slice(countAtOpen).find(r => r.body.action === 'get')
  staleGet.resolve(env.hostReply({ mode: 'always' }))
  await tick()
  assert.equal(view.menu().props.selectedId, 'off', '晚到的旧 get 不覆盖新选择')

  // Resolve first set (stale) -> second set is dispatched; resolve second -> final UI off.
  setsSent()[0].resolve(env.hostReply({ mode: 'always' }))
  await tick()
  assert.equal(setsSent().length, 2)
  assert.equal(setsSent()[1].body.mode, 'off')
  setsSent()[1].resolve(env.hostReply({ mode: 'off' }))
  await tick()
  assert.equal(view.menu().props.selectedId, 'off')

  // Now a commit fails at network level: supported stays true, toast + retry sync happen.
  view.menu().props.onSelect('always')
  await tick()
  setsSent()[2].reject(new Error('connection refused'))
  await tick()
  assert.ok(view.menu().props.items.every(item => !item.disabled), '网络失败不禁用菜单')
  assert.equal(view.displaySwitch().props.disabled, false)
  assert.equal(env.toasts.length, 1, '提交失败给出一次可重试提示')
  const retryGet = env.requests.at(-1)
  assert.equal(retryGet.body.action, 'get')
  retryGet.reject(new Error('still offline'))
  await tick()
  assert.ok(view.menu().props.items.every(item => !item.disabled), '重同步也失败仍不禁用')

  // Host explicitly saying supported:false does disable controls.
  view.trigger().props.onClick() // close menu
  view.trigger().props.onClick() // reopen -> fresh get
  await tick()
  env.requests.at(-1).resolve(env.hostReply({ supported: false, mode: 'off' }))
  await tick()
  assert.ok(view.menu().props.items.every(item => item.disabled), '仅 Host 明确 supported:false 才禁用')
  view.unmount()
})
