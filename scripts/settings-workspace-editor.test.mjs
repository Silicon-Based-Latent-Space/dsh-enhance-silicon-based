import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMetaStore, EMPTY_META, META_STORAGE_KEY, normalizeAll, normalizeMeta,
} from '../packages/settings-silicon-based/src/workspace-editor/meta.js'
import { buildDecorationCss, svgMaskDataUrl } from '../packages/settings-silicon-based/src/workspace-editor/decoration-css.js'
import { createRequestStore } from '../packages/settings-silicon-based/src/workspace-editor/request-store.js'
import { dictionaries } from '../packages/settings-silicon-based/src/workspace-editor/locale.js'
import { COLORS, isColor, normalizeColor } from '../packages/settings-silicon-based/src/workspace-editor/colors.js'
import { ICON_DEFS, isIconId } from '../packages/settings-silicon-based/src/workspace-editor/icon-ids.js'
import { installWorkspaceEditorHost } from '../packages/settings-silicon-based/host/workspace-editor.js'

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

test('host：次要文件夹进入 Session 可写根和模型上下文，配置变化后重新对账', async () => {
  let data = { version: 1, workspaces: { w1: { folders: ['/extra'] } } }
  const listeners = []
  const handle = {
    read: async () => ({ data }),
    subscribe(listener) { listeners.push(listener); return () => {} },
  }
  const store = { ensure: id => { assert.equal(id, 'workspace-editor'); return handle } }
  const session = { id: 's1', header: { cwd: '/primary' } }
  const workspace = { id: 'w1', path: '/primary', sessionIds: ['s1'] }
  const registrations = []
  const sandboxPolicy = {
    registerWritableRoot(target, directory) {
      registrations.push([target.id, directory])
      return () => {}
    },
  }
  let contextOptions
  const systemPrompt = { context(options) { contextOptions = options; return () => {} } }
  const cleanups = []
  const effect = fn => {
    const cleanup = fn()
    if (typeof cleanup === 'function') cleanups.push(cleanup)
    return cleanup
  }
  const child = extra => ({
    ...extra,
    effect,
    on() { return () => {} },
    get() { return undefined },
  })
  const ctx = {
    effect,
    inject(deps, run) {
      if (deps.includes('sandboxPolicy')) {
        run(child({
          agents: { list: () => [{ session }] },
          workspaceRegistry: { list: () => [workspace] },
          sandboxPolicy,
        }))
      } else if (deps.includes('systemPrompt')) {
        run(child({ workspaceRegistry: { list: () => [workspace] }, systemPrompt }))
      }
    },
    get() { return undefined },
  }

  installWorkspaceEditorHost(ctx, store)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(registrations, [['s1', '/extra']])
  assert.equal(contextOptions.name, 'workspace-editor:source-folders')
  const text = contextOptions.text({ agent: { session } })
  assert.match(text, /\/primary.*primary/)
  assert.match(text, /\/extra/)

  data = { version: 1, workspaces: { w1: { folders: ['/extra-2'] } } }
  listeners[0]()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(registrations, [['s1', '/extra'], ['s1', '/extra-2']])
  for (const cleanup of cleanups) cleanup()
})
