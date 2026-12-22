import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Renderer } from '@openuidev/react-lang'
import { createOpenUiController } from '../packages/gen-ui-silicon-based/src/openui/controller.js'
import {
  configureOpenUiControls, configureOpenUiRenderers, getOpenUiRenderers,
} from '../packages/gen-ui-silicon-based/src/openui/components.js'
import { OPENUI_COMPONENT_NAMES } from '../packages/gen-ui-silicon-based/src/openui/catalog.js'
import { openUiLibrary } from '../packages/gen-ui-silicon-based/src/openui/library.js'
import { OPENUI_LIMITS } from '../packages/gen-ui-silicon-based/src/openui/limits.js'
import { inspectOpenUi } from '../packages/gen-ui-silicon-based/src/openui/validation.js'
import { PRIMITIVES_ID, primitivesStub } from './primitives-stub.mjs'

const requireFromHere = createRequire(import.meta.url)
const packageDir = fileURLToPath(new URL('../packages/gen-ui-silicon-based/', import.meta.url))
const realReact = requireFromHere('react')
const realJsxRuntime = requireFromHere('react/jsx-runtime')

const sourceFiles = [
  'src/openui/components.js',
  'src/openui/controls.js',
  'src/openui/validation.js',
  'src/openui/controller.js',
  'src/openui/fence.js',
]
const readSource = (file) => readFileSync(new URL(file, new URL('../packages/gen-ui-silicon-based/', import.meta.url)), 'utf8')

const fenceBundleSource = buildSync({
  absWorkingDir: packageDir,
  stdin: {
    contents: `export * from './src/openui/fence.js'
export { configureOpenUiControls, configureOpenUiRenderers } from './src/openui/components.js'
export * from './src/openui/renderers.js'
export { layoutStore } from './src/openui/manual.js'
export { LayoutAction, LayoutPanel } from './src/openui/manual-view.js'`,
    resolveDir: packageDir,
    loader: 'js',
  },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  external: [
    'react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives/client',
    '@openuidev/react-lang', 'zod/v4', 'marked', 'dompurify', 'katex', '@antv/g2', '@antv/g-svg',
  ],
  loader: { '.css': 'text', '.worker.js': 'text' },
  logLevel: 'silent',
}).outputFiles[0].text

function bundledFence(reactOverride) {
  const module = { exports: {} }
  const requireForBundle = (id) => {
    if (id === 'react' || id === 'react/jsx-runtime') return reactOverride ?? (id === 'react' ? realReact : realJsxRuntime)
    if (id === PRIMITIVES_ID) return primitivesStub
    return requireFromHere(id)
  }
  vm.runInNewContext(fenceBundleSource, {
    module,
    exports: module.exports,
    require: requireForBundle,
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    process,
  }, { filename: 'gen-ui-collect-openui-test.cjs' })
  return module.exports
}

function testControls(react = React) {
  const Tag = ({ tone, children }) => react.createElement('span', { 'data-test-tag': tone ?? 'outline' }, children)
  const Button = (props) => react.createElement('button', { type: 'button', ...props }, props.children)
  const Icon = (props) => react.createElement('i', { 'data-test-icon': String(props.size ?? '') })
  return { Tag, Button, icons: { check: Icon } }
}

// One real-React bundle instance feeds the whole file; the native catalog
// (schemas) resolves renderers through the same registry.
const realFence = bundledFence()
realFence.configureOpenUiControls(testControls(realReact))
configureOpenUiRenderers(realFence.openUiRenderers)

function nestedCode(levels) {
  let expr = 'Text("x")'
  for (let index = 0; index < levels; index++) expr = `Col([${expr}])`
  return `root = ${expr}`
}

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
      return { _default: defaultValue, Provider: Symbol('Provider') }
    },
    useContext(context) {
      return context?._default
    },
    useMemo: (factory) => factory(),
    useCallback: (callback) => callback,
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
    useSyncExternalStore(subscribe, getSnapshot) {
      active.subscriptions.push(subscribe)
      return getSnapshot()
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
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = find(item, predicate)
        if (found) return found
      }
      return null
    }
    if (predicate(node)) return node
    if (node.children) {
      const found = find(node.children, predicate)
      if (found) return found
    }
    if (node.props?.children) return find(node.props.children, predicate)
    return null
  }
  return { react, render, cleanup, find }
}

function fakeTimers() {
  const tasks = new Map()
  let sequence = 0
  return {
    tasks,
    timers: {
      setTimeout(fn, ms) {
        const id = ++sequence
        tasks.set(id, { fn, ms })
        return id
      },
      clearTimeout(id) {
        tasks.delete(id)
      },
    },
    run(id) {
      const task = tasks.get(id)
      tasks.delete(id)
      task?.fn()
    },
    runAll() {
      for (const [id, task] of [...tasks]) {
        tasks.delete(id)
        task.fn()
      }
    },
  }
}

test('OpenUI 程序校验覆盖空、语法、未知组件、未实现组件与资源限制', () => {
  assert.equal(inspectOpenUi('root = Col([Title("Hi", "lg"), Text("Hello")])').status, 'ok')
  assert.equal(inspectOpenUi('  ').status, 'empty')
  assert.equal(inspectOpenUi('root = Col([])').status, 'empty')
  assert.equal(inspectOpenUi('root = Col([Spacer()])').status, 'empty')
  assert.equal(inspectOpenUi('  '.repeat(10)).status, 'empty')
  assert.equal(inspectOpenUi('root = Col([Table(["A", "B"], [["1", "2"]])])').status, 'ok')
  assert.equal(inspectOpenUi('root = Col([SegmentedControl($mode, ["a", "b"])])').status, 'ok')
  assert.equal(inspectOpenUi('root = Col([RadioGroup($pick, ["a", "b"])])').status, 'ok')
  assert.equal(inspectOpenUi('root = Col([DatePicker($day)])').status, 'ok')

  assert.deepEqual(inspectOpenUi('a'.repeat(OPENUI_LIMITS.sourceChars + 1)), { status: 'limit', reason: 'sourceChars' })
  const tooMany = `root = Col([${Array.from({ length: OPENUI_LIMITS.components }, (_, i) => `Title("t${i}")`).join(', ')}])`
  assert.deepEqual(inspectOpenUi(tooMany), { status: 'limit', reason: 'components' })
  const allowed = `root = Col([${Array.from({ length: OPENUI_LIMITS.components - 1 }, (_, i) => `Title("t${i}")`).join(', ')}])`
  assert.equal(inspectOpenUi(allowed).status, 'ok')
  assert.equal(inspectOpenUi(nestedCode(OPENUI_LIMITS.depth - 1)).status, 'ok')
  assert.deepEqual(inspectOpenUi(nestedCode(OPENUI_LIMITS.depth)), { status: 'limit', reason: 'depth' })
  assert.deepEqual(inspectOpenUi(`root = Col([Text("${'a'.repeat(OPENUI_LIMITS.textChars + 1)}")])`), { status: 'limit', reason: 'textChars' })

  assert.equal(inspectOpenUi('root = Col([Unknown("x")])').reason, 'unknown-component')
  assert.equal(inspectOpenUi('root = Col([Title("x", "huge")])').reason, 'type-mismatch')
  assert.equal(inspectOpenUi('root = Col([Title()])').reason, 'missing-required')
  assert.equal(inspectOpenUi('root = Col([title])').reason, 'unresolved')
  assert.equal(inspectOpenUi('root = Col([Title("Hi")').reason, 'incomplete')
  assert.equal(inspectOpenUi('root = Col([Link("x", "https://example.com")])').status, 'ok')
  configureOpenUiRenderers(Object.fromEntries(
    OPENUI_COMPONENT_NAMES.filter((name) => name !== 'Link').map((name) => [name, () => null])))
  assert.deepEqual(inspectOpenUi('root = Col([Link("x", "https://example.com")])'), {
    status: 'unimplemented', reason: 'component:Link', component: 'Link',
  })
  configureOpenUiRenderers(null)
  assert.deepEqual(inspectOpenUi('root = Co', { streaming: true }), { status: 'pending', reason: 'no-root' })
  assert.equal(inspectOpenUi('root = Col([Title("Hi")])', { streaming: true }).status, 'ok')
})

test('流式控制器节流解析并在完成时立即判断最终错误', () => {
  const clock = { now: 1000 }
  const fake = fakeTimers()
  const calls = []
  const controller = createOpenUiController({
    code: 'a',
    streaming: true,
    throttleMs: 80,
    now: () => clock.now,
    setTimeout: fake.timers.setTimeout,
    clearTimeout: fake.timers.clearTimeout,
    inspect: (code, options) => {
      calls.push([code, options.streaming])
      return { status: 'pending', reason: 'no-root' }
    },
  })
  assert.deepEqual(calls, [['a', true]])
  clock.now = 1010
  controller.update('ab', true)
  controller.update('abc', true)
  assert.deepEqual(calls, [['a', true]])
  assert.equal(fake.tasks.size, 1)
  assert.equal([...fake.tasks.values()][0].ms, 70)
  fake.runAll()
  assert.deepEqual(calls, [['a', true], ['abc', true]])
  controller.update('abcd', false)
  assert.deepEqual(calls, [['a', true], ['abc', true], ['abcd', false]])
  assert.equal(fake.tasks.size, 0)
})

test('流式期间保留最后有效视图，完成失败后回退，卸载清理计时器与订阅', () => {
  const clock = { now: 1000 }
  const fake = fakeTimers()
  const inspect = (code, { streaming }) => {
    if (streaming && code === 'valid') return { status: 'ok' }
    if (streaming) return { status: 'pending', reason: 'no-root' }
    return { status: 'invalid', reason: 'parse-error' }
  }
  const controller = createOpenUiController({
    code: 'valid',
    streaming: true,
    throttleMs: 80,
    now: () => clock.now,
    setTimeout: fake.timers.setTimeout,
    clearTimeout: fake.timers.clearTimeout,
    inspect,
  })
  const notifications = []
  const unsubscribe = controller.subscribe(() => notifications.push(controller.getSnapshot()))
  assert.deepEqual(controller.getSnapshot(), { mode: 'rendered', code: 'valid', isStreaming: true, reason: null })
  clock.now = 1010
  controller.update('broken', true)
  assert.equal(fake.tasks.size, 1)
  fake.runAll()
  assert.equal(controller.getSnapshot().code, 'valid')
  assert.equal(controller.getSnapshot().mode, 'rendered')
  assert.equal(notifications.length, 0)
  controller.update('broken', false)
  assert.deepEqual(controller.getSnapshot(), { mode: 'fallback', code: null, isStreaming: false, reason: 'parse-error' })
  assert.equal(notifications.length, 1)
  unsubscribe()
  const listener = () => { throw new Error('disposed listener must not run') }
  controller.subscribe(listener)
  clock.now = 1010
  controller.update('valid', true)
  assert.equal(fake.tasks.size, 1)
  const pendingTimer = [...fake.tasks.values()][0]
  controller.dispose()
  assert.equal(fake.tasks.size, 0)
  pendingTimer.fn()
  assert.equal(controller.getSnapshot().mode, 'fallback')
})

test('未实现组件与超限在流式阶段也立即回退', () => {
  const registered = getOpenUiRenderers()
  configureOpenUiRenderers(Object.fromEntries(
    OPENUI_COMPONENT_NAMES.filter((name) => name !== 'Link').map((name) => [name, () => null])))
  try {
    const controller = createOpenUiController({
      code: 'root = Col([Link("x", "https://example.com")])',
      streaming: true,
    })
    assert.deepEqual(controller.getSnapshot(), {
      mode: 'fallback', code: null, isStreaming: false, reason: 'component:Link',
    })
  } finally {
    configureOpenUiRenderers(registered)
  }
  const limited = createOpenUiController({ code: nestedCode(OPENUI_LIMITS.depth), streaming: true })
  assert.deepEqual(limited.getSnapshot(), {
    mode: 'fallback', code: null, isStreaming: false, reason: 'depth',
  })
})

test('A 组 15 个组件通过真实 Renderer 静态渲染', () => {
  const code = `root = Col([title, row, grid, card, box, quote, list, Divider()])
title = Title("标题 <script>", "lg")
row = Row([Badge("Easy", "success", "check"), Caption("说明"), Spacer(), Label("标签")], 2)
grid = Grid([Text("**粗体** *斜体* \`code\` [链接](https://example.com)"), Text("坏链接 [x](javascript:alert(1))")], 2, null, 2)
card = Card([Text("卡片", "md", "muted", "semibold")], "soft", null, 3)
box = Box([Text("盒子")], "col", 1, 2, "info", "md", true)
quote = Quote("引用", "来源")
list = List([ListItem("第一", "描述", "1"), "第二"], "number", true)`
  let fetchCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => { fetchCalls += 1; throw new Error('no network') }
  let html
  try {
    html = renderToStaticMarkup(React.createElement(realFence.OpenUiFence, {
      code,
      children: React.createElement('pre', { className: 'native' }, 'raw'),
    }))
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(fetchCalls, 0)
  assert.match(html, /role="heading" aria-level="2" class="sbo-title sbo-title-lg"/)
  assert.match(html, /标题 &lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /class="sbo-row"/)
  assert.match(html, /data-test-tag="success"/)
  assert.match(html, /data-test-icon="12"/)
  assert.match(html, /class="sbo-spacer" aria-hidden="true"/)
  assert.match(html, /class="sbo-label">标签</)
  assert.match(html, /class="sbo-grid" data-sbo-grid="fixed"/)
  assert.match(html, /class="sbo-strong">粗体</)
  assert.match(html, /class="sbo-em">斜体</)
  assert.match(html, /class="sbo-inline-code">code</)
  assert.match(html, /<a class="sbo-link" href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">链接<\/a>/)
  assert.match(html, /坏链接 \[x\]\(javascript:alert\(1\)\)/)
  assert.match(html, /<section class="sbo-card sbo-card-soft sbo-flow"/)
  assert.match(html, /class="sbo-box sbo-col"/)
  assert.match(html, /background:var\(--dsw-alias-state-business-tertiary\)/)
  assert.match(html, /<blockquote class="sbo-quote">/)
  assert.match(html, /<cite class="sbo-quote-cite">来源<\/cite>/)
  assert.match(html, /<ol class="sbo-list sbo-list-marker-number sbo-list-timeline">/)
  assert.match(html, /class="sbo-list-chip">1</)
  assert.match(html, /class="sbo-list-desc">描述</)
  assert.match(html, /<hr class="sbo-divider"\/>/)
})

test('List 的 marker none 不隐藏 ListItem 自带的文字标记', () => {
  const html = renderToStaticMarkup(React.createElement(realFence.OpenUiFence, {
    code: 'root = Col([List([ListItem("需求确认", "第一步", "12-01"), ListItem("验收通过", "第三步", "12-20")], "none", true), List(["纯文本"], "none")])',
    children: React.createElement('pre', { className: 'native' }, 'raw'),
  }))
  assert.match(html, /<ul class="sbo-list sbo-list-marker-item sbo-list-timeline sbo-list-wide">/)
  assert.match(html, /<span class="sbo-list-marker sbo-list-marker-text">12-01<\/span>/)
  assert.match(html, /<ul class="sbo-list sbo-list-marker-none">/)
})

test('Badge 复用官方 Tag 的 tone 映射并只接受白名单图标', () => {
  const tones = []
  const icons = []
  realFence.configureOpenUiControls({
    Tag: ({ tone, children }) => {
      tones.push(tone)
      return React.createElement('span', { 'data-tone': tone }, children)
    },
    Button: () => null,
    icons: {
      check: () => { icons.push('check'); return React.createElement('i', { 'data-icon': 'check' }) },
    },
  })
  const render = (color, icon) => renderToStaticMarkup(React.createElement(realFence.OpenUiFence, {
    code: `root = Col([Badge("标签", ${color ? `"${color}"` : 'null'}${icon ? `, "${icon}"` : ''})])`,
    children: React.createElement('pre', { className: 'native' }, 'raw'),
  }))
  const info = render('info', 'check')
  assert.match(info, /data-tone="info"/)
  assert.match(info, /data-icon="check"/)
  render('purple')
  render('pink')
  assert.deepEqual(tones, ['info', 'neutral', 'neutral'])
  assert.deepEqual(icons, ['check'])
  const unusual = render(null, 'constructor')
  assert.match(unusual, /data-tone="neutral"/)
  assert.doesNotMatch(unusual, /data-icon="constructor"/)
  const unknown = render(null, 'not-an-icon')
  assert.doesNotMatch(unknown, /<i /)
  realFence.configureOpenUiControls(testControls(realReact))
})

test('fence 空代码、流式无根、非法、未实现与超限程序回退原生 children', () => {
  const fence = bundledFence()
  fence.configureOpenUiControls(testControls(realReact))
  const children = React.createElement('pre', { className: 'native' }, 'raw')
  const render = (props) => renderToStaticMarkup(React.createElement(fence.OpenUiFence, { children, ...props }))
  assert.match(render({ code: '  ' }), /^<pre class="native">raw<\/pre>$/)
  assert.match(render({ code: 'root = Col([Ti', streaming: true }), /^<pre class="native">raw<\/pre>$/)
  assert.match(render({ code: 'root = Col([Title()])' }), /^<pre class="native">raw<\/pre>$/)
  assert.match(render({ code: 'root = Col([Unknown("x")])' }), /^<pre class="native">raw<\/pre>$/)
  fence.configureOpenUiRenderers(Object.fromEntries(
    OPENUI_COMPONENT_NAMES.filter((name) => name !== 'Link').map((name) => [name, () => null])))
  assert.match(render({ code: 'root = Col([Link("x", "https://example.com")])' }), /^<pre class="native">raw<\/pre>$/)
  fence.configureOpenUiRenderers(fence.openUiRenderers)
  assert.match(render({ code: nestedCode(OPENUI_LIMITS.depth) }), /^<pre class="native">raw<\/pre>$/)
  assert.match(render({ code: `root = Col([Text("${'a'.repeat(OPENUI_LIMITS.textChars + 1)}")])` }), /^<pre class="native">raw<\/pre>$/)
  const valid = render({ code: 'root = Col([Title("Hi")])' })
  assert.match(valid, /class="sbo-shell"/)
  assert.match(valid, /class="sbo-title sbo-title-md">Hi</)
  const streaming = render({ code: 'root = Col([Title("Hi")])', streaming: true })
  assert.match(streaming, /class="sbo-shell"/)
})

test('原文切换返回 props.children 且再次点击恢复渲染视图', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  const Button = (props) => fake.react.createElement('button', props)
  fence.configureOpenUiControls({
    Tag: ({ children }) => fake.react.createElement('span', null, children),
    Button,
    icons: { check: () => fake.react.createElement('i', null) },
  })
  const native = { native: true }
  const boundary = fence.OpenUiFence({
    code: 'root = Col([Title("Hi")])',
    children: native,
  })
  const boundaryInstance = new boundary.type(boundary.props)
  const block = boundaryInstance.render()
  const first = fake.render(block.type, block.props)
  const button = fake.find(first.output, (node) => node.type === Button)
  assert.ok(button)
  assert.equal(button.props.children, 'View source')
  assert.equal(button.props['aria-pressed'], false)
  button.props.onClick()
  const second = fake.render(block.type, block.props, first.instance)
  const renderedChildren = second.output.props.children
  assert.equal(renderedChildren[1], native)
  // No frame: the shell only wraps the content and a trailing source toggle.
  assert.equal(renderedChildren.length, 3)
  assert.equal(renderedChildren[2].props.className, 'sbo-toggle')
  const secondButton = fake.find(second.output, (node) => node.type === Button)
  assert.equal(secondButton.props.children, 'View rendered')
  assert.equal(secondButton.props['aria-pressed'], true)
  secondButton.props.onClick()
  const third = fake.render(block.type, block.props, first.instance)
  const body = third.output.props.children[1]
  assert.notEqual(body, native)
  assert.equal(body.type, 'div')
  assert.equal(body.props.className, 'sbo-render')
  const styleElement = fake.find(first.output, (node) => node.type === 'style')
  assert.ok(styleElement?.props?.children?.includes('prefers-reduced-motion'))
})

test('@ToAssistant 填入草稿成功后显示自动消失的 Toast，填入失败不显示', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  fence.configureOpenUiControls(testControls(fake.react))
  const native = { native: true }
  const drafts = []
  let accepted = true
  const boundary = fence.OpenUiFence({
    code: 'root = Col([Button("Ask")])',
    children: native,
    fillDraft: (text) => { drafts.push(text); return accepted },
    t: (key) => `<${key}>`,
  })
  const block = new boundary.type(boundary.props).render()
  const first = fake.render(block.type, block.props)
  const isToast = (node) => node.type?.displayName === 'Toast'
  const renderer = fake.find(first.output, (node) => typeof node.props?.onAction === 'function')
  assert.ok(renderer)
  assert.equal(fake.find(first.output, isToast), null)

  renderer.props.onAction({ type: 'continue_conversation', message: 'Hello' })
  assert.deepEqual(drafts, ['Hello'])
  const second = fake.render(block.type, block.props, first.instance)
  const toast = fake.find(second.output, isToast)
  assert.ok(toast)
  assert.equal(toast.props.text, '<draftFilled>')
  assert.equal(toast.props.tone, 'success')
  toast.props.onDone()
  const third = fake.render(block.type, block.props, first.instance)
  assert.equal(fake.find(third.output, isToast), null)

  accepted = false
  const rejectedButton = fake.find(third.output, (node) => typeof node.props?.onAction === 'function')
  rejectedButton.props.onAction({ type: 'continue_conversation', message: 'Again' })
  const fourth = fake.render(block.type, block.props, first.instance)
  assert.equal(fake.find(fourth.output, isToast), null)
})

test('错误边界只替换当前块，Renderer 运行错误回退原生 children', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  fence.configureOpenUiControls(testControls(fake.react))
  const native = { native: true }
  const boundary = new fence.OpenUiErrorBoundary({
    code: 'a', streaming: false, fallback: native, children: { block: true },
  })
  assert.equal(boundary.render().block, true)
  boundary.state = fence.OpenUiErrorBoundary.getDerivedStateFromError(new Error('boom'))
  assert.equal(boundary.render(), native)
  boundary.componentDidUpdate({ code: 'a', streaming: false })
  assert.equal(boundary.state.failed, true)
  boundary.componentDidUpdate({ code: 'b', streaming: false })
  assert.equal(boundary.state.failed, false)

  const validBoundary = fence.OpenUiFence({ code: 'root = Col([Title("Hi")])', children: native })
  const boundaryInstance = new validBoundary.type(validBoundary.props)
  const block = boundaryInstance.render()
  const first = fake.render(block.type, block.props)
  const renderer = fake.find(first.output, (node) => node.props?.publishObservability === false)
  assert.ok(renderer)
  renderer.props.onError([{ severity: 'warning', code: 'warning' }])
  const stillRendered = fake.render(block.type, block.props, first.instance)
  assert.notEqual(stillRendered.output, native)
  renderer.props.onError([{ severity: 'error', code: 'render-error', source: 'runtime' }])
  const afterError = fake.render(block.type, block.props, first.instance)
  assert.equal(afterError.output, native)
})

test('多个 OpenUI 块相互隔离，有效块不受非法块影响', () => {
  const fence = bundledFence()
  fence.configureOpenUiControls(testControls(realReact))
  const children = React.createElement('pre', { className: 'native' }, 'raw')
  const html = renderToStaticMarkup(React.createElement('div', null,
    React.createElement(fence.OpenUiFence, { code: 'root = Col([Title()])', children }),
    React.createElement(fence.OpenUiFence, { code: 'root = Col([Title("可用")])', children }),
    React.createElement(fence.OpenUiFence, { code: 'root = Col([Unknown("x")])', children })))
  assert.match(html, /<pre class="native">raw<\/pre>/)
  assert.match(html, /class="sbo-shell"/)
  assert.match(html, /class="sbo-title sbo-title-md">可用</)
})

test('手动排版入口按开关与消息渲染，排版视图按回合显示已完成条目并可收起', () => {
  const renderAction = (enabled, entries) => renderToStaticMarkup(React.createElement(realFence.LayoutAction, {
    sessionId: 'session-1', messageId: 'm1', t: (key) => key,
    useEnabled: () => enabled,
    eventSource: { getSnapshot: () => ({ entries }), subscribe: () => () => {} },
    startLayout: async () => ({ status: 'done' }), notify() {},
  }))
  const entries = [{ type: 'event', event: { type: 'assistant/message', data: { turn: 2, message: { id: 'm1', content: [{ type: 'text', text: '原文' }] } } } }]
  assert.equal(renderAction(false, entries), '')
  assert.equal(renderAction(true, []), '')
  const action = renderAction(true, entries)
  assert.match(action, /class="sbm-action"/)
  assert.match(action, /aria-label="layoutAction"/)
  // The action row is rendered before any layout panel exists, so the button
  // must carry its own action-row styles and sit after the branch button.
  assert.match(action, /\.sbm-action\[data-layout-action\]/)
  assert.match(action, /order: 1;/)
  assert.match(action, /\[data-clock='end'\]:has\(\[data-layout-action\]\) > span:last-child/)
  assert.match(action, /data-layout-action=""/)
  const withText = (text) => [{
    type: 'event',
    event: { type: 'assistant/message', data: { turn: 2, message: { id: 'm1', content: [{ type: 'text', text }] } } },
  }]
  // A reply that already renders OpenUI keeps the button in its active state.
  const openUiAction = renderAction(true, withText('```openui\nroot = Col([Title("Hi")])\n```'))
  assert.match(openUiAction, /sbm-action/)
  assert.match(openUiAction, /aria-pressed="true"/)
  // An invalid OpenUI block stays an inactive repair entry.
  const invalidAction = renderAction(true, withText('```openui\nroot = Col([Unknown("x")])\n```'))
  assert.match(invalidAction, /sbm-action/)
  assert.doesNotMatch(invalidAction, /aria-pressed="true"/)
  const markdownAction = renderAction(true, withText('普通 Markdown 长回复'))
  assert.match(markdownAction, /sbm-action/)
  assert.doesNotMatch(markdownAction, /aria-pressed="true"/)

  const key = realFence.layoutStore.keyOf('session-1', 2)
  const renderPanel = (turn) => renderToStaticMarkup(React.createElement(realFence.LayoutPanel, {
    sessionId: 'session-1', turn, t: (key) => key, useTheme: () => 'dark',
    fillDraft() {}, openUrl() {}, notify() {},
  }))
  try {
    assert.equal(renderPanel({ turn: 2 }), '')
    realFence.layoutStore.begin(key, { hash: 'h', controller: new AbortController() })
    realFence.layoutStore.complete(key, '排版后的内容')
    // The tail owner passes the timeline turn object, not the bare number.
    const open = renderPanel({ turn: 2 })
    assert.match(open, /class="sbm-panel"/)
    assert.match(open, /layoutTitle/)
    assert.match(open, /排版后的内容/)
    realFence.layoutStore.toggle(key)
    assert.equal(renderPanel({ turn: 2 }), '')
  } finally {
    realFence.layoutStore.clear()
  }
})

test('已激活的排版按钮点击后切换原文视图，而不是再次发起排版', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  const code = 'root = Col([Title("Hi")])'
  const entries = [{
    type: 'event',
    event: {
      type: 'assistant/message',
      data: { turn: 2, message: { id: 'm1', content: [{ type: 'text', text: `\`\`\`openui\n${code}\n\`\`\`` }] } },
    },
  }]
  let calls = 0
  const rendered = fake.render(fence.LayoutAction, {
    sessionId: 'session-1', messageId: 'm1', t: (key) => key, useEnabled: () => true,
    eventSource: { getSnapshot: () => ({ entries }), subscribe: () => () => {} },
    startLayout: () => { calls += 1; return Promise.resolve({ status: 'done' }) }, notify() {},
  })
  const action = fake.find(rendered.output, (node) => typeof node.type === 'function')
  assert.ok(action)
  const control = fake.render(action.type, action.props)
  const findButton = (output) => fake.find(output, (node) => (
    node.type === 'button' && ['openuiSource', 'openuiView'].includes(node.props?.['aria-label'])
  ))
  let button = findButton(control.output)
  assert.ok(button)
  assert.equal(button.props['aria-label'], 'openuiSource')
  assert.equal(button.props['aria-pressed'], true)
  button.props.onClick()
  assert.equal(calls, 0)
  assert.equal(fence.isOpenUiSourceView('session-1', code), true)
  const second = fake.render(action.type, action.props, control.instance)
  button = findButton(second.output)
  assert.equal(button.props['aria-label'], 'openuiView')
  assert.equal(button.props['aria-pressed'], undefined)

  // OpenUiBlock reads the same shared source-view state.
  const native = { native: true }
  const boundary = fence.OpenUiFence({ code, sessionId: 'session-1', children: native })
  const block = new boundary.type(boundary.props).render()
  const view = fake.render(block.type, block.props)
  assert.equal(view.output.props.children.includes(native), true)

  button.props.onClick()
  assert.equal(fence.isOpenUiSourceView('session-1', code), false)
  assert.equal(calls, 0)
  fence.setOpenUiSourceView('session-1', code, false)
})

test('排版面板的关闭按钮用回合序号收起条目', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  const key = fence.layoutStore.keyOf('session-1', 2)
  try {
    fence.layoutStore.begin(key, { hash: 'h', controller: new AbortController() })
    fence.layoutStore.complete(key, '排版后的内容')
    const props = {
      sessionId: 'session-1', turn: { turn: 2 }, t: (key) => key, useTheme: () => 'dark',
      fillDraft() {}, openUrl() {}, notify() {},
    }
    const panel = fake.render(fence.LayoutPanel, props)
    const view = fake.render(panel.output.type, panel.output.props)
    const close = fake.find(view.output, (node) => node.type === 'button' && node.props?.title === 'layoutHide')
    assert.ok(close, 'close button must render')
    close.props.onClick()
    assert.equal(fence.layoutStore.read(key)?.open, false)
    assert.equal(fake.render(fence.LayoutPanel, props, panel.instance).output, null)
  } finally {
    fence.layoutStore.clear()
  }
})

test('排版操作卸载时中止进行中的请求', () => {
  const fake = createFakeReact()
  const fence = bundledFence(fake.react)
  const entries = [{
    type: 'event',
    event: { type: 'assistant/message', data: { turn: 2, message: { id: 'm1', content: [{ type: 'text', text: '原文' }] } } },
  }]
  let captured = null
  const rendered = fake.render(fence.LayoutAction, {
    sessionId: 'session-1', messageId: 'm1', t: (key) => key, useEnabled: () => true,
    eventSource: { getSnapshot: () => ({ entries }), subscribe: () => () => {} },
    startLayout: (input) => { captured = input.signal; return new Promise(() => {}) },
    notify() {},
  })
  const action = fake.find(rendered.output, (node) => typeof node.type === 'function')
  assert.ok(action)
  const control = fake.render(action.type, action.props)
  const button = fake.find(control.output, (node) => node.type === 'button' && node.props?.['aria-label'] === 'layoutAction')
  assert.ok(button)
  button.props.onClick()
  assert.ok(captured)
  assert.equal(captured.aborted, false)
  fake.cleanup(control.instance)
  assert.equal(captured.aborted, true)
})

test('自绘样式与源码遵守语义 token、焦点、窄屏和减少动态效果约束', () => {
  const cssFiles = ['openui.css', 'interactive.css', 'data.css', 'manual.css']
  for (const file of cssFiles) {
    const css = readSource(`src/openui/${file}`)
    for (const forbidden of [
      /#[0-9a-fA-F]{3,8}\b/,
      /\b(?:rgb|rgba|hsl|hsla|oklch|color-mix|var\(--dsw-static)/,
      /(?<![-\w])(?:white|black|transparent|currentColor)(?![-\w])/,
      /body\[data-ds-dark-theme\]/,
      /html\[data-ds-theme-source\]/,
    ]) {
      assert.equal(forbidden.test(css), false, `${file} must not contain ${forbidden}`)
    }
    assert.match(css, /--dsw-alias-/, `${file} semantic tokens`)
    for (const hover of css.matchAll(/\.([\w-]+)(?:\[[^\]]+\])?:hover/g)) {
      assert.ok(css.lastIndexOf('@media (hover: hover)', hover.index) !== -1, `${file} ${hover[0]} outside hover media`)
    }
  }
  const css = readSource('src/openui/openui.css')
  assert.equal((css.match(/:hover/g) ?? []).length, 1)
  assert.match(css, /@media \(hover: hover\) \{\s*\.sbo-link:hover/)
  assert.match(css, /container-type: inline-size/)
  assert.match(css, /@container \(max-width: 520px\)/)
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(css, /corner-shape: round/)
  assert.match(readSource('src/openui/manual.css'), /prefers-reduced-motion: reduce/)
  assert.match(readSource('src/openui/manual.css'), /:focus-visible/)

  const combined = [
    ...sourceFiles,
    'src/openui/actions.js', 'src/openui/interactive-renderers.js', 'src/openui/data-renderers.js',
    'src/openui/drawing-renderers.js', 'src/openui/chart.js', 'src/openui/sanitize.js', 'src/openui/html-sandbox.js',
    'src/openui/manual.js', 'src/openui/manual-view.js', 'src/openui/renderers.js',
  ].map(readSource).join('\n')
  for (const forbidden of [
    'dangerouslySetInnerHTML', 'innerHTML', 'new Function', 'eval(',
    'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket',
    'localStorage', 'sessionStorage', 'body[data-ds-dark-theme]', 'html[data-ds-theme-source]',
  ]) {
    assert.equal(combined.includes(forbidden), false, `source must not contain ${forbidden}`)
  }
  const controlsSource = readSource('src/openui/controls.js')
  assert.match(controlsSource, /from '@deepseek-ai\/dsh-client-ui-primitives\/client'/)
  assert.match(controlsSource, /\bTag\b/)
  assert.match(controlsSource, /\bButton\b/)

  const block = (file, selector) => {
    const css = readSource(`src/openui/${file}`)
    let start = css.indexOf(`\n${selector}`)
    while (start !== -1 && ![',', ' '].includes(css[start + selector.length + 1])) {
      start = css.indexOf(`\n${selector}`, start + 1)
    }
    assert.notEqual(start, -1, `${file} has no ${selector} rule`)
    const open = css.indexOf('{', start)
    return css.slice(open, css.indexOf('}', open))
  }
  // The transcript's `.markdown p`/`li`/`hr`/`blockquote` rules outrank single
  // classes, so block margins are reset under `.sbo-render`.
  for (const [file, selector, property] of [
    ['openui.css', '.sbo-render .sbo-text', 'margin: 0'],
    ['openui.css', '.sbo-render .sbo-caption', 'margin: 0'],
    ['openui.css', '.sbo-render .sbo-quote', 'margin: 0'],
    ['openui.css', '.sbo-render .sbo-quote', 'border: 0'],
    ['openui.css', '.sbo-render .sbo-divider', 'margin: 0'],
    ['openui.css', '.sbo-render .sbo-list', 'padding: 0'],
    ['openui.css', '.sbo-render .sbo-list-row:not(:first-child)', 'margin-top: 0'],
    ['interactive.css', '.sbo-render .sbo-i-md-heading', 'margin: 0'],
    ['interactive.css', '.sbo-render .sbo-i-md-h1', 'font-size: 22px'],
    ['interactive.css', '.sbo-render .sbo-i-md-paragraph', 'margin: 0'],
    ['interactive.css', '.sbo-render .sbo-i-md-pre', 'margin: 0'],
    ['interactive.css', '.sbo-render .sbo-i-md-quote', 'margin: 0'],
    ['interactive.css', '.sbo-render .sbo-i-md-list', 'padding-inline-start: 1.4em'],
    ['interactive.css', '.sbo-render .sbo-i-md-hr', 'margin: 0'],
    ['interactive.css', '.sbo-render .sbo-i-code-pre', 'margin: 0'],
    ['data.css', '.sbo-render .sbo-html-fallback-title', 'margin: 0'],
    ['data.css', '.sbo-render .sbo-html-source', 'margin: 0'],
  ]) {
    assert.ok(block(file, selector).includes(`${property};`), `${file} ${selector} must set ${property}`)
  }
  // A hidden marker leaves the body as the first grid item, so a marker-less
  // list must not reserve the marker column.
  assert.match(block('openui.css', '.sbo-list-marker-none .sbo-list-row'), /grid-template-columns: minmax\(0, 1fr\)/)
  const catalogSource = readSource('src/openui/catalog.js')
  assert.match(catalogSource, /has no renderer/)
  const fenceSource = readSource('src/openui/fence.js')
  assert.match(fenceSource, /className: 'sbo-shell'/)
  assert.match(fenceSource, /props\.children/)
  // Filling the draft confirms with the self-dismissing official Toast, not the
  // host's persistent info bar.
  assert.match(fenceSource, /if \(fillDraft\(message, meta\) === false\) return/)
  assert.match(fenceSource, /h\(Toast, \{\s*key: draftToast,\s*text: label\('draftFilled'\),\s*tone: 'success',/)
  assert.doesNotMatch(readSource('src/main.js'), /input\.notify\('info'/)
})
