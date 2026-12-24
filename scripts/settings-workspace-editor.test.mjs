import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build as esbuildBuild } from 'esbuild'
import { primitivesStub } from './primitives-stub.mjs'
import {
  createMetaStore, EMPTY_META, MAX_FOLDERS, MAX_FOLDER_LENGTH, META_STORAGE_KEY, normalizeAll, normalizeMeta,
} from '../packages/settings-silicon-based/src/workspace-editor/meta.js'
import { buildDecorationCss, svgMaskDataUrl } from '../packages/settings-silicon-based/src/workspace-editor/decoration-css.js'
import { createRequestStore } from '../packages/settings-silicon-based/src/workspace-editor/request-store.js'
import { dictionaries } from '../packages/settings-silicon-based/src/workspace-editor/locale.js'
import { COLORS, isColor, normalizeColor } from '../packages/settings-silicon-based/src/workspace-editor/colors.js'
import { ICON_DEFS, isIconId } from '../packages/settings-silicon-based/src/workspace-editor/icon-ids.js'
import { installWorkspaceEditorHost, resolveExtraFolders } from '../packages/settings-silicon-based/host/workspace-editor.js'

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, value) },
    removeItem(key) { map.delete(key) },
  }
}

test('图标和颜色清单：唯一 id、稳定 name 及系统默认值', () => {
  assert.equal(new Set(ICON_DEFS.map(def => def.id)).size, ICON_DEFS.length)
  assert.equal(ICON_DEFS[0].id, 'folder')
  assert.equal(isIconId('folder'), true)
  assert.equal(isIconId('not-an-icon'), false)
  assert.equal(COLORS.length, 14)
  assert.equal(new Set(COLORS).size, COLORS.length)
  assert.equal(COLORS.every(isColor), true)
  assert.equal(normalizeColor('#A371F7'), '#a371f7')
  assert.equal(normalizeColor('red'), null)
})

test('normalizeMeta：默认值、非法字段与文件夹清洗', () => {
  assert.equal(normalizeMeta(null), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'folder', color: null, folders: [] }), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'bogus', color: '#zzzzzz' }), EMPTY_META)

  const meta = normalizeMeta({
    icon: 'code',
    color: '#A371F7',
    folders: [' /a ', '/b', '/a', '', 42, '/c', null],
  })
  assert.equal(meta.icon, 'code')
  assert.equal(meta.color, '#a371f7')
  assert.deepEqual(meta.folders, ['/a', '/b', '/c'])
  assert.equal(Object.isFrozen(meta.folders), true)
})

test('normalizeAll：跳过空 id、原型键和空条目', () => {
  const all = normalizeAll(JSON.parse('{"__proto__":{"icon":"code"},"constructor":{"icon":"terminal"}}'))
  assert.deepEqual(Object.keys(all), [])
  assert.equal(Object.getPrototypeOf(all), Object.prototype)

  const valid = normalizeAll({
    '': { icon: 'code' },
    w1: { icon: 'code' },
    w2: { icon: 'folder', color: null, folders: [] },
  })
  assert.deepEqual(Object.keys(valid), ['w1'])
  assert.equal(valid.w1.icon, 'code')
  assert.equal(Object.getPrototypeOf(valid), Object.prototype)
})

test('meta store：写入、读取、恢复默认时删除条目、订阅快照稳定', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  const initial = store.getSnapshot()
  assert.equal(store.get('w1'), EMPTY_META)
  let calls = 0
  const unsubscribe = store.subscribe(() => { calls += 1 })

  const saved = store.set('w1', { icon: 'code', color: '#2F81F7', folders: ['/extra'] })
  assert.equal(saved.icon, 'code')
  assert.equal(store.getSnapshot() === initial, false)
  assert.equal(store.get('w1').color, '#2f81f7')
  assert.deepEqual(store.get('w1').folders, ['/extra'])
  assert.equal(calls, 1)
  assert.equal(JSON.parse(storage.getItem(META_STORAGE_KEY)).version, 1)

  const afterSave = store.getSnapshot()
  store.set('w1', { icon: null, color: null, folders: ['/extra'] })
  assert.equal(store.get('w1').icon, null)
  assert.equal(store.get('w1').color, null)
  assert.equal(store.getSnapshot() === afterSave, false)

  store.set('w1', { icon: null, color: null, folders: [] })
  assert.equal(store.get('w1'), EMPTY_META)
  assert.equal(storage.getItem(META_STORAGE_KEY), null)
  assert.equal(calls, 3)
  unsubscribe()
  store.set('w2', { icon: 'code' })
  assert.equal(calls, 3)
})

test('meta store：从同一存储重建、损坏文档退回空表、不污染已有条目', () => {
  const storage = fakeStorage()
  const first = createMetaStore({ storage, listen: false })
  first.set('w1', { icon: 'terminal', color: '#3FB950' })

  const second = createMetaStore({ storage, listen: false })
  assert.equal(second.get('w1').icon, 'terminal')
  assert.equal(second.get('w1').color, '#3fb950')

  storage.setItem(META_STORAGE_KEY, '{broken')
  const broken = createMetaStore({ storage, listen: false })
  assert.deepEqual(broken.getSnapshot(), {})

  storage.setItem(META_STORAGE_KEY, JSON.stringify({ version: 99, workspaces: { w1: {} } }))
  assert.deepEqual(createMetaStore({ storage, listen: false }).getSnapshot(), {})
})

test('meta store：导出 Host 文档，并在采纳 Host 值时更新本地缓存', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  store.set('w1', { icon: 'code', color: '#2f81f7' })
  assert.deepEqual(store.toDocument(), {
    version: 1,
    workspaces: {
      w1: { icon: 'code', color: '#2f81f7', folders: [] },
    },
  })
  store.replace({ version: 1, workspaces: { w2: { icon: 'terminal', color: null, folders: [] } } })
  assert.deepEqual(store.get('w1'), EMPTY_META)
  assert.equal(store.get('w2').icon, 'terminal')
  assert.deepEqual(JSON.parse(storage.getItem(META_STORAGE_KEY)).workspaces.w2.icon, 'terminal')
  store.replace({ version: 99, workspaces: { w3: { icon: 'code' } } })
  assert.deepEqual(store.getSnapshot(), {})
})

test('meta store：存储写入失败不提交内存快照', () => {
  const storage = fakeStorage()
  const store = createMetaStore({ storage, listen: false })
  store.set('w1', { icon: 'code' })
  const before = store.getSnapshot()
  storage.setItem = () => { throw new Error('quota') }
  assert.throws(() => store.set('w1', { icon: 'terminal' }), /quota/)
  assert.equal(store.getSnapshot(), before)
  assert.equal(store.get('w1').icon, 'code')
})

test('装饰 CSS：默认文件夹只染色，自定义图标用蒙版并隐藏原生图标', () => {
  const workspaces = { items: [{ workspaceId: 'w1' }, { workspaceId: 'w2' }] }
  const maskFor = () => 'url("mask")'
  assert.equal(buildDecorationCss({ meta: {}, workspaces, maskFor }), '')

  const folder = buildDecorationCss({
    meta: { w1: normalizeMeta({ color: '#2f81f7' }) },
    workspaces,
    maskFor,
  })
  assert.match(folder, /--wsed-color:#2f81f7/)
  assert.match(folder, /color:var\(--wsed-color,var\(--dsw-alias-label-tertiary\)\)/)
  assert.doesNotMatch(folder, /::before/)

  const custom = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code', color: '#2f81f7' }) },
    workspaces,
    maskFor,
  })
  assert.match(custom, /display:none/)
  assert.match(custom, /::before/)
  assert.match(custom, /--wsed-mask:url\("mask"\)/)
  assert.doesNotMatch(custom, /w2/)
})

test('装饰 CSS：无颜色继承三级文字色，缺蒙版时不破坏宿主图标', () => {
  const workspaces = { items: [{ workspaceId: 'w1' }] }
  const noColor = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code' }) },
    workspaces,
    maskFor: () => 'mask',
  })
  assert.match(noColor, /background-color:var\(--wsed-color,var\(--dsw-alias-label-tertiary\)\)/)

  const unavailable = buildDecorationCss({
    meta: { w1: normalizeMeta({ icon: 'code' }) },
    workspaces,
    maskFor: () => null,
  })
  assert.equal(unavailable, '')
})

test('svgMaskDataUrl 把图标转成自包含蒙版', () => {
  assert.equal(svgMaskDataUrl(null), null)
  assert.equal(svgMaskDataUrl(''), null)
  const url = svgMaskDataUrl('<svg stroke="currentColor"><path/></svg>')
  assert.match(url, /^url\("data:image\/svg\+xml,/)
  assert.equal(url.includes('currentColor'), false)
  assert.equal(decodeURIComponent(url.slice('url("data:image/svg+xml,'.length, -2)).includes('currentColor'), false)
})

test('请求 store 一次只保留一个编辑请求，并递增 key', () => {
  const store = createRequestStore()
  assert.equal(store.getSnapshot(), null)
  let calls = 0
  store.subscribe(() => { calls += 1 })
  store.open({ workspaceId: 'w1', path: '/a', displayTitle: 'A' })
  const first = store.getSnapshot()
  assert.equal(first.seq, 1)
  store.open({ workspaceId: 'w2', path: '/b', displayTitle: 'B' })
  assert.equal(store.getSnapshot().seq, 2)
  store.close()
  assert.equal(store.getSnapshot(), null)
  store.close()
  assert.equal(calls, 3)
})

test('中英文文案键一致', () => {
  assert.deepEqual(
    Object.keys(dictionaries.zh).sort(),
    Object.keys(dictionaries.en).sort(),
  )
})


// ---- 审计回归：#14 Host 路径校验/实时归属/pre-step/读失败保留/disposer，#4 弹窗持久化与上限 ----
const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms))

function createWorkspaceHostFixture({ data = { version: 1, workspaces: {} }, workspaces = [], agents = [], deps } = {}) {
  let currentData = data
  let readShouldFail = false
  const listeners = []
  const handle = {
    read: async () => {
      if (readShouldFail) throw new Error('temporary config read failure')
      return { data: currentData }
    },
    subscribe(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) } },
  }
  // Active registrations; disposer really removes the record from this list.
  const activeRegistrations = []
  const sandboxPolicy = {
    registerWritableRoot(target, directory) {
      const record = [target.id, directory]
      activeRegistrations.push(record)
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        const i = activeRegistrations.indexOf(record)
        if (i >= 0) activeRegistrations.splice(i, 1)
      }
    },
  }
  const handlers = new Map()
  const cleanups = []
  const effect = fn => {
    const cleanup = fn()
    if (typeof cleanup === 'function') cleanups.push(cleanup)
    return cleanup
  }
  const on = (event, fn) => {
    if (!handlers.has(event)) handlers.set(event, new Set())
    handlers.get(event).add(fn)
    return () => { handlers.get(event)?.delete(fn) }
  }
  const workspaceRegistry = { list: () => workspaces }
  const agentsApi = { list: () => agents }
  let contextOptions
  const systemPrompt = { context(opts) { contextOptions = opts; return () => {} } }
  const child = extra => ({ ...extra, effect, on, get: () => undefined })
  const ctx = {
    effect,
    get: () => undefined,
    inject(deps, run) {
      if (deps.includes('sandboxPolicy')) run(child({ agents: agentsApi, workspaceRegistry, sandboxPolicy }))
      else if (deps.includes('systemPrompt')) run(child({ workspaceRegistry, systemPrompt }))
    },
  }
  installWorkspaceEditorHost(ctx, { ensure: id => { assert.equal(id, 'workspace-editor'); return handle } }, deps)

  return {
    activeRegistrations,
    handlers,
    setData(next) { currentData = next; for (const fn of [...listeners]) fn() },
    failReads(value) { readShouldFail = value },
    emitSimple(event, payload) { for (const fn of handlers.get(event) ?? []) fn(payload) },
    runPreStep(nextFn) {
      let out
      for (const fn of handlers.get('agent/pre-step') ?? []) out = fn({ agent: null }, nextFn)
      return out
    },
    textFor(session) { return contextOptions.text({ agent: { session } }) },
    async dispose() { for (const cleanup of [...cleanups].reverse()) cleanup() },
  }
}

function contextExtras(text) {
  return text ? text.split('\n').slice(2).map(line => JSON.parse(line.slice(2))) : []
}

function makeDirs(t) {
  const base = mkdtempSync(join(tmpdir(), 'dsh-wsed-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const mk = name => { const p = join(base, name); mkdirSync(p, { recursive: true }); return p }
  return { base, mk }
}

test('host：配置对账通过真 disposer 移除旧可写根，删除配置与卸载彻底清空', async t => {
  const { mk } = makeDirs(t)
  const primary = mk('primary'), extra1 = mk('extra1'), extra2 = mk('extra2')
  const r1 = realpathSync(extra1), r2 = realpathSync(extra2)
  const session = { id: 's1', header: { cwd: primary } }
  const workspaces = [{ id: 'w1', path: primary, sessionIds: ['s1'] }]
  const fixture = createWorkspaceHostFixture({
    data: { version: 1, workspaces: { w1: { folders: [extra1] } } }, workspaces, agents: [{ session }],
  })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])
  assert.equal(contextExtras(fixture.textFor(session))[0], r1)

  fixture.setData({ version: 1, workspaces: { w1: { folders: [extra2] } } })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r2]], '旧目录 disposer 真正从 registrations 移除')
  assert.deepEqual(contextExtras(fixture.textFor(session)), [r2])
  assert.doesNotMatch(fixture.textFor(session), new RegExp(extra1))

  fixture.setData({ version: 1, workspaces: {} })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [])
  assert.equal(fixture.textFor(session), '')

  fixture.setData({ version: 1, workspaces: { w1: { folders: [extra1] } } })
  await tick()
  assert.equal(fixture.activeRegistrations.length, 1)
  await fixture.dispose()
  assert.deepEqual(fixture.activeRegistrations, [])
  assert.equal((fixture.handlers.get('agent/pre-step')?.size ?? 0), 0, '卸载后 pre-step 监听也清理')
})

test('host：相对/.. /NUL/超长/超32/重复/主目录/不存在目录/软链全部规范化去重，上下文与授权严格一致', async t => {
  const { base, mk } = makeDirs(t)
  const primary = mk('primary')
  const extraDirs = Array.from({ length: 36 }, (_, i) => mk(`extra-${i}`))
  const symlinkToFirst = join(base, 'link-extra-0')
  symlinkSync(extraDirs[0], symlinkToFirst)
  const symlinkToPrimary = join(base, 'link-primary')
  symlinkSync(primary, symlinkToPrimary)

  const rawFolders = [
    'relative/dir', '../escape', extraDirs[0] + '\0evil', join('/', 'x'.repeat(4100)), '', '   ',
    join(base, 'missing-dir'), primary, symlinkToPrimary,
    extraDirs[0], `  ${extraDirs[0]}  `, symlinkToFirst,
    ...extraDirs.slice(1),
  ]
  const session = { id: 's1', header: { cwd: primary } }
  const fixture = createWorkspaceHostFixture({
    data: { version: 1, workspaces: { w1: { folders: rawFolders } } },
    workspaces: [{ id: 'w1', path: primary, sessionIds: ['s1'] }],
    agents: [{ session }],
  })
  await tick()

  const granted = fixture.activeRegistrations.map(([, dir]) => dir)
  const inContext = contextExtras(fixture.textFor(session))
  const expected = extraDirs.map(d => realpathSync(d)).slice(0, MAX_FOLDERS)
  assert.equal(MAX_FOLDERS, 32)
  assert.deepEqual(granted, expected, '只授权存在的真实目录、去重、排除主目录、上限 32')
  assert.deepEqual(inContext, expected, '模型上下文目录列表与沙箱可写根严格一致')
  assert.equal(granted.includes(realpathSync(symlinkToPrimary)), false)
  assert.ok(granted.every(d => d !== realpathSync(primary) && d.length <= 4096))
  await fixture.dispose()
})

test('host：resolveExtraFolders 纯函数过滤规范化边界', t => {
  const { base, mk } = makeDirs(t)
  const primary = mk('primary'), other = mk('other')
  const linkOther = join(base, 'link-other')
  symlinkSync(other, linkOther)
  const out = resolveExtraFolders(primary, [other, linkOther, '  ' + other + '  ', primary, linkOtherFor(base, primary)])
  assert.deepEqual(out, [realpathSync(other)])
  assert.deepEqual(resolveExtraFolders(primary, 'not-array'), [])
  assert.deepEqual(resolveExtraFolders(primary, ['../rel', 'x\0y', '/' + 'a'.repeat(4097)]), [])
})

function linkOtherFor(base, target) {
  const p = join(base, `plink-${Math.random().toString(36).slice(2)}`)
  symlinkSync(target, p)
  return p
}

test('host：会话中途加入/移出工作区后 pre-step 与 domain/changed 让上下文和授权一致，next() 原样透传', async t => {
  const { mk } = makeDirs(t)
  const primary = mk('p1'), p2 = mk('p2'), extra1 = mk('e1'), extra2 = mk('e2')
  const r1 = realpathSync(extra1), r2 = realpathSync(extra2)
  const session = { id: 's1', header: { cwd: primary } }
  const workspaces = [
    { id: 'w1', path: primary, sessionIds: ['s1'] },
    { id: 'w2', path: p2, sessionIds: [] },
  ]
  const fixture = createWorkspaceHostFixture({
    data: { version: 1, workspaces: { w1: { folders: [extra1] }, w2: { folders: [extra2] } } },
    workspaces, agents: [{ session }],
  })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])

  // 会话中途从 w1 移入 w2，不发 agent/created。
  workspaces[0].sessionIds = []
  workspaces[1].sessionIds = ['s1']
  assert.deepEqual(contextExtras(fixture.textFor(session)), [r2], '上下文实时查询 workspaceRegistry.list()，不读旧缓存')

  const sentinel = { kind: 'enter', messages: [] }
  const ret = fixture.runPreStep(() => sentinel)
  assert.equal(ret, sentinel, 'agent/pre-step 原样返回 next() 的结果')
  assert.deepEqual(fixture.activeRegistrations, [['s1', r2]], 'pre-step 对账同步可写根')

  // 移出所有工作区，触发 domain/changed。
  workspaces[1].sessionIds = []
  session.header.cwd = mk('unowned-cwd')
  fixture.emitSimple('domain/changed', { domain: 'workspace' })
  assert.deepEqual(fixture.activeRegistrations, [])
  assert.equal(fixture.textFor(session), '')

  // 非成员会话按 cwd realpath 回退归属 w1（软链 cwd 也匹配）。
  workspaces[0].sessionIds = []
  session.header.cwd = linkOtherFor(mk('links'), primary)
  fixture.emitSimple('domain/changed', { domain: 'workspace' })
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])
  await fixture.dispose()
})

test('host：readProjects 失败保留上一份成功配置与现有授权，不做撤销', async t => {
  const { mk } = makeDirs(t)
  const primary = mk('p'), extra1 = mk('e1'), extra2 = mk('e2')
  const r1 = realpathSync(extra1), r2 = realpathSync(extra2)
  const session = { id: 's1', header: { cwd: primary } }
  const fixture = createWorkspaceHostFixture({
    data: { version: 1, workspaces: { w1: { folders: [extra1] } } },
    workspaces: [{ id: 'w1', path: primary, sessionIds: ['s1'] }],
    agents: [{ session }],
  })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])

  fixture.failReads(true)
  fixture.setData({ version: 1, workspaces: {} })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]], '读取失败不清空已有可写根')
  assert.deepEqual(contextExtras(fixture.textFor(session)), [r1], '读取失败不丢上一份成功 foldersByWorkspace')

  fixture.failReads(false)
  fixture.setData({ version: 1, workspaces: { w1: { folders: [extra2] } } })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r2]])
  await fixture.dispose()
})

test('host：pre-step 稳态 10s 缓存 extras 与 cwd canonical，readProjects 成功立即失效，TTL 到期兜底重解析', async t => {
  const { base, mk } = makeDirs(t)
  const primary = mk('primary'), extra1 = mk('extra1')
  const cwdLink = join(base, 'cwd-link')
  symlinkSync(primary, cwdLink)
  const r1 = realpathSync(extra1)
  const session = { id: 's1', header: { cwd: cwdLink } }
  // 故意不放 sessionIds，让 workspaceForSession 走 cwd realpath 回退路径。
  const workspaces = [{ id: 'w1', path: primary, sessionIds: [] }]
  let clock = 100_000
  let resolveCalls = 0
  let canonicalCalls = 0
  const fixture = createWorkspaceHostFixture({
    data: { version: 1, workspaces: { w1: { folders: [extra1] } } },
    workspaces,
    agents: [{ session }],
    deps: {
      now: () => clock,
      resolveExtraFolders(primaryPath, rawFolders) {
        resolveCalls += 1
        return resolveExtraFolders(primaryPath, rawFolders)
      },
      looseCanonical(value) {
        canonicalCalls += 1
        try { return realpathSync(value) } catch { return value }
      },
    },
  })
  await tick()
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])
  const initialResolveCalls = resolveCalls
  assert.ok(initialResolveCalls > 0)
  assert.ok(canonicalCalls > 0)
  const initialCanonicalCalls = canonicalCalls

  fixture.runPreStep(() => 'a')
  fixture.runPreStep(() => 'b')
  assert.equal(resolveCalls, initialResolveCalls, '第二次 pre-step 0 次目录解析/realpath/stat')
  assert.equal(canonicalCalls, initialCanonicalCalls, '稳态 cwd realpath 回退命中缓存，0 次 canonical 解析')
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]], '签名相同不新增 registerWritableRoot')

  // readProjects 成功立即清空 extras 缓存（不推进时钟也重新解析一次），随后回到稳态。
  fixture.setData({ version: 1, workspaces: { w1: { folders: [extra1] } } })
  await tick()
  assert.equal(resolveCalls, initialResolveCalls + 1, '配置读取成功后立即失效重算 extras')
  fixture.runPreStep(() => 'c')
  assert.equal(resolveCalls, initialResolveCalls + 1, '失效重算后再次 pre-step 回到缓存命中')

  // TTL 10s 到期后重新解析一次（含外部目录变化兜底），再次调用仍走缓存。
  clock += 10_001
  fixture.runPreStep(() => 'd')
  assert.equal(resolveCalls, initialResolveCalls + 2, 'TTL 到期后重新解析 extras')
  assert.ok(canonicalCalls > initialCanonicalCalls, 'TTL 到期后 cwd canonical 缓存同样过期')
  const afterTtlResolve = resolveCalls
  fixture.runPreStep(() => 'e')
  assert.equal(resolveCalls, afterTtlResolve, 'TTL 重算后稳态不再解析')
  assert.deepEqual(fixture.activeRegistrations, [['s1', r1]])
  await fixture.dispose()
})

// ---- WorkspaceEditorDialog 测试：用 esbuild 打包真实 dialog.js 并注入 hook 运行时 ----
let dialogModulePromise = null
function loadDialogModule(React) {
  if (!dialogModulePromise) {
    dialogModulePromise = (async () => {
      const result = await esbuildBuild({
        entryPoints: [new URL('../packages/settings-silicon-based/src/workspace-editor/dialog.js', import.meta.url).pathname],
        bundle: true, format: 'cjs', write: false, platform: 'browser',
        external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
        plugins: [{ name: 'svg-stub', setup(b) {
          b.onLoad({ filter: /\.svg$/ }, () => ({ contents: 'data:image/svg+xml;base64,PHN2Zy8+', loader: 'text' }))
        } }],
      })
      return result.outputFiles[0].text
    })()
  }
  return dialogModulePromise.then(code => {
    const mod = { exports: {} }
    const req = id => {
      if (id === 'react') return React
      if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return primitivesStub
      throw new Error(`unexpected dep ${id}`)
    }
    new Function('require', 'module', 'exports', code)(req, mod, mod.exports)
    return mod.exports
  })
}

function createHookReact() {
  const hooks = []
  let cursor = 0
  let effectQueue = []
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    Fragment: Symbol('Fragment'),
    useState(initial) {
      const i = cursor++
      if (!(i in hooks)) hooks[i] = { value: typeof initial === 'function' ? initial() : initial }
      const cell = hooks[i]
      return [cell.value, next => { cell.value = typeof next === 'function' ? next(cell.value) : next }]
    },
    useRef(initial) {
      const i = cursor++
      if (!(i in hooks)) hooks[i] = { current: initial }
      return hooks[i]
    },
    useId() { cursor++; return 'wsed-test' },
    useEffect(fn, deps) {
      const i = cursor++
      let cell = hooks[i]
      if (!cell) { cell = { initialized: false, deps: undefined, cleanup: undefined }; hooks[i] = cell }
      const changed = !cell.initialized || deps === undefined || deps.some((d, k) => !Object.is(d, cell.deps?.[k]))
      if (!changed) return
      effectQueue.push(() => {
        if (typeof cell.cleanup === 'function') cell.cleanup()
        cell.cleanup = fn()
        cell.deps = deps
        cell.initialized = true
      })
    },
  }
  function run(component, props) {
    cursor = 0
    effectQueue = []
    const tree = component(props)
    const pending = effectQueue
    effectQueue = []
    for (const fn of pending) fn()
    return tree
  }
  function unmount() { for (const h of hooks) h?.cleanup?.() }
  return { React, run, unmount }
}

function walkNodes(node, visit) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { for (const c of node) walkNodes(c, visit); return }
  visit(node)
  if (Array.isArray(node.children)) walkNodes(node.children, visit)
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function makeDialogHarness(t, overrides = {}) {
  const runtime = createHookReact()
  const { WorkspaceEditorDialog } = await loadDialogModule(runtime.React)
  const tFn = (key, params) => {
    let text = dictionaries.zh[key] ?? key
    if (params) for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
    return text
  }
  const primary = '/ws/primary'
  const baseMeta = overrides.initialMeta ?? { icon: null, color: null, folders: [] }
  const props = {
    request: { workspaceId: 'w1', path: primary, displayTitle: baseMeta.title ?? 'Original' },
    t: tFn,
    workspaces: overrides.workspaces ?? { rename: async () => {} },
    list: { phase: 'ready', items: [{ workspaceId: 'w1', title: 'Original', path: primary }] },
    initialMeta: baseMeta,
    metaStore: overrides.metaStore ?? { set: async () => ({ ok: true }) },
    pickDirectory: overrides.pickDirectory ?? (async () => null),
    checkDirectory: overrides.checkDirectory,
    onClose: overrides.onClose ?? (() => {}),
  }
  t.after(() => runtime.unmount())
  const render = () => runtime.run(WorkspaceEditorDialog, props)
  const findSave = tree => {
    let found
    walkNodes(tree.props.footer, n => { if (found === undefined && n.type === primitivesStub.Button && n.props?.variant === 'primary') found = n })
    return found
  }
  const findAdd = tree => walkAndFind(tree, n => n.props?.icon !== undefined && n.type === primitivesStub.Button)
  const inputs = tree => { const out = []; walkNodes(tree, n => { if (n.props?.className === 'wsed-folder-input') out.push(n) }); return out }
  const errors = tree => { const out = []; walkNodes(tree, n => { if (n.props?.role === 'alert') out.push(n.children.filter(Boolean).join('')) }); return out }
  const allText = tree => { const parts = []; walkNodes(tree, n => { if (n.children) for (const c of n.children) if (typeof c === 'string') parts.push(c) }); return parts.join(' ') }
  return { render, props, findSave, findAdd, inputs, errors, allText }
}

function walkAndFind(node, pred) {
  let found
  walkNodes(node, n => { if (found === undefined && pred(n)) found = n })
  return found
}

test('弹窗：await Host 持久化成功后才关弹窗，保存期间 busy 防重复提交', async t => {
  let closed = 0
  const gate = deferred()
  const setCalls = []
  const h = await makeDialogHarness(t, {
    metaStore: { set(...args) { setCalls.push(args); return gate.promise } },
    onClose: () => { closed += 1 },
  })
  const clickSave = () => h.findSave(h.render()).props.onClick()
  clickSave()
  clickSave() // 立即重复点击：savingRef 同步拦截
  assert.equal(setCalls.length, 1, '两次快速点击只发起一次写入')
  await tick()
  assert.equal(closed, 0, 'Host 落盘未完成前不关弹窗')
  const busyTree = h.render()
  assert.equal(h.findSave(busyTree).props.disabled, true)
  assert.equal(h.findAdd(busyTree).props.disabled, true)
  gate.resolve({ ok: true })
  await tick()
  assert.equal(closed, 1, 'Host 成功后关闭一次')
})

test('弹窗：Host 保存失败保持弹窗打开并显示本地化错误，不泄露服务端路径也不回滚 baseMeta', async t => {
  let closed = 0
  const baseMeta = { icon: 'code', color: '#2f81f7', folders: [] }
  const calls = []
  let fail = true
  const h = await makeDialogHarness(t, {
    initialMeta: baseMeta,
    metaStore: {
      async set(...args) {
        calls.push(args)
        if (fail) throw Object.assign(new Error('EACCES /Users/alice/private/config-workspace-editor.json'), { code: 'http' })
        return { ok: true }
      },
    },
    onClose: () => { closed += 1 },
  })
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(closed, 0, '失败不关闭弹窗')
  assert.equal(calls.length, 1, '没有用旧 baseMeta 回滚覆盖 metaStore')
  let errs = h.errors(h.render())
  assert.ok(errs.includes(dictionaries.zh.saveFailed), JSON.stringify(errs))
  assert.ok(!errs.join(' ').includes('/Users/alice'), '错误文案不泄露服务器路径')
  assert.ok(h.findSave(h.render()).props.disabled === false, '失败后保存按钮恢复可用')

  // 用户点击重试：第二次成功后关闭。
  fail = false
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(closed, 1)
})

test('弹窗：rename 成功但 Host 写失败后重试不重复 rename，rename 失败则不写 meta', async t => {
  let closed = 0
  let renameCalls = 0
  let setCalls = 0
  let hostFail = true
  const h = await makeDialogHarness(t, {
    workspaces: { async rename(id, name) { renameCalls += 1 } },
    metaStore: { async set() { setCalls += 1; if (hostFail) throw new Error('offline'); return { ok: true } } },
    onClose: () => { closed += 1 },
  })
  // 改名称（list.items 里 current.title 故意保持旧值不变以测试幂等保护）。
  const nameInput = walkAndFind(h.render(), n => n.props?.className === 'wsed-name')
  nameInput.props.onChange({ target: { value: 'New Name' } })
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(renameCalls, 1)
  assert.equal(closed, 0)
  assert.ok(h.errors(h.render()).includes(dictionaries.zh.saveFailed))

  hostFail = false
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(renameCalls, 1, '重试时已改名成功不再重复调用 rename')
  assert.equal(setCalls, 2)
  assert.equal(closed, 1)

  // rename 本身失败：不写 meta，报 renameFailed。
  let metaOnRenameFail = 0
  const h2 = await makeDialogHarness(t, {
    workspaces: { async rename() { throw new Error('conflict path /secret/name') } },
    metaStore: { async set() { metaOnRenameFail += 1 } },
  })
  walkAndFind(h2.render(), n => n.props?.className === 'wsed-name').props.onChange({ target: { value: 'Other' } })
  h2.findSave(h2.render()).props.onClick()
  await tick()
  assert.equal(metaOnRenameFail, 0)
  const errs2 = h2.errors(h2.render())
  assert.ok(errs2.includes(dictionaries.zh.renameFailed))
  assert.ok(!errs2.join(' ').includes('/secret/name'))
})

test('弹窗：MAX_FOLDERS 上限禁用添加，33 个历史脏数据显式提示并阻止静默截断保存，删减后可保存', async t => {
  const paths33 = Array.from({ length: 33 }, (_, i) => `/extra/${i}`)
  assert.equal(normalizeMeta({ folders: paths33 }).folders.length, 33, 'normalizeMeta 不静默截断 33 条脏数据')

  const setArgs = []
  let closed = 0
  const h = await makeDialogHarness(t, {
    initialMeta: { icon: null, color: null, folders: paths33 },
    metaStore: { async set(id, v) { setArgs.push(v); return { ok: true } } },
    onClose: () => { closed += 1 },
  })
  const tree = h.render()
  assert.equal(h.findAdd(tree).props.disabled, true, '超过上限时添加按钮 disabled')
  assert.ok(h.errors(tree).includes(dictionaries.zh.foldersTooMany.replace('{max}', String(MAX_FOLDERS))))
  h.findSave(tree).props.onClick()
  await tick()
  assert.equal(closed, 0, '超上限保存留在弹窗')
  assert.equal(setArgs.length, 0, '超上限不静默截断提交')

  // 删除 2 个目录（即使不可用目录也可删除）后保存 31 条全部保留。
  const removeButtons = treeList => { const out = []; walkNodes(treeList, n => { if (n.type === 'button' && n.props?.className === 'wsed-folder-remove') out.push(n) }); return out }
  removeButtons(h.render())[0].props.onClick()
  removeButtons(h.render())[0].props.onClick()
  assert.equal(h.findAdd(h.render()).props.disabled, false)
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(closed, 1)
  assert.equal(setArgs[0].folders.length, 31)
})

test('弹窗：空路径/超长/相对路径输入有明确反馈且不丢草稿；不可用目录标识且可删除', async t => {
  const folderInput = tree => h.inputs(tree)[0]
  const h = await makeDialogHarness(t, {
    initialMeta: { icon: null, color: null, folders: ['/gone'] },
    checkDirectory: async p => p !== '/gone',
  })
  // 纯空格草稿：给出明确非空提示，不静默忽略也不打开目录选择器。
  folderInput(h.render()).props.onChange({ target: { value: '   ' } })
  folderInput(h.render()).props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
  assert.ok(h.errors(h.render()).includes(dictionaries.zh.folderEmpty))
  assert.equal(folderInput(h.render()).props.value, '   ', '失败草稿保留在输入框中')

  const longPath = '/' + 'a'.repeat(MAX_FOLDER_LENGTH + 1)
  folderInput(h.render()).props.onChange({ target: { value: longPath } })
  folderInput(h.render()).props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
  assert.ok(h.errors(h.render()).includes(dictionaries.zh.folderTooLong))

  folderInput(h.render()).props.onChange({ target: { value: 'relative/dir' } })
  folderInput(h.render()).props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
  assert.ok(h.errors(h.render()).includes(dictionaries.zh.folderNotAbsolute))

  folderInput(h.render()).props.onChange({ target: { value: '  /new-valid-dir  ' } })
  folderInput(h.render()).props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
  assert.equal(h.errors(h.render()).length, 0)
  assert.equal(folderInput(h.render()).props.value, '', '添加成功后清空草稿')
  assert.ok(h.allText(h.render()).includes('/new-valid-dir'.split('/').pop()))

  // 目录可用性标识：'/gone' 标记 folderMissing，'/new-valid-dir' 不标记。
  await tick(20)
  const tree = h.render()
  assert.ok(h.allText(tree).includes(dictionaries.zh.folderMissing))
  const removeButtons = []
  walkNodes(tree, n => { if (n.type === 'button' && n.props?.className === 'wsed-folder-remove') removeButtons.push(n) })
  assert.equal(removeButtons.length, 2)
  assert.equal(removeButtons.every(b => b.props.disabled === false), true, '不可用目录不阻塞删除按钮')
  removeButtons[0].props.onClick() // remove /gone
  await tick(10)
  assert.ok(!h.allText(h.render()).includes(dictionaries.zh.folderMissing))

  // 目录选择器返回空（取消）不报错也不关闭；选择器抛错用本地化 pickFailed 不泄露内部 message。
  let pickerMode = 'null'
  const h2 = await makeDialogHarness(t, {
    pickDirectory: async () => { if (pickerMode === 'error') throw new Error('internal picker path'); return null },
  })
  await h2.findAdd(h2.render()).props.onClick()
  await tick()
  assert.equal(h2.errors(h2.render()).length, 0)
  pickerMode = 'error'
  await h2.findAdd(h2.render()).props.onClick()
  await tick()
  assert.ok(h2.errors(h2.render()).includes(dictionaries.zh.pickFailed))
  assert.ok(!h2.errors(h2.render()).join(' ').includes('internal picker path'))
})

test('工作区 locale：所有 t() 引用键在 zh/en 中都存在', () => {
  for (const key of [
    'saveFailed', 'renameFailed', 'pickFailed', 'folderPathLabel', 'folderPathPlaceholder',
    'folderEmpty', 'folderTooLong', 'folderNotAbsolute', 'folderIsPrimary', 'folderDuplicate',
    'foldersLimitHint', 'foldersTooMany', 'folderMissing',
  ]) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
  }
})

test('install.js metaStore 接入真实 hostConfig：set/remove 返回可 await 落盘 Promise，失败 reject 且可重试 persist', async t => {
  const prevWindow = globalThis.window
  const prevFetch = globalThis.fetch
  const prevStorage = globalThis.localStorage
  globalThis.window = { __DSH_BOOT__: true }
  const storage = new Map()
  globalThis.localStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  }
  let disk = null, revision = 0, failPost = false
  globalThis.fetch = async (url, init) => {
    if (!init || !init.method) {
      return { ok: true, json: async () => ({ ok: true, data: disk ?? { version: 1, workspaces: {} }, revision, absent: disk === null }) }
    }
    if (failPost) throw new Error('host offline')
    const body = JSON.parse(init.body)
    if (body.revision !== revision) return { ok: false, status: 409, json: async () => ({ ok: false, code: 'conflict' }) }
    disk = body.data; revision += 1
    return { ok: true, json: async () => ({ ok: true, data: disk, revision }) }
  }
  t.after(() => {
    globalThis.window = prevWindow
    globalThis.fetch = prevFetch
    globalThis.localStorage = prevStorage
    if (prevWindow === undefined) delete globalThis.window
    if (prevFetch === undefined) delete globalThis.fetch
    if (prevStorage === undefined) delete globalThis.localStorage
  })

  const code = await (async () => {
    const result = await esbuildBuild({
      entryPoints: [new URL('../packages/settings-silicon-based/src/workspace-editor/install.js', import.meta.url).pathname],
      bundle: true, format: 'cjs', write: false, platform: 'browser',
      external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
      plugins: [{ name: 'svg-stub', setup(b) {
        b.onLoad({ filter: /\.svg$/ }, () => ({ contents: 'data:image/svg+xml;base64,PHN2Zy8+', loader: 'text' }))
      } }],
    })
    return result.outputFiles[0].text
  })()
  const reactStub = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(id => {
    if (id === 'react') return reactStub
    if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return primitivesStub
    throw new Error(`unexpected ${id}`)
  }, mod, mod.exports)

  const slots = new Map()
  const cleanups = []
  const ctx = {
    effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c },
    get(name) {
      if (name === 'remote') return { directoryPicker: { list: async p => ({ ok: p !== '/gone' }) } }
      if (name === 'uiWorkspace') {
        return { listDirectory: async p => { if (p === '/gone') throw new Error('missing'); return { path: p } } }
      }
      return undefined
    },
    slots: { inject(_n, run) { run() }, register(opts, component) { slots.set(opts.name, component); return () => {} } },
    contextMenus: { register() { return () => {} } },
  }
  mod.exports.installWorkspaceEditor(ctx, { t: (k) => k, name: 'test-wsed' })
  await tick(20)

  const overlayEl = slots.get('shell.overlay')()
  assert.equal(await overlayEl.props.checkDirectory('/ok-dir'), true)
  assert.equal(await overlayEl.props.checkDirectory('/gone'), false)
  const metaStore = overlayEl.props.metaStore
  assert.equal(typeof metaStore.set, 'function')
  await metaStore.set('w1', { icon: 'code', folders: ['/extra'] })
  assert.equal(disk.workspaces.w1.icon, 'code', 'set() resolve 时 Host 已经落盘')
  assert.equal(JSON.parse(storage.get(metaStore.key)).workspaces.w1.icon, 'code', 'localStorage 缓存同步更新')

  // 离线时 metaStore.set reject（交给弹窗 try/catch 报错保持打开）。
  failPost = true
  await assert.rejects(metaStore.set('w1', { icon: 'terminal', folders: [] }))
  assert.equal(disk.workspaces.w1.icon, 'code')
  failPost = false
  // 重试 persist 后本地保留的改动同步成功。
  await metaStore.persist()
  assert.equal(disk.workspaces.w1.icon, 'terminal')

  await metaStore.remove('w1')
  assert.equal(disk.workspaces.w1, undefined)

  for (const c of cleanups.reverse()) c()
  await assert.rejects(metaStore.persist(), { code: 'closed' })
})
