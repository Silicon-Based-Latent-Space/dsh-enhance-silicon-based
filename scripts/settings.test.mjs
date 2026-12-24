/**
 * settings 插件测试:外观菜单与面板注册、配置页模型选择、统一偏好持久化、自动审查确认。
 * 运行:node --test scripts/settings.test.mjs
 *
 * 用例索引（47，按文件中 test() 顺序，供快速定位）：
 *   1. 外观二级显示四个分类，三级菜单连续切换并标记当前偏好
 *   2. 字体风格默认跟随系统，切换会持久化并通知订阅者
 *   3. 字体下载路由固定版本与 gh-proxy 回退，校验 SHA-256 和 SFNT 魔数后入库
 *   4. 字体下载进行中可从状态接口读取已下载字节和总量
 *   5. 三级菜单靠右展开，底部上移，右侧放不下时使用单页以免遮住账户菜单
 *   6. 外观只插入设置和反馈之间，子菜单和未知操作不会触发退出登录
 *   7. 账户入口延迟挂载、撤销和重载时只保留一个外观入口，卸载后恢复原菜单
 *   8. 配置项按插件排序，重复注册被拒绝，旧清理函数不移除新面板
 *   9. 仓库插件通过配置页声明设置，不再自绘 Content 或覆盖共享样式
 *  10. 氛围在通用分栏，生成式 UI 使用独立标签，设置控件互不影响
 *  11. 左下角菜单开关默认使用 DSH 硅基菜单，可切回原版菜单
 *  12. 分栏和独立标签均拒绝自绘入口，标题、说明与菜单只能显示纯文本
 *  13. 选项函数在渲染时取值，空列表是加载态，失效值仍可改选，非法返回被拒绝
 *  14. when 返回 false 时隐藏从属行，条件变化后显示，抛错时退回显示
 *  15. 通用固定在首位，同一插件可同时注册独立标签和分栏，按各自顺序卸载
 *  16. 分段标签用方向键循环切换，Home 和 End 跳到首尾，导航不写入设置
 *  17. 环境菜单由官方 Menu 控制开合，取消不改选择，选中后收起并写入
 *  18. 模型选择器只作为通用分栏，切换图标不写入宿主表单
 *  19. registry 拒绝非 local 携带 options/min/max/step，数字行 onChange false 或越界回退并提示
 *  20. 配置页用模型选择器保存优化模型，并可恢复跟随当前模型
 *  21. 提示词优化的上下文设置默认关闭并隐藏从属项，开启后可设置轮数和字符上限
 *  22. 方向键可恢复跟随模型，拒绝清除时保留选择和菜单，搜索结果可正常提交
 *  23. 目录返回失败、拒绝或同步抛错时能重试，并保留上次成功的目录
 *  24. 目录未加载时快照保持同一引用，避免 useSyncExternalStore 无限重渲染
 *  25. 共享命名约定与非法 id 拒绝
 *  26. 缺失读为默认且不建文件，写入递增 revision，旧 revision 冲突，dispose 后拒绝
 *  27. 损坏 JSON 与更高版本文件拒绝读取且不自动覆盖
 *  28. 路由按 id 懒注册读写，冲突 409，非法 id 与 data 400
 *  29. 桥接：默认不种子，旧值种子，Host 优先，写穿透；离线保留本地
 *  30. 桥接竞态 a：初始 GET 延迟返回期间用户改值并 sync，不被旧值覆盖且按新 revision 落盘
 *  31. 桥接竞态 b：两个独立 bridge 窗口以 409 自动合并，双方改动均不丢失
 *  32. 桥接竞态 c：离线 sync() reject 且不丢本地缓存，422/409 失败同样 reject
 *  33. needsPermissionConfirmation preserves Full access and only skips opted-in Auto review
 *  34. advanceAutoReviewConfirmation acknowledges and confirms only the Auto review slash gate
 *  35. 自动审查偏好默认关闭，设置行可写入并反映到共享偏好
 *  36. 「关闭[自动审查]确认弹窗」关闭时，composer 选择自动审查仍显示风险确认
 *  37. 风险确认复用官方 RiskConfirmation 与权限图标，props 契约与勾选状态正确
 *  38. 「关闭[自动审查]确认弹窗」开启后，composer 直接提交自动审查且完全权限仍需确认
 *  39. 菜单支持方向键、Home、End 和 Esc，打开时聚焦当前权限
 *  40. 「关闭[自动审查]确认弹窗」开启后，/permission 自动确认自动审查，完全权限仍需确认
 *  41. 字体下载对话框自带上进度条样式，进度条沿用 DSH 的轨道与填充 token
 *  42. SFNT 魔数与表目录校验拦截全零/截断字体，zipEntry 防解压炸弹
 *  43. 字体供应链与入库保护：哈希不匹配拒绝落盘，URL 固定 release tag 而非 latest
 *  44. 字体路由错误码规范化：坏 JSON / content-type / 未知 id 返回固定 400 不泄露错误消息
 *  45. 并发 installFont 去重共享同一 Promise，rename 失败清理 .part 临时文件，取消释放流
 *  46. 客户端字体 API 使用前导斜杠 URL 与 AbortSignal，启动恢复字体缺失只回退视觉不回写 Host
 *  47. 外观子菜单 Tab 关闭而不触发 click，方向键计划不变；下载弹窗 busy 时也可取消
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { createConfigStore, configRoute, configFileName, resolveConfigRoot } from '../packages/settings-silicon-based/host/store.js'
import { createHostConfig } from '../shared/host-config.js'
import { appearanceGroups, extendMenu, followAccountLauncher, placeChoices } from '../packages/settings-silicon-based/src/launcher.js'
import { dictionaries as configDictionaries } from '../packages/settings-silicon-based/src/locale.js'
import {
  AUTO_REVIEW_PRESET, FULL_ACCESS_PRESET, advanceAutoReviewConfirmation, needsPermissionConfirmation,
} from '../packages/settings-silicon-based/src/permission-logic.js'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'
import {
  FONT_STYLE_KEY, applyFontStyleFromHost, downloadFont, fontStylePreferences, installFontStyle, setFontStyle,
} from '../packages/settings-silicon-based/src/font-style.js'
import {
  FONT_DEFINITIONS, assertValidFont, fontRoute, installFont, zipEntry,
} from '../packages/settings-silicon-based/host/fonts.js'
import { clientRequire, primitivesStub } from './primitives-stub.mjs'
import { createHash } from 'node:crypto'

function makeSfntFixture(magic = 0x00010000, extraBytes = 1024) {
  const buf = Buffer.alloc(12 + 16 + extraBytes, 0)
  buf.writeUInt32BE(magic, 0)
  buf.writeUInt16BE(1, 4) // numTables = 1
  buf.write('TEST', 12, 'ascii')
  return buf
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function makeStoredZip(name, content) {
  const nameBuf = Buffer.from(name, 'utf8')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt32LE(content.length, 18)
  local.writeUInt32LE(content.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const localFull = Buffer.concat([local, nameBuf, content])
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt32LE(content.length, 20)
  central.writeUInt32LE(content.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  const centralFull = Buffer.concat([central, nameBuf])
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(centralFull.length, 12)
  eocd.writeUInt32LE(localFull.length, 16)
  return Buffer.concat([localFull, centralFull, eocd])
}


// ---- 合并自 scripts/test-config.mjs ----
{
test('外观二级显示四个分类，三级菜单连续切换并标记当前偏好', () => {
  const writes = []
  let preference = 'system', active = 'zh'
  let fontStyle = 'default'
  let fontSize = 14
  const fontWrites = []
  const sizeWrites = []
  const locales = [{ id: 'zh', label: '中文' }, { id: 'ja', label: '日本語' }]
  const ctx = {
    theme: {
      setTheme(id) { preference = id; writes.push(['theme', id]) },
      setFontSize(role, px) { fontSize = px; sizeWrites.push([role, px]) },
    },
    locale: {
      getLocale: () => ({ active, locales }), bind: () => key => key,
      setLocale(id) { active = id; writes.push(['locale', id]) },
    },
  }
  const read = () => appearanceGroups(ctx, preference, key => key, fontStyle, value => {
    fontStyle = value
    fontWrites.push(value)
  }, fontSize)
  const groups = read()
  assert.deepEqual(groups.map(group => group.label), ['mode', 'language.title', 'fontStyle', 'textSize'])
  assert.ok(groups.every(group => !group.select))
  const [modes, languages, fontStyles, textSizes] = groups.map(group => group.choices)
  assert.deepEqual(modes.map(item => item.selected), [false, false, true])
  assert.deepEqual(languages.map(item => [item.label, item.selected]), [['中文', true], ['日本語', false]])
  assert.deepEqual(fontStyles.map(item => [item.label, item.selected]),
    [['fontDefault', true], ['fontSourceHanSerif', false], ['fontLxgwWenkai', false]])
  assert.deepEqual(fontStyles.map(item => item.preview ?? null), [null, 'source-han-serif', 'lxgw-wenkai'])
  assert.deepEqual(textSizes.map(item => [item.label, item.selected]),
    [['textSizeSmall', false], ['textSizeDefault', true], ['textSizeLarge', false]])
  assert.deepEqual(writes, [])
  for (const [index, group] of groups.entries()) {
    for (const choice of group.choices) {
      choice.select()
      assert.deepEqual(read()[index].choices.filter(item => item.selected).map(item => item.id), [choice.id])
    }
  }
  locales.pop()
  languages[1].select()
  assert.deepEqual(fontWrites, ['default', 'source-han-serif', 'lxgw-wenkai'])
  assert.deepEqual(sizeWrites, [['text', 13], ['text', 14], ['text', 16]])
  assert.deepEqual(writes, [['theme', 'light'], ['theme', 'dark'], ['theme', 'system'], ['locale', 'zh'], ['locale', 'ja']])
})

test('字体风格默认跟随系统，切换会持久化并通知订阅者', () => {
  const store = new Map()
  const previous = globalThis.window
  globalThis.window = {
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => { store.set(key, String(value)) },
      removeItem: key => { store.delete(key) },
    },
    addEventListener() {},
    removeEventListener() {},
  }
  try {
    assert.equal(fontStylePreferences.getSnapshot(), 'default')
    let changes = 0
    const stop = fontStylePreferences.subscribe(() => { changes++ })
    assert.equal(setFontStyle('source-han-serif'), true)
    assert.equal(fontStylePreferences.getSnapshot(), 'source-han-serif')
    assert.equal(store.get(FONT_STYLE_KEY), 'source-han-serif')
    assert.equal(changes, 1)
    assert.equal(setFontStyle('source-han-serif'), true)
    assert.equal(changes, 1)
    applyFontStyleFromHost('source-han-serif')
    assert.equal(changes, 1)
    assert.equal(setFontStyle('lxgw-wenkai'), true)
    assert.equal(changes, 2)
    assert.equal(fontStylePreferences.getSnapshot(), 'lxgw-wenkai')
    applyFontStyleFromHost('sans')
    assert.equal(fontStylePreferences.getSnapshot(), 'default')
    stop()
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})

test('字体下载路由固定版本与 gh-proxy 回退，校验 SHA-256 和 SFNT 魔数后入库', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-fonts-'))
  const previous = globalThis.fetch
  const fixture = makeSfntFixture(0x00010000)
  try {
    const route = fontRoute({
      root,
      definitions: {
        ...FONT_DEFINITIONS,
        'lxgw-wenkai': { ...FONT_DEFINITIONS['lxgw-wenkai'], sha256: sha256Hex(fixture) },
      },
    })
    const before = await (await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai'))).json()
    assert.deepEqual([before.ok, before.installed], [true, false])
    const calls = []
    globalThis.fetch = async url => {
      const text = String(url)
      calls.push(text)
      if (text.startsWith('https://gh-proxy.com/')) return new Response(fixture, { status: 200 })
      throw new Error('direct blocked')
    }
    const response = await route.fetch(new Request('http://host/api/settings-silicon-based/font', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'lxgw-wenkai' }),
    }))
    assert.equal(response.status, 200)
    assert.deepEqual(calls, [
      'https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Medium.ttf',
      'https://gh-proxy.com/https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Medium.ttf',
    ])
    assert.ok(existsSync(join(root, 'LXGWWenKai-Medium.ttf')))
    const file = await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai&file=1'))
    assert.equal(file.headers.get('content-type'), 'font/ttf')
    assert.equal((await file.arrayBuffer()).byteLength, fixture.length)
    const after = await (await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai'))).json()
    assert.equal(after.installed, true)
    assert.equal(after.progress?.phase, 'done')
  } finally {
    globalThis.fetch = previous
    rmSync(root, { recursive: true, force: true })
  }
})

test('字体下载进行中可从状态接口读取已下载字节和总量', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-font-progress-'))
  const fixture = makeSfntFixture(0x00010000)
  const half = Math.floor(fixture.length / 2)
  let release
  const gate = new Promise(resolve => { release = resolve })
  try {
    const definitions = {
      ...FONT_DEFINITIONS,
      'lxgw-wenkai': { ...FONT_DEFINITIONS['lxgw-wenkai'], sha256: sha256Hex(fixture) },
    }
    const route = fontRoute({
      root,
      definitions,
      fetchImpl: async () => new Response(new ReadableStream({
        async start(controller) {
          controller.enqueue(fixture.subarray(0, half))
          await gate
          controller.enqueue(fixture.subarray(half))
          controller.close()
        },
      }), { status: 200, headers: { 'content-length': String(fixture.length) } }),
    })
    const pending = route.fetch(new Request('http://host/api/settings-silicon-based/font', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'lxgw-wenkai' }),
    }))
    let middle
    for (let i = 0; i < 50; i++) {
      await new Promise(resolve => setTimeout(resolve, 5))
      middle = await (await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai'))).json()
      if (middle.progress?.received === half) break
    }
    assert.deepEqual(middle.progress, { phase: 'downloading', received: half, total: fixture.length })
    release()
    assert.equal((await pending).status, 200)
    const after = await (await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai'))).json()
    assert.equal(after.installed, true)
    assert.equal(after.progress?.phase, 'done')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('三级菜单靠右展开，底部上移，右侧放不下时使用单页以免遮住账户菜单', () => {
  const row = { left: 200, right: 355, top: 340 }
  assert.deepEqual(placeChoices(row, 163, 110, 800, 600, 12), { left: 363, top: 340 })
  assert.deepEqual(placeChoices(row, 163, 280, 800, 600, 12), { left: 363, top: 308 })
  assert.deepEqual(placeChoices(row, 163, 280, 800, 300, 36), { left: 363, top: 36 })
  assert.equal(placeChoices(row, 163, 280, 460, 300, 36), null)
  assert.equal(placeChoices({ ...row, left: 16, right: 171 }, 163, 110, 320, 600, 12), null)
})

test('外观只插入设置和反馈之间，子菜单和未知操作不会触发退出登录', () => {
  for (const account of ['signin', 'signout']) {
    const selected = []
    const items = [{ id: 'settings', shortcut: { keys: ['⌘', ','] } }, { id: 'contact' }, { id: account }]
    const original = { items, onSelect: id => selected.push(id), onClose: () => selected.push('close') }
    const appearance = { id: 'silicon.appearance' }
    const project = { id: 'silicon.project', onSelect: () => selected.push('project') }
    const menu = extendMenu(original, appearance, [project])
    assert.deepEqual(menu.items, [items[0], appearance, project, items[1], items[2]])
    assert.equal(items.length, 3)
    for (const id of ['settings', appearance.id, project.id, 'silicon.theme.dark', 'silicon.locale.zh', 'silicon.locale.missing', 'other', 'contact']) menu.onSelect(id)
    assert.deepEqual(selected, ['settings', 'project', 'contact'])
    menu.onSelect(account)
    assert.equal(selected.at(-1), account)
    assert.equal(extendMenu(menu, appearance), undefined)
    assert.equal(extendMenu({ ...original, items: items.slice(1) }, appearance), undefined)
  }
})

test('账户入口延迟挂载、撤销和重载时只保留一个外观入口，卸载后恢复原菜单', () => {
  const entries = new Set()
  let update
  const stop = followAccountLauncher({
    entries: () => [...entries],
    subscribe(key, fn) {
      assert.equal(key, 'settings.launcher')
      update = fn
      return () => { update = undefined }
    },
    register(options, component) {
      const entry = { options, component }
      entries.add(entry)
      return () => entries.delete(entry)
    },
  }, component => () => component())
  const account = { locale: 'settings.account', options: {}, inject: () => ({}), component: () => 'original' }
  entries.add(account)
  update()
  const enhanced = [...entries][1]
  update()
  assert.equal(entries.size, 2)
  assert.equal(enhanced.options.inject, account.inject)
  assert.equal(enhanced.component(), 'original')
  entries.delete(account)
  update()
  assert.equal(entries.size, 0)
  const other = { options: { priority: -1 }, component: () => 'third party' }
  entries.add(other)
  entries.add(account)
  update()
  assert.equal(entries.size, 2)
  entries.delete(other)
  update()
  assert.equal(entries.size, 2)
  stop()
  assert.equal(update, undefined)
  assert.deepEqual([...entries], [account])
})

test('配置项按插件排序，重复注册被拒绝，旧清理函数不移除新面板', () => {
  const panels = createPanelRegistry()
  let changes = 0
  const stop = panels.subscribe(() => changes++)
  const options = { id: 'b', order: 20 }
  const remove = panels.register(options)
  panels.register({ id: 'a', order: 10 })
  assert.deepEqual(panels.getSnapshot().map(p => p.id), ['a', 'b'])
  assert.throws(() => panels.register({ id: 'a' }), /Duplicate/)
  remove()
  stop()
  panels.register(options)
  remove()
  assert.equal(panels.getSnapshot().length, 2)
  assert.equal(changes, 3)
})

function fixture() {
  const writes = [], slots = new Map(), dicts = new Map(), warnings = []
  let service, cursor
  const cells = []
  const snapshot = { status: 'ready', writable: true, value: { holiday: true } }
  const form = {
    getSnapshot: () => snapshot,
    set: async (...args) => { writes.push(args); return true },
    subscribe: () => () => {},
  }
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    Component: class {
      constructor(props) { this.props = props; this.state = {} }
      setState() {}
    },
    createContext: value => ({
      Provider: ({ children }) => children,
      Consumer: ({ children }) => (typeof children === 'function' ? children(value) : children),
      _value: value,
    }),
    useContext: context => context?._value ?? null,
    useCallback: fn => fn,
    useEffect() {},
    useInsertionEffect() {},
    useLayoutEffect() {},
    useMemo: fn => fn(),
    memo: component => component,
    forwardRef: render => render,
    useRef: current => ({ current }),
    useId: () => 'test',
    useSyncExternalStore: (_, read) => read(),
    useState(initial) {
      const index = cursor++
      if (!(index in cells)) cells[index] = typeof initial === 'function' ? initial() : initial
      return [cells[index], value => { cells[index] = typeof value === 'function' ? value(cells[index]) : value }]
    },
  }
  const locale = { register: (name, dict) => dicts.set(name, dict), bind: name => key => dicts.get(name).zh[key] }
  function mount(pkg) {
    let definition
    const source = readFileSync(new URL(`../packages/${pkg}-silicon-based/client.js`, import.meta.url), 'utf8')
    const sandboxConsole = {
      warn: (...args) => warnings.push(args.map(value => (value instanceof Error ? value.message : String(value))).join(' ')),
      log: () => {}, error: () => {},
    }
    vm.runInNewContext(source, { window: { __ModuleLoader__: { load(v) { definition = v } } }, console: sandboxConsole })
    const cleanup = []
    definition.factory(id => clientRequire(react, id)).apply({
      locale, effect: run => run(), configForms: { get: () => form },
      slots: { inject: (_, run) => run(), register: (opts, view) => slots.set(opts.name, view) },
      provide(name, value) { assert.equal(name, 'siliconSettings'); service = value },
      inject(deps, run) {
        const names = Array.isArray(deps) ? deps : [deps]
        if (names.length === 1 && names[0] === 'theme') return
        // The Auto review surface needs the live Web command services; the
        // page-only fixture does not provide them, so that optional branch
        // stays idle here and is covered by the auto-review section of scripts/settings.test.mjs.
        if (!names.includes('siliconSettings')) return
        assert.equal(names.length, 1)
        assert.equal(names[0], 'siliconSettings')
        run({ siliconSettings: service, effect: fn => cleanup.push(fn()) })
      },
    })
    return () => cleanup.reverse().forEach(dispose => dispose())
  }
  mount('settings')
  const page = slots.get('settings.section')({
    t: locale.bind('settings-silicon-based'), useMediaQuery: () => false, useMobile: () => false,
    useDocumentPortal: () => 'portal', useDocumentViewport: () => ({ width: 1024, height: 768 }),
  })
  function render() {
    cursor = 0
    const nodes = []
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node || typeof node !== 'object') return
      if (typeof node.type === 'function') return visit(node.type(node.props))
      nodes.push(node)
      node.children.forEach(visit)
    }
    visit(page)
    const tabs = nodes.filter(n => n.props?.role === 'tab')
    const active = tabs.filter(n => n.props['aria-selected'])
    const visible = nodes.filter(n => n.props?.role === 'tabpanel' && !n.props.hidden)
    assert.equal(active.length, 1)
    assert.equal(visible.length, 1)
    assert.equal(visible[0].props.id, active[0].props['aria-controls'])
    assert.equal(visible[0].props['aria-labelledby'], active[0].props.id)
    assert.deepEqual(tabs.filter(n => n.props.tabIndex === 0), active)
    assert.ok(nodes.every(n => n.type !== 'label' && (!n.props?.onClick || n.type === 'button')))
    return {
      tabs, active: active[0].children[0], nodes, warnings,
      headings: nodes.filter(n => n.type === 'h3').map(n => n.children[0]),
      switches: nodes.filter(n => n.props?.role === 'switch'),
      alert: nodes.find(n => n.props?.role === 'alert'),
      status: nodes.filter(n => n.props?.role === 'status').map(n => n.children[0]).join('\n'),
      dropdown: nodes.find(n => n.props?.['aria-haspopup'] === 'menu'),
      dropdowns: nodes.filter(n => n.props?.['aria-haspopup'] === 'menu'),
      menu: nodes.find(n => n.props?.role === 'menu'),
      choices: nodes.filter(n => n.props?.role === 'menuitem'),
    }
  }
  return { service, render, mount, snapshot, form, writes, slots }
}

test('仓库插件通过配置页声明设置，不再自绘 Content 或覆盖共享样式', () => {
  const packages = new URL('../packages/', import.meta.url)
  for (const entry of readdirSync(packages, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'settings-silicon-based') continue
    const src = new URL(`${entry.name}/src/`, packages)
    for (const file of readdirSync(src, { recursive: true })) {
      if (!/\.(?:[jt]sx?|css)$/.test(file)) continue
      const code = readFileSync(new URL(file, src), 'utf8')
      assert.doesNotMatch(code, /\.sbc-[\w-]+/, `${entry.name}/${file} 不能覆盖配置插件的样式`)
      if (code.includes('siliconSettings')) {
        assert.doesNotMatch(code, /\b(?:Content|useRows)\s*[:,}(]/, `${entry.name}/${file} 请改用 rows 或 switches`)
      }
    }
  }
})

test('氛围在通用分栏，生成式 UI 使用独立标签，设置控件互不影响', () => {
  const { mount, render, writes } = fixture()
  mount('composer-effects')
  const remove = mount('gen-ui')
  const general = render()
  assert.deepEqual(general.tabs.map(tab => tab.children[0]), ['通用', '生成式 UI'])
  assert.deepEqual(general.headings, ['氛围', '菜单'])
  assert.equal(general.nodes.filter(node => node.type === 'style').length, 1)
  assert.equal(general.nodes.filter(node => node.type === 'select').length, 0)
  assert.match(general.dropdown.props['aria-label'], /^环境氛围 /)

  general.tabs[1].props.onClick()
  const genUi = render()
  assert.deepEqual(genUi.headings, [])
  assert.deepEqual(genUi.dropdowns.map(node => node.children[0]), ['图表', '跟随 DSH'])
  assert.equal(genUi.nodes.filter(node => node.props?.['data-control'] === 'model').length, 1)
  genUi.dropdowns[1].props.onClick()
  const open = render()
  assert.deepEqual(open.choices.map(n => n.children[0]), ['跟随 DSH', '浅色', '深色'])
  assert.deepEqual(open.choices.map(n => n.props['data-selected']), [true, false, false])
  open.choices[2].props.onClick()
  assert.deepEqual(render().dropdowns.map(n => n.children[0]), ['图表', '深色'])
  // Local preferences never touch the Host form; only the OpenUI switch does.
  assert.equal(render().switches.length, 4)
  render().switches[1].props.onClick()
  assert.deepEqual(writes, [])
  render().switches[0].props.onClick()
  assert.deepEqual(writes, [['enabled', true]])
  remove()
  assert.deepEqual(render().headings, ['氛围', '菜单'])
})

test('左下角菜单开关默认使用 DSH 硅基菜单，可切回原版菜单', () => {
  const { render } = fixture()
  const [menu] = render().switches
  assert.equal(menu.props['aria-label'], 'DSH 硅基菜单')
  assert.equal(menu.props['aria-checked'], true)
  assert.match(menu.props['aria-describedby'] ? 'has-hint' : '', /has-hint/)
  menu.props.onClick()
  assert.equal(render().switches[0].props['aria-checked'], false)
  render().switches[0].props.onClick()
  assert.equal(render().switches[0].props['aria-checked'], true)
})

test('分栏和独立标签均拒绝自绘入口，标题、说明与菜单只能显示纯文本', () => {
  const { service, render } = fixture()
  const element = { type: 'input', props: {}, children: [] }
  for (const register of [service.registerGeneralSection, service.registerTab]) {
    for (const key of ['Content', 'useRows', 'render', 'style']) {
      assert.throws(() => register({ id: 'custom', [key]: () => element }), /Unsupported settings/)
    }
  }
  const store = { subscribe: () => () => {}, getSnapshot: () => ({ theme: 'auto' }) }
  const row = { field: 'theme', label: 'Theme', onChange() {} }
  for (const extra of [{ className: 'x' }, { render: () => element }, { options: [{ id: 'auto', style: {} }] }]) {
    assert.throws(() => service.registerTab({ id: 'custom', store, rows: [{ ...row, ...extra }] }), /Unsupported settings/)
  }
  service.registerGeneralSection({ id: 'plain', title: () => element,
    store,
    rows: [{ field: 'theme', label: () => element, hint: () => element, onChange() {},
      options: [{ id: 'auto', label: () => element }] }],
  })
  render().dropdown.props.onClick()
  const { nodes, headings, dropdown, choices } = render()
  assert.deepEqual(headings, ['plain', '菜单'])
  assert.equal(nodes.some(node => node.type === 'input'), false)
  assert.equal(dropdown.props['aria-label'], 'theme auto')
  assert.equal(choices[0].children[0], 'auto')
})

test('选项函数在渲染时取值，空列表是加载态，失效值仍可改选，非法返回被拒绝', () => {
  const { service, render } = fixture()
  let list = [{ id: 'a', label: () => 'A' }]
  let version = 0
  const store = { subscribe: () => () => {}, getSnapshot: () => ({ pick: version > 0 ? 'b' : 'a' }) }
  service.registerGeneralSection({
    id: 'dynamic', order: 10, title: () => '动态选项', store,
    rows: [{ field: 'pick', label: 'Pick', options: () => list, onChange() {} }],
  })
  render().dropdown.props.onClick()
  assert.deepEqual(render().choices.map(node => node.children[0]), ['A'])
  list = [{ id: 'a', label: () => 'A' }, { id: 'b', label: () => 'B' }]
  version = 1
  const next = render()
  assert.deepEqual(next.choices.map(node => node.children[0]), ['A', 'B'])
  assert.equal(next.dropdown.children[0], 'B')

  // An empty list (catalog still loading) renders a disabled menu instead of throwing.
  const loading = fixture()
  let loadingList = []
  loading.service.registerGeneralSection({
    id: 'loading', order: 10, title: () => '加载中',
    store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'a' }) },
    rows: [{ field: 'pick', label: 'Pick', options: () => loadingList, onChange() {} }],
  })
  const waiting = loading.render()
  assert.equal(waiting.dropdown.props.disabled, true)
  assert.equal(waiting.dropdown.children[0], '—')
  loadingList = [{ id: 'a', label: () => 'A' }]
  const ready = loading.render()
  assert.equal(ready.dropdown.props.disabled, false)
  assert.equal(ready.dropdown.children[0], 'A')

  // A stored value that left the refreshed list shows "—" but the menu stays operable.
  const stale = fixture()
  const writes = []
  stale.service.registerGeneralSection({
    id: 'stale', order: 10, title: () => '失效值',
    store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'gone' }) },
    rows: [{ field: 'pick', label: 'Pick', options: () => [{ id: 'a', label: () => 'A' }], onChange: id => writes.push(id) }],
  })
  const staleView = stale.render()
  assert.equal(staleView.dropdown.props.disabled, false)
  assert.equal(staleView.dropdown.children[0], '—')
  staleView.dropdown.props.onClick()
  const open = stale.render()
  assert.deepEqual(open.choices.map(node => node.children[0]), ['A'])
  open.choices[0].props.onClick()
  assert.deepEqual(writes, ['a'])

  // Empty static lists are the same "no choices yet" state, not a registration error.
  const emptyStatic = fixture()
  emptyStatic.service.registerGeneralSection({
    id: 'empty-static', order: 10, title: () => '空列表',
    store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'a' }) },
    rows: [{ field: 'pick', label: 'Pick', options: [], onChange() {} }],
  })
  assert.equal(emptyStatic.render().dropdown.props.disabled, true)

  // A throwing or invalid options() callback must not crash the page: the row falls back to a disabled menu.
  for (const options of [
    () => { throw new Error('catalog exploded') },
    () => [{ id: 'x', label: 'X' }, { id: 'x', label: 'Y' }],
    () => [{ id: 'x', label: 'X', style: {} }],
    () => 'not a list',
  ]) {
    const bad = fixture()
    bad.service.registerGeneralSection({
      id: 'bad', title: () => '坏选项',
      store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'x' }) },
      rows: [{ field: 'pick', label: 'Pick', options, onChange() {} }],
    })
    const view = bad.render()
    assert.equal(view.dropdown.props.disabled, true)
    assert.equal(view.dropdown.children[0], '—')
    assert.ok(view.tabs.length > 0)
    assert.ok(view.warnings.length > 0)
  }
  const exploded = fixture()
  exploded.service.registerGeneralSection({
    id: 'exploded', title: () => '抛错',
    store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'x' }) },
    rows: [{ field: 'pick', label: 'Pick', options: () => { throw new Error('catalog exploded') }, onChange() {} }],
  })
  assert.match(exploded.render().warnings[0], /catalog exploded/)

  // Static options are validated at registration time; non-array values are rejected there too.
  const staticBad = fixture()
  const base = { title: () => '坏', store: { subscribe: () => () => {}, getSnapshot: () => ({ pick: 'x' }) } }
  assert.throws(() => staticBad.service.registerGeneralSection({
    ...base, id: 'static-bad', rows: [{ field: 'pick', label: 'Pick', options: [{ id: 'x', label: 'X', style: {} }], onChange() {} }],
  }), /Unsupported settings/)
  assert.throws(() => staticBad.service.registerGeneralSection({
    ...base, id: 'static-bad2', rows: [{ field: 'pick', label: 'Pick', options: 'not a list', onChange() {} }],
  }), /Invalid options/)
})

test('when 返回 false 时隐藏从属行，条件变化后显示，抛错时退回显示', () => {
  const { service, render } = fixture()
  let enabled = false
  let fail = false
  service.registerGeneralSection({
    id: 'dependent', order: 10, title: () => '依赖',
    store: { subscribe: () => () => {}, getSnapshot: () => ({ enabled }) },
    rows: [
      { field: 'enabled', label: '启用', onChange() {} },
      {
        field: 'count', control: 'number', min: 1, max: 5, label: '数量',
        when: snapshot => {
          if (fail) throw new Error('when exploded')
          return snapshot.enabled
        },
        onChange() {},
      },
    ],
  })
  const inputs = () => render().nodes.filter(node => node.type === 'input').length
  assert.equal(inputs(), 0)
  enabled = true
  assert.equal(inputs(), 1)
  fail = true
  assert.equal(inputs(), 1)
  assert.match(render().warnings.at(-1), /when exploded/)
})

test('通用固定在首位，同一插件可同时注册独立标签和分栏，按各自顺序卸载', async () => {
  const { service, render, writes } = fixture()
  assert.equal(render().active, '通用')
  assert.deepEqual(render().headings, ['菜单'])
  const saved = []
  const makeGroup = (id, order) => ({
    id, order, title: () => id,
    form: {
      subscribe: () => () => {},
      getSnapshot: () => ({ status: 'ready', writable: true, value: { enabled: false } }),
      set: async (...args) => { saved.push([id, ...args]); return true },
    },
    switches: [{ field: 'enabled', label: () => `${id} 开关` }],
  })
  const removeTab = service.registerTab({ id: 'a', order: -1, title: () => '独立' })
  const removeB = service.registerGeneralSection(makeGroup('b', 20))
  const removeA = service.registerGeneralSection(makeGroup('a', 10))
  const removeC = service.registerGeneralSection({ id: 'c', title: () => '占位', order: 30 })
  assert.throws(() => service.registerGeneralSection(makeGroup('a', 40)), /Duplicate/)
  const { tabs, headings, switches } = render()
  assert.deepEqual(tabs.map(n => n.children[0]), ['通用', '独立'])
  assert.deepEqual(headings, ['a', 'b', '占位', '菜单'])
  const writing = switches[1].props.onClick()
  assert.deepEqual(render().switches.map(n => n.props.disabled), [false, true, false])
  await writing
  assert.deepEqual(saved, [['b', 'enabled', true]])
  assert.deepEqual(writes, [])
  tabs[1].props.onClick()
  assert.deepEqual(render().headings, [])
  removeA()
  assert.equal(render().active, '独立')
  removeTab()
  assert.equal(render().active, '通用')
  assert.deepEqual(render().headings, ['b', '占位', '菜单'])
  removeB()
  removeC()
  assert.deepEqual(render().headings, ['菜单'])
})

test('分段标签用方向键循环切换，Home 和 End 跳到首尾，导航不写入设置', () => {
  const { render, mount, writes, service } = fixture()
  mount('gen-ui')
  mount('composer-effects')
  service.registerTab({ id: 'extra', title: () => '测试插件', order: 30 })
  function press(key) {
    const active = render().tabs.find(tab => tab.props.tabIndex === 0)
    let prevented = false
    let stopped = false
    active.props.onKeyDown({
      key, preventDefault: () => { prevented = true }, stopPropagation: () => { stopped = true },
    })
    assert.ok(prevented)
    assert.ok(stopped)
  }
  press('ArrowLeft')
  assert.equal(render().active, '测试插件')
  press('ArrowRight')
  assert.equal(render().active, '通用')
  press('ArrowRight')
  assert.equal(render().active, '生成式 UI')
  press('End')
  assert.equal(render().active, '测试插件')
  press('Home')
  assert.equal(render().active, '通用')
  assert.deepEqual(writes, [])
})

test('环境菜单由官方 Menu 控制开合，取消不改选择，选中后收起并写入', () => {
  const { mount, render, writes } = fixture()
  mount('composer-effects')
  const { dropdown } = render()
  assert.equal(dropdown.type, 'button')
  assert.equal(dropdown.props['aria-expanded'], false)
  dropdown.props.onClick()
  const open = render()
  assert.equal(open.dropdown.props['aria-expanded'], true)
  assert.ok(open.menu)
  assert.deepEqual(open.choices.map(row => row.children[0]), ['关闭', '落雪与冰霜', '下雨'])
  assert.deepEqual(open.choices.map(row => row.props['data-selected']), [false, true, false])
  open.menu.props.onClose()
  assert.equal(render().menu, undefined)
  assert.equal(render().dropdown.children[0], '落雪与冰霜')
  render().dropdown.props.onClick()
  const next = render()
  next.choices[2].props.onClick()
  assert.equal(render().dropdown.children[0], '下雨')
  assert.equal(render().menu, undefined)
  assert.deepEqual(writes, [])
})

test('模型选择器只作为通用分栏，切换图标不写入宿主表单', async () => {
  const { render, mount, snapshot, writes, slots } = fixture()
  const removePicker = mount('model-picker')
  const removeEffects = mount('composer-effects')
  let view = render()
  const find = label => view.switches.find(node => node.props['aria-label'] === label)
  assert.deepEqual(view.tabs.map(tab => tab.children[0]), ['通用'])
  assert.deepEqual(view.headings, ['氛围', '模型选择器', '菜单'])
  const holiday = find('节日氛围')
  const icons = find('自动匹配并显示模型图标')
  assert.ok(holiday)
  assert.ok(icons)
  assert.equal(holiday.props['aria-label'], '节日氛围')
  assert.ok(holiday.props['aria-describedby'], '说明自动出现的日期范围')
  assert.equal(slots.has('settings.general.item'), false)
  assert.equal(icons.props['aria-checked'], true)
  assert.match(view.status, /模型名称前/)
  icons.props.onClick()
  view = render()
  assert.equal(find('自动匹配并显示模型图标').props['aria-checked'], false)
  assert.deepEqual(writes, [])
  snapshot.writable = false
  view = render()
  assert.equal(find('节日氛围').props.disabled, true)
  assert.match(view.status, /开关.*只读/)
  snapshot.status = 'unavailable'
  view = render()
  assert.match(view.status, /无法读取开关状态/)
  snapshot.status = 'ready'
  snapshot.writable = true
  view = render()
  await find('节日氛围').props.onClick()
  assert.deepEqual(writes, [['holiday', false]])

  removeEffects()
  view = render()
  assert.deepEqual(view.headings, ['模型选择器', '菜单'])
  removePicker()
  view = render()
  assert.deepEqual(view.headings, ['菜单'])
  assert.equal(writes.length, 1)
})

test('registry 拒绝非 local 携带 options/min/max/step，数字行 onChange false 或越界回退并提示', () => {
  const f = fixture()
  const form = { subscribe: () => () => {}, getSnapshot: () => ({ status: 'ready', writable: true, value: {} }), set: async () => true }
  for (const extra of [{ options: [{ id: 'a', label: 'A' }] }, { min: 1 }, { max: 5 }, { step: 2 }]) {
    assert.throws(() => f.service.registerGeneralSection({
      id: `sw-${Object.keys(extra)[0]}`, title: 'switch', form,
      switches: [{ field: 'on', label: 'On', ...extra }],
    }), /Invalid options|Numeric bounds/)
  }

  let rejectWrites = true
  let storeValue = 3
  const listeners = new Set()
  const calls = []
  f.service.registerGeneralSection({
    id: 'nums', title: 'Numbers', store: {
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
      getSnapshot: () => ({ count: storeValue }),
    },
    rows: [{
      field: 'count', control: 'number', min: 1, max: 10, label: '数量',
      onChange(next) { calls.push(next); if (rejectWrites) return false; storeValue = next; return true },
    }],
  })
  const numberInput = () => f.render().nodes.find(n => n.type === 'input' && n.props.type === 'number')
  let input = numberInput()
  input.props.onChange({ target: { value: '7' } })
  input.props.onBlur({ target: { value: '7' } })
  let view = f.render()
  assert.equal(view.nodes.find(n => n.type === 'input' && n.props.type === 'number').props.value, '3', '拒写后回退到当前 value')
  assert.equal(view.alert?.children[0], configDictionaries.zh.numberRejected)
  assert.equal(storeValue, 3)

  // 越界与非数字：回退并显示数字格式/范围提示。
  for (const bad of ['0', '11', 'abc', '2.5', '']) {
    input = numberInput()
    input.props.onChange({ target: { value: bad } })
    input.props.onBlur({ target: { value: bad } })
    view = f.render()
    assert.equal(view.nodes.find(n => n.type === 'input' && n.props.type === 'number').props.value, '3', `bad input ${bad} reverted`)
    assert.equal(view.alert?.children[0], configDictionaries.zh.numberInvalid)
  }

  // 接受写入：文本更新且无 alert。
  rejectWrites = false
  input = numberInput()
  input.props.onChange({ target: { value: '8' } })
  input.props.onBlur({ target: { value: '8' } })
  view = f.render()
  assert.equal(storeValue, 8)
  assert.equal(view.nodes.find(n => n.type === 'input' && n.props.type === 'number').props.value, '8')
  assert.equal(view.alert, undefined)
  assert.ok(calls.includes(8))
})
}

// ---- 合并自 scripts/test-config-model.mjs ----
{
// Exercises the actual settings bundle with isolated hook state per component.
// This is a callback harness, not a browser or a substitute for visual review.
function mount({ accept = () => true } = {}) {
  const scopes = new Map()
  const timers = new Map()
  let timerId = 0
  let cells
  let cursor = 0
  let path = 'root'
  let dirty = false
  let effects = []
  let nodes = []
  let root
  const cleanups = []
  const storage = new Map()

  function trackEffect(fn, deps) {
    const store = cells
    const index = cursor++
    const previous = store[index]
    if (previous && deps !== undefined && deps.every((value, i) => Object.is(value, previous.deps[i]))) return
    effects.push(() => {
      previous?.dispose?.()
      store[index] = { deps, dispose: fn() }
    })
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: fn => fn,
    useEffect: trackEffect,
    useLayoutEffect: trackEffect,
    useId: () => `id-${path}`,
    useMemo: fn => fn(),
    useRef(initial) { return cells[cursor++] ??= { current: initial } },
    useState(initial) {
      const store = cells
      const index = cursor++
      if (!(index in store)) store[index] = typeof initial === 'function' ? initial() : initial
      return [store[index], value => {
        store[index] = typeof value === 'function' ? value(store[index]) : value
        dirty = true
      }]
    },
    useSyncExternalStore: (_, read) => read(),
  }

  const window = {
    addEventListener() {}, removeEventListener() {},
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  }
  function load(file) {
    let definition
    vm.runInNewContext(readFileSync(file, 'utf8'), {
      window: { ...window, __ModuleLoader__: { load(value) { definition = value } } },
      document: { addEventListener() {}, removeEventListener() {} },
      setTimeout(fn) { const id = ++timerId; timers.set(id, fn); return id },
      clearTimeout(id) { timers.delete(id) },
    })
    return definition.factory(id => clientRequire(react, id))
  }

  function visit(node, nodePath) {
    if (Array.isArray(node)) return node.forEach((child, index) => visit(child, `${nodePath}/${index}`))
    if (!node || typeof node !== 'object') return
    if (typeof node.type === 'function') {
      const previousCells = cells
      const previousCursor = cursor
      const previousPath = path
      const childPath = `${nodePath}/${node.type.name}`
      if (!scopes.has(childPath)) scopes.set(childPath, [])
      cells = scopes.get(childPath)
      cursor = 0
      path = childPath
      const rendered = node.type(node.props)
      cells = previousCells
      cursor = previousCursor
      path = previousPath
      return visit(rendered, childPath)
    }
    nodes.push(node)
    node.children.forEach((child, index) => visit(child, `${nodePath}/${index}`))
  }

  function refresh() {
    for (let pass = 0; pass < 12; pass++) {
      dirty = false
      effects = []
      nodes = []
      visit(root, 'settings')
      for (const run of effects) run()
      if (!dirty) return
    }
    assert.fail('callback state did not settle')
  }

  const entries = []
  const sections = []
  let service
  function effect(fn) {
    const dispose = fn()
    if (typeof dispose === 'function') cleanups.push(dispose)
    return dispose
  }
  const locale = { register: () => () => {}, bind: () => key => key }
  const form = { getSnapshot: () => ({ status: 'ready', writable: true, value: {} }), subscribe: () => () => {}, set: async () => true }
  const groups = [
    { id: 'other', name: 'Other', models: [{ id: 'second', name: 'Second Model', reasoning: { efforts: [{ id: 'high', name: 'High' }] } }] },
    { id: 'deepseek-account', name: 'DeepSeek Account', models: [{ id: 'flash', name: 'Flash' }] },
  ]
  const remote = { models: { catalog: async () => ({ ok: true, value: { default: groups[1].models[0], groups, failures: [] } }) } }
  const context = {
    locale, effect,
    get: name => name === 'remote.models' ? remote.models : undefined,
    configForms: { get: () => form },
    slots: {
      inject: (_, run) => {
        const dispose = run()
        if (typeof dispose === 'function') cleanups.push(dispose)
        return dispose
      },
      register(options, component) { entries.push({ options, component }); return () => {} },
    },
    provide(name, value) {
      assert.equal(name, 'siliconSettings')
      service = value
      const register = value.registerGeneralSection
      value.registerGeneralSection = section => {
        sections.push(section)
        const row = section.rows[0]
        const save = row.onChange
        row.onChange = next => accept(next) && save(next)
        return register(section)
      }
    },
    inject(deps, run) {
      if (deps.includes('siliconSettings')) run({ effect, siliconSettings: service })
    },
  }
  load(new URL('../packages/settings-silicon-based/client.js', import.meta.url)).apply(context)
  load(new URL('../packages/prompt-optimizer-silicon-based/client.js', import.meta.url)).apply({
    ...context,
    modelDirectories: { directoryFor: () => ({ store: { getSnapshot: () => ({ current: null, status: 'ready', groups: [] }) }, load: async () => {} }) },
    sessions: { scope: () => ({}) },
    conversation: { input: { for: () => ({ notify() {} }) } },
  })
  const page = entries.find(entry => entry.options.name === 'settings.section')
  root = page.component({
    t: key => key, useMediaQuery: () => false, useMobile: () => false,
    useDocumentPortal: () => 'portal', useDocumentViewport: () => ({ width: 1024, height: 768 }),
  })
  refresh()

  const classes = name => nodes.filter(node => node.props?.className?.split(' ').includes(name))
  const rows = () => classes('lmp-row')
  const trigger = () => classes('lmp-trigger-setting')[0]
  return {
    section: sections[0], storage, trigger, rows, refresh, classes,
    all: () => nodes,
    inputs: () => nodes.filter(node => node.type === 'input'),
    search: () => nodes.find(node => node.props?.role === 'combobox'),
    dialog: () => nodes.find(node => node.props?.role === 'dialog'),
    async settle() {
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
      refresh()
    },
    flushTimers() { for (const [id, run] of [...timers]) { timers.delete(id); run() } },
    dispose() {
      for (const scope of scopes.values()) for (const cell of scope) cell?.dispose?.()
      for (const dispose of cleanups.reverse()) dispose?.()
    },
  }
}

test('配置页用模型选择器保存优化模型，并可恢复跟随当前模型', async () => {
  const f = mount()
  assert.equal(f.classes('sbc-page').length, 1)
  assert.equal(f.classes('sbc-model-field').length, 1)
  assert.equal(f.classes('sbc-section').length, 2)
  await f.settle()
  assert.match(f.trigger().props['aria-label'], /modelLabel.*modelFollow/)
  assert.ok(f.trigger().props['aria-describedby'])
  assert.equal(f.trigger().props['aria-haspopup'], 'dialog')
  assert.equal(f.trigger().props['aria-expanded'], false)
  f.trigger().props.onClick()
  f.refresh()
  await f.settle()
  assert.equal(f.trigger().props['aria-expanded'], true)
  assert.equal(f.dialog().props.role, 'dialog')
  assert.equal(f.rows().length, 3)
  const second = f.rows().find(row => row.props['aria-label']?.includes('Second Model'))
  assert.ok(second)
  second.props.onClick()
  await f.settle()
  assert.deepEqual(JSON.parse(JSON.stringify(f.section.store.getSnapshot())), {
    model: { provider: 'other', model: 'second' }, injectContext: false, contextTurns: 3, contextMaxChars: 4000,
  })
  assert.deepEqual(JSON.parse(f.storage.get('dsh.silicon-based.prompt-optimizer.preferences')), {
    model: { provider: 'other', model: 'second' }, injectContext: false, contextTurns: 3, contextMaxChars: 4000,
  })
  assert.equal(f.trigger().props['aria-expanded'], false)
  f.flushTimers()
  f.refresh()
  assert.equal(f.dialog(), undefined)
  assert.match(f.trigger().props['aria-label'], /modelLabel.*Other.*Second Model/)
  f.trigger().props.onClick()
  f.refresh()
  await f.settle()
  assert.equal(f.rows()[0].props['role'], 'option')
  assert.equal(f.rows()[0].props['aria-selected'], false)
  f.rows()[0].props.onClick()
  await f.settle()
  assert.equal(f.section.store.getSnapshot().model, null)
  assert.equal(f.storage.has('dsh.silicon-based.prompt-optimizer.preferences'), false)
  assert.match(f.trigger().props['aria-label'], /modelLabel.*modelFollow/)
  f.dispose()
})

test('提示词优化的上下文设置默认关闭并隐藏从属项，开启后可设置轮数和字符上限', async () => {
  const f = mount()
  assert.equal(f.section.store.getSnapshot().injectContext, false)
  const contextSwitch = f.all().find(node => node.props?.role === 'switch' && node.props['aria-label'] === 'contextLabel')
  assert.ok(contextSwitch)
  assert.equal(contextSwitch.props['aria-checked'], false)
  assert.equal(f.inputs().length, 0)

  contextSwitch.props.onClick()
  f.refresh()
  assert.equal(f.section.store.getSnapshot().injectContext, true)

  let inputs = f.inputs()
  assert.equal(inputs.length, 2)
  let turns = inputs.find(node => node.props['aria-label'] === 'contextTurnsLabel')
  let chars = inputs.find(node => node.props['aria-label'] === 'contextMaxCharsLabel')
  assert.equal(turns.props.type, 'number')
  assert.equal(turns.props.value, '3')
  assert.equal(turns.props.min, 1)
  assert.equal(turns.props.max, 20)
  assert.equal(chars.props.value, '4000')
  assert.equal(chars.props.min, 200)
  assert.equal(chars.props.max, 20000)

  turns.props.onChange({ target: { value: '6' } })
  f.refresh()
  turns = f.inputs().find(node => node.props['aria-label'] === 'contextTurnsLabel')
  assert.equal(turns.props.value, '6')
  turns.props.onBlur({ target: { value: '6' } })
  f.refresh()
  assert.equal(f.section.store.getSnapshot().contextTurns, 6)

  chars = f.inputs().find(node => node.props['aria-label'] === 'contextMaxCharsLabel')
  chars.props.onChange({ target: { value: '9000' } })
  chars.props.onBlur({ target: { value: '9000' } })
  f.refresh()
  assert.equal(f.section.store.getSnapshot().contextMaxChars, 9000)

  turns = f.inputs().find(node => node.props['aria-label'] === 'contextTurnsLabel')
  turns.props.onChange({ target: { value: '0' } })
  turns.props.onBlur({ target: { value: '0' } })
  f.refresh()
  assert.equal(f.section.store.getSnapshot().contextTurns, 6)
  turns = f.inputs().find(node => node.props['aria-label'] === 'contextTurnsLabel')
  assert.equal(turns.props.value, '6')
  const saved = JSON.parse(f.storage.get('dsh.silicon-based.prompt-optimizer.preferences'))
  assert.equal(saved.injectContext, true)
  assert.equal(saved.contextTurns, 6)
  assert.equal(saved.contextMaxChars, 9000)
  f.all().find(node => node.props?.role === 'switch' && node.props['aria-label'] === 'contextLabel').props.onClick()
  f.refresh()
  assert.equal(f.inputs().length, 0)
  f.dispose()
})

test('方向键可恢复跟随模型，拒绝清除时保留选择和菜单，搜索结果可正常提交', async () => {
  let allowClear = false
  const f = mount({ accept: value => value !== null || allowClear })
  const key = name => {
    f.search().props.onKeyDown({ key: name, preventDefault() {}, stopPropagation() {} })
    f.refresh()
  }
  await f.settle()
  f.trigger().props.onClick()
  await f.settle()
  assert.equal(f.search().props['aria-activedescendant'], f.rows()[0].props.id)
  f.search().props.onChange({ target: { value: 'flash' } })
  f.refresh()
  assert.equal(f.rows().length, 1)
  key('Enter')
  await f.settle()
  assert.equal(f.section.store.getSnapshot().model.model, 'flash')
  f.trigger().props.onClick()
  await f.settle()
  key('ArrowUp')
  assert.equal(f.search().props['aria-activedescendant'], f.rows()[0].props.id)
  key('Enter')
  await f.settle()
  assert.equal(f.trigger().props['aria-expanded'], true)
  assert.equal(f.classes('lmp-error')[0].children[0], 'modelFailed')
  assert.equal(f.section.store.getSnapshot().model.model, 'flash')
  allowClear = true
  key('Enter')
  await f.settle()
  assert.equal(f.trigger().props['aria-expanded'], false)
  assert.equal(f.section.store.getSnapshot().model, null)
  f.dispose()
})

test('目录返回失败、拒绝或同步抛错时能重试，并保留上次成功的目录', async () => {
  const { createModelCatalog } = await import('../shared/model-catalog.js')
  const value = { groups: [], failures: [] }
  const success = () => Promise.resolve({ ok: true, value })
  let catalog = success
  const shared = createModelCatalog(() => ({ catalog }))
  await shared.load()
  for (const failure of [
    async () => ({ ok: false, error: { message: 'offline' } }),
    async () => { throw new Error('unreachable') },
    () => { throw new Error('disconnected') },
  ]) {
    catalog = failure
    assert.equal(await shared.load(), null)
    assert.equal(shared.getSnapshot().status, 'error')
    assert.equal(shared.getSnapshot().value, value)
    catalog = success
    assert.equal(await shared.load(), value)
    assert.equal(shared.getSnapshot().status, 'ready')
  }
})

test('目录未加载时快照保持同一引用，避免 useSyncExternalStore 无限重渲染', async () => {
  const { createModelCatalog, createModelDirectory } = await import('../shared/model-catalog.js')
  let resolveCatalog
  const catalog = createModelCatalog(() => ({ catalog: () => new Promise(resolve => { resolveCatalog = resolve }) }))
  const directory = createModelDirectory(catalog, {
    readValue: () => null, onChange: () => true, errorText: () => '无法加载',
  })
  // React reads the snapshot repeatedly while the catalog is still idle.
  const first = directory.getSnapshot()
  assert.equal(directory.getSnapshot(), first)
  assert.equal(directory.getSnapshot(), first)
  const stop = directory.subscribe(() => {})
  assert.equal(directory.getSnapshot(), first)
  void directory.load()
  assert.equal(directory.getSnapshot().status, 'loading')
  resolveCatalog({ ok: true, value: { groups: [], failures: [] } })
  await new Promise(resolve => setImmediate(resolve))
  const ready = directory.getSnapshot()
  assert.equal(ready.status, 'ready')
  assert.equal(directory.getSnapshot(), ready)
  stop()
})
}

// ---- 合并自 scripts/test-config-store.mjs ----
{
const setup = t => {
  const root = mkdtempSync(join(tmpdir(), 'silicon-config-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, store: createConfigStore({ root }) }
}
const file = (root, id) => join(root, `config-${id}.json`)
const req = (r, method, body, query = '') => r.fetch(new Request(`http://localhost${r.path}${query}`,
  method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const flush = () => new Promise(resolve => setTimeout(resolve, 5))

test('共享命名约定与非法 id 拒绝', () => {
  assert.equal(configFileName('subagents-silicon-based'), 'config-subagents-silicon-based.json')
  assert.throws(() => configFileName('../escape'), /invalid/)
  assert.equal(resolveConfigRoot('/tmp/home'), join('/tmp/home', 'silicon-based', 'settings-silicon-based'))
})

test('缺失读为默认且不建文件，写入递增 revision，旧 revision 冲突，dispose 后拒绝', async t => {
  const { root, store } = setup(t)
  const h = store.ensure('demo-silicon-based')
  assert.deepEqual((await h.read()).data, {})
  assert.equal((await h.read()).absent, true)
  assert.equal(store.ensure('demo-silicon-based'), h, 'ensure 幂等')
  assert.equal(existsSync(file(root, 'demo-silicon-based')), false)
  assert.equal((await h.write({ a: 2 }, 0)).revision, 1)
  assert.deepEqual(JSON.parse(readFileSync(file(root, 'demo-silicon-based'), 'utf8')).data, { a: 2 })
  await assert.rejects(h.write({ a: 3 }, 0), { code: 'conflict' })
  assert.equal((await h.write({ a: 3 }, 1)).revision, 2)
  await h.dispose()
  await assert.rejects(h.read(), { code: 'closed' })
})

test('损坏 JSON 与更高版本文件拒绝读取且不自动覆盖', async t => {
  const { root, store } = setup(t)
  const path = file(root, 'demo-silicon-based')
  const write = doc => writeFileSync(path, typeof doc === 'string' ? doc : JSON.stringify(doc))
  write('{ bad')
  const h = store.ensure('demo-silicon-based')
  await assert.rejects(h.read(), { code: 'malformed' })
  // write() 也必须先 load，因此不会把损坏文件静默重置成默认值。
  await assert.rejects(h.write({ ok: 1 }), { code: 'malformed' })
  assert.equal(readFileSync(path, 'utf8'), '{ bad')

  const versionedPath = file(root, 'versioned')
  writeFileSync(versionedPath, JSON.stringify({ plugin: 'versioned', version: 9, revision: 3, data: { future: true } }))
  const vh = store.ensure('versioned')
  await assert.rejects(vh.read(), { code: 'version-mismatch' })
  await assert.rejects(vh.write({ replaced: true }), { code: 'version-mismatch' })
  assert.deepEqual(JSON.parse(readFileSync(versionedPath, 'utf8')).data, { future: true })
})

test('路由按 id 懒注册读写，冲突 409，非法 id 与 data 400', async t => {
  const { store } = setup(t)
  const r = configRoute(store)
  assert.equal((await (await req(r, 'GET', null, '?id=demo-silicon-based')).json()).absent, true)
  assert.equal((await req(r, 'POST', { id: 'demo-silicon-based', data: { x: 1 }, revision: 0 })).status, 200)
  assert.equal((await req(r, 'POST', { id: 'demo-silicon-based', data: { x: 2 }, revision: 0 })).status, 409)
  assert.equal((await req(r, 'GET', null, '?id=../bad')).status, 400)
  assert.equal((await req(r, 'POST', { id: 'demo-silicon-based', data: null, revision: 1 })).status, 400)
})

// A tiny in-memory Host double for the bridge (mirrors configRoute's status/409 contract).
function hostDouble(initial = null) {
  let disk = initial ? structuredClone(initial) : null, revision = initial ? 1 : 0
  return {
    get disk() { return disk },
    get revision() { return revision },
    bump() { revision += 1 },
    fetch: async (url, init) => {
      const method = init?.method ?? (init?.body ? 'POST' : 'GET')
      if (method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ ok: true, data: disk ?? {}, revision, absent: disk === null }) }
      }
      const body = JSON.parse(init.body)
      if (body.revision !== revision) {
        return { ok: false, status: 409, json: async () => ({ ok: false, code: 'conflict' }) }
      }
      disk = structuredClone(body.data); revision += 1
      return { ok: true, status: 200, json: async () => ({ ok: true, data: disk, revision }) }
    },
  }
}

test('桥接：默认不种子，旧值种子，Host 优先，写穿透；离线保留本地', async () => {
  const host = hostDouble()
  let local = { v: 'default' }
  const opts = extra => ({ id: 'demo-silicon-based', force: true, defaults: { v: 'default' },
    collect: () => ({ ...local }), apply: d => { local = { ...d } }, ...extra })
  const bridge = createHostConfig(opts({ fetchImpl: host.fetch }))
  await bridge.ready
  await flush()
  assert.equal(host.disk, null)
  local = { v: 'user' }; await bridge.sync(); await flush()
  assert.deepEqual(host.disk, { v: 'user' })
  host.bump()
  const second = createHostConfig(opts({ fetchImpl: host.fetch }))
  await second.ready
  await flush()
  assert.deepEqual(local, { v: 'user' })
  // Host authority: a different stored value wins on load.
  const host2 = hostDouble()
  await host2.fetch('x', { body: JSON.stringify({ id: 'demo-silicon-based', data: { v: 'host' }, revision: 0 }) })
  local = { v: 'stale' }
  const third = createHostConfig(opts({ fetchImpl: host2.fetch }))
  await third.ready
  await flush()
  assert.deepEqual(local, { v: 'host' })
  // Offline: sync() rejects (callers must catch), while local cache keeps the edit.
  local = { v: 'local' }
  const offline = createHostConfig(opts({ fetchImpl: async () => { throw new Error('offline') } }))
  await offline.ready
  await flush()
  local = { v: 'changed' }
  await assert.rejects(offline.sync(), /offline/)
  assert.deepEqual(local, { v: 'changed' })
  bridge.dispose(); second.dispose(); third.dispose(); offline.dispose()
})

test('桥接竞态 a：初始 GET 延迟返回期间用户改值并 sync，不被旧值覆盖且按新 revision 落盘', async t => {
  // a1: Host 已有 revision=1 的旧值 enabled:false；用户改成 true 后旧 GET 不能覆盖界面。
  const host = hostDouble()
  await host.fetch('x', { body: JSON.stringify({ id: 'demo-silicon-based', data: { enabled: false, other: 'keep' }, revision: 0 }) })
  let getResolve
  const realFetch = host.fetch
  const fetchImpl = async (url, init) => {
    if ((!init || !init.method || init.method === 'GET') && !getResolve) {
      await new Promise(resolve => { getResolve = resolve; setTimeout(resolve, 50) })
    }
    return realFetch(url, init)
  }
  let local = { enabled: false, other: 'keep' }
  const seenValues = []
  const bridge = createHostConfig({
    id: 'demo-silicon-based', force: true, defaults: { enabled: false },
    collect: () => ({ ...local }),
    apply: data => { local = { ...data }; seenValues.push(local.enabled) },
    fetchImpl,
  })
  t.after(() => bridge.dispose())
  // Wait until initial GET has started.
  for (let i = 0; i < 30 && !getResolve; i++) await new Promise(r => setTimeout(r, 2))
  assert.ok(getResolve, 'initial GET in flight')
  // User toggles while GET is delayed.
  local = { ...local, enabled: true }
  seenValues.length = 0
  const pending = bridge.sync()
  await new Promise(r => setTimeout(r, 70))
  const res = await pending
  assert.equal(res.ok, true)
  assert.equal(host.revision, 2, 'POST used fresh revision 1 from GET, bumping to 2')
  assert.equal(host.disk.enabled, true)
  assert.deepEqual(host.disk, { enabled: true, other: 'keep' })
  assert.equal(local.enabled, true)
  assert.ok(!seenValues.includes(false), 'stale GET value never applied over local edit')

  // a2: absent Host file, delayed GET, user change seeds via POST revision 0 -> revision 1 (not 0).
  const emptyHost = hostDouble()
  let emptyGetResolve
  const slowFetch = async (url, init) => {
    if ((!init || !init.method || init.method === 'GET') && !emptyGetResolve) {
      await new Promise(resolve => { emptyGetResolve = resolve; setTimeout(resolve, 50) })
    }
    return emptyHost.fetch(url, init)
  }
  let local2 = { enabled: false }
  const b2 = createHostConfig({
    id: 'demo-silicon-based', force: true, defaults: { enabled: false },
    collect: () => ({ ...local2 }), apply: d => { local2 = { ...d } }, fetchImpl: slowFetch,
  })
  t.after(() => b2.dispose())
  for (let i = 0; i < 30 && !emptyGetResolve; i++) await new Promise(r => setTimeout(r, 2))
  local2 = { enabled: true }
  await b2.sync()
  assert.ok(emptyHost.revision >= 1, 'persisted onto Host from absent baseline')
  assert.deepEqual(emptyHost.disk, { enabled: true })
  assert.equal(local2.enabled, true)
})

test('桥接竞态 b：两个独立 bridge 窗口以 409 自动合并，双方改动均不丢失', async t => {
  const shared = hostDouble({ x: 1, y: 10 })
  let localA = {}, localB = {}
  const opts = (getLocal, setLocal) => ({
    id: 'shared', force: true, defaults: { x: 0, y: 0 },
    collect: () => ({ ...getLocal() }), apply: d => setLocal({ ...d }), fetchImpl: shared.fetch,
  })
  const bridgeA = createHostConfig(opts(() => localA, v => { localA = v }))
  const bridgeB = createHostConfig(opts(() => localB, v => { localB = v }))
  t.after(() => { bridgeA.dispose(); bridgeB.dispose() })
  await bridgeA.ready
  await bridgeB.ready

  localA = { ...localA, x: 42 }
  await bridgeA.sync()
  assert.equal(shared.revision, 2)

  // Bridge B still holds revision 1; its sync hits 409 and rebases Y onto fresh server data.
  localB = { ...localB, y: 99 }
  const resB = await bridgeB.sync()
  assert.equal(resB.ok, true)
  assert.equal(shared.revision, 3)
  assert.deepEqual(shared.disk, { x: 42, y: 99 })
  assert.deepEqual(localB, { x: 42, y: 99 }, 'bridge B local state contains both A and B edits')
})

test('桥接竞态 c：离线 sync() reject 且不丢本地缓存，422/409 失败同样 reject', async t => {
  const host = hostDouble({ v: 1 })
  let local = { v: 1 }
  const offline = createHostConfig({
    id: 'demo-silicon-based', force: true, defaults: { v: 1 },
    collect: () => ({ ...local }), apply: d => { local = { ...d } },
    fetchImpl: async (url, init) => {
      if (init?.method === 'POST') throw new Error('network down')
      return host.fetch(url, init)
    },
  })
  t.after(() => offline.dispose())
  await offline.ready
  local = { v: 2 }
  await assert.rejects(offline.sync(), /network down/)
  assert.deepEqual(local, { v: 2 }, 'local edit kept on network failure')

  // Server rejects with 422 malformed: rejects cleanly too.
  const rejecting = createHostConfig({
    id: 'demo-silicon-based', force: true, defaults: { v: 1 },
    collect: () => ({ ...local }), apply: d => { local = { ...d } },
    fetchImpl: async (url, init) => {
      if (init?.method === 'POST') {
        return { ok: false, status: 422, json: async () => ({ ok: false, code: 'malformed' }) }
      }
      return host.fetch(url, init)
    },
  })
  t.after(() => rejecting.dispose())
  await rejecting.ready
  local = { v: 3 }
  await assert.rejects(rejecting.sync(), err => err?.code === 'malformed')
  assert.deepEqual(local, { v: 3 })
})

}

// ---- 合并自 scripts/test-auto-review.mjs ----
{
const PREFERENCE_KEY = 'dsh.silicon-based.settings.skip-auto-review-confirmation'

const CATALOG = {
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: FULL_ACCESS_PRESET, name: FULL_ACCESS_PRESET },
    { value: AUTO_REVIEW_PRESET, name: AUTO_REVIEW_PRESET },
  ],
  defaultOptions: [],
  defaultPreset: 'read-only',
}

const ACCESS_DICTIONARY = {
  'mode': 'Access mode, current: {name}',
  'close': 'Close',
  'preset.readOnly': 'Read Only',
  'preset.workspaceWrite': 'Workspace Write',
  'preset.fullAccess': 'Full access',
  'confirm.title': 'Enable Full access?',
  'confirm.description': 'Full access risk.',
  'confirm.acknowledge': 'I understand the risks',
  'confirm.cancel': 'Cancel',
  'confirm.enable': 'Enable Full access',
  'auto.label': 'Auto review',
  'auto.badge': 'EXP',
  'auto.description': 'Auto review description.',
  'auto.confirm.title': 'Confirm enabling Auto review (experimental)?',
  'auto.confirm.description': 'Auto review risk.',
  'auto.confirm.acknowledge': 'I understand these risks and want to continue',
  'auto.confirm.enable': 'Enable Auto review',
}

function interpolate(text, params) {
  if (params === undefined) return text
  return text.replace(/\{(\w+)\}/g, (match, key) => (
    Object.hasOwn(params, key) ? String(params[key]) : match))
}

function createDocument() {
  const listeners = new Map()
  const document = {
    activeElement: null,
    listeners,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    emit(type, event) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
  }
  return document
}

function createReactRuntime(document) {
  const hooks = []
  let cursor = 0
  let pending = []

  function currentCell(init) {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = init()
    return hooks[index]
  }

  function textOf(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (typeof node === 'object') return textOf(node.children)
    return ''
  }

  function walk(node, visit) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child, visit)
      return
    }
    visit(node)
    walk(node.children, visit)
  }

  const fakeNodes = new WeakMap()
  function fakeFor(node) {
    let fake = fakeNodes.get(node)
    if (fake !== undefined) return fake
    const label = textOf(node)
    fake = {
      label,
      isConnected: true,
      focus() {
        document.activeElement = fake
      },
      contains(target) {
        return target === fake
      },
      getAttribute() {
        return null
      },
    }
    fakeNodes.set(node, fake)
    return fake
  }

  function attachRefs(node) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) attachRefs(child)
      return
    }
    const ref = node.props?.ref
    if (typeof ref === 'function') ref(fakeFor(node))
    else if (ref !== null && typeof ref === 'object') ref.current = fakeFor(node)
    attachRefs(node.children)
  }

  const Fragment = Symbol('Fragment')
  const React = {
    Fragment,
    createElement(type, props, ...children) {
      return {
        type,
        props: props ?? {},
        children: children.length === 0 ? undefined
          : children.length === 1 ? children[0] : children,
      }
    },
    useId() {
      cursor++
      return 'sbc-perm-test'
    },
    useRef(initial) {
      return currentCell(() => ({ current: initial }))
    },
    useState(initial) {
      const cell = currentCell(() => ({
        value: typeof initial === 'function' ? initial() : initial,
      }))
      return [cell.value, (next) => {
        cell.value = typeof next === 'function' ? next(cell.value) : next
      }]
    },
    useCallback(fn) {
      cursor++
      return fn
    },
    useEffect(fn, deps) {
      const index = cursor++
      let cell = hooks[index]
      if (cell === undefined) {
        cell = { deps: undefined, cleanup: undefined, initialized: false }
        hooks[index] = cell
      }
      const changed = !cell.initialized || deps === undefined || deps.some((dep, at) => !Object.is(dep, cell.deps?.[at]))
      if (!changed) return
      pending.push(() => {
        if (typeof cell.cleanup === 'function') cell.cleanup()
        cell.cleanup = fn()
        cell.deps = deps
        cell.initialized = true
      })
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      cursor++
      return getSnapshot()
    },
  }

  function render(component, props) {
    cursor = 0
    pending = []
    const tree = component(props)
    attachRefs(tree)
    for (const effect of pending) effect()
    return tree
  }

  return { React, render, textOf, walk }
}

function createClient({ skip = false } = {}) {
  const localStorage = new Map()
  if (skip) localStorage.set(PREFERENCE_KEY, 'true')
  const document = createDocument()
  const runtime = createReactRuntime(document)
  let definition

  const window = {
    __ModuleLoader__: {
      load(value) { definition = value },
    },
    localStorage: {
      getItem(key) { return localStorage.get(key) ?? null },
      setItem(key, value) { localStorage.set(key, String(value)) },
    },
    addEventListener() {},
    removeEventListener() {},
  }

  const context = vm.createContext({ window, document, console, setTimeout, clearTimeout })
  new vm.Script(readFileSync(new URL('../packages/settings-silicon-based/client.js', import.meta.url), 'utf8'), {
    filename: 'settings-silicon-based/client.js',
  }).runInContext(context)

  const dictionaries = new Map([
    ['settings-silicon-based', configDictionaries],
    ['permission.access', { zh: ACCESS_DICTIONARY }],
  ])
  const locale = {
    register(namespace, dictionary) {
      dictionaries.set(namespace, dictionary)
      return () => { dictionaries.delete(namespace) }
    },
    bind(namespace) {
      return (key, params) => {
        const entry = dictionaries.get(namespace)
        const table = entry?.zh ?? entry?.en ?? entry ?? {}
        return interpolate(table[key] ?? key, params)
      }
    },
  }

  const slots = new Map()
  const commands = []
  const generation = { id: 1 }

  const session = {
    async command(line) {
      commands.push(line)
      return { ok: true, value: { matched: true } }
    },
  }
  const sessions = {
    binding(id) { return id === 's1' ? { session } : undefined },
    scope(id) { return id === 's1' ? {} : undefined },
  }
  const generationStore = {
    getSnapshot: () => generation,
    subscribe() { return () => {} },
  }
  const connection = { generation: generationStore }
  const remote = {
    permissionPresets: {
      catalog() { return Promise.resolve({ ok: true, value: CATALOG }) },
    },
    $on() { return () => {} },
  }
  const popupState = {
    open: false,
    command: null,
    status: 'ready',
    options: [],
    search: '',
    searchLabels: null,
    active: 0,
    submitting: false,
    confirming: null,
    acknowledged: false,
    error: null,
  }
  const popupCalls = []
  const popup = {
    state: {
      getSnapshot: () => popupState,
      subscribe() { return () => {} },
    },
    acknowledge(value) {
      popupCalls.push(['acknowledge', value])
      popupState.acknowledged = value
    },
    confirm() {
      popupCalls.push(['confirm', popupState.confirming?.id])
      popupState.confirming = null
      popupState.submitting = true
    },
  }
  const commandUi = { popupFor() { return popup } }

  const slotsService = {
    inject(_name, fn) { return fn() },
    register(options, component) {
      if (!slots.has(options.name)) slots.set(options.name, [])
      slots.get(options.name).push({ options, component })
      return () => {}
    },
  }

  const ctx = {
    locale,
    effect: fn => fn(),
    slots: slotsService,
    provide() {},
    get() { return undefined },
    inject(deps, run) {
      const names = Array.isArray(deps) ? deps : [deps]
      if (names.includes('theme')) return
      if (!names.includes('commandUi')) return
      const child = Object.assign(Object.create(ctx), {
        commandUi, sessions, connection, remote,
      })
      run(child)
    },
  }

  const mod = definition.factory(id => clientRequire(runtime.React, id))
  mod.apply(ctx)

  const settingsSlot = slots.get('settings.section')?.[0]
  const page = settingsSlot?.component({ t: locale.bind('settings-silicon-based') })
  const sections = page?.props?.sections

  return {
    runtime, document, localStorage, slots, commands, popup, popupCalls, sections, locale,
    async flush() {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    },
  }
}

function all(runtime, tree, predicate) {
  const found = []
  runtime.walk(tree, node => { if (predicate(node)) found.push(node) })
  return found
}

function one(runtime, tree, predicate, label = 'node') {
  const found = all(runtime, tree, predicate)
  assert.equal(found.length, 1, `expected one ${label}, got ${found.length}`)
  return found[0]
}

function permissionUi(client, { selection = { currentValue: 'workspace-write' }, locked = false } = {}) {
  const registration = client.slots.get('conversation.input.permission')?.[0]
  assert.ok(registration, 'permission slot was shadowed')
  const injected = registration.options.inject('s1')
  const props = {
    locked,
    select: injected.select,
    t: client.locale.bind('permission.access'),
    usePermissionCatalog: selector => selector(injected.hooks.permissionCatalog.getSnapshot()),
    useProjection: key => key === 'permissions' ? selection : undefined,
    useDocumentPortal: () => 'portal',
  }
  function render() {
    return client.runtime.render(registration.component, props)
  }
  return { render }
}

test('needsPermissionConfirmation preserves Full access and only skips opted-in Auto review', () => {
  assert.equal(needsPermissionConfirmation(AUTO_REVIEW_PRESET, false), true)
  assert.equal(needsPermissionConfirmation(AUTO_REVIEW_PRESET, true), false)
  assert.equal(needsPermissionConfirmation(FULL_ACCESS_PRESET, true), true)
  assert.equal(needsPermissionConfirmation('workspace-write', true), false)
})

test('advanceAutoReviewConfirmation acknowledges and confirms only the Auto review slash gate', () => {
  function popup(confirming, acknowledged = false) {
    let state = {
      open: true, command: 'permission', status: 'ready', options: [], search: '', searchLabels: null,
      active: 0, submitting: false, confirming: confirming === null ? null : { id: confirming },
      acknowledged, error: null,
    }
    const calls = []
    return {
      calls,
      state: { getSnapshot: () => state },
      acknowledge(value) { calls.push(['acknowledge', value]); state = { ...state, acknowledged: value } },
      confirm() {
        calls.push(['confirm', state.confirming?.id])
        state = { ...state, confirming: null, submitting: true }
      },
    }
  }

  const auto = popup(AUTO_REVIEW_PRESET)
  assert.equal(advanceAutoReviewConfirmation(auto), true)
  assert.deepEqual(auto.calls, [['acknowledge', true], ['confirm', AUTO_REVIEW_PRESET]])

  const already = popup(AUTO_REVIEW_PRESET, true)
  assert.equal(advanceAutoReviewConfirmation(already), true)
  assert.deepEqual(already.calls, [['confirm', AUTO_REVIEW_PRESET]])

  const full = popup(FULL_ACCESS_PRESET)
  assert.equal(advanceAutoReviewConfirmation(full), false)
  assert.deepEqual(full.calls, [])

  const idle = popup(null)
  assert.equal(advanceAutoReviewConfirmation(idle), false)
  assert.deepEqual(idle.calls, [])
})

test('自动审查偏好默认关闭，设置行可写入并反映到共享偏好', async () => {
  const client = createClient()
  await client.flush()
  const panels = client.sections.getSnapshot()
  const panel = panels.find(item => item.id === 'settings-silicon-based-auto-review')
  assert.ok(panel, 'auto-review setting panel is registered')
  assert.equal(panel.order, 40)
  assert.equal(panel.title(), '自动审查')
  assert.equal(panel.rows.length, 1)
  const row = panel.rows[0]
  assert.equal(row.field, 'skipAutoReviewConfirmation')
  assert.equal(row.label(), '关闭[自动审查]确认弹窗')
  assert.equal(row.hint(), '仅跳过自动审查模式的确认；完全权限模式始终需要确认。')
  assert.equal(panel.store.getSnapshot().skipAutoReviewConfirmation, false)

  row.onChange(true)
  assert.equal(panel.store.getSnapshot().skipAutoReviewConfirmation, true)
  assert.equal(client.localStorage.get(PREFERENCE_KEY), 'true')

  row.onChange(false)
  assert.equal(panel.store.getSnapshot().skipAutoReviewConfirmation, false)
})

test('「关闭[自动审查]确认弹窗」关闭时，composer 选择自动审查仍显示风险确认', async () => {
  const client = createClient()
  await client.flush()
  const ui = permissionUi(client)
  let tree = ui.render()
  const trigger = one(client.runtime, tree, node => node.props?.['aria-haspopup'] === 'menu', 'trigger')
  assert.equal(trigger.props['aria-expanded'], false)
  trigger.props.onClick()
  tree = ui.render()
  const items = all(client.runtime, tree, node => node.props?.role === 'menuitemradio')
  assert.equal(items.length, 4)
  assert.equal(client.runtime.textOf(items[3]).replace(/\s/g, ''), 'AutoreviewEXP')
  items[3].props.onClick()
  tree = ui.render()

  const confirmation = all(client.runtime, tree, node => typeof node.type === 'function'
    && node.props?.title === ACCESS_DICTIONARY['auto.confirm.title'])
  assert.equal(confirmation.length, 1)
  assert.equal(confirmation[0].type, primitivesStub.RiskConfirmation)
  assert.equal(confirmation[0].props.open, true)
  assert.equal(confirmation[0].props.acknowledged, false)
  assert.equal(confirmation[0].props.confirmLabel, ACCESS_DICTIONARY['auto.confirm.enable'])
  assert.equal(confirmation[0].props.Portal, undefined, '官方 RiskConfirmation 自己负责 Modal/Portal，不接收自绘容器 props')
  assert.equal(all(client.runtime, tree, node => node.props?.role === 'dialog' || node.props?.className === 'sbc-perm-dialog').length, 0)
  assert.deepEqual(client.commands, [])

  confirmation[0].props.onAcknowledgedChange(true)
  tree = ui.render()
  const next = all(client.runtime, tree, node => typeof node.type === 'function'
    && node.props?.title === ACCESS_DICTIONARY['auto.confirm.title'])[0]
  next.props.onConfirm()
  tree = ui.render()
  assert.deepEqual(client.commands, ['/permission auto'])
})

test('风险确认复用官方 RiskConfirmation 与权限图标，props 契约与勾选状态正确', async () => {
  const client = createClient()
  await client.flush()
  const ui = permissionUi(client)
  let tree = ui.render()
  one(client.runtime, tree, node => node.props?.['aria-haspopup'] === 'menu', 'trigger').props.onClick()
  tree = ui.render()
  const items = all(client.runtime, tree, node => node.props?.role === 'menuitemradio')
  // Official icon components are rendered for menu items (no inline SVG icons).
  const iconNames = all(client.runtime, tree, node => typeof node.type === 'function')
    .map(node => node.type.displayName)
  for (const expectedIcon of [
    'PermissionIconReadOnlyRegular', 'PermissionIconWorkspaceWriteRegular',
    'PermissionIconFullAccessRegular', 'PermissionIconAutoReviewRegular',
    'IconCheckOutlineRegular', 'IconChevronDownOutlineRegular',
  ]) {
    assert.ok(iconNames.includes(expectedIcon), `uses official ${expectedIcon}`)
  }
  assert.equal(all(client.runtime, tree, node => node.type === 'svg').length, 0, '菜单权限/勾选/箭头全部来自官方图标组件')
  items[3].props.onClick()
  tree = ui.render()
  const confirmation = all(client.runtime, tree, node => node.type === primitivesStub.RiskConfirmation)[0]
  assert.ok(confirmation, 'renders the official RiskConfirmation element directly')

  const p = confirmation.props
  assert.equal(p.open, true)
  assert.equal(p.title, ACCESS_DICTIONARY['auto.confirm.title'])
  assert.equal(p.description, ACCESS_DICTIONARY['auto.confirm.description'])
  assert.equal(p.acknowledgeLabel, ACCESS_DICTIONARY['auto.confirm.acknowledge'])
  assert.equal(p.confirmLabel, ACCESS_DICTIONARY['auto.confirm.enable'])
  assert.equal(p.cancelLabel, ACCESS_DICTIONARY['confirm.cancel'])
  assert.equal(p.closeLabel, ACCESS_DICTIONARY['close'])
  assert.equal(p.acknowledged, false)
  assert.equal(p.disabled, false, '官方 RiskConfirmation 内部用 disabled || !acknowledged 门控确认按钮')
  assert.equal(p.returnFocus, undefined, '不再向官方弹窗传自绘回调')
  assert.equal(p.Portal, undefined)

  // No self-drawn modal mask/dialog DOM is mounted by PermissionSelect.
  assert.equal(all(client.runtime, tree, node => typeof node.props?.className === 'string'
    && (node.props.className.includes('sbc-perm-dialog') || node.props.className.includes('sbc-perm-mask')
      || node.props.className.includes('sbc-perm-modal'))).length, 0)
  assert.equal(all(client.runtime, tree, node => node.props?.role === 'dialog').length, 0)

  // Acknowledging flips props; confirming submits and closes; cancelling closes without submit.
  p.onAcknowledgedChange(true)
  tree = ui.render()
  const checked = all(client.runtime, tree, node => node.type === primitivesStub.RiskConfirmation)[0]
  assert.equal(checked.props.acknowledged, true)
  assert.equal(checked.props.disabled, false)
  checked.props.onCancel()
  tree = ui.render()
  assert.equal(all(client.runtime, tree, node => node.type === primitivesStub.RiskConfirmation).length, 0)
  assert.deepEqual(client.commands, [])

  // Cancelled confirmation reopened on Full access also uses official props.
  items[2].props.onClick()
  tree = ui.render()
  const full = all(client.runtime, tree, node => node.type === primitivesStub.RiskConfirmation)[0]
  assert.ok(full)
  assert.equal(full.props.title, ACCESS_DICTIONARY['confirm.title'])

  const css = readFileSync(new URL('../packages/settings-silicon-based/src/permission.css', import.meta.url), 'utf8')
  assert.doesNotMatch(css, /\.sbc-perm-modal-root|\.sbc-perm-dialog|@keyframes sbc-perm-modal-enter/)
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.sbc-perm-chevron\s*\{\s*transition: none;?\s*\}/)
})

test('「关闭[自动审查]确认弹窗」开启后，composer 直接提交自动审查且完全权限仍需确认', async () => {
  const client = createClient({ skip: true })
  await client.flush()
  const ui = permissionUi(client)
  let tree = ui.render()
  one(client.runtime, tree, node => node.props?.['aria-haspopup'] === 'menu', 'trigger').props.onClick()
  tree = ui.render()
  let items = all(client.runtime, tree, node => node.props?.role === 'menuitemradio')
  items[3].props.onClick()
  tree = ui.render()
  assert.equal(all(client.runtime, tree, node => typeof node.type === 'function'
    && String(node.props?.title).includes('Auto review')).length, 0)
  assert.deepEqual(client.commands, ['/permission auto'])

  // Wait for the optimistic pick to settle before reopening the menu.
  await client.flush()
  tree = ui.render()
  one(client.runtime, tree, node => node.props?.['aria-haspopup'] === 'menu', 'trigger').props.onClick()
  tree = ui.render()
  items = all(client.runtime, tree, node => node.props?.role === 'menuitemradio')
  items[2].props.onClick()
  tree = ui.render()
  const full = all(client.runtime, tree, node => typeof node.type === 'function'
    && node.props?.title === ACCESS_DICTIONARY['confirm.title'])
  assert.equal(full.length, 1)
  assert.equal(full[0].props.acknowledged, false)
  assert.deepEqual(client.commands, ['/permission auto'])
  full[0].props.onAcknowledgedChange(true)
  tree = ui.render()
  const confirm = all(client.runtime, tree, node => typeof node.type === 'function'
    && node.props?.title === ACCESS_DICTIONARY['confirm.title'])[0]
  confirm.props.onConfirm()
  await client.flush()
  assert.deepEqual(client.commands, ['/permission auto', `/permission ${FULL_ACCESS_PRESET}`])
})

test('菜单支持方向键、Home、End 和 Esc，打开时聚焦当前权限', async () => {
  const client = createClient({ skip: true })
  await client.flush()
  const ui = permissionUi(client)
  let tree = ui.render()
  const trigger = one(client.runtime, tree, node => node.props?.['aria-haspopup'] === 'menu', 'trigger')
  trigger.props.onClick()
  tree = ui.render()
  assert.equal(client.document.activeElement?.label.startsWith('Workspace Write'), true)

  const menu = one(client.runtime, tree, node => node.props?.role === 'menu', 'menu')
  const event = key => ({ key, target: client.document.activeElement, preventDefault() {}, stopPropagation() {} })
  menu.props.onKeyDown(event('ArrowDown'))
  assert.equal(client.document.activeElement?.label.startsWith('Full access'), true)
  menu.props.onKeyDown(event('End'))
  assert.equal(client.document.activeElement?.label.includes('Auto review'), true)
  menu.props.onKeyDown(event('Home'))
  assert.equal(client.document.activeElement?.label.startsWith('Read Only'), true)
  menu.props.onKeyDown(event('ArrowUp'))
  assert.equal(client.document.activeElement?.label.includes('Auto review'), true)

  client.document.emit('keydown', {
    key: 'Escape', preventDefault() {}, stopPropagation() {},
  })
  tree = ui.render()
  assert.equal(all(client.runtime, tree, node => node.props?.role === 'menuitemradio').length, 0)
  assert.equal(client.document.activeElement?.label.startsWith('Workspace Write'), true)
})

test('「关闭[自动审查]确认弹窗」开启后，/permission 自动确认自动审查，完全权限仍需确认', async () => {
  const client = createClient({ skip: true })
  await client.flush()
  const overlay = client.slots.get('conversation.input.overlay')
    ?.find(entry => entry.options.id === 'settings-silicon-based-auto-review-confirmation')
  assert.ok(overlay, 'slash confirmation watcher is registered')
  const injected = overlay.options.inject('s1')
  assert.equal(injected.popup, client.popup)

  Object.assign(client.popup.state.getSnapshot(), {
    open: true, command: 'permission', confirming: { id: AUTO_REVIEW_PRESET }, acknowledged: false, submitting: false,
  })
  client.runtime.render(overlay.component, { popup: injected.popup })
  assert.deepEqual(client.popupCalls, [['acknowledge', true], ['confirm', AUTO_REVIEW_PRESET]])
  assert.equal(client.popup.state.getSnapshot().confirming, null)

  const full = createClient({ skip: true })
  await full.flush()
  const fullOverlay = full.slots.get('conversation.input.overlay')
    .find(entry => entry.options.id === 'settings-silicon-based-auto-review-confirmation')
  Object.assign(full.popup.state.getSnapshot(), {
    open: true, command: 'permission', confirming: { id: FULL_ACCESS_PRESET }, acknowledged: false, submitting: false,
  })
  full.runtime.render(fullOverlay.component, { popup: fullOverlay.options.inject('s1').popup })
  assert.deepEqual(full.popupCalls, [])
  assert.deepEqual(full.popup.state.getSnapshot().confirming, { id: FULL_ACCESS_PRESET })

  const off = createClient()
  await off.flush()
  const offOverlay = off.slots.get('conversation.input.overlay')
    .find(entry => entry.options.id === 'settings-silicon-based-auto-review-confirmation')
  Object.assign(off.popup.state.getSnapshot(), {
    open: true, command: 'permission', confirming: { id: AUTO_REVIEW_PRESET }, acknowledged: false, submitting: false,
  })
  off.runtime.render(offOverlay.component, { popup: offOverlay.options.inject('s1').popup })
  assert.deepEqual(off.popupCalls, [])
  assert.equal(off.popup.state.getSnapshot().acknowledged, false)
})
}

{
test('字体下载对话框自带上进度条样式，进度条沿用 DSH 的轨道与填充 token', () => {
  const source = readFileSync(new URL('../packages/settings-silicon-based/src/appearance.js', import.meta.url), 'utf8')
  assert.equal((source.match(/h\('style', null, styles \+ '\\n' \+ previewCss\)/g) ?? []).length, 2,
    '外观菜单与字体下载对话框都应注入外观样式')
  assert.match(source, /sbc-font-progress-fill[^\n]*inlineSize/)

  const css = readFileSync(new URL('../packages/settings-silicon-based/src/appearance.css', import.meta.url), 'utf8')
  const track = css.slice(css.indexOf(".sbc-font-progress > [role='progressbar']"), css.indexOf('.sbc-font-progress-fill'))
  assert.match(track, /height: 4px/)
  assert.match(track, /border-radius: 999px/)
  assert.match(track, /corner-shape: round/)
  assert.match(track, /background: var\(--dsw-alias-border-l3\)/)

  const fill = css.slice(css.indexOf('.sbc-font-progress-fill'), css.indexOf('.sbc-font-progress-text'))
  assert.match(fill, /background: var\(--dsw-alias-state-business-primary\)/)
  assert.match(fill, /transition: inline-size/)
  assert.match(fill, /corner-shape: round/)
})
}

// ---- 审计回归：#17/#18 字体校验/供应链/并发/临时文件/错误码/取消、#28 数字行与注册、#29 Tab ----
{
test('SFNT 魔数与表目录校验拦截全零/截断字体，zipEntry 防解压炸弹', async () => {
  assert.throws(() => assertValidFont(Buffer.alloc(2048)), { code: 'invalid-font' })
  assert.throws(() => assertValidFont(Buffer.alloc(20)), { code: 'invalid-font' })
  assert.throws(() => assertValidFont(Buffer.from('OTTO\0\0\0\0' + 'a'.repeat(64), 'binary')), /bad sfnt/)
  const ttf = makeSfntFixture(0x00010000)
  const otf = makeSfntFixture(0x4f54544f) // 'OTTO'
  assert.equal(assertValidFont(ttf), ttf)
  assert.equal(assertValidFont(otf), otf)
  assert.doesNotThrow(() => assertValidFont(otf.subarray(0, 28)))

  // 声明解压大小超上限：在读目录时直接拒绝，不进入 inflate。
  const zip = makeStoredZip('font.ttf', ttf)
  const eocdOffset = zip.length - 22
  const cdOffset = zip.readUInt32LE(eocdOffset + 16)
  zip.writeUInt32LE(0x7fffffff, cdOffset + 24)
  assert.throws(() => zipEntry(zip, 'font.ttf', 128 * 1024 * 1024), /uncompressed size exceeds limit/)

  // 实际解压超过 maxOutputLength：zlib maxOutputLength 抛错。
  const { deflateRawSync } = await import('node:zlib')
  const payload = Buffer.alloc(256 * 1024, 65)
  const compressed = deflateRawSync(payload)
  const zip2 = makeStoredZip('font.ttf', Buffer.alloc(0))
  // Build deflate-method zip manually via stored layout headers.
  const nameBuf = Buffer.from('font.ttf')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(payload.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const localFull = Buffer.concat([local, nameBuf, compressed])
  const central = Buffer.from(zip2.subarray(zip2.length - 22 - 46 - nameBuf.length, zip2.length - 22))
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(compressed.length, 20)
  // Lie in the central directory so the pre-check passes and zlib's own limit triggers.
  central.writeUInt32LE(512, 24)
  const eocd = Buffer.from(zip2.subarray(zip2.length - 22))
  eocd.writeUInt32LE(localFull.length, 16)
  const deflatedZip = Buffer.concat([localFull, central, eocd])
  assert.throws(() => zipEntry(deflatedZip, 'font.ttf', 1024), /maxOutputLength|buffer|too large|size mismatch/i)
})

test('字体供应链与入库保护：哈希不匹配拒绝落盘，URL 固定 release tag 而非 latest', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-font-hash-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const calls = []
  const route = fontRoute({
    root,
    fetchImpl: async url => {
      calls.push(String(url))
      return new Response(Buffer.from('<html>proxy error</html>'), { status: 200 })
    },
  })
  const res = await route.fetch(new Request('http://host/api/settings-silicon-based/font', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'lxgw-wenkai' }),
  }))
  assert.equal(res.status, 502)
  const body = await res.json()
  assert.deepEqual(body, { ok: false, code: 'download-failed' })
  assert.equal(body.message, undefined)
  assert.ok(calls.length === 2 && calls.every(c => c.includes('/releases/download/v1.530/')), JSON.stringify(calls))
  assert.ok(!existsSync(join(root, 'LXGWWenKai-Medium.ttf')))
  const state = await (await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai'))).json()
  assert.equal(state.installed, false)
  assert.equal(state.progress.phase, 'error')
  // GET ?file=1 未安装返回固定 404，不泄露 ENOENT 或服务端路径。
  const fileRes = await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=lxgw-wenkai&file=1'))
  assert.equal(fileRes.status, 404)
  const fileBody = await fileRes.json()
  assert.deepEqual(fileBody, { ok: false, code: 'not-installed' })
  assert.ok(!JSON.stringify(fileBody).includes(root))
  assert.ok(!JSON.stringify(fileBody).includes('ENOENT'))

  // source-han-serif 走固定 2.003R zip，解压 OTF 校验 OTTO 后写入。
  const otf = makeSfntFixture(0x4f54544f)
  const zipBytes = makeStoredZip('SubsetOTF/CN/SourceHanSerifCN-Medium.otf', otf)
  const serifRoute = fontRoute({
    root,
    definitions: { ...FONT_DEFINITIONS, 'source-han-serif': { ...FONT_DEFINITIONS['source-han-serif'], sha256: sha256Hex(zipBytes) } },
    fetchImpl: async () => new Response(zipBytes, { status: 200 }),
  })
  const serifRes = await serifRoute.fetch(new Request('http://host/api/settings-silicon-based/font', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'source-han-serif' }),
  }))
  assert.equal(serifRes.status, 200)
  assert.deepEqual([...readFileSync(join(root, 'SourceHanSerifCN-Medium.otf'))], [...otf])
})

test('字体路由错误码规范化：坏 JSON / content-type / 未知 id 返回固定 400 不泄露错误消息', async t => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-font-codes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const route = fontRoute({ root })
  const badJson = await route.fetch(new Request('http://host/api/settings-silicon-based/font', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{broken',
  }))
  assert.equal(badJson.status, 400)
  assert.deepEqual(await badJson.json(), { ok: false, code: 'invalid' })
  const badType = await route.fetch(new Request('http://host/api/settings-silicon-based/font', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}',
  }))
  assert.equal(badType.status, 400)
  assert.deepEqual(await badType.json(), { ok: false, code: 'invalid' })
  const badId = await route.fetch(new Request('http://host/api/settings-silicon-based/font?id=evil'))
  assert.equal(badId.status, 400)
  assert.deepEqual(await badId.json(), { ok: false, code: 'invalid' })
})

test('并发 installFont 去重共享同一 Promise，rename 失败清理 .part 临时文件，取消释放流', async t => {
  const fixture = makeSfntFixture(0x00010000, 4096)
  const root = mkdtempSync(join(tmpdir(), 'dsh-font-conc-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const definitions = {
    ...FONT_DEFINITIONS,
    'lxgw-wenkai': { ...FONT_DEFINITIONS['lxgw-wenkai'], sha256: sha256Hex(fixture) },
  }
  let fetchCalls = 0
  let release
  const gate = new Promise(r => { release = r })
  const fetchImpl = async () => {
    fetchCalls += 1
    await gate
    return new Response(fixture, { status: 200, headers: { 'content-length': String(fixture.length) } })
  }
  const p1 = installFont('lxgw-wenkai', { root, definitions, fetchImpl })
  const p2 = installFont('lxgw-wenkai', { root, definitions, fetchImpl })
  assert.equal(p1, p2, 'installFont returns shared in-flight promise for same id')
  release()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.id, 'lxgw-wenkai')
  assert.equal(r2.bytes, fixture.length)
  assert.equal(fetchCalls, 1, 'two concurrent installs share one network download')
  assert.deepEqual(readdirSync(root).filter(f => f.endsWith('.part')), [])

  // writeAtomic rename 失败清理：把目标路径预建成非空目录使 rename 文件覆盖目录失败。
  const root2 = mkdtempSync(join(tmpdir(), 'dsh-font-rename-'))
  t.after(() => rmSync(root2, { recursive: true, force: true }))
  const targetDir = join(root2, 'LXGWWenKai-Medium.ttf')
  mkdirSync(targetDir, { recursive: true })
  writeFileSync(join(targetDir, 'keep'), 'x')
  await assert.rejects(installFont('lxgw-wenkai', {
    root: root2, definitions,
    fetchImpl: async () => new Response(fixture, { status: 200 }),
  }), { code: 'download-failed' })
  assert.deepEqual(readdirSync(root2).filter(f => f.endsWith('.part')), [], 'rename 失败后无残留 .part 临时文件')

  // 外部取消：下载流 reader.cancel 被调用，inflight 清理后可再次安装成功。
  const root3 = mkdtempSync(join(tmpdir(), 'dsh-font-cancel-'))
  t.after(() => rmSync(root3, { recursive: true, force: true }))
  let streamCancelled = false
  const controller = new AbortController()
  const pendingAbort = installFont('lxgw-wenkai', {
    root: root3, definitions, signal: controller.signal,
    fetchImpl: async (url, init) => new Response(new ReadableStream({
      start(c) {
        c.enqueue(fixture.subarray(0, 128))
      },
      cancel() { streamCancelled = true },
    }), { status: 200, headers: { 'content-length': String(fixture.length) } }),
  })
  setTimeout(() => controller.abort(), 20)
  await assert.rejects(pendingAbort, err => err?.code === 'aborted' || err?.code === 'download-failed')
  assert.equal(streamCancelled, true, 'abort 时取消 reader 流')
  // inflight 已清空：下一次安装不受前一次 Promise 污染。
  const after = await installFont('lxgw-wenkai', {
    root: root3, definitions, fetchImpl: async () => new Response(fixture, { status: 200 }),
  })
  assert.equal(after.bytes, fixture.length)
  assert.deepEqual(readdirSync(root3).filter(f => f.endsWith('.part')), [])
})

test('客户端字体 API 使用前导斜杠 URL 与 AbortSignal，启动恢复字体缺失只回退视觉不回写 Host', async t => {
  const prevWindow = globalThis.window
  const prevDoc = globalThis.document
  const prevFetch = globalThis.fetch
  const storage = new Map()
  globalThis.window = {
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    addEventListener() {}, removeEventListener() {},
  }
  const dataset = {}
  const appended = []
  globalThis.document = {
    documentElement: { dataset },
    createElement: () => ({ dataset: {}, remove() {} }),
    head: { appendChild: el => appended.push(el) },
  }
  const requests = []
  let mode = 'not-installed'
  globalThis.fetch = async (url, init) => {
    requests.push({ url, method: init?.method ?? 'GET', signal: init?.signal })
    if (mode === 'offline') throw new Error('offline')
    return { ok: true, json: async () => ({ installed: mode !== 'not-installed' }) }
  }
  try {
    applyFontStyleFromHost('source-han-serif')
    assert.equal(fontStylePreferences.getSnapshot(), 'source-han-serif')
    const stop = installFontStyle('html{}')
    assert.equal(dataset.sbcFontStyle, 'source-han-serif')
    await new Promise(r => setTimeout(r, 20))
    // 视觉回退为默认，但偏好/localStorage 保持 source-han-serif，且未向 Host POST。
    assert.equal(dataset.sbcFontStyle, undefined)
    assert.equal(fontStylePreferences.getSnapshot(), 'source-han-serif')
    assert.equal(storage.get(FONT_STYLE_KEY), 'source-han-serif')
    assert.ok(!requests.some(r => r.method === 'POST'), 'no Host sync triggered by visual fallback')
    assert.equal(requests[0].url.startsWith('/api/settings-silicon-based/font?'), true)
    stop()
    assert.equal(appended.length, 1)

    // downloadFont URL 带前导斜杠、透传 signal、失败抛 code 不标安装成功。
    const controller = new AbortController()
    requests.length = 0
    globalThis.fetch = async (url, init) => {
      requests.push({ url, init })
      return { ok: false, status: 502, json: async () => ({ ok: false, code: 'download-failed' }) }
    }
    await assert.rejects(downloadFont('lxgw-wenkai', { signal: controller.signal }), { code: 'download-failed' })
    assert.equal(requests[0].url, '/api/settings-silicon-based/font')
    assert.equal(requests[0].init.signal, controller.signal)

    // 字体 CSS URL 也统一带前导斜杠。
    const css = readFileSync(new URL('../packages/settings-silicon-based/src/font-style.css', import.meta.url), 'utf8')
    assert.doesNotMatch(css, /url\(['"]?api\//)
  } finally {
    globalThis.window = prevWindow
    globalThis.document = prevDoc
    globalThis.fetch = prevFetch
    if (globalThis.window === undefined) delete globalThis.window
    if (globalThis.document === undefined) delete globalThis.document
    if (globalThis.fetch === undefined) delete globalThis.fetch
    applyFontStyleFromHost('default')
  }
})


test('外观子菜单 Tab 关闭而不触发 click，方向键计划不变；下载弹窗 busy 时也可取消', async () => {
  const { build } = await import('esbuild')
  const result = await build({
    entryPoints: [new URL('../packages/settings-silicon-based/src/appearance.js', import.meta.url).pathname],
    bundle: true, format: 'cjs', write: false, platform: 'browser',
    external: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
    plugins: [{ name: 'test-assets', setup(b) {
      b.onLoad({ filter: /\.css$/ }, args => ({ contents: readFileSync(args.path, 'utf8'), loader: 'text' }))
      b.onLoad({ filter: /\.svg$/ }, () => ({ contents: 'data:image/svg+xml;base64,PHN2Zy8+', loader: 'text' }))
    } }],
  })
  const reactStub = {
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), ...(children.length ? { children } : {}) }, children }),
    Fragment: Symbol('Fragment'),
  }
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    id => clientRequire(reactStub, id), mod, mod.exports,
  )
  const { appearanceKeyPlan, FontDownloadDialog } = mod.exports
  assert.equal(appearanceKeyPlan({ key: 'Tab', shiftKey: false }), 'close')
  assert.equal(appearanceKeyPlan({ key: 'Tab', shiftKey: true }), 'close')
  assert.equal(appearanceKeyPlan({ key: 'ArrowLeft' }), 'back')
  assert.equal(appearanceKeyPlan({ key: 'ArrowDown' }), 'walk')
  assert.equal(appearanceKeyPlan({ key: 'Enter' }), null)
  assert.equal(appearanceKeyPlan({ key: 'Tab', ctrlKey: true }), null)
  assert.equal(appearanceKeyPlan({ key: 'Tab', isComposing: true }), null)
  const src = readFileSync(new URL('../packages/settings-silicon-based/src/appearance.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /event\.target\.click\(\)/)

  let cancelled = 0
  const dialog = FontDownloadDialog({
    download: { id: 'source-han-serif', phase: 'downloading', progress: { received: 10, total: 100 } },
    t: k => k,
    onConfirm() {},
    onCancel: () => { cancelled += 1 },
  })
  // Modal onClose (Esc/关闭) during busy calls onCancel, and footer keeps an enabled cancel button.
  dialog.props.onClose()
  assert.equal(cancelled, 1)
  const footerButtons = (Array.isArray(dialog.props.footer) ? dialog.props.footer : []).filter(Boolean)
  assert.equal(footerButtons.length, 1, 'busy 时保留取消按钮')
  assert.equal(footerButtons[0].props.disabled, undefined)
  footerButtons[0].props.onClick()
  assert.equal(cancelled, 2)
})
}
