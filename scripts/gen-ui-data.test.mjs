import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { configureOpenUiControls } from '../packages/gen-ui-silicon-based/src/openui/components.js'
import { createCelebrationRunner, openUiDataRenderers } from '../packages/gen-ui-silicon-based/src/openui/data-renderers.js'
import { openUiDrawingRenderers } from '../packages/gen-ui-silicon-based/src/openui/drawing-renderers.js'
import {
  OPENUI_CHART_TYPES,
  buildG2Spec,
  createOpenUiChart,
  mountOpenUiChart,
  validateChartProps,
} from '../packages/gen-ui-silicon-based/src/openui/chart.js'
import {
  escapeMarkupAttr,
  sanitizeStaticHtml,
  sanitizeSvgMarkup,
} from '../packages/gen-ui-silicon-based/src/openui/sanitize.js'
import {
  HTML_IFRAME_SANDBOX,
  HTML_SANDBOX_CSP,
  buildHtmlSandboxDocument,
} from '../packages/gen-ui-silicon-based/src/openui/html-sandbox.js'
import { OPENUI_LIMITS } from '../packages/gen-ui-silicon-based/src/openui/limits.js'

const requireFromHere = createRequire(import.meta.url)
const packageDir = fileURLToPath(new URL('../packages/gen-ui-silicon-based/', import.meta.url))
const realReact = requireFromHere('react')
const realJsxRuntime = requireFromHere('react/jsx-runtime')

const readSource = (file) => readFileSync(new URL(`../packages/gen-ui-silicon-based/${file}`, import.meta.url), 'utf8')

function installControls() {
  configureOpenUiControls({
    Tag: (props) => React.createElement('span', { 'data-test-tag': props.tone ?? '' }, props.children),
    Button: (props) => React.createElement('button', {
      type: 'button', onClick: props.onClick, disabled: props.disabled,
    }, props.children),
    icons: {
      check: (props) => React.createElement('i', { 'data-test-icon': String(props.size ?? '') }),
    },
  })
}

function renderComponent(Component, props, renderNode = () => null) {
  installControls()
  return renderToStaticMarkup(React.createElement(Component, { props, renderNode }))
}

function element(typeName, props = {}) {
  return { type: 'element', typeName, props }
}

// --- small fake React harness for click / effect / cleanup checks -----------

function createFakeReact() {
  let active = null
  class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }
    setState(next) {
      this.state = typeof next === 'function' ? next(this.state) : { ...this.state, ...next }
    }
  }
  const react = {
    Component,
    Fragment: Symbol('Fragment'),
    createContext(defaultValue) {
      const context = { _value: defaultValue }
      context.Provider = ({ value, children }) => {
        context._value = value
        return children
      }
      return context
    },
    createElement(type, props, ...children) {
      const normalized = props ? { ...props } : {}
      if (children.length === 1) normalized.children = children[0]
      else if (children.length > 1) normalized.children = children
      return { type, props: normalized, children }
    },
    useRef(initial) {
      const index = active.index++
      if (!(index in active.hooks)) active.hooks[index] = { current: typeof initial === 'function' ? initial() : initial }
      return active.hooks[index]
    },
    useState(initial) {
      const index = active.index++
      if (!(index in active.hooks)) active.hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
      const slot = active.hooks[index]
      return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next }]
    },
    useMemo(factory, deps) {
      const index = active.index++
      const previous = active.hooks[index]
      if (previous && deps && deps.length === previous.deps.length
        && deps.every((dep, at) => Object.is(dep, previous.deps[at]))) return previous.value
      const value = factory()
      active.hooks[index] = { value, deps }
      return value
    },
    useCallback(fn, deps) {
      return react.useMemo(() => fn, deps)
    },
    useContext(context) {
      return context._value
    },
    useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {
      active.subscriptions.push(subscribe)
      return (getSnapshot ?? getServerSnapshot)()
    },
    useEffect(effect, deps) {
      const index = active.index++
      const previous = active.hooks[index]
      const changed = !previous || !deps || deps.some((dep, at) => !Object.is(dep, previous.deps[at]))
      if (!changed) return
      if (previous?.cleanup) previous.cleanup()
      const cleanup = effect()
      active.hooks[index] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
    },
  }
  function render(component, props, instance) {
    const state = instance ?? { hooks: [], index: 0, subscriptions: [] }
    const previous = active
    active = state
    state.index = 0
    state.subscriptions = []
    let output
    try {
      output = component(props)
    } finally {
      active = previous
    }
    return { output, instance: state }
  }
  function cleanup(instance) {
    for (const hook of instance.hooks) {
      if (hook && typeof hook.cleanup === 'function') {
        hook.cleanup()
        hook.cleanup = undefined
      }
    }
  }
  function collect(node, out = []) {
    if (!node || typeof node !== 'object') return out
    if (Array.isArray(node)) {
      for (const item of node) collect(item, out)
      return out
    }
    out.push(node)
    if (node.props?.children !== undefined) collect(node.props.children, out)
    return out
  }
  return { react, render, cleanup, collect }
}

function loadDataRenderers(fake, globals = {}) {
  const result = buildSync({
    absWorkingDir: packageDir,
    stdin: {
      contents: 'export * from "./src/openui/data-renderers.js"',
      resolveDir: packageDir,
      loader: 'js',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react/jsx-runtime', '@antv/g2', '@antv/g-svg'],
    logLevel: 'silent',
  })
  const module = { exports: {} }
  const requireForBundle = (id) => {
    if (id === 'react') return fake.react
    if (id === 'react/jsx-runtime') {
      return {
        jsx: (type, props) => fake.react.createElement(type, props),
        jsxs: (type, props) => fake.react.createElement(type, props),
        Fragment: fake.react.Fragment,
      }
    }
    return requireFromHere(id)
  }
  const sandbox = {
    module,
    exports: module.exports,
    require: requireForBundle,
    console,
    process,
    URL,
    setTimeout: (fn, ms) => (globals.setTimeout ? globals.setTimeout(fn, ms) : setTimeout(fn, ms)),
    clearTimeout: (id) => (globals.clearTimeout ? globals.clearTimeout(id) : clearTimeout(id)),
  }
  if ('document' in globals) sandbox.document = globals.document
  if ('window' in globals) sandbox.window = globals.window
  vm.runInNewContext(result.outputFiles[0].text, sandbox, { filename: 'gen-ui-data-harness.cjs' })
  return module.exports
}

function fakeTimers() {
  const tasks = new Map()
  let sequence = 0
  return {
    tasks,
    setTimeout(fn, ms) {
      const id = ++sequence
      tasks.set(id, { fn, ms })
      return id
    },
    clearTimeout(id) {
      tasks.delete(id)
    },
    runAll() {
      for (const [id, task] of [...tasks]) {
        tasks.delete(id)
        task.fn()
      }
    },
    restore() {
      this.setTimeout = undefined
    },
  }
}

// ---------------------------------------------------------------------------

test('17 个数据与绘图渲染器导出键完整且均为函数', () => {
  assert.deepEqual(Object.keys(openUiDataRenderers), ['Image', 'Icon', 'Table', 'Chart', 'YouTube', 'Celebration'])
  assert.deepEqual(Object.keys(openUiDrawingRenderers), [
    'Svg', 'G', 'Circle', 'Ellipse', 'Rect', 'Line', 'Path', 'Polyline', 'Polygon', 'SvgText', 'HtmlView',
  ])
  for (const value of [...Object.values(openUiDataRenderers), ...Object.values(openUiDrawingRenderers)]) {
    assert.equal(typeof value, 'function')
  }
  assert.equal(Object.keys(openUiDataRenderers).length + Object.keys(openUiDrawingRenderers).length, 17)
})

test('Image 与 YouTube 点击前零请求，危险 URL 被拒绝', () => {
  let fetchCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => { fetchCalls += 1; throw new Error('no network') }
  let imageHtml
  let youtubeHtml
  try {
    imageHtml = renderComponent(openUiDataRenderers.Image, {
      src: 'https://cdn.example.com/photo.png', alt: 'A photo',
    })
    youtubeHtml = renderComponent(openUiDataRenderers.YouTube, {
      video: 'dQw4w9WgXcQ', title: 'Demo video',
    })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(fetchCalls, 0)
  assert.doesNotMatch(imageHtml, /<img\b/i)
  assert.doesNotMatch(imageHtml, /\ssrc=/i)
  assert.match(imageHtml, /A photo/)
  assert.match(imageHtml, /Load image/)
  assert.match(imageHtml, /href="https:\/\/cdn\.example\.com\/photo\.png"/)
  assert.match(imageHtml, /rel="noopener noreferrer"/)

  assert.doesNotMatch(youtubeHtml, /<iframe\b/i)
  assert.doesNotMatch(youtubeHtml, /youtube-nocookie/)
  assert.match(youtubeHtml, /Demo video/)
  assert.match(youtubeHtml, /Load video/)
  assert.match(youtubeHtml, /href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/)

  for (const src of [
    'http://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA',
    'https://user:pass@example.com/a.png', 'https://example.com/a b.png', 'not a url',
  ]) {
    const html = renderComponent(openUiDataRenderers.Image, { src, alt: 'Blocked image' })
    assert.doesNotMatch(html, /<img\b/i)
    assert.doesNotMatch(html, /\ssrc=/i)
    assert.doesNotMatch(html, /href=/i)
    assert.match(html, /Blocked image/)
  }
  for (const video of [
    'javascript:alert(1)', 'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://evil.example/watch?v=dQw4w9WgXcQ', 'https://youtu.be/short',
  ]) {
    const html = renderComponent(openUiDataRenderers.YouTube, { video, title: 'Blocked video' })
    assert.doesNotMatch(html, /<iframe\b/i)
    assert.doesNotMatch(html, /youtube\.com|youtu\.be|youtube-nocookie/i)
    assert.match(html, /Blocked video/)
  }
  assert.match(renderComponent(openUiDataRenderers.YouTube, { video: 'https://youtu.be/dQw4w9WgXcQ' }), /Load video/)
})

test('Image 与 YouTube 只有用户点击后才渲染外部资源', () => {
  const fake = createFakeReact()
  const data = loadDataRenderers(fake)
  const renderNode = () => null

  const image = fake.render(data.openUiDataRenderers.Image, {
    props: { src: 'https://cdn.example.com/photo.png', alt: 'A photo' },
    renderNode,
  })
  assert.equal(fake.collect(image.output).some((node) => node.type === 'img'), false)
  const loadImage = fake.collect(image.output).find((node) => typeof node.props?.onClick === 'function' && node.props.children === 'Load image')
  assert.ok(loadImage)
  loadImage.props.onClick()
  const loadedImage = fake.render(data.openUiDataRenderers.Image, {
    props: { src: 'https://cdn.example.com/photo.png', alt: 'A photo' },
    renderNode,
  }, image.instance)
  const img = fake.collect(loadedImage.output).find((node) => node.type === 'img')
  assert.ok(img)
  assert.equal(img.props.src, 'https://cdn.example.com/photo.png')
  assert.equal(img.props.referrerPolicy, 'no-referrer')

  const youtube = fake.render(data.openUiDataRenderers.YouTube, {
    props: { video: 'dQw4w9WgXcQ', title: 'Demo' },
    renderNode,
  })
  assert.equal(fake.collect(youtube.output).some((node) => node.type === 'iframe'), false)
  const loadVideo = fake.collect(youtube.output).find((node) => typeof node.props?.onClick === 'function' && node.props.children === 'Load video')
  assert.ok(loadVideo)
  loadVideo.props.onClick()
  const loadedVideo = fake.render(data.openUiDataRenderers.YouTube, {
    props: { video: 'dQw4w9WgXcQ', title: 'Demo' },
    renderNode,
  }, youtube.instance)
  const iframe = fake.collect(loadedVideo.output).find((node) => node.type === 'iframe')
  assert.ok(iframe)
  assert.equal(iframe.props.src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
  assert.equal(iframe.props.referrerPolicy, 'no-referrer')
  assert.match(iframe.props.sandbox, /allow-scripts/)
  fake.cleanup(image.instance)
  fake.cleanup(youtube.instance)
})

test('Icon 只映射本地白名单图标且不拉取外部资源', () => {
  const known = renderComponent(openUiDataRenderers.Icon, { name: 'check', size: 'lg', color: 'success' })
  assert.match(known, /data-test-icon="24"/)
  assert.match(known, /aria-hidden="true"/)
  assert.match(known, /color:var\(--dsw-alias-state-success-primary\)/)
  const unknown = renderComponent(openUiDataRenderers.Icon, { name: 'remote-icon' })
  assert.doesNotMatch(unknown, /data-test-icon/)
  assert.match(unknown, /sbo-icon-empty/)
})

test('Table 限制 100 行 × 12 列、单元格长度，含空状态与横向滚动', () => {
  const rows = Array.from({ length: 150 }, (_, row) => Array.from({ length: 20 }, (_, column) => `${row}-${column}`))
  rows[0][0] = 'a'.repeat(5000)
  const html = renderComponent(openUiDataRenderers.Table, {
    columns: Array.from({ length: 20 }, (_, index) => `C${index}`),
    rows,
  })
  assert.equal((html.match(/<tr>/g) ?? []).length, 101)
  assert.equal((html.match(/<th\b/g) ?? []).length, 12)
  assert.equal((html.match(/<td\b/g) ?? []).length, 100 * 12)
  assert.doesNotMatch(html, /a{2000}/)
  assert.match(html, new RegExp(`${'a'.repeat(1999)}\u2026`))
  assert.match(html, /class="sbo-table-wrap"/)
  assert.match(html, /style="--sbo-table-columns:12"/)
  assert.match(html, /tabindex="0" role="region"/)

  const numeric = renderComponent(openUiDataRenderers.Table, {
    columns: ['Name', 'Amount'], rows: [['A', 12.5], ['B', '1,200']],
  })
  assert.match(numeric, /<th scope="col" class="sbo-table-num" data-align="right">Amount<\/th>/)
  assert.match(numeric, /<td class="sbo-table-num" data-align="right">12\.5<\/td>/)

  assert.match(renderComponent(openUiDataRenderers.Table, { columns: ['A'], rows: [] }), /sbo-table-empty/)
  assert.match(renderComponent(openUiDataRenderers.Table, { columns: [], rows: [['x']] }), /No data/)
  const cellComponent = renderComponent(openUiDataRenderers.Table, {
    columns: ['K'], rows: [[element('Text', { text: 'rich' })]],
  }, (value) => React.createElement('span', { 'data-cell': 'rich' }, value.typeName))
  assert.match(cellComponent, /data-cell="rich">Text</)
})

test('Chart 校验类型、扁平数据、字段映射、点数、系列与高度', () => {
  assert.deepEqual([...OPENUI_CHART_TYPES], ['bar', 'line', 'area', 'pie', 'donut', 'scatter'])
  const valid = validateChartProps({
    type: 'bar',
    data: [{ quarter: 'Q1', revenue: 120, cost: 80 }, { quarter: 'Q2', revenue: 150, cost: 90 }],
    x: 'quarter', series: ['revenue', 'cost'], stacked: true, height: 240,
  })
  assert.equal(valid.ok, true)
  assert.deepEqual([...valid.model.series], ['revenue', 'cost'])
  assert.equal(valid.model.height, 240)
  assert.equal(valid.model.stacked, true)

  assert.equal(validateChartProps({ type: 'radar', data: [] }).reason, 'type')
  assert.equal(validateChartProps({ type: 'bar', data: [], spec: { type: 'view' } }).reason, 'unexpected-prop')
  assert.equal(validateChartProps({ type: 'bar', data: [], render: () => {} }).reason, 'unexpected-prop')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: () => 1 }] }).reason, 'data')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: { nested: 1 } }] }).reason, 'data')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: 'a', y: Number.NaN }] }).reason, 'data')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: 'a', y: 'z'.repeat(600) }] }).reason, 'data')
  assert.equal(validateChartProps({ type: 'bar', data: [], height: 119 }).reason, 'height')
  assert.equal(validateChartProps({ type: 'bar', data: [], height: 1201 }).reason, 'height')
  assert.equal(validateChartProps({ type: 'bar', data: Array.from({ length: OPENUI_LIMITS.chartPoints + 1 }, (_, index) => ({ x: index, y: index })) }).reason, 'chartPoints')
  const thirteen = Object.fromEntries(Array.from({ length: 13 }, (_, index) => [`s${index}`, index]))
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: 'a', ...thirteen }] }).reason, 'chartSeries')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: 'a', y: 1 }], series: Array.from({ length: 13 }, (_, index) => `s${index}`) }).reason, 'chartSeries')
  assert.equal(validateChartProps({ type: 'bar', data: [{ x: 'a', y: 1 }], x: 'missing' }).reason, 'x')
  assert.equal(validateChartProps({ type: 'scatter', data: [{ x: 'not-number', y: 1 }], x: 'x', series: ['y'] }).reason, 'x')
  assert.equal(validateChartProps({ type: 'bar', data: [] }).ok, true)
  assert.equal(validateChartProps({ type: 'bar', data: [] }).model.empty, true)

  const ok1000 = validateChartProps({
    type: 'line',
    data: Array.from({ length: OPENUI_LIMITS.chartPoints }, (_, index) => ({ x: `p${index}`, y: index })),
    x: 'x', series: ['y'],
  })
  assert.equal(ok1000.ok, true)

  const pie = validateChartProps({ type: 'pie', data: [{ a: 'A', v: 1, w: 2 }], x: 'a', series: ['v', 'w'], format: 'percent' })
  assert.equal(pie.ok, true)
  assert.deepEqual([...pie.model.series], ['v'])
})

test('Chart 生成受控 G2 规格并通过 g-svg 挂载，含明暗主题与清理', async () => {
  const base = {
    type: 'bar', rows: [{ q: 'Q1', a: 1, b: 2 }, { q: 'Q2', a: 3, b: 4 }],
    x: 'q', series: ['a', 'b'], format: 'number', stacked: false, height: 240, empty: false,
  }
  const forms = [
    ['bar', base],
    ['bar', { ...base, stacked: true }],
    ['line', { ...base, type: 'line' }],
    ['area', { ...base, type: 'area', stacked: true }],
    ['pie', { ...base, type: 'pie', series: ['a'] }],
    ['donut', { ...base, type: 'donut', series: ['a'] }],
    ['scatter', { ...base, type: 'scatter', rows: [{ x: 1, a: 2 }, { x: 2, a: 3 }], x: 'x', series: ['a'] }],
  ]
  const expectedMark = { bar: 'interval', line: 'line', area: 'area', pie: 'interval', donut: 'interval', scatter: 'point' }
  for (const [label, model] of forms) {
    const spec = buildG2Spec(model, { dark: label === 'bar', palette: ['rgb(1, 2, 3)'] })
    const mark = spec.children[0]
    assert.equal(mark.type, expectedMark[model.type], label)
    if (model.type === 'pie' || model.type === 'donut') {
      assert.equal(spec.coordinate.type, 'theta')
      assert.equal(mark.transform[0].type, 'stackY')
      assert.equal(spec.coordinate.innerRadius > 0, model.type === 'donut')
    }
    if (model.type === 'bar') assert.equal(mark.transform[0].type, model.stacked ? 'stackY' : 'dodgeX')
    if (model.type === 'area' && model.stacked) assert.equal(mark.transform?.[0]?.type, 'stackY')
    for (const phase of ['enter', 'update', 'exit']) {
      assert.equal(mark.animate[phase].type, null)
      assert.equal(spec.animate[phase].type, null)
    }
    const stack = [spec]
    while (stack.length > 0) {
      const value = stack.pop()
      if (typeof value === 'function') assert.fail('spec must not contain functions')
      if (value && typeof value === 'object') {
        for (const item of Object.values(value)) stack.push(item)
      }
    }
    assert.doesNotMatch(JSON.stringify(spec), /https?:/)
  }

  const constructed = []
  class FakeRenderer {
    constructor() { this.kind = 'g-svg' }
  }
  class FakeChart {
    constructor(options) {
      this.chartOptions = options
      this.optionsCalled = false
      this.renderCalled = 0
      this.destroyed = false
      constructed.push(this)
    }
    options(spec) {
      this.spec = spec
      this.optionsCalled = true
      return this
    }
    render() {
      this.renderCalled += 1
      return Promise.resolve()
    }
    destroy() {
      this.destroyed = true
    }
  }
  const result = validateChartProps({
    type: 'bar', data: [{ q: 'Q1', a: 1 }, { q: 'Q2', a: 3 }],
    x: 'q', series: ['a'], height: 260,
  })
  const handle = mountOpenUiChart({}, result.model, {
    runtime: { Chart: FakeChart, Renderer: FakeRenderer },
    scheme: 'dark',
    palette: ['rgb(1, 2, 3)'],
  })
  assert.equal(constructed.length, 1)
  const chart = constructed[0]
  assert.ok(chart.chartOptions.renderer instanceof FakeRenderer)
  assert.equal(chart.chartOptions.theme, 'classicDark')
  assert.equal(chart.chartOptions.autoFit, true)
  assert.equal(chart.optionsCalled, true)
  assert.equal(chart.renderCalled, 1)
  assert.equal(handle.spec.children[0].type, 'interval')
  await handle.ready
  handle.destroy()
  handle.destroy()
  assert.equal(chart.destroyed, true)

  let mounted = null
  const created = await createOpenUiChart({}, result.model, {
    runtime: { Chart: FakeChart, Renderer: FakeRenderer },
    scheme: 'light',
    onMount: (instance) => { mounted = instance },
  })
  assert.ok(mounted)
  assert.equal(created.chart.chartOptions.theme, 'classic')
  created.destroy()
  assert.equal(constructed.length, 2)
  const cancelled = await createOpenUiChart({}, result.model, {
    runtime: { Chart: FakeChart, Renderer: FakeRenderer },
    isCancelled: () => true,
  })
  assert.equal(cancelled, null)
  assert.equal(constructed.length, 2)
})

test('Chart 渲染可访问名称、文本表格等价数据与安全回退', () => {
  const html = renderComponent(openUiDataRenderers.Chart, {
    type: 'bar', data: [{ quarter: 'Q1', revenue: 120 }, { quarter: 'Q2', revenue: 150 }],
    x: 'quarter', series: ['revenue'], height: 240,
  })
  assert.match(html, /<figure class="sbo-chart" aria-label="Bar chart: revenue by quarter">/)
  assert.match(html, /role="img" aria-label="Bar chart: revenue by quarter"/)
  assert.match(html, /style="height:240px"/)
  assert.match(html, /<figcaption class="sbo-chart-caption">Bar chart: revenue by quarter<\/figcaption>/)
  assert.match(html, /<summary>Data table<\/summary>/)
  assert.match(html, /<td>Q1<\/td><td class="sbo-table-num">120<\/td>/)
  assert.match(html, /<td>Q2<\/td><td class="sbo-table-num">150<\/td>/)
  assert.doesNotMatch(html, /<(?:canvas|img|iframe)\b/i)

  const percent = renderComponent(openUiDataRenderers.Chart, {
    type: 'pie', data: [{ k: 'A', v: 25 }, { k: 'B', v: 75 }], x: 'k', series: ['v'], format: 'percent',
  })
  assert.match(percent, /Pie chart: v by k \(percent of total\)/)
  assert.match(percent, />25\.0%<\/td>/)
  assert.match(percent, />75\.0%<\/td>/)

  assert.match(renderComponent(openUiDataRenderers.Chart, { type: 'bar', data: [] }), /No chart data/)
  assert.match(renderComponent(openUiDataRenderers.Chart, { type: 'radar', data: [] }), /Chart unavailable: type/)
  assert.match(renderComponent(openUiDataRenderers.Chart, {
    type: 'bar', data: [{ x: 'a', y: 1 }], x: 'x', series: ['y'], spec: {},
  }), /Chart unavailable: unexpected-prop/)
})

test('Svg 与图形基元生成静态安全 SVG，并保留标签、视图与语义色', () => {
  const html = renderComponent(openUiDrawingRenderers.Svg, {
    viewBox: '0 0 200 100',
    label: '示意图',
    width: '80%',
    height: 120,
    children: [
      element('Circle', { cx: 20, cy: 20, r: 10, fill: 'info' }),
      element('Ellipse', { cx: 50, cy: 20, rx: 12, ry: 8, stroke: 'danger' }),
      element('Rect', { x: 70, y: 10, width: 30, height: 20, rx: 4 }),
      element('G', {
        transform: 'translate(10 0)',
        opacity: 0.5,
        children: [
          element('Line', { x1: 0, y1: 0, x2: 10, y2: 10 }),
          element('Path', { d: 'M0 0L10 10Z', fill: 'success', strokeWidth: 2 }),
          element('Polyline', { points: '0,0 10,5 20,0' }),
          element('Polygon', { points: '0,0 10,5 20,0', fill: 'warning' }),
          element('SvgText', { text: 'A < B', x: 5, y: 12, size: 14, anchor: 'middle', weight: 'semibold' }),
        ],
      }),
    ],
  })
  assert.match(html, /<svg viewBox="0 0 200 100" preserveAspectRatio="xMidYMid meet" width="80%" height="120px" role="img" aria-label="示意图"/)
  assert.match(html, /class="sbo-svg"/)
  assert.match(html, /<circle cx="20" cy="20" r="10" fill="var\(--dsw-alias-state-business-primary\)"/)
  assert.match(html, /<ellipse[^>]*fill="none"[^>]*stroke="var\(--dsw-alias-state-error-primary\)"/)
  assert.match(html, /<rect x="70" y="10" width="30" height="20" rx="4"/)
  assert.match(html, /<g transform="translate\(10 0\)" opacity="0\.5">/)
  assert.match(html, /<line[^>]*stroke="var\(--dsw-alias-label-primary\)"[^>]*stroke-width="2"/)
  assert.match(html, /<path d="M0 0L10 10Z" fill="var\(--dsw-alias-state-success-primary\)" stroke-width="2"/)
  assert.match(html, /<polyline points="0,0 10,5 20,0"[^>]*stroke="var\(--dsw-alias-label-primary\)"/)
  assert.match(html, /<polygon points="0,0 10,5 20,0"[^>]*fill="var\(--dsw-alias-state-warn-primary\)"/)
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /onclick/i)

  const unlabeled = renderComponent(openUiDrawingRenderers.Svg, {
    viewBox: '0 0 100 100', children: [element('Circle', { cx: 1, cy: 1, r: 1 })],
  })
  assert.match(unlabeled, /aria-hidden="true"/)
  assert.doesNotMatch(unlabeled, /role="img"/)

  const standalone = renderComponent(openUiDrawingRenderers.Circle, { cx: 50, cy: 50, r: 20, fill: 'purple' })
  assert.match(standalone, /<svg viewBox="0 0 100 100"/)
  assert.match(standalone, /<circle cx="50" cy="50" r="20" fill="var\(--dsw-alias-brand-primary\)"/)
  assert.match(renderComponent(openUiDrawingRenderers.Path, { d: 'M0 0L10 10' }), /sbo-svg-standalone/)

  const badViewBox = renderComponent(openUiDrawingRenderers.Svg, {
    viewBox: '0 0 5000 100', children: [element('Rect', { x: 0, y: 0, width: 1, height: 1 })],
  })
  assert.match(badViewBox, /sbo-drawing-fallback/)
  assert.doesNotMatch(badViewBox, /<svg/)
  const tooLong = renderComponent(openUiDrawingRenderers.Path, { d: 'M0 0'.repeat(OPENUI_LIMITS.svgPathChars) })
  assert.match(tooLong, /sbo-drawing-fallback/)
  const tooMany = renderComponent(openUiDrawingRenderers.Svg, {
    viewBox: '0 0 100 100',
    children: Array.from({ length: OPENUI_LIMITS.svgNodes + 1 }, () => element('Circle', { cx: 1, cy: 1, r: 1 })),
  })
  assert.match(tooMany, /sbo-drawing-fallback/)
})

test('SVG 清洗攻击样例、DOMPurify 后置白名单复核与限制', () => {
  const attacks = [
    '<svg><script>alert(1)</script><circle cx="5" cy="5" r="4" onclick="alert(2)"/></svg>',
    '<svg><foreignObject><div onload="alert(1)">bad</div></foreignObject><rect width="10" height="10"/></svg>',
    '<svg><a xlink:href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
    '<svg><image href="https://evil.example/x.png"/><use href="#x"/></svg>',
    '<svg><circle cx="5" cy="5" r="4" fill="url(https://evil.example/a)" stroke="javascript:alert(1)" style="background:url(https://evil.example)" onmouseover="x()"/></svg>',
    '<svg><circle cx="5" cy="5" r="4" fill="&#106;avascript:alert(1)"/></svg>',
    '<svg><style>@import url(https://evil.example/a.css);</style><rect width="1" height="1"/></svg>',
    '<svg><set attributeName="href" to="javascript:alert(1)"/><animate attributeName="x" values="0;1"/></svg>',
  ]
  for (const attack of attacks) {
    const result = sanitizeSvgMarkup(attack)
    assert.equal(result.ok, true, attack)
    for (const forbidden of ['<script', '<foreignObject', 'foreignObject', '<image', '<use', 'onclick', 'onload', 'onmouseover', 'javascript:', 'https://evil', 'url(', 'style=', '@import']) {
      assert.equal(result.markup.toLowerCase().includes(forbidden.toLowerCase()), false, `${attack} => ${result.markup} (${forbidden})`)
    }
  }
  const text = sanitizeSvgMarkup('<svg><text x="1" y="2">hello &lt;script&gt;</text></svg>')
  assert.equal(text.ok, true)
  assert.match(text.markup, /hello &lt;script&gt;/)
  assert.doesNotMatch(text.markup, /<script/)

  const purifier = {
    calls: 0,
    sanitize() {
      purifier.calls += 1
      return '<svg><script>alert(1)</script><circle cx="1" cy="1" r="2" onclick="x()" fill="url(https://evil.example)"/></svg>'
    },
  }
  const checked = sanitizeSvgMarkup('<svg></svg>', { purifier })
  assert.equal(purifier.calls, 1)
  assert.equal(checked.purified, true)
  assert.equal(checked.ok, true)
  assert.doesNotMatch(checked.markup, /script|onclick|url\(|evil/i)
  const failing = sanitizeSvgMarkup('<svg></svg>', { purifier: { sanitize() { throw new Error('boom') } } })
  assert.deepEqual(failing, { ok: false, reason: 'sanitize' })

  assert.deepEqual(sanitizeSvgMarkup('<svg viewBox="0 0 99999 10"><rect width="1" height="1"/></svg>'), { ok: false, reason: 'viewBox' })
  assert.deepEqual(sanitizeSvgMarkup(`<svg><path d="${'M0 0L1 1'.repeat(5000)}"/></svg>`), { ok: false, reason: 'svgPathChars' })
  assert.deepEqual(sanitizeSvgMarkup(`<svg>${'<circle cx="1" cy="1" r="1"/>'.repeat(OPENUI_LIMITS.svgNodes + 1)}</svg>`), { ok: false, reason: 'svgNodes' })
  assert.equal(sanitizeSvgMarkup('<svg><path d="M0 0L1 1"/></svg>').ok, true)
  assert.equal(sanitizeSvgMarkup('<svg><rect width="5" height="5"/></svg>').ok, true)
})

test('HtmlView 清洗静态 HTML/CSS 并在 CSP 沙箱 iframe 中渲染，违规时回退源码', () => {
  const clean = sanitizeStaticHtml('<div class="card" onclick="x()">Hi<script>alert(1)</script><iframe src="https://evil.example"></iframe><form action="https://evil.example"><input></form></div>')
  assert.equal(clean.ok, true)
  assert.equal(clean.html, '<div class="card">Hi</div>')
  assert.ok(clean.removed >= 3)
  const links = sanitizeStaticHtml('<a href="javascript:alert(1)">click</a><img src="https://evil.example/x.png"><img src="data:image/png;base64,AAAA" alt="ok">')
  assert.equal(links.ok, true)
  assert.equal(links.html, '<a>click</a><img src="data:image/png;base64,AAAA" alt="ok">')
  assert.equal(sanitizeStaticHtml('<style>body{background:url(https://evil.example)}</style><p>x</p>').ok, false)
  assert.equal(sanitizeStaticHtml('<div style="background:url(https://evil.example)">x</div>').ok, false)
  assert.equal(sanitizeStaticHtml('<div style="width:10px">x</div>').html, '<div style="width:10px">x</div>')
  // DOMPurify drops every text node unless a custom allow-list names #text.
  const purifier = {
    sanitize: (markup, config) => (config.ALLOWED_TAGS.includes('#text')
      ? markup
      : markup.replace(/[^<]+/g, '')),
  }
  const purified = sanitizeStaticHtml('<div><strong>Hi</strong> there</div>', { purifier })
  assert.equal(purified.purified, true)
  assert.equal(purified.html, '<div><strong>Hi</strong> there</div>')
  assert.equal(sanitizeStaticHtml('x'.repeat(OPENUI_LIMITS.htmlChars + 1)).reason, 'htmlChars')
  const htmlPurifier = {
    calls: 0,
    sanitize() {
      htmlPurifier.calls += 1
      return '<div onclick="alert(1)"><script>alert(2)</script>ok</div>'
    },
  }
  const checkedHtml = sanitizeStaticHtml('<div>ok</div>', { purifier: htmlPurifier })
  assert.equal(htmlPurifier.calls, 1)
  assert.equal(checkedHtml.purified, true)
  assert.equal(checkedHtml.ok, true)
  assert.equal(checkedHtml.html, '<div>ok</div>')

  assert.match(HTML_SANDBOX_CSP, /default-src 'none'/)
  assert.match(HTML_SANDBOX_CSP, /script-src 'none'/)
  assert.match(HTML_SANDBOX_CSP, /form-action 'none'/)
  assert.match(HTML_SANDBOX_CSP, /frame-src 'none'/)
  assert.match(HTML_SANDBOX_CSP, /object-src 'none'/)
  assert.match(HTML_SANDBOX_CSP, /base-uri 'none'/)
  assert.match(HTML_SANDBOX_CSP, /connect-src 'none'/)
  assert.equal(HTML_IFRAME_SANDBOX, '')

  const doc = buildHtmlSandboxDocument('<p>safe</p>', { title: 'Report', colorScheme: 'dark' })
  assert.match(doc, /Content-Security-Policy/)
  assert.match(doc, /color-scheme:dark/)
  assert.match(doc, /<p>safe<\/p>/)
  assert.doesNotMatch(doc, /<script/i)

  const html = renderComponent(openUiDrawingRenderers.HtmlView, {
    html: '<p onclick="x()">Hello</p><script>alert(1)</script>',
    height: 200,
    title: 'Static view',
  })
  assert.match(html, /<iframe\b/)
  assert.match(html, /title="Static view"/)
  assert.match(html, /sandbox=""/)
  assert.match(html, /height:200px/)
  assert.match(html, /Content-Security-Policy/)
  assert.match(html, /default-src &#x27;none&#x27;/)
  assert.doesNotMatch(html, /&lt;script|alert\(1\)<\/script>/)
  assert.match(html, /Unsupported content was removed/)

  const fallback = renderComponent(openUiDrawingRenderers.HtmlView, {
    html: '<style>@import url(https://evil.example/a.css);</style><p>bad</p>',
    title: 'Bad view',
  })
  assert.doesNotMatch(fallback, /<iframe\b/)
  assert.match(fallback, /sbo-html-fallback/)
  assert.match(fallback, /&lt;style&gt;@import/)
  assert.match(fallback, /HTML view unavailable: css/)

  const badHeight = renderComponent(openUiDrawingRenderers.HtmlView, { html: '<p>x</p>', height: 9999 })
  assert.doesNotMatch(badHeight, /<iframe\b/)
  assert.match(badHeight, /HTML view unavailable: height/)
})

test('Celebration 减少动态效果与隐藏/卸载清理计时器与监听器', () => {
  const fake = createFakeReact()
  const listeners = new Map()
  const fakeDocument = {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
  }
  const timers = fakeTimers()
  const data = loadDataRenderers(fake, {
    document: fakeDocument,
    setTimeout: timers.setTimeout.bind(timers),
    clearTimeout: timers.clearTimeout.bind(timers),
  })
  const renderNode = () => null
  const first = fake.render(data.openUiDataRenderers.Celebration, { props: { when: false }, renderNode })
  assert.equal(first.output, null)
  assert.equal(timers.tasks.size, 0)
  assert.equal(listeners.get('visibilitychange')?.size, 1)

  const rising = fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.equal(rising.output, null)
  const shown = fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.ok(shown.output)
  assert.equal(shown.output.props.className, 'sbo-celebration')
  assert.equal(shown.output.props['aria-hidden'], 'true')
  assert.equal(shown.output.props.children.length, 36)
  assert.equal(timers.tasks.size, 1)

  fakeDocument.visibilityState = 'hidden'
  for (const listener of listeners.get('visibilitychange')) listener()
  const hidden = fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.equal(hidden.output, null)
  assert.equal(timers.tasks.size, 0)

  fakeDocument.visibilityState = 'visible'
  fake.render(data.openUiDataRenderers.Celebration, { props: { when: false }, renderNode }, first.instance)
  fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.equal(timers.tasks.size, 1)
  timers.runAll()
  const timedOut = fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.equal(timedOut.output, null)

  fake.render(data.openUiDataRenderers.Celebration, { props: { when: false }, renderNode }, first.instance)
  fake.render(data.openUiDataRenderers.Celebration, { props: { when: true }, renderNode }, first.instance)
  assert.equal(timers.tasks.size, 1)
  fake.cleanup(first.instance)
  assert.equal(timers.tasks.size, 0)
  assert.equal(listeners.get('visibilitychange')?.size, 0)

  const runner = createCelebrationRunner({
    setTimeout: timers.setTimeout.bind(timers),
    clearTimeout: timers.clearTimeout.bind(timers),
  })
  runner.update(false)
  runner.update(true, true)
  assert.equal(runner.getActive(), false)
  assert.equal(timers.tasks.size, 0)
  runner.update(false)
  runner.update(true, false)
  assert.equal(runner.getActive(), true)
  assert.equal(timers.tasks.size, 1)
  runner.stop()
  assert.equal(runner.getActive(), false)
  assert.equal(timers.tasks.size, 0)
  runner.update(false)
  runner.update(true, false)
  assert.equal(timers.tasks.size, 1)
  runner.dispose()
  assert.equal(runner.isDisposed(), true)
  assert.equal(timers.tasks.size, 0)
  runner.update(false)
  runner.update(true, false)
  assert.equal(timers.tasks.size, 0)

  const resolvedWindow = globalThis.window
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  }
  try {
    const runnerReduced = createCelebrationRunner({
      setTimeout: timers.setTimeout.bind(timers),
      clearTimeout: timers.clearTimeout.bind(timers),
    })
    runnerReduced.update(false)
    runnerReduced.update(true, true)
    assert.equal(runnerReduced.getActive(), false)
    assert.equal(timers.tasks.size, 0)
  } finally {
    if (resolvedWindow === undefined) delete globalThis.window
    else globalThis.window = resolvedWindow
  }
})

test('自绘样式与新增源码遵守语义 token、焦点、窄屏、减少动态与安全约束', () => {
  const css = readSource('src/openui/data.css')
  for (const forbidden of [
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(?:rgb|rgba|hsl|hsla|oklch|color-mix|var\(--dsw-static)/,
    /(?<![-\w])(?:white|black|transparent|currentColor)(?![-\w])/,
    /body\[data-ds-dark-theme\]/,
    /html\[data-ds-theme-source\]/,
  ]) {
    assert.equal(forbidden.test(css), false, `data.css must not contain ${forbidden}`)
  }
  const hoverIndex = css.indexOf('@media (hover: hover)')
  assert.ok(hoverIndex > 0)
  assert.equal(css.slice(0, hoverIndex).includes(':hover'), false)
  assert.match(css, /@media \(hover: hover\) \{\s*\.sbo-action:hover/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
  assert.match(css, /corner-shape: round/)
  assert.match(css, /overflow-x: auto/)
  assert.match(css, /max-width: 100%/)
  assert.match(css, /@container \(max-width: 520px\)/)
  assert.match(css, /focus-visible/)
  assert.match(css, /--dsw-alias-/)

  const sourceFiles = [
    'src/openui/data-renderers.js',
    'src/openui/drawing-renderers.js',
    'src/openui/chart.js',
    'src/openui/sanitize.js',
    'src/openui/html-sandbox.js',
  ]
  const combined = sourceFiles.map(readSource).join('\n')
  for (const forbidden of [
    'dangerouslySetInnerHTML', 'innerHTML', 'new Function', 'eval(',
    'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket',
    'localStorage', 'sessionStorage', 'body[data-ds-dark-theme]', 'html[data-ds-theme-source]',
  ]) {
    assert.equal(combined.includes(forbidden), false, `source must not contain ${forbidden}`)
  }
  for (const file of sourceFiles) {
    const source = readSource(file)
    for (const forbidden of [/#[0-9a-fA-F]{3,8}\b/, /\b(?:rgba?|hsla?|oklch)\(/, /\b(?:white|black|transparent|currentColor)\b/]) {
      assert.equal(forbidden.test(source), false, `${file} must not contain color literals ${forbidden}`)
    }
  }
  const dataCssImports = sourceFiles.map(readSource).join('\n')
  assert.equal(dataCssImports.includes("from './data.css'"), false)
  assert.equal(escapeMarkupAttr('a"b'), 'a&quot;b')
})
