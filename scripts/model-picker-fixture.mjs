/** VM unit tests of the registered slot's callbacks, not a browser or DSH session. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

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

function fixture(overrides = {}, { localStorage, withSettings = false, pickerProps = {} } = {}) {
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
  let definition, registration, seat, settingsTab
  vm.runInNewContext(source, {
    window: { ...events, localStorage, __ModuleLoader__: { load(value) { definition = value } } },
    document: events,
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
        if (!Object.is(cells[i], value)) dirty = true
        cells[i] = value
      }]
    },
  }
  definition.factory(() => react).apply({
    locale: { register() {}, bind: () => key => key }, effect: fn => fn(),
    inject([service], run) {
      if (!withSettings) return
      assert.equal(service, 'siliconSettings')
      run({ effect: fn => fn(), siliconSettings: { registerTab(tab) { settingsTab = tab } } })
    },
    slots: { inject: (_, fn) => fn(), register(options, component) { registration = options; seat = component } },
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
  const all = cls => nodes.filter(node => node.props?.className === `lmp-${cls}`)
  const one = cls => all(cls)[0]?.props
  const search = () => nodes.find(node => node.props?.role === 'combobox').props
  const key = (name, target = search(), extra = {}) => {
    target.onKeyDown({ key: name, preventDefault() {}, stopPropagation() {}, ...extra })
    refresh()
  }
  refresh()
  one('trigger').onClick()
  refresh()
  return {
    calls, slot, props, key, all, one, search, refresh, timers, listeners, settingsTab,
    css: () => nodes.find(node => node.type === 'style').children[0],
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

export { fixture, groups, route, levels, shared }
