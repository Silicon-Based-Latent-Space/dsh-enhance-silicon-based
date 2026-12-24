import test from 'node:test'
import assert from 'node:assert/strict'
import { build as esbuildBuild } from 'esbuild'
import { primitivesStub } from './primitives-stub.mjs'
import {
  createMetaStore, EMPTY_META, META_STORAGE_KEY, normalizeAll, normalizeMeta,
} from '../packages/settings-silicon-based/src/workspace-editor/meta.js'
import { buildDecorationCss, svgMaskDataUrl } from '../packages/settings-silicon-based/src/workspace-editor/decoration-css.js'
import { findOfficialEditProjectEntry, followEditProjectDialog } from '../packages/settings-silicon-based/src/workspace-editor/takeover.js'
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

test('中英文文案键一致，弹窗标题已更名', () => {
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  assert.equal(dictionaries.zh.title, '编辑工作区')
  assert.equal(dictionaries.en.title, 'Edit workspace')
})

test('外观 locale：弹窗引用的每个键在 zh/en 中都存在', () => {
  for (const key of [
    'title', 'icon', 'color', 'systemIcon', 'systemColor', 'colorLabel', 'saving', 'appearanceSaveFailed',
    ...ICON_DEFS.map(def => `icon.${def.id}`),
  ]) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
  }
})

// Official workspace namespace strings referenced by the combined dialog.
const officialStrings = {
  'project.edit.title': '编辑工作区',
  'project.field.folders': '目录',
  'project.field.foldersHint': '目录的修改对这个工作区的全部会话生效，已有会话从下一轮开始使用新的目录',
  'project.folder.main': '主目录',
  'project.folder.makeMain': '设为主目录',
  'project.folder.remove': '移除 {name}',
  'project.folder.add': '添加文件夹',
  'project.folder.unavailable': '不可用',
  'project.folder.unavailableReason': '这个文件夹不存在，或者不是文件夹',
  'project.error.foldersUnavailable': '标为「不可用」的文件夹不存在或不是文件夹，请移除后重试。',
  'project.error.foldersInvalid': '有文件夹不存在或不是文件夹，请移除后重试。',
  'project.error.gone': '这个工作区已不存在。',
  'project.error.saveFailed': '保存失败，请重试。',
  'field.workspaceName': '工作区名称',
  'workspace.defaultName': '默认工作区',
  'close': '关闭',
  'cancel': '取消',
  'save': '保存',
}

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
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(c => c !== false && c !== undefined) }),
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
    let tree = component(props)
    while (tree && typeof tree.type === 'function') tree = tree.type(tree.props)
    const pending = effectQueue
    effectQueue = []
    for (const fn of pending) fn()
    return tree
  }
  function unmount() { for (const h of hooks) h?.cleanup?.() }
  return { React, run, unmount }
}

function walkNodes(node, visit, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return
  if (Array.isArray(node)) { for (const c of node) walkNodes(c, visit, seen); return }
  seen.add(node)
  if (typeof node.type === 'function' && node.type !== primitivesStub.Button && node.type !== primitivesStub.Input) {
    walkNodes(node.type(node.props), visit, seen)
  }
  visit(node)
  walkNodes(node.children, visit, seen)
  if (node.props?.footer) walkNodes(node.props.footer, visit, seen)
}

function formatText(template, params) {
  let text = String(template ?? '')
  if (params) for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  return text
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function makeDialogHarness(t, overrides = {}) {
  const runtime = createHookReact()
  const { WorkspaceEditorDialog } = await loadDialogModule(runtime.React)
  const project = overrides.project ?? {
    workspaceId: 'w1', defaultEnvironmentId: 'env1', path: '/Users/alice/one', title: 'Demo', sessionIds: [],
  }
  const resources = overrides.resources ?? [{ kind: 'dir', path: '/Users/alice/one' }, { kind: 'dir', path: '/srv/two' }]
  const unavailable = overrides.unavailable ?? new Set()
  const metaState = { current: overrides.initialMeta ?? { icon: null, color: null } }
  const calls = { saveProject: [], metaSet: [], settle: 0, checkFolders: [], factory: [] }

  const metaStore = overrides.metaStore ?? {
    get: id => id === project.workspaceId ? metaState.current : { icon: null, color: null },
    async set(...args) { calls.metaSet.push(args) },
  }
  const props = {
    t: (key, params) => formatText(officialStrings[key] ?? key, params),
    appearanceT: (key, params) => formatText(dictionaries.zh[key] ?? key, params),
    useEditProjectRequest: sel => sel(overrides.requestId === undefined ? project.workspaceId : overrides.requestId),
    useWorkspaces: sel => sel({ items: overrides.items ?? [project] }),
    useEnvironments: sel => sel(overrides.environments === undefined
      ? [{ environmentId: 'env1', resources }] : overrides.environments),
    useHostInfo: sel => sel({ home: '/Users/alice' }),
    useDirectoryFlow: sel => sel(overrides.flowAvailable ?? true),
    useUnavailableDirectories: sel => sel(unavailable),
    useRemoteAccess: overrides.useRemoteAccess ?? (() => true),
    renderFactorySlot: (name, owner, opts) => {
      calls.factory.push([name, owner, opts])
      return { type: 'directory-browser-factory', props: { name, owner }, children: [] }
    },
    saveProject: overrides.saveProject ?? (async (...args) => { calls.saveProject.push(args) }),
    settleEditProject: overrides.settleEditProject ?? (() => { calls.settle += 1 }),
    checkFolders: overrides.checkFolders ?? (res => { calls.checkFolders.push(res.map(r => r.path)) }),
    metaStore,
  }
  const prevWindow = globalThis.window
  const winListeners = []
  if (prevWindow === undefined) {
    globalThis.window = {
      addEventListener(type, fn) { if (type === 'focus') winListeners.push(fn) },
      removeEventListener(type, fn) { const i = winListeners.indexOf(fn); if (i >= 0) winListeners.splice(i, 1) },
    }
  }
  t.after(() => {
    globalThis.window = prevWindow === undefined
      ? { addEventListener() {}, removeEventListener() {} }
      : prevWindow
    runtime.unmount()
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  })
  const render = () => runtime.run(WorkspaceEditorDialog, props)
  const findModal = tree => { let m; walkNodes(tree, n => { if (!m && n.type === primitivesStub.Modal) m = n }); return m }
  const findSave = tree => {
    const modal = findModal(tree)
    let found
    walkNodes(modal.props.footer, n => { if (!found && n.type === primitivesStub.Button && n.props?.variant === 'primary') found = n })
    return found
  }
  const buttons = tree => {
    const out = []
    walkNodes(tree, n => {
      if (n.type === 'button' || n.type === primitivesStub.Button) out.push(n)
    })
    return out
  }
  const errors = tree => {
    const out = []
    walkNodes(tree, n => {
      if (n.props?.role === 'alert') out.push((n.children ?? []).filter(c => typeof c === 'string').join(''))
    })
    return out
  }
  const input = tree => {
    let field
    walkNodes(tree, n => {
      if (!field && (n.type === primitivesStub.Input || n.type === 'input') && n.props?.['aria-label'] === officialStrings['field.workspaceName']) field = n
    })
    return field
  }
  const factoryNode = tree => {
    let found
    walkNodes(tree, n => { if (!found && n.type === 'directory-browser-factory') found = n })
    return found
  }
  return { render, props, findModal, findSave, buttons, errors, input, factoryNode, calls }
}

test('接管官方编辑：名称、目录列表、主目录、不可用徽标、添加与移除目录与官方行为一致', async t => {
  const unavailable = new Set(['/srv/two'])
  const h = await makeDialogHarness(t, { unavailable })
  const tree = h.render()
  const modal = h.findModal(tree)
  assert.ok(modal)
  assert.equal(modal.props.title, '编辑工作区')
  assert.equal(h.input(tree).props.value, 'Demo')
  assert.equal(h.input(tree).props['data-modal-autofocus'], true)

  const texts = []
  walkNodes(tree, n => { for (const c of n.children ?? []) if (typeof c === 'string') texts.push(c) })
  assert.ok(texts.includes(officialStrings['project.folder.main']), '首个目录带主目录标记')
  assert.ok(texts.includes('one'), '目录叶子名显示')
  assert.ok(texts.includes('~'), '主目录 home 下父路径缩写为 ~')
  assert.ok(texts.includes(officialStrings['project.folder.unavailable']), '不可用目录显示不可用徽标')
  assert.ok(texts.includes(officialStrings['project.field.foldersHint']), '显示官方目录生效范围提示')
  assert.ok(h.calls.checkFolders.length >= 1, '打开时检查目录可用性')

  const makeMain = h.buttons(h.render()).find(b => b.children.includes(officialStrings['project.folder.makeMain']))
  assert.ok(makeMain, '非主目录有「设为主目录」按钮（不可用目录按钮仍存在但禁用）')
  assert.equal(makeMain.props.disabled, true, '不可用目录不可设为主目录')

  // Second folder removed via its remove aria-label.
  const removeTwo = h.buttons(h.render()).find(b => b.props['aria-label'] === '移除 two')
  assert.ok(removeTwo, '目录行有移除按钮')
  removeTwo.props.onClick()
  assert.equal(h.buttons(h.render()).filter(b => b.props['aria-label']?.startsWith('移除 ')).length, 1)

  // Remove on a single remaining folder is disabled.
  const remainingRemove = h.buttons(h.render()).find(b => b.props['aria-label']?.startsWith('移除 '))
  assert.equal(remainingRemove.props.disabled, true)

  // Add folder opens official directory browser factory and onPicked appends once.
  const addButton = h.buttons(h.render()).find(b => b.children.includes(officialStrings['project.folder.add']))
  assert.ok(addButton, '有添加文件夹按钮')
  addButton.props.onClick()
  assert.equal(h.factoryNode(h.render()).props.owner.open, true)
  h.factoryNode(h.render()).props.owner.onPicked('/srv/new-folder')
  assert.equal(h.factoryNode(h.render()).props.owner.open, false)
  h.factoryNode(h.render()).props.owner.onPicked('/srv/new-folder')
  assert.deepEqual(h.calls.factory.at(-1)[0], 'directory.browser')
  // Remove sole check after adding: now 2 rows so both removable; trigger save to inspect resources.
  h.findSave(h.render()).props.onClick()
  await tick()
  const [, change] = h.calls.saveProject.at(-1)
  assert.deepEqual(change.resources, [{ kind: 'dir', path: '/Users/alice/one' }, { kind: 'dir', path: '/srv/new-folder' }])
})

test('无 updateEnvironment 权限或目录环境未就绪时只读目录，隐藏改目录控件', async t => {
  const h = await makeDialogHarness(t, { useRemoteAccess: action => action !== 'workspace/updateEnvironment' })
  assert.equal(h.buttons(h.render()).some(b => b.props['aria-label']?.startsWith('移除 ')), false)
  assert.equal(h.buttons(h.render()).some(b => b.children.includes(officialStrings['project.folder.add'])), false)
  assert.equal(h.buttons(h.render()).some(b => b.children.includes(officialStrings['project.folder.makeMain'])), false)
  assert.ok(h.input(h.render()), '名称仍可编辑')

  const noEnv = await makeDialogHarness(t, { environments: [] })
  assert.equal(noEnv.buttons(noEnv.render()).some(b => b.props['aria-label']?.startsWith('移除 ')), false)
})

test('默认工作区名称本地化为默认标签；未编辑名称改名别处不会被误写回', async t => {
  const project = { workspaceId: 'w1', defaultEnvironmentId: 'env1', path: '/p', title: 'default-workspace', sessionIds: [] }
  const h = await makeDialogHarness(t, { project })
  assert.equal(h.input(h.render()).props.value, officialStrings['workspace.defaultName'])
  h.input(h.render()).props.onChange({ target: { value: '  自定义名字  ' } })
  assert.equal(h.input(h.render()).props.value, '  自定义名字  ')
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.deepEqual(h.calls.saveProject[0][1], { title: '自定义名字' })
  assert.equal(h.calls.metaSet.length, 0, '外观未改时不写外观文件')
  assert.equal(h.calls.settle, 1)
})

test('图标与颜色与名称/目录合并保存：先 saveProject 再 metaStore，成功后关闭一次', async t => {
  const order = []
  const h = await makeDialogHarness(t, {
    saveProject: async (...args) => { order.push('project'); h.calls.saveProject.push(args) },
    metaStore: { get: () => ({ icon: null, color: null }), async set(...args) { order.push('meta'); h.calls.metaSet.push(args) } },
  })
  h.input(h.render()).props.onChange({ target: { value: '新名称' } })
  const term = h.buttons(h.render()).find(b => b.props['aria-label'] === dictionaries.zh['icon.terminal'])
  term.props.onClick()
  const green = h.buttons(h.render()).find(b => b.props.style?.['--wsed-swatch-color'] === '#3fb950')
  green.props.onClick()
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.deepEqual(order, ['project', 'meta'])
  assert.deepEqual(h.calls.saveProject[0][1], { title: '新名称' })
  assert.deepEqual(h.calls.metaSet, [['w1', { icon: 'terminal', color: '#3fb950' }]])
  assert.equal(h.calls.settle, 1)
})

test('只改外观时只写外观存储；恢复系统默认值写 null', async t => {
  const h = await makeDialogHarness(t, { initialMeta: { icon: 'code', color: '#2f81f7' } })
  const term = h.buttons(h.render()).find(b => b.props['aria-label'] === dictionaries.zh['icon.terminal'])
  term.props.onClick()
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(h.calls.saveProject.length, 0)
  assert.deepEqual(h.calls.metaSet, [['w1', { icon: 'terminal', color: '#2f81f7' }]])
  assert.equal(h.calls.settle, 1)

  const reset = await makeDialogHarness(t, { initialMeta: { icon: 'terminal', color: '#3fb950' } })
  reset.buttons(reset.render()).find(b => b.props['aria-label'] === dictionaries.zh.systemIcon).props.onClick()
  reset.buttons(reset.render()).find(b => b.props['aria-label'] === dictionaries.zh.systemColor).props.onClick()
  reset.findSave(reset.render()).props.onClick()
  await tick()
  assert.deepEqual(reset.calls.metaSet.at(-1), ['w1', { icon: null, color: null }])
})

test('保存期间防重复提交；无任何改动直接关闭不发起写入', async t => {
  const gate = deferred()
  let n = 0
  const h = await makeDialogHarness(t, {
    metaStore: { get: () => ({ icon: null, color: null }), set(...args) { h.calls.metaSet.push(args); n += 1; return gate.promise } },
  })
  h.buttons(h.render()).find(b => b.props['aria-label'] === dictionaries.zh['icon.code']).props.onClick()
  h.findSave(h.render()).props.onClick()
  h.findSave(h.render()).props.onClick()
  assert.equal(n, 1)
  assert.equal(h.findSave(h.render()).props.disabled, true)
  gate.resolve({ ok: true })
  await tick()
  assert.equal(h.calls.settle, 1)

  const idle = await makeDialogHarness(t)
  idle.findSave(idle.render()).props.onClick()
  await tick()
  assert.equal(idle.calls.saveProject.length, 0)
  assert.equal(idle.calls.metaSet.length, 0)
  assert.equal(idle.calls.settle, 1)
})

test('名称与目录保存失败按官方分类展示且不泄露内部信息，文件夹无效会复查可用性', async t => {
  for (const [code, expected] of [
    ['workspace/environment-resources-invalid', 'foldersInvalid'],
    ['workspace/not-found', 'gone'],
    ['workspace/environment-not-found', 'gone'],
    ['workspace/unknown', 'saveFailed'],
  ]) {
    const h = await makeDialogHarness(t, {
      saveProject: async () => { throw Object.assign(new Error('secret /Users/x'), { name: 'WorkspaceCommandError', rpcError: { code } }) },
    })
    h.input(h.render()).props.onChange({ target: { value: 'Changed' } })
    h.findSave(h.render()).props.onClick()
    await tick()
    assert.equal(h.calls.settle, 0)
    assert.equal(h.calls.metaSet.length, 0, '名称目录失败时不写外观')
    assert.equal(h.findSave(h.render()).props.disabled, false)
    assert.ok(h.errors(h.render()).includes(officialStrings[`project.error.${expected}`]), `${expected}: ${h.errors(h.render())}`)
    assert.ok(!h.errors(h.render()).join('').includes('/Users/x'))
    if (code === 'workspace/environment-resources-invalid') {
      assert.ok(h.calls.checkFolders.length >= 2, '文件夹无效后额外触发目录检查')
    }
  }
})

test('外观 Host 持久化失败时保留弹窗，重试只重发外观不重发已成功的改名', async t => {
  let failMeta = true
  const projectCalls = []
  const metaCalls = []
  let settled = 0
  const h = await makeDialogHarness(t, {
    saveProject: async (...args) => { projectCalls.push(args) },
    metaStore: {
      get: () => ({ icon: null, color: null }),
      async set(...args) {
        metaCalls.push(args)
        if (failMeta) throw new Error('EACCES secret path')
        return { ok: true }
      },
    },
    settleEditProject: () => { settled += 1 },
  })
  h.input(h.render()).props.onChange({ target: { value: '新名字' } })
  h.buttons(h.render()).find(b => b.props['aria-label'] === dictionaries.zh['icon.code']).props.onClick()
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(projectCalls.length, 1)
  assert.equal(settled, 0)
  assert.ok(h.errors(h.render()).includes(dictionaries.zh.appearanceSaveFailed))
  assert.equal(h.findSave(h.render()).props.disabled, false)

  failMeta = false
  h.findSave(h.render()).props.onClick()
  await tick()
  assert.equal(projectCalls.length, 1, '重试外观保存不会重复改名')
  assert.equal(metaCalls.length, 2)
  assert.equal(settled, 1)
})

test('键盘与输入法：非输入法 Enter 保存、组词 Enter 不保存、⌘/Ctrl+Enter 保存，关闭受 busy 保护', async t => {
  const attempts = []
  const h = await makeDialogHarness(t, {
    saveProject: async (...args) => { attempts.push(args); throw new Error('network') },
  })
  const field = () => h.input(h.render())
  field().props.onChange({ target: { value: '改名' } })
  field().props.onCompositionStart()
  field().props.onKeyDown({ key: 'Enter', preventDefault() {} })
  assert.equal(attempts.length, 0, '输入法候选确认不触发保存')
  field().props.onCompositionEnd()
  field().props.onKeyDown({ key: 'Enter', preventDefault() {} })
  await tick()
  assert.equal(attempts.length, 1)
  // Official failure leaves dialog open; close callback should still close once.
  const modal = h.findModal(h.render())
  modal.props.onClose()
  assert.equal(h.calls.settle, 1)
})

test('接管助手：按官方 id 与 priority 找官方项，影子注册不重复声明 children 并复用官方 inject', () => {
  const editProjectRequest = { getSnapshot: () => null, subscribe: () => () => {} }
  const officialInject = () => ({
    hooks: { editProjectRequest },
    settleEditProject() {}, checkFolders() {}, saveProject: async () => {},
  })
  const official = { options: { id: 'workspace.edit-project', order: 0 }, locale: 'workspace', inject: officialInject }
  assert.equal(findOfficialEditProjectEntry([official]), official)
  assert.equal(findOfficialEditProjectEntry([]), undefined)

  const entries = [official]
  let registered = []
  let listener
  let disposed = 0
  const slots = {
    entries: () => entries,
    subscribe(_slot, fn) { listener = fn; return () => { listener = undefined } },
    register(options, component) {
      const entry = { options, component, inject: options.inject, locale: options.locale }
      entries.push(entry)
      registered.push(entry)
      let active = true
      return () => {
        if (!active) return
        active = false
        disposed += 1
        entries.splice(entries.indexOf(entry), 1)
      }
    },
  }
  const stop = followEditProjectDialog(slots, off => ({
    name: 'shell.overlay', id: 'workspace.edit-project', priority: -10, locale: off.locale,
    inject: () => ({ ...off.inject(), marker: 'ours' }),
  }), () => null)

  assert.equal(registered.length, 1)
  const options = registered[0].options
  assert.equal(options.name, 'shell.overlay')
  assert.equal(options.id, 'workspace.edit-project')
  assert.equal(options.priority, -10)
  assert.equal('children' in options, false, '不重复声明官方子槽位')
  const injected = options.inject()
  assert.equal(injected.hooks.editProjectRequest, editProjectRequest, '直接复用官方请求状态源')
  assert.equal(injected.marker, 'ours')

  // Microtask subscriber re-runs after our own registration: must not loop.
  listener?.()
  assert.equal(registered.length, 1)

  // Official HMR replacement -> old shadow disposed, new shadow wired to new official inject.
  entries.splice(entries.indexOf(official), 1)
  const official2 = { ...official, inject: () => ({ ...officialInject(), fromNew: true }) }
  entries.push(official2)
  listener?.()
  assert.equal(registered.length, 2)
  assert.equal(disposed, 1)
  assert.equal(registered.at(-1).options.inject().fromNew, true)

  stop()
  assert.equal(disposed, 2)
  assert.equal(listener, undefined)
})

test('install.js：接管官方 shell.overlay 项并保留侧边栏装饰，不注册额外右键菜单或图标', async t => {
  const prevStorage = globalThis.localStorage
  delete globalThis.localStorage
  t.after(() => {
    if (prevStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prevStorage
  })

  const result = await esbuildBuild({
    entryPoints: [new URL('../packages/settings-silicon-based/src/workspace-editor/install.js', import.meta.url).pathname],
    bundle: true, format: 'cjs', write: false, platform: 'browser',
    external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
    plugins: [{ name: 'svg-stub', setup(b) {
      b.onLoad({ filter: /\.svg$/ }, () => ({ contents: 'data:image/svg+xml;base64,PHN2Zy8+', loader: 'text' }))
    } }],
  })
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: Symbol('Fragment'),
    useCallback: fn => fn, useMemo: fn => fn(), useSyncExternalStore: (_, read) => read(),
  }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(id => {
    if (id === 'react') return reactStub
    if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return primitivesStub
    throw new Error(`unexpected ${id}`)
  }, mod, mod.exports)

  const editProjectRequest = { getSnapshot: () => null, subscribe: () => () => {} }
  const officialEntry = {
    options: { id: 'workspace.edit-project' }, locale: 'workspace', component: () => null,
    inject: () => ({ hooks: { editProjectRequest }, settleEditProject() {}, checkFolders() {}, saveProject: async () => {} }),
  }
  const entries = [officialEntry]
  const registrations = []
  const menus = []
  const iconSlots = []
  const cleanups = []
  const ctx = {
    effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c },
    get(name) { return name === 'workspaces' ? { list: { getSnapshot: () => ({ phase: 'ready', items: [] }), subscribe: () => () => {} } } : undefined },
    locale: {},
    slots: {
      entries: () => entries,
      subscribe: () => () => {},
      inject(_name, run) { const c = run(); if (typeof c === 'function') cleanups.push(c) },
      register(options, component) {
        const entry = { options, component, inject: options.inject, locale: options.locale }
        registrations.push(entry)
        entries.push(entry)
        return () => entries.splice(entries.indexOf(entry), 1)
      },
    },
    contextMenus: { register(config) { menus.push(config); return () => {} } },
  }
  // contextMenu.icon registrations go through ctx.slots.inject as well; count by name.
  const origInject = ctx.slots.inject
  ctx.slots.inject = (name, run) => { if (name === 'contextMenu.icon') iconSlots.push(name); return origInject(name, run) }

  mod.exports.installWorkspaceEditor(ctx, { t: k => dictionaries.zh[k.split('.').pop()] ?? k, name: 'test-wsed' })

  assert.equal(menus.length, 0, '不再注册独立的工作区外观右键项')
  assert.equal(iconSlots.length, 0, '不再注册额外右键菜单图标')
  const ids = registrations.map(r => r.options.id)
  assert.ok(ids.includes('test-wsed-workspace-decorator'))
  assert.ok(ids.includes('workspace.edit-project'))
  const shadow = registrations.find(r => r.options.id === 'workspace.edit-project')
  assert.equal(shadow.options.priority, -10)
  assert.equal('children' in shadow.options, false)
  const injected = shadow.options.inject()
  assert.equal(injected.hooks.editProjectRequest, editProjectRequest)
  assert.equal(typeof injected.appearanceT, 'function')
  assert.equal(typeof injected.metaStore.set, 'function')

  for (const c of cleanups.reverse()) c?.()
})
