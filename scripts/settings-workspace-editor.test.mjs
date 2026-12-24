import test from 'node:test'
import assert from 'node:assert/strict'
import { build as esbuildBuild } from 'esbuild'
import { primitivesStub } from './primitives-stub.mjs'
import {
  createMetaStore, EMPTY_META, META_STORAGE_KEY, normalizeAll, normalizeMeta,
} from '../packages/settings-silicon-based/src/workspace-editor/meta.js'
import { buildDecorationCss, svgMaskDataUrl } from '../packages/settings-silicon-based/src/workspace-editor/decoration-css.js'
import { createRequestStore } from '../packages/settings-silicon-based/src/workspace-editor/request-store.js'
import { dictionaries } from '../packages/settings-silicon-based/src/workspace-editor/locale.js'
import { COLORS, isColor, normalizeColor } from '../packages/settings-silicon-based/src/workspace-editor/colors.js'
import { ICON_DEFS, isIconId } from '../packages/settings-silicon-based/src/workspace-editor/icon-ids.js'

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, value) },
    removeItem(key) { map.delete(key) },
  }
}

const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms))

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

test('normalizeMeta：只保留图标与颜色，旧文件夹字段被忽略', () => {
  assert.equal(normalizeMeta(null), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'folder', color: null }), EMPTY_META)
  assert.equal(normalizeMeta({ icon: 'bogus', color: '#zzzzzz' }), EMPTY_META)

  const meta = normalizeMeta({ icon: 'code', color: '#A371F7', folders: ['/legacy', '/legacy2'] })
  assert.deepEqual(meta, { icon: 'code', color: '#a371f7' })
  assert.equal('folders' in meta, false)
  assert.equal(Object.isFrozen(meta), true)
})

test('normalizeAll：跳过空 id、原型键和空条目', () => {
  const all = normalizeAll(JSON.parse('{"__proto__":{"icon":"code"},"constructor":{"icon":"terminal"}}'))
  assert.deepEqual(Object.keys(all), [])
  assert.equal(Object.getPrototypeOf(all), Object.prototype)

  const valid = normalizeAll({
    '': { icon: 'code' },
    w1: { icon: 'code' },
    w2: { icon: 'folder', color: null },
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

  const saved = store.set('w1', { icon: 'code', color: '#2F81F7', folders: ['/legacy'] })
  assert.equal(saved.icon, 'code')
  assert.deepEqual(saved, { icon: 'code', color: '#2f81f7' })
  assert.equal(store.getSnapshot() === initial, false)
  assert.equal(store.get('w1').color, '#2f81f7')
  assert.equal(calls, 1)
  assert.equal(JSON.parse(storage.getItem(META_STORAGE_KEY)).version, 1)

  const afterSave = store.getSnapshot()
  store.set('w1', { icon: null, color: '#2f81f7' })
  assert.equal(store.getSnapshot() === afterSave, false)
  assert.equal(store.get('w1').icon, null)

  store.set('w1', { icon: null, color: null })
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
    workspaces: { w1: { icon: 'code', color: '#2f81f7' } },
  })
  store.replace({ version: 1, workspaces: { w2: { icon: 'terminal', color: null } } })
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

test('请求 store 一次只保留一个外观请求，并递增 key', () => {
  const store = createRequestStore()
  assert.equal(store.getSnapshot(), null)
  let calls = 0
  store.subscribe(() => { calls += 1 })
  store.open({ workspaceId: 'w1' })
  const first = store.getSnapshot()
  assert.equal(first.seq, 1)
  store.open({ workspaceId: 'w2' })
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

test('外观 locale：弹窗引用的每个键在 zh/en 中都存在', () => {
  for (const key of [
    'action', 'title', 'close', 'lede', 'icon', 'color', 'systemIcon', 'systemColor',
    'colorLabel', 'cancel', 'save', 'saving', 'saveFailed',
    ...ICON_DEFS.map(def => `icon.${def.id}`),
  ]) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
  }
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
  const props = {
    request: { workspaceId: 'w1' },
    t: tFn,
    initialMeta: overrides.initialMeta ?? { icon: null, color: null },
    metaStore: overrides.metaStore ?? { set: async () => ({ ok: true }) },
    onClose: overrides.onClose ?? (() => {}),
  }
  t.after(() => runtime.unmount())
  const render = () => runtime.run(WorkspaceEditorDialog, props)
  const findSave = tree => {
    let found
    walkNodes(tree.props.footer, n => { if (found === undefined && n.type === primitivesStub.Button && n.props?.variant === 'primary') found = n })
    return found
  }
  const buttons = tree => { const out = []; walkNodes(tree, n => { if (n.type === 'button') out.push(n) }); return out }
  const errors = tree => { const out = []; walkNodes(tree, n => { if (n.props?.role === 'alert') out.push(n.children.filter(Boolean).join('')) }); return out }
  const allText = tree => { const parts = []; walkNodes(tree, n => { if (n.children) for (const c of n.children) if (typeof c === 'string') parts.push(c) }); return parts.join(' ') }
  return { render, props, findSave, buttons, errors, allText }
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
  assert.equal(h.buttons(busyTree).every(button => button.props.disabled === true), true, '保存期间所有选择按钮禁用')
  gate.resolve({ ok: true })
  await tick()
  assert.equal(closed, 1, 'Host 成功后关闭一次')
})

test('弹窗：Host 保存失败保持弹窗打开并显示本地化错误，重试成功', async t => {
  let closed = 0
  const calls = []
  let fail = true
  const h = await makeDialogHarness(t, {
    initialMeta: { icon: 'code', color: '#2f81f7' },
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
  assert.equal(calls.length, 1)
  const errs = h.errors(h.render())
  assert.ok(errs.includes(dictionaries.zh.saveFailed), JSON.stringify(errs))
  assert.ok(!errs.join(' ').includes('/Users/alice'), '错误文案不泄露服务器路径')
  assert.equal(h.findSave(h.render()).props.disabled, false, '失败后保存按钮恢复可用')

  fail = false
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(closed, 1)
})

test('弹窗：图标与颜色选择写入 meta，系统默认值写 null，旧 folders 不再提交', async t => {
  const calls = []
  let closed = 0
  const h = await makeDialogHarness(t, {
    initialMeta: { icon: 'code', color: '#2f81f7', folders: ['/legacy'] },
    metaStore: { async set(...args) { calls.push(args); return { ok: true } } },
    onClose: () => { closed += 1 },
  })
  const tree = h.render()
  const codeChoice = h.buttons(tree).find(button => button.props['aria-label'] === dictionaries.zh['icon.code'])
  assert.ok(codeChoice, '图标选择按钮存在')
  assert.equal(codeChoice.props['aria-pressed'], true)

  const terminalChoice = h.buttons(h.render()).find(button => button.props['aria-label'] === dictionaries.zh['icon.terminal'])
  terminalChoice.props.onClick()
  const greenChoice = h.buttons(h.render()).find(button => button.props.style?.['--wsed-swatch-color'] === '#3fb950')
  greenChoice.props.onClick()
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.deepEqual(calls, [['w1', { icon: 'terminal', color: '#3fb950' }]])
  assert.equal(closed, 1)

  const reset = await makeDialogHarness(t, {
    initialMeta: { icon: 'terminal', color: '#3fb950' },
    metaStore: { async set(...args) { calls.push(args); return { ok: true } } },
  })
  const systemIcon = reset.buttons(reset.render()).find(button => button.props['aria-label'] === dictionaries.zh.systemIcon)
  systemIcon.props.onClick()
  const systemColor = reset.buttons(reset.render()).find(button => button.props['aria-label'] === dictionaries.zh.systemColor)
  systemColor.props.onClick()
  reset.findSave(reset.render()).props.onClick()
  await tick()
  assert.deepEqual(calls.at(-1), ['w1', { icon: null, color: null }])
})

test('弹窗：⌘/Ctrl+Enter 保存，Esc 由 Modal onClose 交给宿主处理', async t => {
  let closed = 0
  const calls = []
  const h = await makeDialogHarness(t, {
    metaStore: { async set(...args) { calls.push(args); return { ok: true } } },
    onClose: () => { closed += 1 },
  })
  const tree = h.render()
  const form = (() => {
    let found
    walkNodes(tree, n => { if (found === undefined && n.props?.className === 'wsed-form') found = n })
    return found
  })()
  form.props.onKeyDown({ key: 'Enter', metaKey: true, preventDefault() {} })
  await tick()
  assert.equal(calls.length, 1)
  assert.equal(closed, 1)
})

test('install.js：只注册外观菜单（order 110）与 overlays，名称/文件夹动作不接管', async t => {
  const prevWindow = globalThis.window
  const prevFetch = globalThis.fetch
  const prevStorage = globalThis.localStorage
  globalThis.window = undefined
  delete globalThis.window
  t.after(() => {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
    if (prevFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = prevFetch
    if (prevStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prevStorage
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
  const menus = []
  const cleanups = []
  const ctx = {
    effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c },
    get(name) { return name === 'workspaces' ? { list: { getSnapshot: () => ({ phase: 'ready', items: [] }), subscribe: () => () => {} } } : undefined },
    slots: { inject(_n, run) { run() }, register(opts, component) { slots.set(opts.name, component); return () => {} } },
    contextMenus: { register(config) { menus.push(config); return () => {} } },
    locale: {},
  }
  mod.exports.installWorkspaceEditor(ctx, { t: (k) => k, name: 'test-wsed' })

  assert.equal(slots.has('contextMenu.icon'), true)
  assert.equal(slots.has('shell.overlay'), true)
  assert.equal(menus.length, 1)
  const menu = menus[0]
  assert.equal(menu.target, 'workspace')
  assert.equal(menu.order, 110)
  const actions = menu.resolve({ workspaceId: 'w1', displayTitle: 'Demo' })
  assert.equal(actions.length, 1)
  assert.equal(actions[0].id, 'edit-workspace-appearance')
  assert.equal(actions[0].label, 'workspaceEditor.action')
  assert.equal(actions[0].icon.key, 'test-wsed.workspace-editor.edit')
  // 运行菜单动作只打开外观弹窗；没有 rename / pickDirectory / listDirectory 调用。
  actions[0].run()
  const overlayEl = slots.get('shell.overlay')()
  const request = overlayEl.props.requests.getSnapshot()
  assert.equal(request.workspaceId, 'w1')

  for (const c of cleanups.reverse()) c()
})
