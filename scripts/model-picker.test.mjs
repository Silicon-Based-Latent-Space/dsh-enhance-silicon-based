/**
 * model-picker 插件测试:选择器槽位回调(多选、图标、搜索、键盘、分栏)与强度滑条动效。
 * 运行:node --test scripts/model-picker.test.mjs
  *
 * 用例索引（27，供快速定位）：
 *   1. 多选模式：行勾选就地切换、面板保持打开，listbox 标记可多选
 *   2. 多选模式：已选路由显示勾选，触发器显示计数文案
 *   3. StepFun 按型号、路由和供应商匹配随主题变色的圆标，保留原图五处镂空
 *   4. 模型名称前默认匹配图标，关闭时品牌图标和通用图标一起消失，不改变选择或搜索
 *   5. Step 型号不跨字段拼接，明确品牌优先于路由，普通短语不误匹配
 *   6. 图标偏好随其他窗口更新，清空后默认开启，存储不可用时仍能切换
 *   7. 供应商筛选约束同名模型搜索，保留关键词，空结果和输入法确认不提交
 *   8. 键盘跨组循环选择，待写入时禁用切换，写入失败后可以重试
 *   9. 快速双击只写一次，切换供应商后使用新模型的档位，再点当前模型不重置强度
 *  10. 目录异常和部分失败可见，不将缺失的模型标为已选
 *  11. 键盘调整分栏，窄屏限制和恢复宽度，ARIA 与可调范围一致
 *  12. 只读子代理隐藏选择器，Esc 关闭后重开复位，卸载清理监听器和计时器
 *  13. 默认和第一档可分别选择，一次拖动只提交一次，取消不写入
 *  14. 档位颜色跟随预览文字，默认档独立，适配不同数量的档位
 *  15. 档位标签保留供应商全名，预览和保存时与滑条读值同步
 *  16. 最高档圆形光晕、蓝紫底色与持续向左的粒子独立于单次光晕和两轮渐变
 *  17. 到达最高档或松手吸附都能触发动效，松手和保存保持同一次动画
 *  18. 最高档附近的小幅回拖和吸附不会中断或重复触发动效
 *  19. 已在最高档时打开、重复按 End、筛选恢复或取消拖动均不重播
 *  20. 减少动态效果仅保留静态最高档，偏好恢复时不补播
 *  21. 连续调档合并至最新选择，支持在写入中回到原值，不产生重试定时器
 *  22. 保存失败会撤销预览和排队值，后续允许手动重试
 *  23. 锁定、外部切换模型或修改档位顺序后，旧选择作废
 *  24. 声明官方模型菜单子槽位并透传 renderSlot，支持扩展入口与详情面板往返及重开复位
 *  25. 无 renderSlot 的嵌入场景结构不变，外部 Escape 不关闭弹层也不抢焦点
 *  26. 清理未引用的品牌 SVG 死数据，关键词仍命中现有图标规则
 *  27. Host 配置回写 railWidth 经共享 store 立即更新滑栏且不触发回环 POST，collect 数值已 clamp
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { PRIMITIVES_ID, clientRequire, primitivesStub } from './primitives-stub.mjs'
const source = readFileSync(new URL('../packages/model-picker-silicon-based/client.js', import.meta.url), 'utf8')
const levels = ['Low', 'High', 'Max'].map(name => ({ id: name.toLowerCase(), name }))
const route = { provider: 'deepseek-account', model: 'org/shared' }
const shared = { id: route.model, name: 'DeepSeek Flash', reasoning: { efforts: levels } }
const groups = [
  { id: 'all', name: 'Proxy', models: [
    { ...shared, reasoning: { efforts: levels, defaultEffort: 'high' } },
    { id: 'mini', name: 'MiniMax', description: 'Basic' },
  ] },
  { id: route.provider, name: 'Account', models: [shared] },
  { id: 'empty', name: 'Empty', models: [] },
]

function fixture(overrides = {}, { localStorage, withSettings = false, pickerProps = {}, hostFetch, boot = false, team, optionEntries } = {}) {
  let state = { current: route, pending: null, groups, status: 'ready', failures: [], error: null, ...overrides }
  const calls = []
  let settle, loads = 0
  const directory = {
    store: { getSnapshot: () => state },
    async load() { loads++ },
    select(selection) {
      calls.push({ ...selection })
      assert.equal(state.pending, null, 'only one write at a time')
      state = { ...state, pending: selection, status: 'selecting', error: null }
      return new Promise(resolve => {
        settle = error => {
          state = { ...state, pending: null, ...(error
            ? { status: 'error', error: error.message }
            : { status: 'ready', current: selection }) }
          resolve(error ? { ok: false, error } : { ok: true })
        }
      })
    },
  }

  // Retain local state across explicit callback invocations. No DOM, layout,
  // React scheduler or live service is involved. Timers are never run here.
  const listeners = new Map(), timers = new Set()
  const events = {
    addEventListener(name, fn) { listeners.set(name, fn) },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name) },
  }
  let definition, registration, seat, settingsTab, teamRegistration, teamSeat, slotVersion = 0
  const teamDisposers = []
  vm.runInNewContext(source, {
    window: { ...events, localStorage, __DSH_BOOT__: boot, __ModuleLoader__: { load(value) { definition = value } } },
    document: events,
    ...(hostFetch ? { fetch: hostFetch } : {}),
    setTimeout(fn) { timers.add(fn); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  })
  let cursor, dirty, effects
  const cells = []
  function onEffect(fn, deps) {
    const i = cursor++, previous = cells[i]
    if (previous && deps.every((value, j) => Object.is(previous.deps[j], value))) return
    effects.push(() => {
      previous?.dispose?.()
      cells[i] = { deps, dispose: fn() }
    })
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useId: () => 'unit',
    useMemo: fn => fn(),
    useSyncExternalStore: (_, read) => read(),
    useEffect: onEffect,
    useLayoutEffect: onEffect,
    useRef(initial) { return cells[cursor++] ??= { current: initial } },
    useState(initial) {
      const i = cursor++
      if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial
      return [cells[i], value => {
        const next = typeof value === 'function' ? value(cells[i]) : value
        if (!Object.is(cells[i], next)) dirty = true
        cells[i] = next
      }]
    },
  }
  definition.factory(id => clientRequire(react, id)).apply({
    locale: {
      register() {},
      bind: ns => (key, params) => ns === 'agent-team'
        ? (params ? `${key}(${params.message})` : key)
        : key,
    },
    effect: fn => fn(),
    inject(services, run) {
      if (services.includes('siliconSettings')) {
        if (!withSettings) return
        run({
          effect: fn => fn(),
          siliconSettings: {
            registerGeneralSection(section) { settingsTab = section },
            registerTab() { assert.fail('模型选择器应注册到通用设置，而不是独立标签页') },
          },
        })
        return
      }
      if (services.includes('remote.agentTeams')) {
        if (team === false) return
        run({
          locale: { bind: ns => (key, params) => (params ? `${key}(${params.message})` : key) },
          effect: fn => { const dispose = fn(); teamDisposers.push(dispose); return dispose },
          slots: {
            inject: (_, fn) => fn(),
            register(options, component) { teamRegistration = options; teamSeat = component; return () => {} },
          },
          remote: { agentTeams: { setEnabled: team?.setEnabled ?? (async () => ({ ok: true })) } },
        })
      }
    },
    slots: {
      inject: (_, fn) => fn(),
      register(options, component) {
        if (options.name === 'conversation.input.model') { registration = options; seat = component }
        return () => {}
      },
      subscribe: () => () => {},
      getVersion: () => slotVersion,
      ...(optionEntries ? { entriesOfSlot: () => optionEntries } : {}),
    },
    sessions: { subagentAddress: id => id === 'main' ? undefined : { mode: id } },
    modelDirectories: { directoryFor: () => directory },
  })
  const slot = sessionId => seat({ sessionId, ...registration.inject(sessionId) })
  const picker = slot('main')
  const props = {
    ...picker.props, locked: false, t: key => key, useDocumentPortal: () => 'portal',
    useDocumentViewport: () => ({ width: 1024, height: 768 }), useMobile: () => false,
    useMediaQuery: () => false,
    ...pickerProps,
  }
  let nodes
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node || typeof node !== 'object') return
    // The slot now delegates to stateless views. Inspect their actual callbacks too.
    if (typeof node.type === 'function') return visit(node.type(node.props))
    nodes.push(node)
    node.children.forEach(visit)
  }
  function refresh(patch) {
    state = { ...state, ...patch }
    for (let pass = 0; pass < 6; pass++) {
      cursor = 0
      dirty = false
      effects = []
      nodes = []
      visit(picker.type(props))
      effects.forEach(run => run())
      if (!dirty) return
    }
    assert.fail('callback state did not settle')
  }
  const all = cls => nodes.filter(node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(`lmp-${cls}`))
  const one = cls => all(cls)[0]?.props
  const search = () => nodes.find(node => node.props?.role === 'combobox')?.props
  const key = (name, target = search(), extra = {}) => {
    target.onKeyDown({ key: name, preventDefault() {}, stopPropagation() {}, ...extra })
    refresh()
  }
  refresh()
  one('trigger').onClick()
  refresh()
  return {
    calls, slot, seat, registration, props, key, all, one, search, refresh, timers, listeners, settingsTab,
    teamRegistration, teamSeat, teamDisposers,
    css: () => nodes.find(node => node.type === 'style').children[0],
    escape(target = one('pop'), extra = {}) {
      const flags = { prevented: false, stopped: false }
      target?.onKeyDown?.({
        key: 'Escape',
        preventDefault() { flags.prevented = true },
        stopPropagation() { flags.stopped = true },
        ...extra,
      })
      refresh()
      return flags
    },
    loads: () => loads,
    query(value) { search().onChange({ target: { value } }); refresh() },
    rail(title) { all('pnav').find(node => node.props.title === title).props.onClick(); refresh() },
    step(name) { key(name, one('effort-input')) },
    async settle(error) {
      settle(error)
      // Drain both the Node and VM promise continuations before observing errors.
      await new Promise(resolve => setImmediate(resolve))
      refresh()
    },
    dispose() { for (const cell of cells) cell?.dispose?.() },
  }
}

// ---- 合并自 scripts/test-model-picker.mjs ----
test('多选模式：行勾选就地切换、面板保持打开，listbox 标记可多选', () => {
  const toggled = []
  const f = fixture({ current: null }, {
    pickerProps: {
      multiple: true, selectedRoutes: [], multipleLabel: '0 models',
      onToggleRoute: r => toggled.push(r),
    },
  })
  assert.equal(f.all('list')[0].props['aria-multiselectable'], true)
  assert.equal(f.one('trigger')['aria-expanded'], true)
  const rows = f.all('row')
  rows.find(r => r.props['aria-label'] === 'Proxy · MiniMax').props.onClick()
  f.refresh()
  assert.equal(toggled.length, 1)
  assert.equal(toggled[0].provider, 'all')
  assert.equal(toggled[0].model, 'mini')
  assert.equal(f.calls.length, 0, 'multi-select must not submit a single-model write')
  assert.equal(f.one('trigger')['aria-expanded'], true, 'panel stays open for more picks')
  f.dispose()
})

test('多选模式：已选路由显示勾选，触发器显示计数文案', () => {
  const f = fixture({ current: null }, {
    pickerProps: {
      multiple: true, selectedRoutes: [{ provider: 'all', model: 'mini' }],
      multipleLabel: '1 models', onToggleRoute: () => {},
    },
  })
  const rows = f.all('row')
  assert.equal(rows.find(r => r.props['aria-label'] === 'Proxy · MiniMax').props['aria-selected'], true)
  assert.equal(rows.find(r => r.props['aria-label'] === 'Proxy · DeepSeek Flash').props['aria-selected'], false)
  assert.equal(f.all('check').length, 1)
  const label = f.all('trigger')[0].children.find(c => c.props?.style?.overflow === 'hidden')
  assert.equal(label.children[0], '1 models')
  f.dispose()
})

test('StepFun 按型号、路由和供应商匹配随主题变色的圆标，保留原图五处镂空', () => {
  const source = readFileSync(new URL('../packages/model-picker-silicon-based/assets/stepfun-model-icon.svg', import.meta.url), 'utf8')
  const [path] = [...source.matchAll(/<path d="([^"]+)"/g)].map(match => match[1])
  const f = fixture({ current: null, groups: [
    { id: 'proxy', name: 'Proxy', models: [
      { id: 'step-3.5-flash', name: 'Flash' },
      { id: 'openai/step3', name: 'Step 3' },
      { id: 'stepfun-ai/alternate', name: 'Alternate' },
      { id: 'audio', name: 'Step-Audio 2' },
      { id: 'alias', name: '阶跃星辰' },
      { id: 'bare', name: 'Step' },
      { id: 'multi-step-by-step', name: 'Step-by-step' },
      { id: 'quickstep-3', name: 'QuickStep' },
    ] },
    { id: 'stepfun', name: 'StepFun', models: [{ id: 'default', name: 'Default' }, { id: 'qwen3', name: 'Qwen' }] },
  ] }, { withSettings: true })
  const logos = f.all('logo')
  assert.equal(logos.length, 10)
  for (const i of [0, 1, 2, 3, 4, 5, 8]) {
    const logo = logos[i], svg = logo.children[0]
    assert.equal(svg.props.viewBox, '0 0 36 36', `row ${i}`)
    assert.equal(svg.props.fill, 'currentColor')
    assert.equal(logo.props.style, undefined)
    assert.deepEqual(svg.children.flat().map(child => child.props.d), [path])
  }
  assert.equal(path.match(/Z/g).length, 6)
  for (const i of [6, 7]) assert.ok('data-generic' in logos[i].props)
  assert.equal(logos[9].props.style.color, '#615CED')
  f.settingsTab.rows[0].onChange(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
})

test('模型名称前默认匹配图标，关闭时品牌图标和通用图标一起消失，不改变选择或搜索', () => {
  const saved = new Map()
  const localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const data = { groups: [...groups, { id: 'custom', name: 'Local', models: [{ id: 'other', name: 'Other' }] }] }
  const f = fixture(data, { withSettings: true, localStorage })
  const { store, rows: [icons] } = f.settingsTab
  assert.equal(icons.field, 'showModelIcons')
  assert.equal(store.getSnapshot().showModelIcons, true)
  assert.equal(store.getSnapshot(), store.getSnapshot())
  assert.equal(saved.size, 0)
  assert.equal(f.all('logo').length, 4)
  assert.equal(f.all('logo').filter(n => 'data-generic' in n.props).length, 1)
  const before = f.all('row').map(n => n.props['aria-label'])
  icons.onChange(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  assert.deepEqual(f.all('row').map(n => n.props['aria-label']), before)
  assert.equal(f.all('check').length, 1)
  assert.equal(f.one('trigger')['aria-expanded'], true)
  f.query('ds flash')
  assert.equal(f.all('row').length, 2)
  assert.equal(f.all('logo').length, 0)
  assert.equal(fixture(data, { localStorage }).all('logo').length, 0)
  icons.onChange(true)
  f.refresh()
  assert.equal(f.all('logo').length, 2)
  assert.equal(f.search().value, 'ds flash')
  assert.equal(fixture(data, { localStorage }).all('logo').length, 4)
  assert.deepEqual(f.calls, [])
})

test('Step 型号不跨字段拼接，明确品牌优先于路由，普通短语不误匹配', () => {
  const f = fixture({ current: null, groups: [{ id: 'proxy', name: 'Proxy', models: [
    { id: '3', name: 'Next Step' },
    { id: 'multi-step-3', name: 'Multi-step-3' },
    { id: 'stepfun/qwen3', name: 'Qwen multi-step-3' },
    { id: 'openai/alias', name: 'StepFun' },
    { id: 'openai/step-3.5-flash', name: 'Flash' },
    { id: 'superapi/step-canvas-internal', name: 'step-canvas-internal · SuperAPI' },
    { id: 'other', name: 'o3' },
  ] }] })
  const logos = f.all('logo')
  for (const i of [0, 1]) assert.ok('data-generic' in logos[i].props)
  assert.equal(logos[2].props.style.color, '#615CED')
  for (const i of [3, 4, 5]) assert.equal(logos[i].children[0].props.viewBox, '0 0 36 36')
  assert.equal(logos[6].children[0].props.viewBox, '0 0 256 260')
})

test('图标偏好随其他窗口更新，清空后默认开启，存储不可用时仍能切换', () => {
  const key = 'dsh.silicon-based.model-picker.show-icons'
  const storage = { raw: 'invalid', getItem(id) { return id === key ? this.raw : null }, setItem() { throw new Error('blocked') } }
  const f = fixture({}, { withSettings: true, localStorage: storage })
  const { store, rows: [icons] } = f.settingsTab
  const seen = []
  const stop = store.subscribe(() => seen.push(store.getSnapshot().showModelIcons))
  const changed = f.listeners.get('storage')
  assert.equal(f.all('logo').length, 3)
  storage.raw = 'false'
  changed({ key: 'unrelated' })
  assert.deepEqual(seen, [])
  changed({ key })
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  storage.raw = null
  changed({ key: null })
  icons.onChange(false)
  assert.deepEqual(seen, [false, true, false])
  stop()
  assert.notEqual(f.listeners.get('storage'), changed)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
})

test('供应商筛选约束同名模型搜索，保留关键词，空结果和输入法确认不提交', () => {
  const f = fixture()
  assert.deepEqual(f.all('pnav').map(n => n.props.title), ['all', 'providerAccount', 'Proxy'])
  f.query(' ｄｓ FLASH ')
  assert.equal(f.all('row').length, 2)
  f.rail('Proxy') // A real provider can have the ID "all".
  assert.equal(f.all('row').length, 1)
  assert.equal(f.one('effort-input'), undefined)
  assert.match(f.one('row')['aria-label'], /Proxy/)
  f.query('absent')
  assert.equal(f.all('row').length, 0)
  f.key('Enter')
  f.query('shared')
  f.key('Enter', f.search(), { nativeEvent: { isComposing: true } })
  f.key('Enter', f.search(), { keyCode: 229 })
  assert.equal(f.calls.length, 0)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ ...route, provider: 'all', reasoningEffort: 'high' }])
})

test('键盘跨组循环选择，待写入时禁用切换，写入失败后可以重试', async () => {
  const f = fixture({ current: null })
  f.key('ArrowUp')
  assert.equal(f.search()['aria-activedescendant'], f.all('row').at(-1).props.id)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ provider: 'all', model: 'mini' }])
  assert.ok(f.all('row').every(node => node.props.disabled))
  f.key('ArrowDown')
  f.key('Enter')
  assert.equal(f.calls.length, 1)
  await f.settle({ code: 'session/writer-held', message: 'writer-held' })
  assert.equal(f.all('error')[0].children[0], 'inUse')
  f.key('ArrowDown')
  f.key('Enter')
  assert.deepEqual(f.calls.at(-1), route)
})

test('快速双击只写一次，切换供应商后使用新模型的档位，再点当前模型不重置强度', async () => {
  const f = fixture()
  const proxy = f.all('row')[1].props
  proxy.onClick()
  proxy.onClick()
  f.refresh()
  assert.equal(f.calls.length, 1)
  assert.ok(f.one('effort-input').disabled)
  await f.settle()
  assert.equal(f.one('effort-input').value, 1)
  assert.match(f.one('trigger').title, /Proxy.*High/)
  f.step('End')
  assert.deepEqual(f.calls.at(-1), { ...route, provider: 'all', reasoningEffort: 'max' })
  await f.settle()
  f.key('Enter')
  assert.equal(f.calls.length, 2)
  assert.equal(f.one('trigger')['aria-expanded'], false)
})

test('目录异常和部分失败可见，不将缺失的模型标为已选', () => {
  const f = fixture({ groups: [], status: 'error', error: 'offline', retainedEffort: 'High' })
  assert.equal(f.one('trigger').title, 'select')
  assert.equal(f.all('error')[0].children[0], 'offline')
  f.all('error')[0].children[1].props.onClick()
  assert.equal(f.loads(), 2)
  f.refresh({ status: 'ready', groups, error: null, failures: [{ id: 'x', name: 'X', message: 'timeout' }] })
  assert.equal(f.all('error')[0].children[0], 'providerFailure')
  assert.match(f.all('error')[0].children[1][0].children[0], /X.*timeout/)
  assert.ok(!f.one('row').disabled)
})

test('键盘调整分栏，窄屏限制和恢复宽度，ARIA 与可调范围一致', () => {
  const f = fixture()
  const bar = () => f.one('resizer')
  assert.equal(bar().tabIndex, 0)
  assert.equal(bar()['aria-controls'], f.one('rail').id)
  f.key('Home', bar())
  assert.equal(bar()['aria-valuenow'], bar()['aria-valuemin'])
  f.key('ArrowRight', bar())
  assert.equal(bar()['aria-valuenow'], 120)
  f.key('End', bar())
  assert.equal(bar()['aria-valuenow'], 360)
  f.props.useDocumentViewport = () => ({ width: 320, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuemax'], 136)
  assert.equal(bar()['aria-valuenow'], 136)
  f.props.useDocumentViewport = () => ({ width: 800, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuenow'], 360)
  f.key('ArrowLeft', bar())
  assert.equal(bar()['aria-valuenow'], 350)
})

test('只读子代理隐藏选择器，Esc 关闭后重开复位，卸载清理监听器和计时器', () => {
  const f = fixture()
  assert.equal(f.slot('one-shot'), null)
  assert.ok(f.slot('continuable'))
  assert.equal(f.listeners.get('keydown'), undefined, '不在 document 上注册全局 Escape 监听')
  f.rail('Proxy')
  f.query('mini')
  const flags = f.escape()
  assert.equal(flags.prevented && flags.stopped, true)
  assert.equal(f.one('trigger')['aria-expanded'], false)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.search().value, '')
  assert.equal(f.all('row').length, 3)
  assert.equal(f.timers.size, 0)
  // 触发器上的 Escape 同样只关弹层
  f.escape(f.one('trigger'))
  assert.equal(f.one('trigger')['aria-expanded'], false)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.listeners.get('keydown'), undefined)
  f.escape()
  f.dispose()
  assert.equal(f.timers.size, 0)
  assert.equal(f.listeners.size, 0)
})

// ---- 合并自 scripts/test-effort-slider.mjs ----
test('默认和第一档可分别选择，一次拖动只提交一次，取消不写入', async () => {
  const f = fixture()
  const input = f.one('effort-input')
  assert.equal(input.max, 3)
  assert.equal(input['aria-valuetext'], 'providerDefault')
  input.onChange({ target: { value: '1.25' } })
  assert.equal(f.calls.length, 0)
  input.onPointerUp()
  input.onLostPointerCapture()
  input.onBlur()
  f.refresh()
  assert.deepEqual(f.calls, [{ ...route, reasoningEffort: 'low' }])
  await f.settle()
  f.step('Home')
  assert.deepEqual(f.calls.at(-1), route)
  await f.settle()
  const slider = f.one('effort-input')
  slider.onChange({ target: { value: '2.8' } })
  slider.onPointerCancel()
  slider.onLostPointerCapture()
  f.refresh()
  assert.equal(f.calls.length, 2)
})

test('档位颜色跟随预览文字，默认档独立，适配不同数量的档位', () => {
  for (const count of [1, 2, 3, 6]) {
    const scale = Array.from({ length: count }, (_, i) => ({ id: `e${i}`, name: `Level ${i}` }))
    for (const defaultEffort of [undefined, 'e0']) {
      const model = { ...shared, reasoning: { efforts: scale, defaultEffort } }
      const f = fixture({ groups: [{ ...groups[1], models: [model] }] })
      const tone = () => f.one('effort').style['--lmp-tone']
      const offset = defaultEffort === undefined ? 1 : 0
      const colors = new Set()
      if (offset) colors.add(tone())
      for (const [index, level] of scale.entries()) {
        f.refresh({ current: { ...route, reasoningEffort: level.id } })
        assert.equal(f.one('effort-input')['aria-valuetext'], level.name)
        assert.ok(tone() && !/NaN|Infinity/.test(tone()))
        colors.add(tone())
        assert.equal(f.one('effort-bar')['data-peak'], undefined)
      }
      assert.equal(colors.size, count + offset)
      if (count > 1) {
        const maxTone = tone()
        f.refresh({ current: { ...route, reasoningEffort: scale[0].id } })
        const slider = f.one('effort-input')
        slider.onChange({ target: { value: String(slider.max - 0.3) } })
        f.refresh()
        assert.equal(tone(), maxTone)
        assert.equal(f.one('effort-bar')['data-max'], undefined)
      }
    }
  }
})

test('档位标签保留供应商全名，预览和保存时与滑条读值同步', async () => {
  const fullName = '最高强度 · Extended reasoning with a custom provider name'
  const scale = [levels[0], { id: 'deep', name: fullName }]
  const model = { ...shared, reasoning: { efforts: scale } }
  const f = fixture({ groups: [{ ...groups[1], models: [model] }] })
  const checkLabel = (name, top) => {
    assert.equal(f.all('effort-name')[0].children[0], name)
    assert.equal(f.one('effort-value').title, name)
    assert.equal(f.one('effort-input')['aria-valuetext'], name)
    assert.equal(f.one('effort-value')['data-max'], top ? '' : undefined)
    assert.equal(f.all('effort-spark').length, top ? 1 : 0)
    if (top) assert.equal(f.one('effort-spark')['aria-hidden'], true)
  }
  checkLabel('providerDefault', false)
  f.one('effort-input').onChange({ target: { value: '1.8' } })
  f.refresh()
  checkLabel(fullName, true)
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  const previewKey = f.one('effort-name').key
  f.one('effort-input').onPointerUp()
  f.refresh()
  checkLabel(fullName, true)
  await f.settle()
  assert.equal(f.one('effort-name').key, previewKey)
  f.step('ArrowLeft')
  checkLabel('Low', false)
  assert.notEqual(f.one('effort-name').key, previewKey)
  await f.settle({ message: 'offline' })
  checkLabel(fullName, true)
})

test('最高档圆形光晕、蓝紫底色与持续向左的粒子独立于单次光晕和两轮渐变', () => {
  const f = fixture({ current: { ...route, reasoningEffort: 'max' } })
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  assert.equal(f.one('effort').style['--lmp-tone'], 'var(--lmp-violet)')
  assert.ok(f.all('effort-particle').length > 0)
  const css = f.css()
  assert.match(css, /--lmp-ramp:[^;]*--lmp-blue[^;]*--lmp-violet/)
  // The max-level bloom must stay a circle around the 36px thumb, not inherit
  // the pill radius of the track, and the thumb shrinks while held.
  assert.match(css, /\.lmp-effort-thumb\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px/)
  assert.match(css, /--lmp-thumb-inset:\s*17px/)
  assert.match(css, /\.lmp-effort-thumb\s*\{[^}]*transform-origin:\s*calc\(var\(--lmp-frac,0\) \* 100%\) 50%/)
  assert.match(css, /\.lmp-effort-glow\s*\{[^}]*width:\s*64px;[^}]*height:\s*64px;[^}]*border-radius:\s*50%/)
  assert.match(css, /\.lmp-effort-bar\[data-dragging\] \.lmp-effort-thumb\s*\{[^}]*scale\(\.92\)/)
  assert.match(css, /\.lmp-effort-bar\[data-peak\] \.lmp-effort-glow\s*\{[^}]*animation:\s*lmp-bloom\b/)
  assert.match(css, /@keyframes lmp-bloom[^@]*scale\(\.55\)[^@]*scale\(1\)/)
  assert.match(css, /\.lmp-effort-particle\s*\{[^}]*animation:\s*lmp-drift\b[^}]*\binfinite\b/)
  assert.match(css, /@keyframes lmp-drift[^@]*translateX\(\d+px\)[^@]*translateX\(-\d+px\)/)
  assert.match(css, /animation:\s*lmp-ripple\b[^;}]*\s1\s*[;}]/)
  assert.match(css, /animation:\s*lmp-sweep\b[^,;}]*\blinear\b[^,;}]*\s2\s*,\s*lmp-sheen-fade\b/)
  f.step('ArrowLeft')
  assert.equal(f.all('effort-particle').length, 0)
})

test('到达最高档或松手吸附都能触发动效，松手和保存保持同一次动画', async () => {
  for (const position of ['3', '2.8']) {
    const f = fixture()
    const bar = () => f.one('effort-bar')
    const slider = () => f.one('effort-input')
    slider().onPointerDown({ button: 0 })
    slider().onChange({ target: { value: position } })
    f.refresh()
    assert.equal(bar()['data-dragging'], '')
    assert.equal(bar()['data-peak'], position === '3' ? '' : undefined)
    assert.equal(f.calls.length, 0)
    slider().onPointerUp()
    f.refresh()
    assert.equal(bar()['data-peak'], '')
    assert.ok(f.one('effort-particle'))
    slider().onLostPointerCapture()
    slider().onBlur()
    await f.settle()
    assert.equal(bar()['data-peak'], '')
    assert.equal(f.calls.length, 1)
    f.step('ArrowLeft')
    assert.equal(bar()['data-peak'], undefined)
    f.step('End')
    assert.equal(bar()['data-peak'], '')
    assert.equal(f.timers.size, 0)
  }
})

test('最高档附近的小幅回拖和吸附不会中断或重复触发动效', () => {
  for (const startAtMax of [false, true]) {
    const f = fixture({ current: startAtMax ? { ...route, reasoningEffort: 'max' } : route })
    const slider = () => f.one('effort-input')
    const expected = startAtMax ? undefined : ''
    slider().onPointerDown({ button: 0 })
    for (const value of ['3', '2.99', '3', '2.9']) {
      slider().onChange({ target: { value } })
      f.refresh()
      assert.equal(slider()['aria-valuetext'], 'Max')
      assert.equal(f.one('effort-bar')['data-peak'], expected)
    }
    slider().onPointerUp()
    f.refresh()
    assert.equal(f.one('effort-bar')['data-peak'], expected)
    assert.equal(f.calls.length, startAtMax ? 0 : 1)
  }
})

test('已在最高档时打开、重复按 End、筛选恢复或取消拖动均不重播', async () => {
  const f = fixture({ current: { ...route, reasoningEffort: 'max' } })
  const peak = () => f.one('effort-bar')['data-peak']
  assert.equal(f.one('effort-bar')['data-max'], '')
  assert.equal(peak(), undefined)
  f.step('End')
  assert.equal(peak(), undefined)
  f.one('effort-input').onChange({ target: { value: '1' } })
  f.refresh()
  f.one('effort-input').onPointerCancel()
  f.refresh()
  assert.equal(peak(), undefined)
  f.step('Home')
  await f.settle()
  f.step('End')
  assert.equal(peak(), '')
  await f.settle()
  f.query('mini')
  f.query('')
  assert.equal(peak(), undefined)
  f.escape()
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(peak(), undefined)
  assert.ok(f.one('effort-particle'))
})

test('减少动态效果仅保留静态最高档，偏好恢复时不补播', async () => {
  const f = fixture()
  f.props.useMediaQuery = query => query === '(prefers-reduced-motion: reduce)'
  f.refresh()
  f.step('End')
  await f.settle()
  assert.equal(f.one('effort-bar')['data-max'], '')
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  assert.equal(f.one('effort-value').title, 'Max')
  assert.match(f.css(), /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{\s*\.lmp-effort-name\s*\{[^}]*animation:/)
  f.props.useMediaQuery = () => false
  f.refresh()
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
})

test('连续调档合并至最新选择，支持在写入中回到原值，不产生重试定时器', async () => {
  const f = fixture()
  f.step('ArrowRight')
  f.step('ArrowRight')
  f.step('End')
  assert.equal(f.calls.length, 1)
  assert.equal(f.one('effort-input')['aria-valuetext'], 'Max')
  await f.settle()
  assert.deepEqual(f.calls.map(x => x.reasoningEffort), ['low', 'max'])
  f.step('Home')
  await f.settle()
  assert.deepEqual(f.calls.at(-1), route)
  assert.equal(f.timers.size, 0)
})

test('保存失败会撤销预览和排队值，后续允许手动重试', async () => {
  const f = fixture()
  f.step('ArrowRight')
  f.step('End')
  await f.settle({ code: 'offline', message: 'no connection' })
  assert.equal(f.calls.length, 1)
  assert.equal(f.one('effort-input').value, 0)
  assert.equal(f.one('effort-bar')['data-peak'], undefined)
  assert.equal(f.one('effort-particle'), undefined)
  f.step('End')
  assert.deepEqual(f.calls.at(-1), { ...route, reasoningEffort: 'max' })
  await f.settle()
  assert.equal(f.one('error'), undefined)
})

test('锁定、外部切换模型或修改档位顺序后，旧选择作废', async () => {
  for (const change of ['lock', 'switch', 'scale']) {
    const f = fixture()
    f.step('ArrowRight')
    f.step('End')
    if (change === 'lock') {
      f.props.locked = true
      f.refresh()
      assert.ok(f.one('row').disabled && f.one('effort-input').disabled)
      f.one('row').onClick()
      f.step('ArrowRight')
    } else if (change === 'switch') {
      f.refresh({ pending: { ...route, provider: 'all' } })
      assert.equal(f.one('effort-input').disabled, true)
    } else {
      const changed = { ...shared, reasoning: { efforts: [...levels].reverse() } }
      f.refresh({ groups: [{ ...groups[1], models: [changed] }] })
    }
    await f.settle()
    assert.equal(f.calls.length, 1, change)
  }
})

test('声明官方模型菜单子槽位并透传 renderSlot，支持扩展入口与详情面板往返及重开复位', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(f_registrationProbe())), {
    'conversation.input.model.label': { kind: 'single', scope: 'session', inline: true },
    'conversation.input.model.options': { kind: 'list', scope: 'session' },
    'conversation.input.model.pane': { kind: 'keyed', scope: 'session' },
  })
  function f_registrationProbe() {
    const probe = fixture({}, { pickerProps: { renderSlot: () => null } })
    const seatNode = probe.seat({
      sessionId: 'main', ...probe.registration.inject('main'), renderSlot: probe.props.renderSlot,
    })
    assert.equal(seatNode.props.renderSlot, probe.props.renderSlot, 'seat 必须把宿主 renderSlot 透传给 ModelPicker')
    return probe.registration.children
  }

  const slotCalls = []
  let paneExists = true
  const renderSlot = (key, owner, opts) => {
    slotCalls.push({ key, owner, opts })
    if (key === 'conversation.input.model.options') {
      return { type: 'button', props: { className: 'lmp-team-entry', onClick: () => owner.openPane({ key: 'agent-team', title: '团队协作' }) }, children: [] }
    }
    if (key === 'conversation.input.model.pane') {
      return paneExists ? { type: 'div', props: { className: 'lmp-team-pane-body' }, children: [] } : opts?.fallback
    }
    return null
  }
  const f = fixture({}, { pickerProps: { renderSlot } })
  const optCall = () => slotCalls.filter(call => call.key === 'conversation.input.model.options').at(-1)
  const paneCall = () => slotCalls.filter(call => call.key === 'conversation.input.model.pane').at(-1)
  assert.ok(f.one('extra-options'), '根视图渲染菜单扩展区')
  assert.ok(f.all('team-entry').length, '扩展区包含宿主 options 内容')
  assert.equal(paneCall(), undefined)
  const rootOwner = optCall().owner
  assert.equal(typeof rootOwner.openPane, 'function')
  assert.equal(typeof rootOwner.dismiss, 'function')
  assert.equal(typeof rootOwner.reportFailure, 'function')
  assert.equal(rootOwner.locked, false)

  // openPane 进入详情页：隐藏搜索、列表与滑条，渲染返回栏与 keyed pane。
  f.one('team-entry').onClick()
  f.refresh()
  assert.ok(f.one('detail-head') && f.one('back') && f.one('detail-body'))
  assert.equal(f.one('detail-title') && f.all('detail-title')[0].children[0], '团队协作')
  assert.equal(f.search(), undefined)
  assert.equal(f.one('body'), undefined)
  assert.equal(f.one('effort-input'), undefined)
  assert.equal(f.one('extra-options'), undefined)
  assert.equal(paneCall().opts.entryKey, 'agent-team')
  assert.ok(paneCall().opts.fallback, 'keyed 子槽位提供缺失 fallback')
  assert.equal(typeof paneCall().owner.reportFailure, 'function')
  assert.ok(f.all('team-pane-body').length)

  // 详情页 reportFailure 显示行内 alert 而不关面板；返回按钮回主面板。
  paneCall().owner.reportFailure('团队协作切换失败')
  f.refresh()
  assert.equal(f.all('error').find(n => n.props.role === 'alert').children[0], '团队协作切换失败')
  assert.equal(f.one('trigger')['aria-expanded'], true)
  f.one('back').onClick()
  f.refresh()
  assert.equal(f.one('detail-head'), undefined)
  assert.ok(f.search(), '返回后恢复搜索框')

  // Escape 在详情页只退回主面板（不关闭弹层），在主面板才关闭弹层。
  f.one('team-entry').onClick()
  f.refresh()
  const backFlags = f.escape()
  assert.equal(backFlags.prevented && backFlags.stopped, true)
  assert.equal(f.one('detail-head'), undefined)
  assert.ok(f.search())
  assert.equal(f.one('trigger')['aria-expanded'], true)

  // 关闭再重开回到主面板，不停留在详情页。
  f.one('team-entry').onClick()
  f.refresh()
  assert.ok(f.one('detail-head'))
  paneCall().owner.dismiss()
  f.refresh()
  assert.equal(f.one('trigger')['aria-expanded'], false)
  assert.equal(f.one('error'), undefined, 'dismiss 关闭时清理 reportFailure 提示')
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.one('detail-head'), undefined)
  assert.ok(f.search())

  // keyed entry 不存在时渲染 fallback 且保留返回栏；会话切换重置详情页。
  paneExists = false
  slotCalls.at(-1)
  const paneOwnerRef = optCall().owner
  paneOwnerRef.openPane({ key: 'agent-team', title: '团队协作' })
  f.refresh()
  assert.equal(f.all('extra-fallback')[0].children[0], 'paneUnavailable')
  assert.ok(f.one('back'))
  f.props.sessionId = 'another-session'
  f.refresh()
  assert.equal(f.one('detail-head'), undefined)
  assert.match(f.css(), /\.lmp-extra-options\s*\{[^}]*0\.5px solid var\(--dsw-alias-/)
  assert.match(f.css(), /\.lmp-back:hover/) // hover rule present inside media query below
  assert.match(f.css(), /@media \(hover: hover\)\s*\{\s*\.lmp-back:hover/)
  f.dispose()
})

test('无 renderSlot 的嵌入场景结构不变，外部 Escape 不关闭弹层也不抢焦点', () => {
  for (const extraProps of [{}, { variant: 'setting', unsetLabel: 'Follow' }]) {
    const f = fixture({}, { pickerProps: extraProps })
    assert.equal(f.one('extra-options'), undefined)
    assert.equal(f.one('detail-head'), undefined)
    assert.ok(f.search() && f.one('body'))
    const popNode = f.all('pop')[0]
    const directChildren = popNode.children.filter(Boolean)
    assert.equal(directChildren.length, 4,
      '未传 renderSlot 时弹层直接子节点不新增包裹层或占位区')
    assert.equal(f.listeners.get('keydown'), undefined, 'document 上没有 Escape 监听器')
    // 弹层外按下 Escape 不会触达弹层/触发器的 React onKeyDown，弹层保持打开。
    assert.equal(f.one('trigger')['aria-expanded'], true)
    // 输入法合成中或已被其他组件 preventDefault 的 Escape 不处理。
    f.escape(f.one('pop'), { nativeEvent: { isComposing: true } })
    assert.equal(f.one('trigger')['aria-expanded'], true)
    f.escape(f.one('pop'), { defaultPrevented: true })
    assert.equal(f.one('trigger')['aria-expanded'], true)
    f.dispose()
  }
})

test('清理未引用的品牌 SVG 死数据，关键词仍命中现有图标规则', () => {
  const logosSrc = readFileSync(new URL('../shared/model-picker/logos.js', import.meta.url), 'utf8')
  const rulesSrc = readFileSync(new URL('../shared/model-picker/ModelLogo.js', import.meta.url), 'utf8')
  const keys = [...logosSrc.matchAll(/^  (\w+): \{/gm)].map(m => m[1])
  const ruleSlugs = new Set([...rulesSrc.matchAll(/\['(\w+)',\s*\//g)].map(m => m[1]))
  assert.equal(keys.length, 22)
  for (const dead of ['anthropic', 'moonshot', 'meta']) {
    assert.ok(!keys.includes(dead), `${dead} 不应残留在 MODEL_LOGOS`)
  }
  for (const key of keys) assert.ok(ruleSlugs.has(key), `logo ${key} 必须有匹配规则引用`)
  const f = fixture({ groups: [{ id: 'p', name: 'P', models: [
    { id: 'a', name: 'anthropic claude-4' },
    { id: 'b', name: 'moonshot kimi-k2' },
    { id: 'c', name: 'llama-3 meta' },
  ] }] })
  assert.equal(f.all('logo').length, 3)
  assert.ok(f.all('logo').every(n => !('data-generic' in n.props)), '三个模型仍分别命中 claude/kimi/llama 图标')
})

test('Host 配置回写 railWidth 经共享 store 立即更新滑栏且不触发回环 POST，collect 数值已 clamp', async () => {
  const runCase = async (hostRail, expectedRail) => {
    const saved = new Map()
    const localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)) }
    const posts = []
    const hostFetch = async (url, init) => {
      if (!init) return { ok: true, json: async () => ({ ok: true, revision: 1, data: { railWidth: hostRail, showModelIcons: true } }) }
      const body = JSON.parse(init.body)
      posts.push(body)
      return { ok: true, json: async () => ({ ok: true, revision: 2, data: body.data }) }
    }
    const f = fixture({}, { localStorage, hostFetch, boot: true })
    for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve))
    f.refresh()
    assert.equal(f.one('rail').style.flex, `0 0 ${expectedRail}px`)
    assert.equal(f.one('resizer')['aria-valuenow'], expectedRail)
    assert.equal(Number(localStorage.getItem('dsh.silicon-based.model-picker.rail-width')), expectedRail)
    assert.equal(posts.length, 0, 'Host apply 不得通过 onPickerUserChange 回环 POST')

    // 用户调整宽度后 collect() 上报数值类型且已 clamp 的 railWidth。
    f.key('ArrowLeft', f.one('resizer'))
    for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve))
    assert.equal(posts.length, 1, '用户改动触发一次 Host 同步')
    assert.equal(typeof posts[0].data.railWidth, 'number')
    assert.equal(posts[0].data.railWidth, Math.max(110, expectedRail - 10))
    f.dispose()
  }
  await runCase(300, 300)
  await runCase(999, 360)
})

test('团队协作图标按钮在模型菜单中按 only 过滤，无剩余入口时不渲染空分隔区', () => {
  const slotCalls = []
  const renderSlot = (key, owner, opts) => {
    slotCalls.push({ key, opts })
    return { type: 'button', props: { className: 'custom-opt' }, children: [] }
  }
  const f = fixture({}, {
    optionEntries: [{ options: { id: 'agent-team' } }, { options: { id: 'other-plugin' } }],
    pickerProps: { renderSlot },
  })
  assert.deepEqual([...f.props.optionsIds], ['other-plugin'])
  const optCalls = slotCalls.filter(call => call.key === 'conversation.input.model.options')
  assert.equal(optCalls.length, 1)
  assert.equal(optCalls[0].opts.only, 'other-plugin')
  assert.ok(!optCalls.some(call => call.opts?.only === 'agent-team'))
  assert.ok(f.one('extra-options'))
  f.dispose()

  const onlyTeam = fixture({}, {
    optionEntries: [{ options: { id: 'agent-team' } }],
    pickerProps: { renderSlot },
  })
  assert.deepEqual([...onlyTeam.props.optionsIds], [])
  assert.equal(onlyTeam.one('extra-options'), undefined, '仅存在被提升的团队入口时不留空 options 包裹层')
  onlyTeam.dispose()
})

test('团队协作图标开关：子会话/无投影隐藏、开启切换、已用模型关闭二次确认与失败反馈、排序与样式', async () => {
  let definition
  const hookCells = []
  let cursor = 0, dirty = false, effects = []
  const react = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useId: () => 'team-unit',
    useMemo: fn => fn(),
    useSyncExternalStore: (_, read) => read(),
    useRef(initial) { return hookCells[cursor++] ??= { current: initial } },
    useEffect: (fn, deps) => {
      const i = cursor++, previous = hookCells[i]
      if (previous && deps.every((value, j) => Object.is(previous.deps[j], value))) return
      effects.push(() => {
        previous?.dispose?.()
        hookCells[i] = { deps, dispose: fn() }
      })
    },
    useLayoutEffect(fn, deps) { this.useEffect(fn, deps) },
    useState(initial) {
      const i = cursor++
      if (!(i in hookCells)) hookCells[i] = typeof initial === 'function' ? initial() : initial
      return [hookCells[i], value => {
        const next = typeof value === 'function' ? value(hookCells[i]) : value
        if (!Object.is(hookCells[i], next)) dirty = true
        hookCells[i] = next
      }]
    },
  }
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    document: { addEventListener() {}, removeEventListener() {} },
    setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} },
  })
  const remoteCalls = []
  const remoteResults = []
  let teamReg, teamComp
  const slots = {
    inject(slot, fn) { return fn() },
    register(options, component) {
      if (options.name === 'conversation.input.right') { teamReg = options; teamComp = component }
      return () => {}
    },
    subscribe: () => () => {}, getVersion: () => 0, entriesOfSlot: () => [],
  }
  const ctx = {
    locale: { register() {}, bind: () => key => key },
    effect: fn => { fn(); return () => {} },
    slots,
    inject(services, run) {
      if (!services.includes('remote.agentTeams')) return
      run({
        locale: { bind: () => (key, params) => (params ? `${key}(${params.message})` : key) },
        effect: fn => { fn(); return () => {} },
        slots,
        remote: {
          agentTeams: {
            async setEnabled(sessionId, enabled) {
              remoteCalls.push([sessionId, enabled])
              return remoteResults.length ? remoteResults.shift() : { ok: true }
            },
          },
        },
      })
    },
    sessions: { subagentAddress: () => undefined },
    modelDirectories: { directoryFor: () => ({ store: {}, load() {} }) },
  }
  definition.factory(id => clientRequire(react, id)).apply(ctx)

  assert.equal(teamReg.id, 'model-picker-silicon-based:agent-team')
  assert.equal(teamReg.order, 15, '槽位 order 在咖啡杯 10 与魔法棒 20 之间，配合 CSS order 1 排在魔法棒左侧')

  const baseProps = {
    sessionId: 'main', locked: false,
    useSession: selector => selector({ subagent: null }),
    useSessions: selector => selector({ byId: { main: { origin: 'user' } } }),
    useProjection: name => name === 'agentTeam' ? state.mode : state.modelSelection,
  }
  const state = { mode: { enabled: false }, modelSelection: { lastUsed: { provider: 'p', model: 'm' } } }
  let nodes = []
  function walk(node) {
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (!node || typeof node !== 'object') return
    nodes.push(node)
    walk(node.children)
    walk(node.props?.footer)
    walk(node.props?.icon)
  }
  function render(patch = {}) {
    Object.assign(state, patch)
    let tree
    for (let pass = 0; pass < 5; pass++) {
      cursor = 0; dirty = false; effects = []; nodes = []
      const element = teamComp(baseProps)
      tree = element.type(element.props)
      walk(tree)
      const pending = effects.splice(0)
      pending.forEach(run => run())
      if (!dirty) break
    }
    const button = nodes.find(n => n.props?.className === 'sbt-button')?.props
    const modal = nodes.find(n => n.type === primitivesStub.Modal)?.props
    const modalButtons = modal ? [modal.footer.children[0], modal.footer.children[1]].map(node => ({ ...node.props, text: node.children[0] })) : []
    return { button, modal, modalButtons, toast: nodes.find(n => n.type === primitivesStub.Toast)?.props,
      alert: nodes.find(n => n.props?.role === 'alert'), style: nodes.find(n => n.type === 'style')?.children[0] }
  }

  // 子会话与非团队会话不渲染图标。
  baseProps.useSession = selector => selector({ subagent: { mode: 'continuable' } })
  assert.equal(render().button, undefined)
  baseProps.useSession = selector => selector({ subagent: null })
  baseProps.useSessions = selector => selector({ byId: { main: { origin: 'subagent' } } })
  assert.equal(render().button, undefined)
  baseProps.useSessions = selector => selector({ byId: { main: { origin: 'user' } } })
  assert.equal(render({ mode: undefined }).button, undefined, 'agentTeam 投影未就绪时不渲染')

  // 开启直接写入、图标组件与状态属性正确、样式满足 28px 圆钮与 order 1。
  render({ mode: { enabled: false } })
  let view = render()
  assert.equal(view.button.disabled, false)
  assert.equal(view.button['aria-pressed'], false)
  assert.equal(view.button['data-on'], undefined)
  assert.equal(view.button.icon.type.displayName, 'IconAgentsOutlineRegular')
  assert.equal(view.modal.open, false)
  assert.match(view.style, /\.sbt-button\s*\{[^}]*order:\s*1;[^}]*width:\s*28px;[^}]*border-radius:\s*50%;/)
  assert.match(view.style, /@media \(hover: hover\)|--dsw-alias-state-business-primary/)

  remoteResults.push({ ok: false, error: { message: 'net-down' } })
  view.button.onClick()
  await new Promise(resolve => setImmediate(resolve))
  view = render()
  assert.deepEqual(remoteCalls.at(-1), ['main', true])
  assert.equal(view.toast.text, 'mode.failed(net-down)', '开启失败弹出官方 Toast 且不进入关闭确认框')
  assert.equal(view.modal.open, false)
  view.toast.onDone()
  assert.equal(render().toast, undefined)

  // 未用过模型的会话关闭无需确认。
  remoteResults.length = 0
  render({ mode: { enabled: true }, modelSelection: { lastUsed: null } })
  render().button.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(remoteCalls.at(-1), ['main', false])
  assert.equal(render().modal.open, false)

  // 已用过模型的会话关闭先弹确认；取消不写入；确认失败保留弹窗报错，重试成功关闭。
  view = render({ mode: { enabled: true }, modelSelection: { lastUsed: { provider: 'p', model: 'm' } } })
  const callsBefore = remoteCalls.length
  view.button.onClick()
  view = render()
  assert.equal(remoteCalls.length, callsBefore, '关闭确认前不调用远端写入')
  assert.equal(view.modal.open, true)
  assert.equal(view.modal.tone, 'warning')
  assert.equal(view.modal.title, 'disable.title')
  assert.deepEqual(view.modalButtons.map(item => item.text), ['disable.cancel', 'disable.confirm'])
  view.modalButtons[0].onClick()
  assert.equal(render().modal.open, false)

  render().button.onClick()
  remoteResults.push({ ok: false, error: { message: 'deny' } })
  render().modalButtons[1].onClick()
  await new Promise(resolve => setImmediate(resolve))
  view = render()
  assert.equal(view.modal.open, true, '关闭失败保留确认弹窗')
  assert.equal(view.alert.children[0], 'mode.failed(deny)')
  assert.equal(view.modalButtons[0].disabled, false, '失败后恢复可取消')

  render().modalButtons[1].onClick()
  await new Promise(resolve => setImmediate(resolve))
  view = render()
  assert.equal(view.modal.open, false, '确认重试成功后关闭弹窗')
  assert.equal(remoteCalls.at(-1)[1], false)

  // modelSelection 尚未就绪时禁用按钮。
  view = render({ modelSelection: undefined })
  assert.equal(view.button.disabled, true)
  for (const cell of hookCells) cell?.dispose?.()
})
