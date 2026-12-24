/**
 * composer-effects 插件测试:独立客户端的氛围槽位回调与偏好(节日开关、效果选择、粒子、存储同步)。
 * 运行:node --test scripts/composer-effects.test.mjs
  *
 * 用例索引（11，供快速定位）：
 *   1. 节日开关默认开启，非法值被拒绝
 *   2. 未知效果 id 回退到默认落雪与冰霜
 *   3. 选择跟随存储变更，只订阅 environment 键
 *   4. 设置按注册顺序提供双语选项，每项可保存，查看设置不创建粒子
 *   5. 无效配置回退到落雪，雪花与角霜分别按需创建并复用
 *   6. 雨丝和近景水花按需创建，减少动态效果保留选择
 *   7. 存储失败仍可关闭，跨窗口同步和高度监听均可释放
 *   8. 节日氛围不在手动选项里，12 月 20–26 日自动显示
 *   9. 节日氛围不写入手动偏好，旧圣诞选择会回退
 *  10. 节日装饰各归其位：圣诞是雪、丝带和冬青
 *  11. 节日天空按需创建并复用
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { Config } from '../packages/composer-effects-silicon-based/index.js'

const source = readFileSync(new URL('../packages/composer-effects-silicon-based/client.js', import.meta.url), 'utf8')
const storageKey = 'dsh.silicon-based.composer-effects.environment'
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

// 自绘样式只用宿主语义 token：不允许十六进制、颜色函数或 white/black。
const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(|\b(?:white|black)\b/i
// 遮罩是透明度而不是颜色，和落雪一样只用黑白两档。
const painted = css => css.replace(/(?:mask-image|--sce-etch-fade):[^;]+;/g, mask => mask.replace(/#000[0-9a-f]?\b/g, ''))

const flatten = items => (Array.isArray(items) ? items : [items])
  .flat(Infinity)
  .filter(item => item !== null && item !== undefined && item !== false)

function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (!node || typeof node !== 'object') return
  visit(node)
  walk(node.children, visit)
}

// host.boot 打开宿主偏好桥接（真实页面注入 __DSH_BOOT__ 时才会启用），host.fetch 代替网络。
function fixture(initial, form = { getSnapshot: () => ({ status: 'ready', value: {} }), subscribe: () => () => {} }, host = {}) {
  let definition, dictionaries, subscribe, measure, connect, registration
  let language = 'zh'
  const events = new Map()
  const saved = new Map(initial === undefined ? [] : [[storageKey, initial]])
  const window = {
    __ModuleLoader__: { load(value) { definition = value } },
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    addEventListener: (key, handler) => events.set(key, handler),
    removeEventListener(key, handler) { if (events.get(key) === handler) events.delete(key) },
  }
  if (host.boot) window.__DSH_BOOT__ = {}
  const nodes = []
  let id = 0
  const react = {
    createElement(type, props, ...children) {
      if (type === 'i' || type === 'svg') nodes.push(props.className)
      return { type, props, children }
    },
    useSyncExternalStore(listen, read) { subscribe = listen; return read() },
    useRef: current => ({ current }),
    useId: () => `effect-${++id}`,
    useLayoutEffect(fn) { measure = fn },
  }
  const observer = {}
  class ResizeObserver {
    constructor(resize) { observer.resize = resize }
    observe(card) { observer.card = card }
    disconnect() { observer.card = null }
  }
  vm.runInNewContext(source, {
    window, ResizeObserver, fetch: host.fetch, Date: host.Date ?? defaultClock.Date,
    setTimeout: host.setTimeout ?? setTimeout, clearTimeout: host.clearTimeout ?? clearTimeout,
  })
  const slots = {}
  definition.factory(() => react).apply({
    effect: run => run(),
    configForms: { get: () => form },
    inject([service], run) {
      assert.equal(service, 'siliconSettings')
      connect = () => {
        const disposers = []
        run({
          effect(fn) { disposers.push(fn()) },
          siliconSettings: { registerGeneralSection(panel) {
            registration = panel
            assert.equal(panel.id, 'composer-effects-silicon-based')
            assert.equal(panel.form, form)
            assert.deepEqual(Array.from(panel.switches, item => item.label()), ['节日氛围'])
            assert.equal(panel.switches[0].hint(), '节日出现的彩蛋氛围。')
            return () => { registration = undefined }
          } },
        })
        return () => disposers.reverse().forEach(dispose => dispose())
      }
    },
    locale: { register(_, value) { dictionaries = value }, bind: () => key => dictionaries[language][key] },
    slots: {
      inject: (_, run) => run(),
      register({ name }, render) { slots[name] = render },
    },
  })
  assert.equal(slots['settings.general.item'], undefined)
  const disconnect = connect()
  const settings = (lang = 'zh') => {
    language = lang
    const { store, rows: [row] } = registration
    return { value: store.getSnapshot()[row.field], onChange: row.onChange,
      options: row.options.map(({ id, label }) => ({ id, label: label() })),
      hint: row.hint({ reducedMotion: props.useMediaQuery() }) }
  }
  const props = { useMediaQuery: () => false }
  return {
    saved, events, nodes, props, settings, observer, disconnect, storage: window.localStorage,
    hint: () => settings().hint,
    subscribe: listener => subscribe(listener), measure: () => measure(),
    choose: value => settings().onChange(value),
    overlay: () => slots['conversation.input.overlay'](props),
    sky: () => slots['conversation.input.dock'](props),
  }
}

function makeClock(...parts) {
  let now = new Date(...parts).getTime()
  class FrozenDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  return { Date: FrozenDate, set(time) { now = time instanceof Date ? time.getTime() : time } }
}

// Ordinary cases stay outside the seasonal window regardless of test-run date.
const defaultClock = makeClock(2026, 10, 15, 12)

test('节日开关默认开启，非法值被拒绝', () => {
  assert.equal(Config({}).holiday.get(), true)
  assert.equal(Config({ holiday: false }).holiday.get(), false)
  assert.throws(() => Config({ holiday: 'invalid' }))
})

test('未知效果 id 回退到默认落雪与冰霜', () => {
  for (const value of ['off', 'rain', 'snow-frost', 'unknown']) {
    const f = fixture(value)
    const expected = value === 'off' ? 'off' : value === 'rain' ? 'rain' : 'snow-frost'
    assert.equal(f.settings().value, expected, value)
  }
})

test('选择跟随存储变更，只订阅 environment 键', () => {
  const f = fixture('rain')
  assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  let changes = 0
  const unsubscribe = f.subscribe(() => changes++)
  f.events.get('storage')({ key: 'other' })
  assert.equal(changes, 0)
  f.saved.set(storageKey, 'off')
  f.events.get('storage')({ key: storageKey })
  assert.equal(changes, 1)
  assert.equal(f.overlay(), null)
  assert.equal(f.sky(), null)
  f.props.useMediaQuery = () => true
  assert.equal(f.sky(), null)
  assert.match(f.hint(), /减少动态效果/)
  f.props.useMediaQuery = () => false
  f.choose('rain')
  assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  assert.equal(f.saved.get(storageKey), 'rain')
  unsubscribe()
  assert.equal(f.events.size, 0)
})

test('设置按注册顺序提供双语选项，每项可保存，查看设置不创建粒子', () => {
  const f = fixture()
  const options = lang => f.settings(lang).options
  const ids = lang => Array.from(options(lang), option => option.id)
  const available = ids('zh')
  assert.deepEqual(available, ids('en'))
  assert.deepEqual(available, ['off', 'snow-frost', 'rain'])
  assert.deepEqual(Array.from(options('zh'), option => option.label), ['关闭', '落雪与冰霜', '下雨'])
  for (const lang of ['zh', 'en']) {
    for (const option of options(lang)) {
      assert.ok(option.label?.trim())
      f.choose(option.id)
      assert.equal(f.saved.get(storageKey), option.id)
      assert.equal(f.settings(lang).value, option.id)
    }
  }
  assert.deepEqual(f.nodes, [])
  for (const id of available) {
    f.choose(id)
    const active = Boolean(f.overlay() || f.sky())
    assert.equal(active, id !== 'off', id)
  }
  f.choose('christmas')
  assert.equal(f.saved.get(storageKey), 'snow-frost', '隐藏的节日氛围不能写入手动选择')
  assert.equal(f.settings().value, 'snow-frost')
})

test('无效配置回退到落雪，雪花与角霜分别按需创建并复用', () => {
  const f = fixture()
  assert.equal(f.settings().value, 'snow-frost')
  const sky = f.sky()
  assert.equal(sky.props['aria-hidden'], 'true')
  assert.equal(f.nodes.length, 56)
  assert.ok(f.nodes.every(cls => cls === 'sce-flake'))
  const frost = () => f.overlay().children.at(-1).children[0]
  const original = frost()
  assert.equal(original.length, 3)
  for (const svg of original) {
    assert.equal(svg.type, 'svg')
    for (const { props: { d } } of svg.children) {
      assert.match(d, /^M/)
      assert.doesNotMatch(d, /NaN|Infinity/)
    }
  }
  f.choose('off')
  assert.equal(f.overlay(), null)
  assert.equal(f.sky(), null)
  f.choose('snow-frost')
  assert.equal(frost(), original)
  assert.equal(f.sky().children.at(-1).children[0], sky.children.at(-1).children[0])
})

test('雨丝和近景水花按需创建，减少动态效果保留选择', () => {
  const f = fixture()
  f.choose('rain')
  const sky = f.sky()
  const drops = sky.children.at(-1).children[0]
  assert.equal(drops.length, 36)
  assert.equal(drops.filter(node => node.children[0]?.props?.className === 'sce-splash').length, 12)
  assert.ok(drops.every(node => node.props.className.includes('sce-rain')))
  assert.match(sky.children[0].children[0], /@keyframes sce-ripple/)
  assert.equal(f.overlay().children.at(-1).children[0].props.className, 'sce-wet-edge')
  f.props.useMediaQuery = query => query === '(prefers-reduced-motion: reduce)'
  assert.equal(f.overlay(), null)
  assert.equal(f.sky(), null)
  assert.equal(f.nodes.length, 36)
  assert.equal(f.settings().value, 'rain')
  f.props.useMediaQuery = () => false
  assert.equal(f.sky().children.at(-1).children[0], drops)
})

test('存储失败仍可关闭，跨窗口同步和高度监听均可释放', () => {
  const f = fixture('snow-frost')
  const root = f.overlay()
  let height
  const card = { offsetHeight: 80 }
  root.props.ref.current = { closest: () => card, style: { setProperty: (_, value) => { height = value } } }
  const dispose = f.measure()
  assert.equal(f.observer.card, card)
  assert.equal(height, '80px')
  f.observer.resize([{ borderBoxSize: [{ blockSize: 128 }] }])
  assert.equal(height, '128px')
  dispose()
  assert.equal(f.observer.card, null)

  let updates = 0
  const unsubscribe = f.subscribe(() => updates++)
  f.storage.setItem = () => { throw new Error('storage full') }
  f.choose('off')
  assert.equal(f.overlay(), null)
  assert.equal(f.sky(), null)
  f.events.get('storage')({ key: 'other' })
  assert.equal(f.settings().value, 'off')
  f.events.get('storage')({ key: storageKey })
  assert.equal(f.settings().value, 'snow-frost')
  assert.equal(updates, 2)
  unsubscribe()
  assert.equal(f.events.size, 0)
})

test('节日氛围不在手动选项里，只在本地 12 月 20–26 日自动显示', () => {
  const clock = makeClock(2026, 11, 19, 23, 59, 59, 999)
  const f = fixture('rain', undefined, { Date: clock.Date })
  for (const lang of ['zh', 'en']) {
    const options = Array.from(f.settings(lang).options, option => option.id)
    assert.deepEqual(options, ['off', 'snow-frost', 'rain'])
    assert.equal(f.settings(lang).value, 'rain', '菜单保留用户在节后恢复的选择')
  }
  assert.deepEqual(f.nodes, [], '查看设置不创建图层')
  assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  assert.doesNotMatch(f.hint(), /节日氛围正在显示/)

  clock.set(new Date(2026, 11, 20))
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas', '20 日零点开始')
  assert.ok(f.sky())
  assert.equal(f.settings().value, 'rain')
  assert.match(f.hint(), /节日彩蛋氛围正在显示/)
  assert.match(f.hint(), /活动结束后恢复/)
  clock.set(new Date(2026, 11, 26, 23, 59, 59, 999))
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas', '26 日包含在时段内')
  clock.set(new Date(2026, 11, 27))
  assert.equal(f.overlay().props['data-sce-effect'], 'rain', '27 日恢复手动选择')
  assert.match(f.hint(), /选择输入框周围的效果/)

  clock.set(new Date(2027, 11, 19, 23, 59, 59, 999))
  assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  clock.set(new Date(2027, 11, 20))
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas', '每年重复')
})

test('节日氛围不写入手动偏好，节日开关可以关闭自动展示', async () => {
  const clock = makeClock(2026, 11, 22, 12)
  let holiday = true
  let snapshot = { status: 'ready', writable: true, value: { holiday } }
  const formListeners = new Set()
  const form = {
    getSnapshot: () => snapshot,
    subscribe: listener => { formListeners.add(listener); return () => formListeners.delete(listener) },
  }
  const f = fixture('rain', form, { Date: clock.Date })
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas', '默认自动展示')
  holiday = false
  snapshot = { status: 'ready', writable: true, value: { holiday } }
  for (const listener of formListeners) listener()
  assert.equal(f.overlay().props['data-sce-effect'], 'rain', '关闭圣诞开关后恢复手动选择')
  assert.doesNotMatch(f.hint(), /节日氛围正在显示/)
  holiday = true
  snapshot = { status: 'ready', writable: true, value: { holiday } }
  for (const listener of formListeners) listener()
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas')
})

test('本地午夜到来时刷新节日氛围并回收定时器', () => {
  const clock = makeClock(2026, 11, 19, 23, 59, 59, 990)
  const timers = new Map()
  let timerId = 0
  const f = fixture('rain', undefined, {
    Date: clock.Date,
    setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, delay }); return id },
    clearTimeout: id => timers.delete(id),
  })
  assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  let updates = 0
  const stop = f.subscribe(() => updates++)
  assert.equal(timers.size, 1)
  const [firstId, first] = timers.entries().next().value
  assert.ok(first.delay > 0 && first.delay <= 20, '定时到下一个本地午夜')
  timers.delete(firstId)
  clock.set(new Date(2026, 11, 20, 0, 0, 0, 1))
  first.fn()
  assert.equal(updates, 1)
  assert.equal(f.overlay().props['data-sce-effect'], 'christmas')
  assert.equal(timers.size, 1, '跨过零点后安排下一天')
  stop()
  assert.equal(timers.size, 0, '卸载时清除定时器')
})

test('旧圣诞手动选择回退到落雪，不能被重新写入或从宿主恢复', async () => {
  const posted = []
  const absent = async (_url, init) => {
    if (init?.body) posted.push(JSON.parse(init.body).data)
    return { ok: true, json: async () => ({ ok: true, revision: 1, absent: true }) }
  }
  const f = fixture('christmas', undefined, { boot: true, fetch: absent, Date: defaultClock.Date })
  await settle()
  assert.equal(f.saved.get(storageKey), 'christmas')
  assert.equal(f.settings().value, 'snow-frost', '旧值不算手动可选项')
  f.choose('rain')
  await settle()
  assert.deepEqual(posted, [{ environment: 'rain' }])

  const stored = async () => ({ ok: true, json: async () => ({ ok: true, revision: 3, data: { environment: 'christmas' } }) })
  const g = fixture(undefined, undefined, { boot: true, fetch: stored, Date: defaultClock.Date })
  await settle()
  assert.equal(g.saved.get(storageKey), 'snow-frost')
  assert.equal(g.settings().value, 'snow-frost')
  assert.equal(g.overlay().props['data-sce-effect'], 'snow-frost')
})

test('圣诞装饰用独立的 SVG 渐变和雪纹，丝带随输入框宽度排布', () => {
  const f = fixture('christmas', undefined, { Date: makeClock(2026, 11, 23, 12).Date })
  const [style, edge, fx] = f.overlay().children
  assert.equal(edge.props.className, 'sce-edge', 'christmas')
  const [component] = edge.children
  function checkGarland() {
    const garland = component.type()
    assert.equal(garland.type, 'svg')
    assert.equal(garland.props.width, '100%')
    assert.equal(garland.props.viewBox, undefined, '顶边使用 CSS 像素，避免整体缩放')
    const ids = new Set()
    const refs = new Set()
    const caps = []
    let bells = 0
    walk(garland, ({ type, props }) => {
      assert.notEqual(type, 'image')
      if (props?.className === 'sce-xmas-bell') bells++
      if (props?.href?.endsWith('-cap')) caps.push(props.href)
      if (props?.id) ids.add(props.id)
      if (props?.href) refs.add(props.href.slice(1))
      if (props?.fill?.startsWith('url(#')) refs.add(props.fill.slice(5, -1))
    })
    assert.equal(bells, 1, '只挂一枚小铃铛')
    assert.equal(caps.length, 2, '雪沿两端各有一段收弧')
    assert.equal(caps[0], caps[1])
    assert.ok(refs.size > 0)
    assert.deepEqual(refs, ids, '所有渐变、纹理、叶片和冬青引用在本图内解析')
    return ids
  }
  const first = checkGarland()
  for (const id of checkGarland()) assert.ok(!first.has(id), '多个输入框的 SVG 不共用 ID')
  assert.match(style.children[0], /@container sce-edge/)
  const inner = flatten(fx.children[0])
  walk([edge, fx], node => assert.notEqual(node.type, 'img'))
  for (const corner of ['bl', 'br', 'tr']) {
    assert.ok(inner.some(node => node.props.className.includes(`sce-frost-${corner}`)), `${corner} 冰晶`)
  }
  const crystals = inner.filter(node => node.props.className === 'sce-xmas-flake')
  assert.equal(crystals.length, 8, '卡片内侧八片雪花')
  for (const { type, props } of crystals) {
    assert.equal(type, 'svg')
    assert.doesNotMatch(props.style.top ?? props.style.bottom, /%/, '附件改变高度时仍贴近边角')
  }
  assert.equal(inner.filter(node => node.type === 'i').length, 1, '卡片内侧一颗金星')
  assert.doesNotMatch(painted(style.children[0]), literal, 'christmas 只用宿主语义 token')
  assert.match(f.sky().children[0].children[0], /@keyframes sce-fall/, 'christmas')
  const skyCssText = f.sky().children[0].children[0]
  assert.doesNotMatch(style.children[0], /@keyframes sce-fall/, 'overlay 不重复注入天空动画 CSS')
  assert.doesNotMatch(skyCssText, /@container sce-edge/, 'sky 不重复注入卡片装饰 CSS')
  assert.ok(!style.children[0].includes('.sce-xmas-flake-crystal'), '水晶雪花规则只在 sky 注入')
  assert.doesNotMatch(painted(f.sky().children[0].children[0]), literal, 'christmas 只用宿主语义 token')

})

test('节日天空按需创建并复用', () => {
  let holiday = true
  let snapshot = { status: 'ready', writable: true, value: { holiday } }
  const formListeners = new Set()
  const form = {
    getSnapshot: () => snapshot,
    subscribe: listener => { formListeners.add(listener); return () => formListeners.delete(listener) },
  }
  const f = fixture('off', form, { Date: makeClock(2026, 11, 23, 12).Date })
  assert.deepEqual(f.nodes, [])
  const sky = f.sky()
  assert.equal(sky.props['aria-hidden'], 'true')
  const content = sky.children.at(-1).children[0]
  const of = name => content.filter(node => node.props.className?.includes(name))
  const flakes = of('sce-xmas-flake')
  assert.equal(flakes.length, 14)
  const grains = flakes.filter(node => node.type === 'i')
  const crystals = flakes.filter(node => node.type === 'svg')
  assert.equal(grains.length, 11)
  assert.ok(grains.every(node => parseFloat(node.props.style['--sce-size']) <= 5))
  assert.equal(crystals.length, 3)
  assert.equal(new Set(crystals.map(node => node.props.style['--sce-size'])).size, 3, '每个景深各有一片雪花')
  for (const flake of crystals) {
    assert.match(flake.props.className, /\bsce-fall\b/)
    assert.ok(flake.props.style['--sce-turn'])
    assert.ok(flake.children.some(node => node.type === 'path'))
  }
  assert.equal(of('sce-xmas-santa').length, 1)
  const [sleigh] = of('sce-xmas-santa')[0].children
  const [spray, art] = sleigh.children
  assert.equal(art.type, 'img')
  assert.equal(spray.props.className, 'sce-xmas-snow-spray', '扬雪跟随雪橇一起起伏')
  assert.equal(spray.type, 'svg')
  const [powder, spindrift] = spray.children
  assert.equal(powder.type, 'g')
  assert.equal(spindrift.type, 'path')
  const css = sky.children[0].children[0]
  assert.match(css, /\.sce-xmas-flake-soft\s*\{[^}]*background: var\(--sce-flake\);/)
  assert.match(css, /\.sce-xmas-flake-crystal\s*\{[^}]*stroke: var\(--sce-flake\);/)
  assert.match(css, /\.sce-xmas-flake-soft\s*\{[^}]*box-shadow:[^;]*light-dark\(/)
  const dips = css.match(/([\d%, ]+)\{ transform: translateY\(0\); rotate: 0deg;/)[1].trim()
  assert.equal(dips.split(',').length, 3)
  assert.ok(css.slice(css.indexOf('@keyframes sce-xmas-contact')).includes(`${dips} { opacity: 1; }`), '每次低掠都扬雪')
  assert.match(sky.children[0].children[0], /\.sce-xmas-powder\s*\{[^}]*animation: sce-xmas-billow/)
  assert.match(sky.children[0].children[0], /\.sce-xmas-spindrift\s*\{[^}]*animation: sce-xmas-lift/)
  assert.match(sky.children[0].children[0], /\.sce-xmas-santa\s*\{[^}]*transform: translate3d\(100%/, '首跑前雪橇停在右缘外')
  assert.equal(new Set(content.map(node => node.props.key)).size, content.length, '同级 key 不重复')
  assert.equal(f.nodes.length, flakes.length + 1, '落雪与一幅扬雪 SVG 各创建一次')
  assert.match(sky.children[0].children[0], /@keyframes sce-xmas-flake-fall/)
  holiday = false
  snapshot = { status: 'ready', writable: true, value: { holiday } }
  for (const listener of formListeners) listener()
  assert.equal(f.sky(), null)
  holiday = true
  snapshot = { status: 'ready', writable: true, value: { holiday } }
  for (const listener of formListeners) listener()
  assert.equal(f.sky().children.at(-1).children[0], content)

})
