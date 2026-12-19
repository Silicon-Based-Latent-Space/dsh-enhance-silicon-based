/** Exercise registered atmosphere slots and preferences in the standalone client. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { Config } from '../packages/composer-effects-silicon-based/index.js'

const source = readFileSync(new URL('../packages/composer-effects-silicon-based/client.js', import.meta.url), 'utf8')
const storageKey = 'dsh.silicon-based.composer-effects.environment'

function flatten(items) {
  return (Array.isArray(items) ? items : [items]).flatMap(item => {
    if (Array.isArray(item)) return flatten(item)
    return item === null || item === undefined || item === false ? [] : [item]
  })
}

function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (!node || typeof node !== 'object') return
  visit(node)
  if (node.children) walk(node.children, visit)
}

function classTokens(node) {
  return String(node?.props?.className ?? '').split(/\s+/).filter(Boolean)
}

const hasClass = (node, name) => classTokens(node).includes(name)
const classNameContains = (node, text) => String(node?.props?.className ?? '').includes(text)
const cssOf = node => node.children[0].children[0]
const contentOf = node => flatten(node.children.at(-1).children)

function collectIds(node) {
  const ids = []
  walk(node, item => { if (typeof item.props?.id === 'string') ids.push(item.props.id) })
  return ids
}

function fixture(initial, form = { getSnapshot: () => ({ status: 'ready', value: {} }), subscribe: () => () => {} }) {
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
  vm.runInNewContext(source, { window, ResizeObserver })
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

test('节日氛围可临时启用但不进入用户选项，也不按日期自动展示', () => {
  for (const id of ['christmas', 'spring-festival']) {
    const f = fixture(id)
    assert.equal(f.settings().value, id)
    for (const lang of ['zh', 'en']) {
      assert.deepEqual(Array.from(f.settings(lang).options, option => option.id), ['off', 'snow-frost', 'rain'], `${id} ${lang}`)
    }
    assert.equal(f.overlay().props['data-sce-effect'], id)
    assert.ok(f.sky())
    f.choose('rain')
    assert.equal(f.saved.get(storageKey), 'rain')
    assert.equal(f.overlay().props['data-sce-effect'], 'rain')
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

test('圣诞氛围包含圣诞老人和圣诞树，复用落雪与冰霜样式与动画', () => {
  const f = fixture('christmas')
  const overlay = f.overlay()
  assert.equal(overlay.props['data-sce-effect'], 'christmas')
  const edge = overlay.children[1]
  assert.equal(edge.type, 'div')
  assert.ok(hasClass(edge, 'sce-xmas-edge'))
  const edgeNodes = []
  walk(edge, node => edgeNodes.push(node))
  const edgeSvg = name => edgeNodes.find(node => node.type === 'svg' && hasClass(node, name))
  for (const name of ['sce-crest', 'sce-xmas-tree', 'sce-xmas-santa']) {
    assert.ok(edgeSvg(name), name)
  }
  assert.ok(edgeSvg('sce-crest').children.length >= 1)
  assert.ok(edgeSvg('sce-xmas-tree').children.length >= 3, 'sce-xmas-tree has artwork')
  assert.ok(edgeSvg('sce-xmas-santa').children.length >= 3, 'sce-xmas-santa has artwork')
  for (const node of edgeNodes) {
    const d = node.props?.d
    if (typeof d === 'string') assert.doesNotMatch(d, /NaN|Infinity/)
  }

  const content = contentOf(overlay)
  const frost = content.filter(node => node.type === 'svg' && hasClass(node, 'sce-frost'))
  assert.equal(frost.length, 3)
  for (const corner of ['tr', 'bl', 'br']) {
    const svg = frost.find(node => hasClass(node, `sce-frost-${corner}`))
    assert.ok(svg, corner)
    for (const { props: { d } } of svg.children) {
      assert.match(d, /^M/)
      assert.doesNotMatch(d, /NaN|Infinity/)
    }
  }
  assert.equal(content.filter(node => node.type === 'i' && hasClass(node, 'sce-xmas-ornament')).length, 9)
  assert.equal(content.filter(node => node.type === 'i' && hasClass(node, 'sce-xmas-spark')).length, 11)

  const overlayCss = cssOf(overlay)
  assert.match(overlayCss, /@keyframes sce-frost-reveal/)
  assert.match(overlayCss, /sce-xmas-sway/)
  assert.match(overlayCss, /sce-xmas-tree/)
  assert.match(overlayCss, /sce-xmas-santa/)

  const sky = f.sky()
  const skyNodes = contentOf(sky)
  assert.equal(skyNodes.filter(node => node.type === 'i' && hasClass(node, 'sce-xmas-flake')).length, 40)
  assert.equal(skyNodes.filter(node => node.type === 'i' && hasClass(node, 'sce-xmas-starfall')).length, 10)
  assert.equal(skyNodes.length, 50)
  const skyCss = cssOf(sky)
  assert.match(skyCss, /@keyframes sce-dust-fall/)
  assert.match(skyCss, /sce-xmas-star-fall/)
  assert.equal(f.sky().children.at(-1).children[0], sky.children.at(-1).children[0])
  assert.equal(f.overlay().children.at(-1).children[0], overlay.children.at(-1).children[0])
})

test('春节氛围包含灯笼和爆竹，云边与飘落粒子按需渲染', () => {
  const f = fixture('spring-festival')
  const overlay = f.overlay()
  assert.equal(overlay.props['data-sce-effect'], 'spring-festival')
  const edge = overlay.children[1]
  assert.equal(edge.type, 'svg')
  assert.ok(hasClass(edge, 'sce-cny-cloud'))

  const content = contentOf(overlay)
  assert.ok(content.some(node => node.type === 'div' && hasClass(node, 'sce-cny-glow')))
  const lanterns = content.filter(node => node.type === 'svg' && classNameContains(node, 'sce-cny-lantern'))
  assert.equal(lanterns.length, 2)
  const ids = []
  for (const side of ['left', 'right']) {
    const lantern = lanterns.find(node => classNameContains(node, `sce-cny-lantern-${side}`))
    assert.ok(lantern, side)
    const own = collectIds(lantern)
    assert.ok(own.includes(`sce-cny-body-${side}`), side)
    assert.ok(own.includes(`sce-cny-gold-${side}`), side)
    ids.push(...own)
  }
  assert.equal(new Set(ids).size, ids.length)
  const crackers = content.filter(node => node.type === 'svg' && hasClass(node, 'sce-cny-crackers'))
  assert.equal(crackers.length, 1)
  assert.ok(crackers[0].children.length >= 4)
  assert.equal(content.filter(node => node.type === 'i' && hasClass(node, 'sce-cny-spark')).length, 9)
  assert.equal(content.length, 13)

  const overlayCss = cssOf(overlay)
  assert.match(overlayCss, /sce-cny-sway/)
  assert.match(overlayCss, /sce-cny-lantern/)
  assert.match(overlayCss, /sce-cny-crackers/)

  const sky = f.sky()
  const skyNodes = contentOf(sky)
  const skyCount = name => skyNodes.filter(node => node.type === 'i' && hasClass(node, name)).length
  assert.equal(skyCount('sce-cny-dust'), 30)
  assert.equal(skyCount('sce-cny-petal'), 10)
  assert.equal(skyCount('sce-cny-star'), 7)
  assert.equal(skyNodes.length, 47)
  const skyCss = cssOf(sky)
  assert.match(skyCss, /sce-cny-dust-fall/)
  assert.match(skyCss, /sce-cny-petal-fall/)
  assert.match(skyCss, /sce-cny-star-fall/)
})
