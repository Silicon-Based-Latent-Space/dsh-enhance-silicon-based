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
 *   8. 节日氛围进入选项，可手动切换，也不按日期自动展示
 *   9. 节日氛围的选择写入宿主偏好，也能从宿主偏好恢复
 *  10. 节日装饰各归其位：圣诞是雪、丝带和冬青，春节是环绕的线描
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
  const react = {
    createElement(type, props, ...children) {
      if (type === 'i' || type === 'svg') nodes.push(props.className)
      return { type, props, children }
    },
    useSyncExternalStore(listen, read) { subscribe = listen; return read() },
    useRef: current => ({ current }),
    useId: () => 'effect-description',
    useLayoutEffect(fn) { measure = fn },
  }
  const observer = {}
  class ResizeObserver {
    constructor(resize) { observer.resize = resize }
    observe(card) { observer.card = card }
    disconnect() { observer.card = null }
  }
  vm.runInNewContext(source, { window, ResizeObserver, fetch: host.fetch })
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
            assert.equal(panel.switches[0].hint, undefined)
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
  assert.deepEqual(available, ['off', 'snow-frost', 'rain', 'christmas', 'spring-festival'])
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

test('节日氛围进入选项，可手动切换，也不按日期自动展示', () => {
  assert.doesNotMatch(source, /Date|setTimeout|setInterval/, '不读时钟，不排定时器')
  for (const id of ['christmas', 'spring-festival']) {
    const f = fixture(id)
    assert.equal(f.settings().value, id)
    assert.deepEqual(f.nodes, [], `${id} 查看设置不创建图层`)
    for (const lang of ['zh', 'en']) {
      const options = Array.from(f.settings(lang).options, option => option.id)
      assert.ok(options.includes(id), `${id} ${lang}`)
    }
    assert.equal(f.overlay().props['data-sce-effect'], id)
    assert.ok(f.sky())
    f.choose('rain')
    assert.equal(f.saved.get(storageKey), 'rain')
    assert.equal(f.overlay().props['data-sce-effect'], 'rain')
  }
})

test('节日氛围的选择写入宿主偏好，也能从宿主偏好恢复', async () => {
  const posted = []
  const absent = async (_url, init) => {
    if (init?.body) posted.push(JSON.parse(init.body).data)
    return { ok: true, json: async () => ({ ok: true, revision: 1, absent: true }) }
  }
  const f = fixture(undefined, undefined, { boot: true, fetch: absent })
  await settle()
  assert.deepEqual(posted, [], '默认选择不落盘')
  f.choose('christmas')
  await settle()
  assert.deepEqual(posted, [{ environment: 'christmas' }])

  const stored = async () => ({ ok: true, json: async () => ({ ok: true, revision: 3, data: { environment: 'spring-festival' } }) })
  const g = fixture(undefined, undefined, { boot: true, fetch: stored })
  await settle()
  assert.equal(g.saved.get(storageKey), 'spring-festival')
  assert.equal(g.settings().value, 'spring-festival')
})

test('节日装饰各归其位：圣诞是雪、丝带、雪堆、雪花、冬青和火花，春节是环绕的线描', () => {
  const f = fixture('christmas')
  const [style, edge, fx] = f.overlay().children
  assert.equal(edge.props.className, 'sce-edge', 'christmas')
  const [halo, snow, ribbon, snowFront, ...rest] = flatten(edge.children)
  assert.equal(halo.props.className, 'sce-xmas-halo', 'christmas')
  assert.equal(snow.props.className, 'sce-xmas-snow', 'christmas')
  assert.match(snow.props.style.backgroundImage, /^url\("data:image\/webp;base64,/, 'christmas')
  assert.equal(ribbon.props.className, 'sce-xmas-ribbon', 'christmas')
  assert.match(ribbon.props.style.backgroundImage, /^url\("data:image\/webp;base64,/, 'christmas')
  assert.equal(snowFront.props.className, 'sce-xmas-snow sce-xmas-snow-front', 'christmas')
  const pictures = rest.filter(node => node.type === 'img')
  assert.equal(pictures.filter(node => node.props.className.includes('sce-xmas-tuft')).length, 2, '两个上角各一丛雪')
  assert.equal(pictures.filter(node => node.props.className.includes('sce-xmas-clump')).length, 8, '顶边上八丛小雪')
  assert.equal(pictures.filter(node => node.props.className.includes('sce-xmas-flake')).length, 4, '顶边上四片雪花')
  assert.equal(pictures.filter(node => node.props.className.includes('sce-xmas-holly')).length, 2, '两枝冬青')
  assert.ok(pictures.every(node => node.props.alt === '' && /^data:image\/webp;base64,/.test(node.props.src)), 'christmas')
  assert.equal(rest.filter(node => node.type === 'i').length, 12, '十二粒火花')
  const inner = flatten(fx.children[0])
  assert.equal(inner.filter(node => node.type === 'img').length, 6, '卡片内侧六片雪花')
  assert.equal(inner.filter(node => node.type === 'i').length, 6, '卡片内侧六颗金星')
  assert.equal(inner.filter(node => node.type === 'div').length, 1, '卡片一圈霜线')
  assert.doesNotMatch(painted(style.children[0]), literal, 'christmas 只用宿主语义 token')
  assert.match(f.sky().children[0].children[0], /@keyframes sce-fall/, 'christmas')
  assert.doesNotMatch(painted(f.sky().children[0].children[0]), literal, 'christmas 只用宿主语义 token')

  const g = fixture('spring-festival')
  const [springStyle, springEdge, springFx] = g.overlay().children
  assert.equal(springEdge.props.className, 'sce-edge', 'spring-festival')
  const [top] = springEdge.children
  assert.equal(top.props.className, 'sce-string sce-string-top', 'spring-festival')
  assert.match(top.props.style['--sce-string-mask'], /^url\("data:image\/png;base64,/, 'spring-festival')
  const [etch, ...sides] = flatten(springFx.children[0])
  assert.equal(etch.props.className, 'sce-etch', 'spring-festival')
  assert.match(etch.props.style['--sce-etch-mask'], /^url\("data:image\/png;base64,/, 'spring-festival')
  assert.deepEqual(Array.from(sides, node => node.props.className), ['sce-string sce-string-side sce-string-left', 'sce-string sce-string-side sce-string-right'], 'spring-festival')
  assert.doesNotMatch(painted(springStyle.children[0]), literal, 'spring-festival 只用宿主语义 token')
  assert.match(g.sky().children[0].children[0], /@keyframes sce-fall/, 'spring-festival')
  assert.doesNotMatch(painted(g.sky().children[0].children[0]), literal, 'spring-festival 只用宿主语义 token')
})

test('节日天空按需创建并复用', () => {
  const f = fixture('christmas')
  assert.deepEqual(f.nodes, [])
  const sky = f.sky()
  assert.equal(sky.props['aria-hidden'], 'true')
  const content = sky.children.at(-1).children[0]
  const of = name => content.filter(node => node.props.className?.includes(name))
  const flakes = of('sce-xmas-flake')
  assert.equal(flakes.length, 14)
  assert.ok(flakes.every(node => node.type === 'i'))
  assert.equal(of('sce-xmas-santa').length, 1)
  assert.equal(new Set(content.map(node => node.props.key)).size, content.length, '同级 key 不重复')
  assert.equal(f.nodes.length, 14)
  assert.match(sky.children[0].children[0], /@keyframes sce-xmas-flake-fall/)
  f.choose('off')
  assert.equal(f.sky(), null)
  f.choose('christmas')
  assert.equal(f.sky().children.at(-1).children[0], content)

  const g = fixture('spring-festival')
  const spring = g.sky().children.at(-1).children[0]
  const count = name => spring.filter(node => node.props.className?.includes(name)).length
  assert.equal(new Set(spring.map(node => node.props.key)).size, spring.length, '同级 key 不重复')
  assert.equal(count('sce-cny-fireworks'), 1)
  assert.equal(count('sce-cny-dust'), 10)
  assert.equal(count('sce-cny-petal'), 8)
  const bursts = flatten(spring.find(node => node.props.className === 'sce-cny-fireworks').children)
    .filter(node => node.props.className?.includes('sce-cny-burst'))
  assert.equal(bursts.length, 5)
  let rays = 0
  walk(bursts[0], node => { if (node.props?.className === 'ray') rays++ })
  assert.ok(rays >= 16 && rays <= 28, `光芒数 ${rays}`)
  assert.match(g.sky().children[0].children[0], /@keyframes sce-cny-ray/)
  assert.doesNotMatch(painted(g.sky().children[0].children[0]), literal)
})
