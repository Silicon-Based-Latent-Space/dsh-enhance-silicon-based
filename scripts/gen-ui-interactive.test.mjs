import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as realReactLang from '@openuidev/react-lang'
import { Renderer, createLibrary } from '@openuidev/react-lang'
import { openUiComponents, OPENUI_COMPONENT_GROUPS } from '../packages/gen-ui-silicon-based/src/openui/catalog.js'
import { configureOpenUiRenderers } from '../packages/gen-ui-silicon-based/src/openui/components.js'
import * as actions from '../packages/gen-ui-silicon-based/src/openui/actions.js'
import { PRIMITIVES_ID } from './primitives-stub.mjs'

const requireFromHere = createRequire(import.meta.url)
const realJsxRuntime = requireFromHere('react/jsx-runtime')
const packageDir = fileURLToPath(new URL('../packages/gen-ui-silicon-based/', import.meta.url))

const EXPECTED_COMPONENTS = [
  'Link', 'Markdown', 'Code', 'Math',
  'Button', 'IconButton', 'Pressable', 'Input', 'TextArea', 'Select', 'SegmentedControl', 'Slider',
  'Checkbox', 'RadioGroup', 'DatePicker', 'Timer', 'Form',
  'Carousel', 'Popover', 'Flashcard',
]

const bundleSource = buildSync({
  absWorkingDir: packageDir,
  stdin: {
    contents: `export * from './src/openui/interactive-renderers.js'\nexport * as actions from './src/openui/actions.js'\nexport * from './src/openui/renderers.js'`,
    resolveDir: packageDir,
    loader: 'js',
  },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  external: [
    'react', 'react/jsx-runtime', '@openuidev/react-lang',
    '@deepseek-ai/dsh-client-ui-primitives/client', 'marked', 'dompurify', 'katex',
  ],
  loader: { '.css': 'text' },
  logLevel: 'silent',
}).outputFiles[0].text

function loadBundle({ react = React, reactLang = realReactLang, controls = createControls(react), sandbox = {} } = {}) {
  const module = { exports: {} }
  const requireForBundle = (id) => {
    if (id === 'react') return react
    if (id === 'react/jsx-runtime') return realJsxRuntime
    if (id === '@openuidev/react-lang') return reactLang
    if (id === PRIMITIVES_ID) return controls
    return requireFromHere(id)
  }
  const context = vm.createContext({
    module,
    exports: module.exports,
    require: requireForBundle,
    console,
    URL,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...sandbox,
  })
  vm.runInContext(bundleSource, context, { filename: 'gen-ui-interactive-test.cjs' })
  return module.exports
}

function createControls(react) {
  const h = react.createElement
  function Button(props) {
    const { variant, size, icon, children, ...rest } = props
    return h('button', { type: 'button', 'data-control': 'Button', 'data-variant': variant, 'data-size': size, ...rest }, icon ?? null, children ?? null)
  }
  Button.displayName = 'Button'
  function Input(props) {
    return h('input', { 'data-control': 'Input', ...props })
  }
  Input.displayName = 'Input'
  function Checkbox(props) {
    return h('button', {
      type: 'button',
      'data-control': 'Checkbox',
      role: 'checkbox',
      'aria-checked': props.checked,
      className: props.className,
      title: props.title,
      onClick: () => props.onChange(!props.checked),
    }, props.label)
  }
  Checkbox.displayName = 'Checkbox'
  function SegmentedControl(props) {
    return h('div', { role: 'tablist', 'aria-label': props.label, 'data-control': 'SegmentedControl' },
      props.options.map((option) => h('button', {
        key: option.value,
        type: 'button',
        role: 'tab',
        'aria-selected': option.value === props.value,
        onClick: () => props.onChange(option.value),
      }, option.label)))
  }
  SegmentedControl.displayName = 'SegmentedControl'
  function Menu(props) {
    return h('span', { 'data-control': 'Menu' },
      props.anchor,
      props.open ? h('div', { role: 'menu' }, props.items.map((item) => h('button', {
        key: item.id,
        type: 'button',
        role: 'menuitem',
        'data-selected': String(item.id === props.selectedId),
        onClick: () => props.onSelect?.(item.id),
      }, item.label))) : null)
  }
  Menu.displayName = 'Menu'
  function Pill(props) {
    const { active, children, ...rest } = props
    return h('button', { type: 'button', 'data-control': 'Pill', 'data-active': String(Boolean(active)), ...rest }, children)
  }
  Pill.displayName = 'Pill'
  function Icon(props) {
    return h('svg', { 'data-icon': String(props['data-icon'] ?? props.size ?? ''), width: props.size, height: props.size })
  }
  const known = { Button, Input, Checkbox, SegmentedControl, Menu, Pill }
  return new Proxy(known, {
    get: (target, key) => {
      if (key === '__esModule') return true
      if (key in target) return target[key]
      return Icon
    },
  })
}

const realBundle = loadBundle({ react: React, reactLang: realReactLang, controls: createControls(React) })
// The native catalog (schemas) resolves renderers through this registry.
configureOpenUiRenderers(realBundle.openUiRenderers)

function buildTestLibrary(renderers) {
  const components = openUiComponents.map((entry) => (
    Object.prototype.hasOwnProperty.call(renderers, entry.name)
      ? { ...entry, component: renderers[entry.name] }
      : entry
  ))
  return createLibrary({ root: 'Col', components, componentGroups: OPENUI_COMPONENT_GROUPS })
}

test('导出恰好覆盖 20 个交互 renderer 且新增样式遵守语义 token 与可访问性约束', () => {
  const renderers = realBundle.openUiInteractiveRenderers
  assert.deepEqual(Object.keys(renderers).sort(), [...EXPECTED_COMPONENTS].sort())
  for (const name of EXPECTED_COMPONENTS) assert.equal(typeof renderers[name], 'function', name)
  const css = realBundle.openUiInteractiveCss
  assert.equal(typeof css, 'string')
  assert.match(css, /\.sbo-i-/)
  assert.match(css, /--dsw-alias-/)
  assert.match(css, /focus-visible/)
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(css, /corner-shape: round/)
  assert.match(css, /@media \(hover: hover\)/)
  for (const forbidden of [
    /#[0-9a-fA-F]{3,8}\b/,
    /\b(?:rgb|rgba|hsl|hsla|oklch|color-mix|var\(--dsw-static)/,
    /(?<![-\w])(?:white|black|transparent|currentColor)(?![-\w])/,
    /body\[data-ds-dark-theme\]/,
    /html\[data-ds-theme-source\]/,
  ]) {
    assert.equal(forbidden.test(css), false, `interactive.css must not contain ${forbidden}`)
  }
  const withoutHoverMedia = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, '')
  assert.equal(withoutHoverMedia.includes(':hover'), false, 'all :hover rules must stay inside @media (hover: hover)')
})

test('Action 白名单仅允许 @Set、@Reset、@ToAssistant、@OpenUrl 并拒绝其他 Action', () => {
  assert.deepEqual([...actions.OPENUI_ALLOWED_ACTIONS], ['@Set', '@Reset', '@ToAssistant', '@OpenUrl'])
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'set', target: '$x', value: 1 }] }).ok, true)
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'reset', targets: ['$x'] }] }).ok, true)
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'continue_conversation', message: 'Hi' }] }).ok, true)
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'open_url', url: 'https://example.com' }] }).ok, true)
  assert.equal(actions.validateOpenUiAction({ type: '@Set', target: '$x', value: 1 }).ok, true)
  assert.equal(actions.validateOpenUiAction({ type: '@Reset', targets: ['$x'] }).ok, true)
  assert.equal(actions.validateOpenUiAction({ type: '@ToAssistant', message: 'Hi' }).ok, true)
  assert.equal(actions.validateOpenUiAction({ type: '@OpenUrl', url: 'http://example.com' }).ok, true)

  const denied = [
    { steps: [{ type: 'run', statementId: 'q', refType: 'query' }] },
    { steps: [{ type: 'custom_action', name: 'deleteEverything', params: {} }] },
    { type: '@Run', statementId: 'm', refType: 'mutation' },
    { type: 'run' },
    { type: 'mutation' },
    { type: 'query' },
    { type: 'tool_call' },
    { steps: [{ type: 'continue_conversation', message: 'ok' }, { type: 'run', statementId: 'q', refType: 'query' }] },
    { steps: [{ type: 'open_url', url: 'javascript:alert(1)' }] },
    { steps: [{ type: 'open_url', url: 'data:text/html,<script>alert(1)</script>' }] },
    { steps: [{ type: 'set', target: '', value: 1 }] },
    { steps: [{ type: 'reset', targets: [] }] },
  ]
  for (const input of denied) {
    const result = actions.validateOpenUiAction(input)
    assert.equal(result.ok, false, JSON.stringify(input))
    assert.deepEqual(result.steps, [])
  }
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'run', statementId: 'q', refType: 'query' }] }).reason, 'forbidden-action')
  assert.equal(actions.validateOpenUiAction({ steps: [{ type: 'open_url', url: 'javascript:alert(1)' }] }).reason, 'invalid-url')

  for (const allowed of ['https://example.com/a?b=1', 'http://localhost:3000/x']) {
    assert.equal(actions.isAllowedOpenUiUrl(allowed), true, allowed)
  }
  for (const forbidden of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.example/x', 'https://', 'https://example.com/a b', 'ftp://example.com']) {
    assert.equal(actions.isAllowedOpenUiUrl(forbidden), false, forbidden)
  }
})

test('Action 处理函数写入本地状态、填草稿不发送、OpenUrl 需要点击并带 noopener/noreferrer', () => {
  const drafts = []
  const opened = []
  const sets = []
  const resets = []
  const handler = actions.createOpenUiActionHandler({
    fillDraft: (text, meta) => drafts.push([text, meta]),
    openUrl: (url) => opened.push(url),
    setState: (target, value) => sets.push([target, value]),
    resetState: (targets) => resets.push(targets),
  })
  assert.equal('send' in handler, false)
  assert.equal('sendMessage' in handler, false)

  let result = handler.handle({
    steps: [
      { type: 'set', target: '$x', value: 2 },
      { type: 'reset', targets: ['$x'] },
      { type: 'continue_conversation', message: 'Hello', context: { order: 42 } },
    ],
  })
  assert.equal(result.ok, true)
  assert.deepEqual(sets, [['$x', 2]])
  assert.deepEqual(resets, [['$x']])
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0][0], 'Hello')
  assert.deepEqual(drafts[0][1].context, { order: 42 })
  assert.equal(result.results.at(-1).drafted, true)

  result = handler.handle({ steps: [{ type: 'open_url', url: 'https://example.com' }] })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'user-gesture-required')
  assert.equal(opened.length, 0)

  result = handler.handle({ steps: [{ type: 'open_url', url: 'https://example.com' }] }, { userInitiated: true })
  assert.equal(result.ok, true)
  assert.equal(opened.length, 1)
  assert.equal(opened[0], 'https://example.com')

  result = handler.onAction({
    type: 'continue_conversation',
    params: { context: { id: 7 } },
    humanFriendlyMessage: 'Draft me',
    formState: { form: { name: { value: 'Ada' } } },
    formName: 'form',
  })
  assert.equal(result.ok, true)
  assert.equal(drafts.at(-1)[0], 'Draft me')
  assert.equal(drafts.at(-1)[1].formName, 'form')
  assert.deepEqual(drafts.at(-1)[1].formState, { form: { name: { value: 'Ada' } } })

  result = handler.onAction({ type: 'open_url', params: { url: 'https://example.org/path' }, humanFriendlyMessage: '' })
  assert.equal(result.ok, true)
  assert.equal(opened.at(-1), 'https://example.org/path')

  result = handler.onAction({ type: 'open_url', params: { url: 'javascript:alert(1)' } })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid-url')
  const openedBefore = opened.length
  const draftsBefore = drafts.length
  result = handler.handle({ steps: [{ type: 'continue_conversation', message: 'blocked' }, { type: 'run', statementId: 'q', refType: 'query' }] })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'forbidden-action')
  assert.equal(drafts.length, draftsBefore)
  assert.equal(opened.length, openedBefore)

  let call = null
  const fakeWindow = { open(...args) { call = args; return { opener: {} } } }
  assert.equal(actions.openExternalUrl('https://example.com', fakeWindow), true)
  assert.deepEqual(call.slice(0, 3), ['https://example.com', '_blank', 'noopener,noreferrer'])
  assert.equal(actions.openExternalUrl('javascript:alert(1)', fakeWindow), false)

  // The handler's callback contract is URL-only, so the production wiring
  // (openUrl: openExternalUrl) must reach the window opener.
  call = null
  const wired = actions.createOpenUiActionHandler({
    openUrl: (url) => actions.openExternalUrl(url, fakeWindow),
  })
  const wiredResult = wired.onAction({ type: 'open_url', params: { url: 'https://example.org/wired' } })
  assert.equal(wiredResult.ok, true)
  assert.deepEqual(call.slice(0, 3), ['https://example.org/wired', '_blank', 'noopener,noreferrer'])
})

test('Link 只渲染经校验的 http(s) URL 并强制 noopener/noreferrer', () => {
  const Link = realBundle.openUiInteractiveRenderers.Link
  const html = renderToStaticMarkup(React.createElement(Link, { props: { text: 'Docs', url: 'https://example.com/a' } }))
  assert.equal(html, '<a class="sbo-i-link" href="https://example.com/a" target="_blank" rel="noopener noreferrer">Docs</a>')
  for (const url of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', '//evil.example/x', 'https://example.com/a b']) {
    const unsafe = renderToStaticMarkup(React.createElement(Link, { props: { text: 'Bad', url } }))
    assert.doesNotMatch(unsafe, /href=/)
    assert.match(unsafe, /class="sbo-i-link-blocked">Bad</)
  }
})

test('Markdown 使用 marked+DOMPurify 安全管线，禁用原始 HTML、危险 URL 与图片自动加载', () => {
  const Markdown = realBundle.openUiInteractiveRenderers.Markdown
  const source = [
    '# Heading',
    '',
    '**bold** [good](https://example.com) [bad](javascript:alert(1))',
    '',
    '<script>globalThis.pwned = true</script>',
    '',
    '<img src="https://evil.example/x.png" onerror="alert(2)">',
    '',
    '![photo](https://evil.example/y.png)',
    '',
    '| A | B |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    '- one',
    '- two',
    '',
    '> quote',
  ].join('\n')
  const html = renderToStaticMarkup(React.createElement(Markdown, { props: { text: source } }))
  assert.match(html, /<h1 class="sbo-i-md-heading sbo-i-md-h1">Heading<\/h1>/)
  assert.match(html, /<strong class="sbo-i-md-strong">bold<\/strong>/)
  assert.match(html, /<a class="sbo-i-link" href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">good<\/a>/)
  assert.doesNotMatch(html, /href="javascript:/i)
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /onerror\s*=/i)
  assert.doesNotMatch(html, /<img/i)
  assert.doesNotMatch(html, /evil\.example\/y\.png/)
  assert.match(html, /\[Image: photo\]/)
  assert.match(html, /<table class="sbo-i-md-table">/)
  assert.match(html, /<blockquote class="sbo-i-md-quote">/)
  const raw = renderToStaticMarkup(React.createElement(Markdown, { props: { text: 'Hello <b onclick="alert(3)">bold</b>' } }))
  assert.doesNotMatch(raw, /<b\b/i)
  assert.doesNotMatch(raw, /onclick/i)
  const empty = renderToStaticMarkup(React.createElement(Markdown, { props: { text: '' } }))
  assert.equal(empty, '<div class="sbo-i-md"></div>')
})

test('Code 只读展示代码并转义内容，Math 使用严格 KaTeX 且失败回退纯文本', () => {
  const { Code, Math: MathBlock } = realBundle.openUiInteractiveRenderers
  const code = renderToStaticMarkup(React.createElement(Code, {
    props: { code: '<script>globalThis.pwned = true</script>\nconst x = 1 < 2', language: 'js' },
  }))
  assert.match(code, /<pre class="sbo-i-code-pre" tabindex="0" aria-label="Code \(js\)"><code>&lt;script&gt;globalThis.pwned = true&lt;\/script&gt;/)
  assert.doesNotMatch(code, /<script>/)
  assert.doesNotMatch(code, /contenteditable/)
  assert.match(code, /class="sbo-i-code-lang">js</)
  assert.match(code, />Copy</)

  // Node has no DOMParser: the browser maps KaTeX's MathML onto React elements,
  // while the no-DOM path keeps the TeX source as plain text.
  const tex = renderToStaticMarkup(React.createElement(MathBlock, { props: { tex: 'E = mc^2' } }))
  assert.match(tex, /class="sbo-i-math sbo-i-math-block"/)
  assert.match(tex, /class="sbo-i-math-fallback">E = mc\^2</)
  assert.doesNotMatch(tex, /<script|<iframe|<math|<a\s|href=/i)
  const inline = renderToStaticMarkup(React.createElement(MathBlock, { props: { tex: '\\frac{1}{2}', inline: true } }))
  assert.match(inline, /class="sbo-i-math sbo-i-math-inline"/)
  assert.match(inline, /class="sbo-i-math-fallback">\\frac\{1\}\{2\}</)
  const untrusted = renderToStaticMarkup(React.createElement(MathBlock, { props: { tex: '\\href{javascript:alert(1)}{click}' } }))
  assert.doesNotMatch(untrusted, /<a\s|href=/i)
  assert.match(untrusted, /sbo-i-math-fallback/)
  const broken = renderToStaticMarkup(React.createElement(MathBlock, { props: { tex: '\\frac{1}{2' } }))
  assert.match(broken, /class="sbo-i-math-fallback"/)
  assert.match(broken, /\\frac\{1\}\{2/)
  assert.equal(typeof DOMParser, 'undefined')
})

// Minimal DOM double: KaTeX's MathML is well-formed markup, so a tag scanner
// is enough to exercise the browser-only DOMParser path of the Math renderer.
function fakeDomParser() {
  const element = (localName, attributes = []) => ({ nodeType: 1, localName, attributes, childNodes: [] })
  return class DomParserDouble {
    parseFromString(html) {
      const body = element('body')
      const stack = [body]
      const pattern = /<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[^\s=<>\/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi
      let match
      while ((match = pattern.exec(html))) {
        if (match[1]) { stack.pop(); continue }
        if (match[2]) {
          const attributes = []
          const attrPattern = /([^\s=]+)(?:="([^"]*)")?/g
          let attr
          while ((attr = attrPattern.exec(match[3] || ''))) attributes.push({ name: attr[1], value: attr[2] ?? '' })
          const node = element(match[2], attributes)
          stack.at(-1).childNodes.push(node)
          if (!match[4]) stack.push(node)
          continue
        }
        if (match[5]) stack.at(-1).childNodes.push({ nodeType: 3, nodeValue: match[5] })
      }
      return { body: Object.assign(body, { firstChild: body.childNodes[0] ?? null }) }
    }
  }
}

test('浏览器路径把 KaTeX MathML 映射为 React 元素并过滤标签与属性', () => {
  const browser = loadBundle({ sandbox: { DOMParser: fakeDomParser() } })
  const html = renderToStaticMarkup(React.createElement(browser.openUiInteractiveRenderers.Math, {
    props: { tex: 'E = mc^2' },
  }))
  assert.match(html, /class="sbo-i-math-output"><math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML"/)
  assert.match(html, /<mi>E<\/mi><mo>=<\/mo>/)
  assert.doesNotMatch(html, /annotation|x-tex/)
  const filtered = renderToStaticMarkup(React.createElement(browser.openUiInteractiveRenderers.Math, {
    props: { tex: 'x' },
  }))
  assert.match(filtered, /<mi>x<\/mi>/)
  assert.doesNotMatch(filtered, /<script|<a\s|href=|class="(?:mord|katex)"/)
})

test('20 个组件在真实 Renderer 中静态渲染且不发起网络请求', () => {
  const library = buildTestLibrary(realBundle.openUiInteractiveRenderers)
  const code = `$name = "Ada"
$bio = "Hi"
$choice = "a"
$mode = "x"
$level = 30
$done = false
$pick = "One"
$when = "2026-06-01"
$left = 90
$flag = 1
$formName = ""
root = Col([link, md, code, math, button, iconBtn, press, input, textArea, select, seg, slider, checkbox, radio, date, timer, form, carousel, popover, flashcard])
link = Link("Example", "https://example.com")
md = Markdown("# Title\\n\\n**bold**")
code = Code("const x = 1 < 2", "js")
math = Math("E = mc^2")
button = Button("Go", @ToAssistant("Go"), "solid", "primary", "md", "check")
iconBtn = IconButton("star", @OpenUrl("https://example.com/icon"), "Star", "outline")
press = Pressable([Text("Tile")], @Set($flag, 2), true, 2, "info", "md")
input = Input($name, "Name", "text", "Type here", {required: true, minLength: 2})
textArea = TextArea($bio, "Bio", "Say hi", 4, {maxLength: 20})
select = Select($choice, ["a", "b"], "Choice", "Pick one", {required: true})
seg = SegmentedControl($mode, ["x", "y"], true)
slider = Slider($level, 0, 100, 5, "Level", "%", [{value: 0, label: "Low"}, {value: 100, label: "High"}])
checkbox = Checkbox($done, "Done", true, {required: true})
radio = RadioGroup($pick, ["One", "Two"], "Pick", "cards", {required: true})
date = DatePicker($when, "When", "2026-01-01", "2026-12-31", {required: true})
timer = Timer($left, "Countdown")
form = Form([Input($formName, "Form name", "text", "Your name", {required: true}), Button("Submit", @ToAssistant("Submit"), "solid")])
carousel = Carousel([Card([Text("One")]), Flashcard("Q", "A", "Hint")], 240, 2)
popover = Popover("Info", "Details")
flashcard = Flashcard("Front", "Back", "Recall")`
  let fetchCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => { fetchCalls += 1; throw new Error('no network') }
  let html
  try {
    html = renderToStaticMarkup(React.createElement(Renderer, {
      response: code,
      library,
      publishObservability: false,
    }))
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(fetchCalls, 0)
  assert.doesNotMatch(html, /not implemented in this build/)
  for (const marker of [
    'class="sbo-i-link"',
    'class="sbo-i-md"',
    'class="sbo-i-code"',
    'class="sbo-i-math sbo-i-math-block"',
    'data-control="Button"',
    'aria-label="Star"',
    'class="sbo-i-pressable"',
    'data-control="Input"',
    'class="sbo-i-textarea"',
    'data-control="Menu"',
    'data-control="SegmentedControl"',
    'class="sbo-i-slider"',
    'role="checkbox"',
    'role="radiogroup"',
    'type="date"',
    'role="timer"',
    'role="form"',
    'class="sbo-i-carousel"',
    'aria-haspopup="dialog"',
    'class="sbo-i-flashcard"',
  ]) {
    assert.ok(html.includes(marker), `missing ${marker}`)
  }
  assert.doesNotMatch(html, /<script|<img/i)
})

function createFakeReact() {
  let active = null
  let nextId = 0
  const createElement = (type, props, ...children) => {
    const normalized = props ? { ...props } : {}
    if (children.length === 1) normalized.children = children[0]
    else if (children.length > 1) normalized.children = children
    return { type, props: normalized, children }
  }
  const slot = (init) => {
    const index = active.index++
    if (!(index in active.hooks)) active.hooks[index] = init()
    return active.hooks[index]
  }
  const depsChanged = (slotValue, deps) => !slotValue.deps || !deps || deps.some((dep, index) => !Object.is(dep, slotValue.deps[index]))
  const react = {
    Fragment: Symbol.for('Fragment'),
    createElement,
    createContext(defaultValue) {
      return {
        _default: defaultValue,
        _current: defaultValue,
        Provider: function Provider() { return null },
        Consumer: function Consumer() { return null },
      }
    },
    useContext(context) { return context?._current ?? context?._default ?? null },
    useRef(initial) {
      return slot(() => ({ current: typeof initial === 'function' ? initial() : initial }))
    },
    useState(initial) {
      const stateSlot = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      if (!stateSlot.set) {
        stateSlot.set = (next) => {
          stateSlot.value = typeof next === 'function' ? next(stateSlot.value) : next
        }
      }
      return [stateSlot.value, stateSlot.set]
    },
    useMemo(factory, deps) {
      const memoSlot = slot(() => ({ deps, value: factory() }))
      if (memoSlot.deps !== deps && depsChanged(memoSlot, deps)) {
        memoSlot.deps = deps
        memoSlot.value = factory()
      }
      return memoSlot.value
    },
    useCallback(fn, deps) {
      return react.useMemo(() => fn, deps)
    },
    useId() {
      return slot(() => `id${++nextId}`)
    },
    useEffect(effect, deps) {
      const effectSlot = slot(() => ({ deps: undefined, cleanup: undefined }))
      if (!depsChanged(effectSlot, deps)) return
      if (typeof effectSlot.cleanup === 'function') {
        const cleanup = effectSlot.cleanup
        effectSlot.cleanup = undefined
        cleanup()
      }
      effectSlot.deps = deps
      const cleanup = effect()
      effectSlot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    },
    useLayoutEffect(effect, deps) {
      return react.useEffect(effect, deps)
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
  function render(component, props, instance) {
    const state = instance ?? { hooks: [], index: 0 }
    const previous = active
    active = state
    state.index = 0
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
  function walk(node, visit) {
    if (node == null) return
    if (Array.isArray(node)) {
      for (const item of node) walk(item, visit)
      return
    }
    if (typeof node !== 'object') return
    visit(node)
    if (Array.isArray(node.children) && node.children.length > 0) {
      walk(node.children, visit)
    } else if (node.props && node.props.children !== undefined) {
      walk(node.props.children, visit)
    }
  }
  function find(node, predicate) {
    let found = null
    walk(node, (item) => { if (!found && predicate(item)) found = item })
    return found
  }
  function findAll(node, predicate) {
    const list = []
    walk(node, (item) => { if (predicate(item)) list.push(item) })
    return list
  }
  return { react, render, cleanup, find, findAll }
}

function createFakeClock() {
  const timeouts = new Map()
  const intervals = new Map()
  let sequence = 0
  const api = {
    setTimeout(fn, ms) {
      const id = ++sequence
      timeouts.set(id, { fn, ms })
      return id
    },
    clearTimeout(id) { timeouts.delete(id) },
    setInterval(fn, ms) {
      const id = ++sequence
      intervals.set(id, { fn, ms })
      return id
    },
    clearInterval(id) { intervals.delete(id) },
  }
  return {
    timeouts,
    intervals,
    api,
    runTimeouts() {
      for (const [id, task] of [...timeouts]) {
        timeouts.delete(id)
        task.fn()
      }
    },
    tickIntervals() {
      for (const task of [...intervals.values()]) task.fn()
    },
  }
}

function createFakeDocument() {
  const listeners = new Map()
  const doc = { hidden: false }
  const api = {
    get hidden() { return doc.hidden },
    set hidden(value) { doc.hidden = Boolean(value) },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event)
    },
  }
  return {
    api,
    listeners,
    dispatch: (type, event) => api.dispatch(type, event),
    listenerCount: (type) => listeners.get(type)?.size ?? 0,
  }
}

function createFakeWindow({ reducedMotion = false } = {}) {
  const mediaListeners = new Set()
  const query = {
    matches: reducedMotion,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener(type, fn) { if (type === 'change') mediaListeners.add(fn) },
    removeEventListener(type, fn) { if (type === 'change') mediaListeners.delete(fn) },
  }
  const api = {
    matchMedia() { return query },
  }
  return {
    api,
    query,
    mediaListeners,
    setReduced(value) {
      query.matches = Boolean(value)
      for (const fn of [...mediaListeners]) fn({ matches: query.matches })
    },
  }
}

function createFakeForm() {
  const fields = new Map()
  const form = {
    errors: {},
    fields,
    validateForm() {
      let allValid = true
      const next = {}
      for (const [name, registration] of fields) {
        const error = realReactLang.validate(registration.getValue(), registration.rules)
        next[name] = error
        if (error) allValid = false
      }
      form.errors = next
      return allValid
    },
    registerField(name, rules, getValue) {
      fields.set(name, { rules, getValue })
    },
    unregisterField(name) {
      fields.delete(name)
    },
    validateField(name, value, rules) {
      const error = realReactLang.validate(value, rules)
      form.errors = { ...form.errors, [name]: error }
      return !error
    },
    clearFieldError(name) {
      const next = { ...form.errors }
      delete next[name]
      form.errors = next
    },
    getFieldError(name) {
      return form.errors[name]
    },
  }
  return form
}

function createHarness(options = {}) {
  const fake = createFakeReact()
  const clock = createFakeClock()
  const doc = createFakeDocument()
  const win = createFakeWindow({ reducedMotion: Boolean(options.reducedMotion) })
  const state = {
    streaming: Boolean(options.streaming),
    form: options.form ?? null,
    formName: options.formName,
    triggerCalls: [],
    updates: [],
    copied: [],
    onTrigger: options.onTrigger,
  }
  const navigator = {
    clipboard: {
      writeText: async (text) => { state.copied.push(text) },
    },
  }
  const createdForm = createFakeForm()
  const stateFieldState = new Map()
  const reactLang = {
    useStateField(name, initial) {
      const [value, setValue] = fake.react.useState(initial)
      return {
        name,
        value,
        isReactive: false,
        setValue(next) {
          setValue(next)
          state.updates.push({ name, value: next })
          stateFieldState.set(name, next)
        },
      }
    },
    useTriggerAction() {
      return (...args) => {
        state.triggerCalls.push(args)
        if (typeof state.onTrigger === 'function') state.onTrigger(...args)
      }
    },
    useIsStreaming() {
      return state.streaming
    },
    useFormName() {
      return state.formName
    },
    useFormValidation() {
      return state.form
    },
    useCreateFormValidation() {
      return state.createdForm ?? (state.createdForm = createdForm)
    },
    FormValidationContext: fake.react.createContext(null),
    FormNameContext: fake.react.createContext(undefined),
    validate: realReactLang.validate,
    parseStructuredRules: realReactLang.parseStructuredRules,
  }
  const controls = createControls(fake.react)
  const bundle = loadBundle({
    react: fake.react,
    reactLang,
    controls,
    sandbox: {
      setTimeout: clock.api.setTimeout,
      clearTimeout: clock.api.clearTimeout,
      setInterval: clock.api.setInterval,
      clearInterval: clock.api.clearInterval,
      document: doc.api,
      window: win.api,
      navigator,
    },
  })
  return { fake, clock, doc, win, state, controls, bundle, renderers: bundle.openUiInteractiveRenderers, navigator }
}

function mount(harness, name, props, options = {}) {
  const Component = harness.renderers[name]
  assert.equal(typeof Component, 'function', `${name} renderer missing`)
  const renderNode = options.renderNode ?? ((value) => value)
  let instance = null
  const holder = { output: null }
  const renderWith = (nextProps) => {
    const result = harness.fake.render(Component, {
      props: nextProps,
      renderNode,
      statementId: options.statementId,
    }, instance)
    instance = result.instance
    holder.output = result.output
    return holder.output
  }
  renderWith(props)
  return {
    get output() { return holder.output },
    get instance() { return instance },
    rerender(nextProps = props) { return renderWith(nextProps) },
    cleanup() { if (instance) harness.fake.cleanup(instance) },
    find(predicate) { return harness.fake.find(holder.output, predicate) },
    findAll(predicate) { return harness.fake.findAll(holder.output, predicate) },
  }
}

test('Input 与 TextArea 使用本地受控状态、数字转换、校验与错误提示', () => {
  const h = createHarness()
  const input = mount(h, 'Input', {
    value: 'Ada', label: 'Name', type: 'text', placeholder: 'Type here', rules: { required: true, minLength: 2 },
  }, { statementId: 'name' })
  let node = input.find((item) => item.type === h.controls.Input)
  assert.equal(node.props.value, 'Ada')
  assert.equal(node.props.id, 'id1')
  assert.equal(node.props['aria-invalid'], undefined)
  node.props.onChange({ target: { value: 'A' } })
  input.rerender()
  node = input.find((item) => item.type === h.controls.Input)
  assert.equal(node.props.value, 'A')
  assert.equal(h.state.updates.at(-1).value, 'A')
  node.props.onBlur()
  input.rerender()
  const fieldError = input.output.props.error
  assert.match(fieldError, /at least 2 characters/)
  node = input.find((item) => item.type === h.controls.Input)
  assert.equal(node.props['aria-invalid'], true)
  assert.equal(node.props['aria-describedby'], `${node.props.id}-error`)
  node.props.onChange({ target: { value: 'Ada' } })
  input.rerender()
  assert.equal(input.output.props.error, undefined)

  const numeric = mount(h, 'Input', { value: 10, label: 'Count', type: 'number' }, { statementId: 'count' })
  let numberNode = numeric.find((item) => item.type === h.controls.Input)
  assert.equal(numberNode.props.value, '10')
  numberNode.props.onChange({ target: { value: '12.5' } })
  numeric.rerender()
  numberNode = numeric.find((item) => item.type === h.controls.Input)
  assert.equal(numberNode.props.value, '12.5')
  assert.equal(h.state.updates.at(-1).value, 12.5)
  numberNode.props.onChange({ target: { value: '' } })
  assert.equal(h.state.updates.at(-1).value, null)

  const area = mount(h, 'TextArea', {
    value: 'Hello', label: 'Bio', placeholder: 'Say hi', rows: 99, rules: { maxLength: 5 },
  }, { statementId: 'bio' })
  let textarea = area.find((item) => item.type === 'textarea')
  assert.equal(textarea.props.rows, 20)
  assert.equal(textarea.props.value, 'Hello')
  textarea.props.onChange({ target: { value: 'Hello!' } })
  area.rerender()
  textarea = area.find((item) => item.type === 'textarea')
  assert.equal(textarea.props.value, 'Hello!')
  textarea.props.onBlur()
  area.rerender()
  assert.match(area.output.props.error, /no more than 5 characters/)
})

test('Select、SegmentedControl、Slider 复用官方控件并维持受控状态', () => {
  const h = createHarness()
  const select = mount(h, 'Select', {
    value: 'a', options: ['a', 'b'], label: 'Choice', placeholder: 'Pick one', rules: { required: true },
  }, { statementId: 'choice' })
  let menu = select.find((item) => item.type === h.controls.Menu)
  assert.equal(menu.props.open, false)
  assert.deepEqual([...menu.props.items].map((item) => [item.id, item.label]), [['a', 'a'], ['b', 'b']])
  assert.equal(menu.props.selectedId, 'a')
  const anchor = menu.props.anchor
  assert.equal(anchor.type, h.controls.Button)
  anchor.props.onClick()
  select.rerender()
  menu = select.find((item) => item.type === h.controls.Menu)
  assert.equal(menu.props.open, true)
  assert.equal(menu.props.anchor.props['aria-expanded'], true)
  menu.props.onSelect('b')
  select.rerender()
  menu = select.find((item) => item.type === h.controls.Menu)
  assert.equal(menu.props.open, false)
  assert.equal(menu.props.selectedId, 'b')
  assert.equal(h.state.updates.at(-1).value, 'b')

  const seg = mount(h, 'SegmentedControl', { value: 'x', options: ['x', 'y'], block: true }, { statementId: 'mode' })
  const segmented = seg.find((item) => item.type === h.controls.SegmentedControl)
  assert.equal(segmented.props.label, 'Options')
  assert.equal(segmented.props.value, 'x')
  segmented.props.onChange('y')
  seg.rerender()
  assert.equal(seg.find((item) => item.type === h.controls.SegmentedControl).props.value, 'y')
  assert.equal(h.state.updates.at(-1).value, 'y')
  const emptySeg = mount(h, 'SegmentedControl', { value: '', options: [] })
  assert.match(String(emptySeg.find((item) => item.props && item.props.className === 'sbo-i-seg sbo-i-empty').props.children), /No options/)
  // A value outside the options would park the official indicator at index -1,
  // outside the track, so the first option is selected instead.
  const straySeg = mount(h, 'SegmentedControl', { value: 'md', options: ['小', '中', '大'] }, { statementId: 'size' })
  assert.equal(straySeg.find((item) => item.type === h.controls.SegmentedControl).props.value, 'md')
  straySeg.rerender()
  assert.equal(straySeg.find((item) => item.type === h.controls.SegmentedControl).props.value, '小')

  const slider = mount(h, 'Slider', {
    value: 30, min: 0, max: 100, step: 5, label: 'Level', unit: '%',
    marks: [{ value: 0, label: 'Low' }, { value: 100, label: 'High' }],
  }, { statementId: 'level' })
  let range = slider.find((item) => item.type === 'input')
  assert.equal(range.props.type, 'range')
  assert.equal(range.props.value, 30)
  assert.equal(range.props['aria-valuetext'], '30%')
  assert.equal(slider.find((item) => item.type === 'output').props.children, '30%')
  range.props.onChange({ target: { value: '70' } })
  slider.rerender()
  range = slider.find((item) => item.type === 'input')
  assert.equal(range.props.value, 70)
  assert.equal(slider.find((item) => item.type === 'output').props.children, '70%')
  assert.equal(h.state.updates.at(-1).value, 70)
  assert.equal(slider.findAll((item) => item.props && item.props.className === 'sbo-i-slider-mark').length, 2)
  const currency = mount(h, 'Slider', { value: 12, min: 0, max: 20, unit: '$' }, { statementId: 'price' })
  assert.equal(currency.find((item) => item.type === 'output').props.children, '$12')
})

test('SegmentedControl 流式 options 从空变为非空时保持 Hook 顺序', () => {
  const h = createHarness()
  const seg = mount(h, 'SegmentedControl', { value: '', options: [] }, { statementId: 'streamed-mode' })
  const hooks = seg.instance.hooks.length
  seg.rerender({ value: '', options: ['a', 'b'] })
  assert.equal(seg.instance.hooks.length, hooks)
  assert.equal(h.state.updates.at(-1).value, 'a')
  seg.rerender({ value: '', options: ['a', 'b'] })
  assert.equal(seg.find((item) => item.type === h.controls.SegmentedControl).props.value, 'a')
})

test('Checkbox、RadioGroup、DatePicker 支持状态、键盘与范围校验', () => {
  const h = createHarness()
  const checkbox = mount(h, 'Checkbox', {
    checked: false, label: 'Done', lineThrough: true, rules: { required: true },
  }, { statementId: 'done' })
  let check = checkbox.find((item) => item.type === h.controls.Checkbox)
  assert.equal(check.props.checked, false)
  assert.equal(check.props.className, undefined)
  check.props.onChange(false)
  checkbox.rerender()
  let error = checkbox.find((item) => item.props && item.props.role === 'alert')
  assert.ok(error)
  assert.match(error.props.children, /required/)
  checkbox.find((item) => item.type === h.controls.Checkbox).props.onChange(true)
  checkbox.rerender()
  check = checkbox.find((item) => item.type === h.controls.Checkbox)
  assert.equal(check.props.checked, true)
  assert.equal(check.props.className, 'sbo-i-check-through')
  assert.equal(checkbox.find((item) => item.props && item.props.role === 'alert'), null)

  const radio = mount(h, 'RadioGroup', {
    value: 'One', options: ['One', { value: 'Two', label: 'Two', description: 'Second' }], label: 'Pick', variant: 'cards', rules: { required: true },
  }, { statementId: 'pick' })
  let group = radio.find((item) => item.props && item.props.role === 'radiogroup')
  let options = radio.findAll((item) => item.props && item.props.role === 'radio')
  assert.equal(options.length, 2)
  assert.equal(options[0].props['aria-checked'], true)
  assert.equal(options[0].props.tabIndex, 0)
  assert.equal(options[1].props.tabIndex, -1)
  const focused = []
  const fakeSiblings = [{ focus: () => focused.push(0) }, { focus: () => focused.push(1) }]
  let prevented = false
  options[0].props.onKeyDown({
    key: 'ArrowDown',
    preventDefault() { prevented = true },
    stopPropagation() {},
    currentTarget: { parentElement: { children: fakeSiblings } },
  })
  assert.equal(prevented, true)
  assert.deepEqual(focused, [1])
  radio.rerender()
  options = radio.findAll((item) => item.props && item.props.role === 'radio')
  assert.equal(options[1].props['aria-checked'], true)
  assert.equal(options[1].props.tabIndex, 0)
  assert.equal(h.state.updates.at(-1).value, 'Two')
  options[0].props.onClick()
  radio.rerender()
  assert.equal(radio.findAll((item) => item.props && item.props.role === 'radio')[0].props['aria-checked'], true)

  const pills = mount(h, 'RadioGroup', { value: 'a', options: ['a', 'b'], variant: 'pills' }, { statementId: 'pills' })
  const pillOptions = pills.findAll((item) => item.type === h.controls.Pill)
  assert.equal(pillOptions.length, 2)
  assert.equal(pillOptions[0].props.active, true)
  assert.equal(pillOptions[0].props.role, 'radio')
  pillOptions[1].props.onClick()
  pills.rerender()
  assert.equal(pills.findAll((item) => item.type === h.controls.Pill)[1].props.active, true)

  const date = mount(h, 'DatePicker', {
    value: '2026-06-01', label: 'When', min: '2026-01-01', max: '2026-12-31', rules: { required: true },
  }, { statementId: 'when' })
  let dateInput = date.find((item) => item.type === 'input')
  assert.equal(dateInput.props.type, 'date')
  assert.equal(dateInput.props.min, '2026-01-01')
  assert.equal(dateInput.props.max, '2026-12-31')
  const updatesBeforeInvalidDate = h.state.updates.length
  dateInput.props.onChange({ target: { value: '2027-01-02' } })
  date.rerender()
  assert.match(date.output.props.error, /Choose 2026-12-31 or earlier/)
  assert.equal(h.state.updates.length, updatesBeforeInvalidDate)
  date.find((item) => item.type === 'input').props.onChange({ target: { value: '2026-07-04' } })
  date.rerender()
  assert.equal(date.output.props.error, undefined)
  assert.equal(h.state.updates.at(-1).value, '2026-07-04')
})

test('Form 提供本地验证上下文，校验失败阻止 @ToAssistant 且草稿不自动发送', () => {
  const form = createFakeForm()
  const h = createHarness({ form, formName: 'contact-form' })
  const mountedForm = mount(h, 'Form', { children: ['form-body'] }, { statementId: 'contact-form', renderNode: (value) => value })
  assert.equal(mountedForm.find((item) => item.props && item.props.role === 'form').props.className, 'sbo-i-form')
  const providers = mountedForm.findAll((item) => item.type === h.fake.react.Fragment || typeof item.type === 'function')
  assert.ok(providers.length > 0)
  assert.equal(mountedForm.find((item) => item.props && item.props.value === h.state.createdForm) !== null, true)

  const input = mount(h, 'Input', {
    value: '', label: 'Name', type: 'text', placeholder: 'Your name', rules: { required: true, minLength: 2 },
  }, { statementId: 'contactName' })
  assert.equal(form.fields.has('contactName'), true)
  input.find((item) => item.type === h.controls.Input).props.onChange({ target: { value: 'Ada' } })
  input.rerender()
  assert.equal(form.validateForm(), true)
  assert.equal(form.errors.contactName, undefined)
  input.cleanup()
  assert.equal(form.fields.has('contactName'), false)

  const button = mount(h, 'Button', {
    label: 'Send', action: { steps: [{ type: 'continue_conversation', message: 'Send it' }] }, variant: 'solid', size: 'md',
  }, { statementId: 'send' })
  form.registerField('contactName', [{ type: 'required' }], () => '')
  assert.equal(form.validateForm(), false)
  button.find((item) => item.type === h.controls.Button).props.onClick()
  assert.equal(h.state.triggerCalls.length, 0)
  form.registerField('contactName', [{ type: 'required' }], () => 'Ada')
  assert.equal(form.validateForm(), true)
  button.find((item) => item.type === h.controls.Button).props.onClick()
  assert.equal(h.state.triggerCalls.length, 1)
  assert.equal(h.state.triggerCalls[0][0], 'Send')
  assert.equal(h.state.triggerCalls[0][1], 'contact-form')
  assert.deepEqual(h.state.triggerCalls[0][2], { steps: [{ type: 'continue_conversation', message: 'Send it' }] })

  const plain = mount(h, 'Button', { label: 'Ask follow-up', variant: 'ghost', block: true }, { statementId: 'ask' })
  plain.find((item) => item.type === h.controls.Button).props.onClick()
  assert.deepEqual(h.state.triggerCalls.at(-1), ['Ask follow-up', 'contact-form'])
  assert.equal(h.state.triggerCalls.at(-1).length, 2)
})

test('Button/IconButton/Pressable 执行白名单 Action、拒绝 @Run 与其他 Action 并受流式禁用', () => {
  const h = createHarness()
  const button = mount(h, 'Button', {
    label: 'Go', action: { steps: [{ type: 'continue_conversation', message: 'Go now' }] }, variant: 'solid', color: 'primary', size: 'lg', icon: 'play', block: true,
  }, { statementId: 'go' })
  const buttonNode = button.find((item) => item.type === h.controls.Button)
  assert.equal(buttonNode.props.variant, 'primary')
  assert.equal(buttonNode.props.size, 'md')
  assert.equal(buttonNode.props.disabled, false)
  assert.ok(buttonNode.props.icon)
  buttonNode.props.onClick()
  assert.deepEqual(h.state.triggerCalls.at(-1), ['Go', undefined, { steps: [{ type: 'continue_conversation', message: 'Go now' }] }])

  const forbidden = mount(h, 'Button', {
    label: 'Run', action: { steps: [{ type: 'run', statementId: 'q', refType: 'mutation' }] },
  }, { statementId: 'run' })
  forbidden.find((item) => item.type === h.controls.Button).props.onClick()
  assert.equal(h.state.triggerCalls.length, 1)
  const custom = mount(h, 'Button', { label: 'Custom', action: { type: 'custom_action', name: 'x', params: {} } })
  custom.find((item) => item.type === h.controls.Button).props.onClick()
  assert.equal(h.state.triggerCalls.length, 1)

  const iconButton = mount(h, 'IconButton', {
    icon: 'star', action: { steps: [{ type: 'open_url', url: 'https://example.com' }] }, label: 'Star', variant: 'outline',
  })
  const iconNode = iconButton.find((item) => item.type === h.controls.Button)
  assert.equal(iconNode.props['aria-label'], 'Star')
  assert.equal(iconNode.props.variant, 'outline')
  iconNode.props.onClick()
  assert.deepEqual(h.state.triggerCalls.at(-1), ['Star', undefined, { steps: [{ type: 'open_url', url: 'https://example.com' }] }])
  const badIcon = mount(h, 'IconButton', { icon: 'star', label: 'Bad', action: { steps: [{ type: 'open_url', url: 'javascript:alert(1)' }] } })
  badIcon.find((item) => item.type === h.controls.Button).props.onClick()
  assert.equal(h.state.triggerCalls.length, 2)

  const pressable = mount(h, 'Pressable', {
    children: ['Tile'], action: { steps: [{ type: 'set', target: '$flag', value: 2 }] }, selected: true, padding: 2, background: 'info', radius: 'full',
  }, { renderNode: (value) => value })
  const pressNode = pressable.find((item) => item.type === 'button')
  assert.equal(pressNode.props['aria-pressed'], true)
  assert.equal(pressNode.props['data-selected'], 'true')
  assert.match(pressNode.props.className, /sbo-i-radius-full/)
  assert.match(pressNode.props.style.background, /--dsw-alias-state-business-tertiary/)
  assert.deepEqual(pressNode.props.style.color, 'var(--dsw-alias-state-business-primary)')
  pressNode.props.onClick()
  assert.deepEqual(h.state.triggerCalls.at(-1), ['Tile', undefined, { steps: [{ type: 'set', target: '$flag', value: 2 }] }])
  const badPress = mount(h, 'Pressable', {
    children: ['Tile'], action: { steps: [{ type: 'custom_action', name: 'x', params: {} }] },
  }, { renderNode: (value) => value })
  const callsBefore = h.state.triggerCalls.length
  badPress.find((item) => item.type === 'button').props.onClick()
  assert.equal(h.state.triggerCalls.length, callsBefore)

  const streamingHarness = createHarness({ streaming: true })
  const streamed = mount(streamingHarness, 'Button', { label: 'Go' })
  assert.equal(streamed.find((item) => item.type === streamingHarness.controls.Button).props.disabled, true)
  streamed.find((item) => item.type === streamingHarness.controls.Button).props.onClick()
  assert.equal(streamingHarness.state.triggerCalls.length, 0)
})

test('Timer 倒计时、暂停/继续/重置、页面隐藏暂停并清理计时器与监听', () => {
  const h = createHarness()
  const timer = mount(h, 'Timer', { seconds: 5, label: 'Countdown' }, { statementId: 'left' })
  assert.equal(h.doc.listenerCount('visibilitychange'), 1)
  let buttons = timer.findAll((item) => item.type === h.controls.Button)
  assert.equal(buttons.length, 2)
  assert.equal(String(buttons[0].props.children), 'Start')
  assert.equal(buttons[0].props.disabled, false)
  assert.equal(String(buttons[1].props.children), 'Reset')
  assert.equal(buttons[1].props.disabled, true)
  assert.equal(timer.find((item) => item.type === 'span' && item.props.className === 'sbo-i-timer-time').props.children, '0:05')

  buttons[0].props.onClick()
  timer.rerender()
  buttons = timer.findAll((item) => item.type === h.controls.Button)
  assert.equal(String(buttons[0].props.children), 'Pause')
  assert.equal(h.clock.intervals.size, 1)
  h.clock.tickIntervals()
  assert.equal(h.state.updates.at(-1).value, 4)
  timer.rerender()
  assert.equal(timer.find((item) => item.type === 'span' && item.props.className === 'sbo-i-timer-time').props.children, '0:04')
  buttons = timer.findAll((item) => item.type === h.controls.Button)
  buttons[0].props.onClick()
  timer.rerender()
  assert.equal(h.clock.intervals.size, 0)
  assert.equal(String(timer.findAll((item) => item.type === h.controls.Button)[0].props.children), 'Resume')

  h.clock.tickIntervals()
  assert.equal(h.state.updates.at(-1).value, 4)
  timer.findAll((item) => item.type === h.controls.Button)[0].props.onClick()
  timer.rerender()
  assert.equal(h.clock.intervals.size, 1)
  h.doc.api.hidden = true
  h.doc.dispatch('visibilitychange', {})
  timer.rerender()
  assert.equal(h.clock.intervals.size, 0)
  assert.equal(String(timer.findAll((item) => item.type === h.controls.Button)[0].props.children), 'Resume')

  timer.findAll((item) => item.type === h.controls.Button)[1].props.onClick()
  timer.rerender()
  assert.equal(h.state.updates.at(-1).value, 5)
  assert.equal(String(timer.findAll((item) => item.type === h.controls.Button)[0].props.children), 'Start')
  assert.equal(timer.find((item) => item.type === 'span' && item.props.className === 'sbo-i-timer-time').props.children, '0:05')

  timer.findAll((item) => item.type === h.controls.Button)[0].props.onClick()
  timer.rerender()
  assert.equal(h.clock.intervals.size, 1)
  timer.cleanup()
  assert.equal(h.clock.intervals.size, 0)
  assert.equal(h.doc.listenerCount('visibilitychange'), 0)

  const doneHarness = createHarness()
  const done = mount(doneHarness, 'Timer', { seconds: 1 }, { statementId: 'short' })
  done.findAll((item) => item.type === doneHarness.controls.Button)[0].props.onClick()
  done.rerender()
  doneHarness.clock.tickIntervals()
  done.rerender()
  assert.equal(doneHarness.clock.intervals.size, 0)
  assert.equal(String(done.findAll((item) => item.type === doneHarness.controls.Button)[0].props.children), 'Start')
  assert.equal(done.findAll((item) => item.type === doneHarness.controls.Button)[0].props.disabled, true)
  done.cleanup()
  assert.equal(doneHarness.doc.listenerCount('visibilitychange'), 0)
})

test('Code 复制只写剪贴板、不执行代码，并在卸载或隐藏时清理计时器与监听', async () => {
  const h = createHarness()
  const code = mount(h, 'Code', { code: 'const x = 1', language: 'js' })
  const button = code.find((item) => item.type === h.controls.Button)
  button.props.onClick()
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(h.state.copied, ['const x = 1'])
  code.rerender()
  assert.equal(String(code.find((item) => item.type === h.controls.Button).props.children), 'Copied')
  assert.equal(h.clock.timeouts.size, 1)
  h.doc.api.hidden = true
  h.doc.dispatch('visibilitychange', {})
  code.rerender()
  assert.equal(h.clock.timeouts.size, 0)
  assert.equal(String(code.find((item) => item.type === h.controls.Button).props.children), 'Copy')
  code.cleanup()
  assert.equal(h.doc.listenerCount('visibilitychange'), 0)
})

test('Carousel 支持键盘方向键与减少动态效果，并清理 matchMedia 监听', () => {
  const h = createHarness({ reducedMotion: true })
  const carousel = mount(h, 'Carousel', { children: ['one', 'two', 'three'], itemWidth: 200, gap: 2 })
  carousel.rerender()
  const track = carousel.find((item) => item.props && item.props.className === 'sbo-i-carousel-track')
  assert.equal(track.props.tabIndex, 0)
  assert.equal(track.props.style['--sbo-carousel-gap'], '8px')
  assert.equal(carousel.findAll((item) => item.props && item.props.className === 'sbo-i-carousel-item').length, 3)
  const calls = []
  const target = {
    scrollLeft: 0,
    clientWidth: 300,
    scrollWidth: 900,
    scrollBy(arg) { calls.push(['by', arg]) },
    scrollTo(arg) { calls.push(['to', arg]) },
    focus() { calls.push(['focus']) },
  }
  let prevented = false
  track.props.onKeyDown({ key: 'ArrowRight', currentTarget: target, preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(calls[0][0], 'by')
  assert.equal(calls[0][1].left, 208)
  assert.equal(calls[0][1].behavior, 'auto')
  track.props.onKeyDown({ key: 'ArrowLeft', currentTarget: target, preventDefault() {} })
  assert.equal(calls[1][0], 'by')
  assert.equal(calls[1][1].left, -208)
  assert.equal(calls[1][1].behavior, 'auto')
  track.props.onKeyDown({ key: 'End', currentTarget: target, preventDefault() {} })
  assert.equal(calls[2][0], 'to')
  assert.equal(calls[2][1].left, 900)
  assert.equal(calls[2][1].behavior, 'auto')
  track.props.onKeyDown({ key: 'Escape', currentTarget: target, preventDefault() {} })
  assert.equal(calls[3][0], 'to')
  assert.equal(calls[3][1].left, 0)
  assert.equal(calls[4][0], 'focus')
  assert.equal(h.win.mediaListeners.size, 1)
  carousel.cleanup()
  assert.equal(h.win.mediaListeners.size, 0)

  const smooth = createHarness()
  const smoothCarousel = mount(smooth, 'Carousel', { children: ['one', 'two'], itemWidth: 120 })
  const smoothTrack = smoothCarousel.find((item) => item.props && item.props.className === 'sbo-i-carousel-track')
  const smoothCalls = []
  smoothTrack.props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {},
    currentTarget: { scrollLeft: 0, clientWidth: 200, scrollWidth: 400, scrollBy(arg) { smoothCalls.push(arg) } },
  })
  assert.equal(smoothCalls[0].behavior, 'smooth')
  smoothCarousel.cleanup()
  assert.equal(smooth.win.mediaListeners.size, 0)

  const empty = mount(smooth, 'Carousel', { children: [] })
  assert.match(String(empty.find((item) => item.props && item.props.className === 'sbo-i-carousel-empty').props.children), /No items/)
})

test('Popover 支持点击/方向键打开、Esc 关闭、外部点击与卸载清理监听', () => {
  const h = createHarness()
  const popover = mount(h, 'Popover', { trigger: 'Info', content: 'Details' })
  let trigger = popover.find((item) => item.type === h.controls.Button)
  assert.equal(trigger.props['aria-haspopup'], 'dialog')
  assert.equal(trigger.props['aria-expanded'], false)
  assert.equal(popover.find((item) => item.props && item.props.role === 'dialog'), null)
  let prevented = false
  trigger.props.onKeyDown({ key: 'ArrowDown', preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  popover.rerender()
  let panel = popover.find((item) => item.props && item.props.role === 'dialog')
  assert.ok(panel)
  assert.equal(panel.props.tabIndex, -1)
  assert.equal(panel.props['aria-labelledby'], popover.find((item) => item.type === h.controls.Button).props.id)
  assert.equal(h.doc.listenerCount('pointerdown'), 1)
  assert.equal(h.doc.listenerCount('keydown'), 1)
  assert.equal(h.doc.listenerCount('visibilitychange'), 1)
  h.doc.dispatch('keydown', { key: 'Escape', preventDefault() {} })
  popover.rerender()
  assert.equal(popover.find((item) => item.props && item.props.role === 'dialog'), null)
  assert.equal(h.doc.listenerCount('keydown'), 0)
  assert.equal(h.doc.listenerCount('pointerdown'), 0)

  popover.find((item) => item.type === h.controls.Button).props.onClick()
  popover.rerender()
  assert.ok(popover.find((item) => item.props && item.props.role === 'dialog'))
  h.doc.dispatch('pointerdown', { target: { outside: true } })
  popover.rerender()
  assert.equal(popover.find((item) => item.props && item.props.role === 'dialog'), null)

  popover.find((item) => item.type === h.controls.Button).props.onClick()
  popover.rerender()
  assert.equal(h.doc.listenerCount('pointerdown'), 1)
  h.doc.api.hidden = true
  h.doc.dispatch('visibilitychange', {})
  popover.rerender()
  assert.equal(popover.find((item) => item.props && item.props.role === 'dialog'), null)
  popover.find((item) => item.type === h.controls.Button).props.onClick()
  popover.rerender()
  assert.equal(h.doc.listenerCount('visibilitychange'), 1)
  popover.cleanup()
  assert.equal(h.doc.listenerCount('pointerdown'), 0)
  assert.equal(h.doc.listenerCount('keydown'), 0)
  assert.equal(h.doc.listenerCount('visibilitychange'), 0)
})

test('Flashcard 支持点击与方向键翻转、Esc 复位并显示提示', () => {
  const h = createHarness()
  const flashcard = mount(h, 'Flashcard', { front: 'Question', back: 'Answer', hint: 'Recall' })
  let card = flashcard.find((item) => item.type === 'button')
  assert.equal(card.props['data-flipped'], 'false')
  assert.equal(card.props['aria-pressed'], false)
  assert.equal(card.props['aria-roledescription'], 'flashcard')
  assert.equal(flashcard.findAll((item) => item.type === 'span' && String(item.props.className).includes('sbo-i-flashcard-face')).length, 2)
  assert.ok(flashcard.find((item) => item.type === 'span' && item.props.className === 'sbo-i-flashcard-hint').props.children === 'Recall')
  card.props.onClick()
  flashcard.rerender()
  card = flashcard.find((item) => item.type === 'button')
  assert.equal(card.props['data-flipped'], 'true')
  assert.equal(card.props['aria-pressed'], true)
  const front = flashcard.find((item) => item.type === 'span' && item.props.className === 'sbo-i-flashcard-face sbo-i-flashcard-face-front')
  const back = flashcard.find((item) => item.type === 'span' && item.props.className === 'sbo-i-flashcard-face sbo-i-flashcard-face-back')
  assert.equal(front.props['aria-hidden'], true)
  assert.equal(back.props['aria-hidden'], false)
  card.props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} })
  flashcard.rerender()
  assert.equal(flashcard.find((item) => item.type === 'button').props['data-flipped'], 'false')
  flashcard.find((item) => item.type === 'button').props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
  flashcard.rerender()
  assert.equal(flashcard.find((item) => item.type === 'button').props['data-flipped'], 'true')
  flashcard.find((item) => item.type === 'button').props.onKeyDown({ key: 'Escape', preventDefault() {} })
  flashcard.rerender()
  assert.equal(flashcard.find((item) => item.type === 'button').props['data-flipped'], 'false')
  const noHint = mount(h, 'Flashcard', { front: 'Q', back: 'A' })
  assert.equal(noHint.find((item) => item.type === 'span' && item.props.className === 'sbo-i-flashcard-hint').props.children, 'Tap to flip')
})
