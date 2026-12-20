import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'
import { appearanceGroups, extendMenu, followAccountLauncher, placeChoices } from '../packages/settings-silicon-based/src/launcher.js'

test('外观二级仅显示两个分类，三级菜单连续切换并标记当前偏好', () => {
  const writes = []
  let preference = 'system', active = 'zh'
  const locales = [{ id: 'zh', label: '中文' }, { id: 'ja', label: '日本語' }]
  const ctx = {
    theme: { setTheme(id) { preference = id; writes.push(['theme', id]) } },
    locale: {
      getLocale: () => ({ active, locales }), bind: () => key => key,
      setLocale(id) { active = id; writes.push(['locale', id]) },
    },
  }
  const read = () => appearanceGroups(ctx, preference, key => key)
  const groups = read()
  assert.deepEqual(groups.map(group => group.label), ['mode', 'language.title'])
  assert.ok(groups.every(group => !group.select))
  const [modes, languages] = groups.map(group => group.choices)
  assert.deepEqual(modes.map(item => item.selected), [false, false, true])
  assert.deepEqual(languages.map(item => [item.label, item.selected]), [['中文', true], ['日本語', false]])
  assert.deepEqual(writes, [])
  for (const [index, group] of groups.entries()) {
    for (const choice of group.choices) {
      choice.select()
      assert.deepEqual(read()[index].choices.filter(item => item.selected).map(item => item.id), [choice.id])
    }
  }
  locales.pop()
  languages[1].select()
  assert.deepEqual(writes, [['theme', 'light'], ['theme', 'dark'], ['theme', 'system'], ['locale', 'zh'], ['locale', 'ja']])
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
    const menu = extendMenu(original, appearance)
    assert.deepEqual(menu.items, [items[0], appearance, items[1], items[2]])
    assert.equal(items.length, 3)
    for (const id of ['settings', appearance.id, 'silicon.theme.dark', 'silicon.locale.zh', 'silicon.locale.missing', 'other', 'contact']) menu.onSelect(id)
    assert.deepEqual(selected, ['settings', 'contact'])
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
    useRef: current => ({ current }), useLayoutEffect() {},
    useCallback: fn => fn, useId: () => 'test', useSyncExternalStore: (_, read) => read(),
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
    definition.factory(() => react).apply({
      locale, effect: run => run(), configForms: { get: () => form },
      slots: { inject: (_, run) => run(), register: (opts, view) => slots.set(opts.name, view) },
      provide(name, value) { assert.equal(name, 'siliconSettings'); service = value },
      inject(deps, run) {
        const names = Array.isArray(deps) ? deps : [deps]
        if (names.length === 1 && names[0] === 'theme') return
        // The Auto review surface needs the live Web command services; the
        // page-only fixture does not provide them, so that optional branch
        // stays idle here and is covered by scripts/test-auto-review.mjs.
        if (!names.includes('siliconSettings')) return
        assert.equal(names.length, 1)
        assert.equal(names[0], 'siliconSettings')
        run({ siliconSettings: service, effect: fn => cleanup.push(fn()) })
      },
    })
    return () => cleanup.reverse().forEach(dispose => dispose())
  }
  mount('settings')
  const page = slots.get('settings.section')({ t: locale.bind('settings-silicon-based'), useMediaQuery: () => false })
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
      choices: nodes.filter(n => n.props?.role === 'menuitemradio'),
      navigate: nodes.find(n => n.props?.role === 'tablist').props.onKeyDown,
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

test('氛围与 Mermaid 共用一套设置行、菜单和开关，切换选项相互独立', () => {
  const { mount, render, writes } = fixture()
  mount('composer-effects')
  const remove = mount('mermaid')
  const { nodes, headings, switches, dropdowns } = render()
  assert.deepEqual(headings, ['氛围', 'Mermaid', '菜单'])
  assert.equal(nodes.filter(node => node.type === 'style').length, 1)
  assert.equal(nodes.filter(node => node.type === 'select').length, 0)
  assert.equal(nodes.filter(node => node.props?.className === 'sbc-row').length, 8)
  assert.deepEqual(switches.map(node => node.props.className), Array(5).fill('sbc-switch'))
  assert.deepEqual(dropdowns.map(node => node.props.className), Array(3).fill('sbc-select'))
  assert.deepEqual(dropdowns.map(node => node.children[0]), ['落雪与冰霜', '图表', '跟随 DSH'])
  dropdowns[2].props.onClick()
  const open = render()
  assert.deepEqual(open.dropdowns.map(n => n.props['aria-expanded']), [false, false, true])
  assert.deepEqual(open.choices.map(n => n.children[0]), ['跟随 DSH', '浅色', '深色'])
  open.dropdowns[2].props.ref.current = { focus() {} }
  open.choices[2].props.onClick()
  switches[1].props.onClick()
  assert.deepEqual(render().switches.map(n => n.props['aria-checked']), [true, false, true, true, true])
  assert.deepEqual(render().dropdowns.map(n => n.children[0]), ['落雪与冰霜', '图表', '深色'])
  assert.deepEqual(writes, [])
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
  open.dropdown.props.ref.current = { focus() {} }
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

test('方向键循环切换，Home 和 End 跳到首尾，导航不写入设置', () => {
  const { render, mount, writes, service } = fixture()
  mount('model-picker')
  mount('composer-effects')
  service.registerTab({ id: 'extra', title: () => '测试插件', order: 30 })
  let focused = 0
  render().navigate({ key: 'End', ctrlKey: true, preventDefault: () => assert.fail('Ctrl+End belongs to the page') })
  for (const [key, expected] of [['ArrowLeft', 2], ['ArrowRight', 0], ['ArrowRight', 1], ['End', 2], ['Home', 0]]) {
    const { tabs, navigate } = render()
    const buttons = tabs.map((tab, index) => ({ click: tab.props.onClick, focus: () => { focused = index } }))
    let prevented = false
    navigate({ key, currentTarget: { querySelectorAll: () => buttons }, target: buttons[focused], preventDefault: () => { prevented = true } })
    assert.ok(prevented)
    assert.equal(focused, expected)
    assert.equal(render().active, tabs[expected].children[0])
  }
  assert.deepEqual(writes, [])
})

test('环境菜单可用键盘浏览，取消不改选择，选中后收起并返回焦点', () => {
  const { mount, render, writes } = fixture()
  mount('composer-effects')
  const key = (key, extra) => ({ key, nativeEvent: {}, preventDefault() {}, stopPropagation() {}, ...extra })
  const { dropdown } = render()
  assert.equal(dropdown.type, 'button')
  assert.equal(dropdown.props['aria-expanded'], false)
  dropdown.props.onKeyDown(key('ArrowDown'))
  const open = render()
  assert.equal(open.dropdown.props['aria-controls'], open.menu.props.id)
  assert.equal(open.dropdown.props['aria-expanded'], true)
  assert.deepEqual(open.choices.map(row => row.children[0]), ['关闭', '落雪与冰霜', '下雨'])
  assert.deepEqual(open.choices.map(row => row.props['aria-checked']), [false, true, false])
  let focus = 1
  const children = open.choices.map((row, i) => ({ focus: () => { focus = i }, click: row.props.onClick }))
  open.dropdown.props.ref.current = { focus: () => { focus = 'trigger' } }
  for (const [name, expected] of [['End', 2], ['ArrowDown', 0], ['ArrowUp', 2], ['Home', 0], ['Escape', 'trigger']]) {
    open.menu.props.onKeyDown(key(name, { currentTarget: { children }, target: children[focus] }))
    assert.equal(focus, expected)
  }
  assert.equal(render().menu, undefined)
  assert.equal(render().dropdown.children[0], '落雪与冰霜')
  render().dropdown.props.onClick()
  const next = render()
  next.dropdown.props.ref.current = { focus: () => { focus = 'returned' } }
  next.choices[2].props.onClick()
  assert.equal(focus, 'returned')
  assert.equal(render().dropdown.children[0], '下雨')
  assert.equal(render().menu, undefined)
  assert.deepEqual(writes, [])
})

test('氛围仅在通用分栏显示，切换模型选择器不写入，只有 switch 提交对应字段', async () => {
  const { render, mount, snapshot, form, writes, slots } = fixture()
  const removePicker = mount('model-picker')
  const removeEffects = mount('composer-effects')
  const { tabs, headings, switches: [holiday], dropdown } = render()
  const [general, picker] = tabs
  assert.deepEqual(tabs.map(tab => tab.children[0]), ['通用', '模型选择器'])
  assert.deepEqual(headings, ['氛围', '菜单'])
  assert.equal(holiday.props['aria-label'], '节日氛围')
  assert.equal(holiday.props['aria-describedby'], undefined)
  assert.equal(slots.has('settings.general.item'), false)
  assert.match(dropdown.props['aria-label'], /^环境氛围 /)
  dropdown.props.onClick()
  const open = render()
  open.dropdown.props.ref.current = { focus() {} }
  open.choices[0].props.onClick()
  picker.props.onClick()
  assert.deepEqual(render().headings, [])
  const { switches: modelSwitches, status } = render()
  assert.equal(modelSwitches.length, 1)
  const icons = modelSwitches[0].props
  assert.equal(icons.className, 'sbc-switch')
  assert.equal(icons['aria-label'], '自动匹配并显示模型图标')
  assert.equal(icons['aria-checked'], true)
  assert.match(status, /模型名称前/)
  icons.onClick()
  assert.equal(render().switches[0].props['aria-checked'], false)
  assert.equal(render().dropdown, undefined)
  assert.equal(render().active, '模型选择器')
  general.props.onClick()
  assert.equal(render().dropdown.children[0], '关闭')
  assert.deepEqual(writes, [])
  snapshot.writable = false
  assert.equal(render().switches[0].props.disabled, true)
  assert.match(render().status, /开关.*只读/)
  snapshot.status = 'unavailable'
  assert.equal(render().switches.length, 1)
  assert.match(render().status, /无法读取开关状态/)
  snapshot.status = 'ready'
  snapshot.writable = true
  await render().switches[0].props.onClick()
  assert.deepEqual(writes, [['holiday', false]])
  snapshot.value.holiday = false
  assert.equal(render().switches[0].props['aria-checked'], false)
  assert.equal(render().dropdown.children[0], '关闭')
  let finish
  form.set = () => new Promise(resolve => { finish = resolve })
  const saving = render().switches[0].props.onClick()
  picker.props.onClick()
  assert.equal(render().switches[0].props['aria-checked'], false)
  assert.equal(render().switches[0].props.disabled, false)
  general.props.onClick()
  assert.equal(render().switches[0].props.disabled, true)
  picker.props.onClick()
  finish(false)
  await saving
  assert.equal(render().alert, undefined)
  general.props.onClick()
  assert.match(render().alert.children.join(''), /未能保存/)
  assert.equal(render().switches[0].props.disabled, false)
  removeEffects()
  assert.equal(render().active, '通用')
  assert.deepEqual(render().headings, ['菜单'])
  assert.equal(render().alert, undefined)
  removePicker()
  assert.equal(render().tabs.length, 1)
  assert.equal(writes.length, 1)
})
