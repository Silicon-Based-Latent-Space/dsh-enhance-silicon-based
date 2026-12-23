/**
 * wake-lock 插件测试:Host 端的休眠断言生命周期与客户端状态转换。
 * 运行:node --test scripts/wake-lock.test.mjs
 *
 * 用例索引（4）：
 *   1. 模式与请求体校验
 *   2. caffeinate 参数随「避免休眠 / 屏幕常亮」组合变化
 *   3. 控制器只在需要时持有子进程，并随模式、Agent 运行状态启停
 *   4. 持久化与 Host 响应映射
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildArgv, createWakeLock, normalizeMode, readRequest,
} from '../packages/wake-lock-silicon-based/host/controller.js'
import {
  applyResponse, DEFAULT_STATE, normalizeSaved, readSaved, writeSaved,
} from '../packages/wake-lock-silicon-based/src/transport.js'

function fakeSubprocess() {
  const spawns = []
  return {
    spawns,
    spawn(spec) {
      const handle = {
        spec, terminated: false, done: new Promise(() => {}),
        terminate() { handle.terminated = true },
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

  // Always mode: assert idle sleep prevention.
  wake.configure({ mode: 'always' })
  assert.equal(subprocess.spawns.length, 1)
  assert.deepEqual(subprocess.spawns[0].spec.argv, ['/usr/bin/caffeinate', '-i'])
  assert.equal(wake.snapshot().active, true)

  // Adding display wakefulness restarts the process with the extra flag.
  wake.configure({ display: true })
  assert.equal(subprocess.spawns.length, 2)
  assert.equal(subprocess.spawns[0].terminated, true)
  assert.deepEqual(subprocess.spawns[1].spec.argv, ['/usr/bin/caffeinate', '-d', '-i'])

  // Off releases the assertion.
  wake.configure({ mode: 'off', display: false })
  assert.equal(subprocess.spawns[1].terminated, true)
  assert.equal(wake.snapshot().active, false)

  // Agent mode follows the running-Agent set.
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
    mode: 'always', display: true, active: true, supported: true,
  })
  assert.deepEqual(applyResponse({ ok: true, mode: 'agent', active: false }), {
    mode: 'agent', display: false, active: false, supported: true,
  })
  assert.throws(() => applyResponse({ ok: false }))
})
