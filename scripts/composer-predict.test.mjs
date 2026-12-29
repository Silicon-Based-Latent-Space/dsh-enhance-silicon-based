/**
 * composer-predict 插件测试：client UI、host 路由与构建产物。
 * 运行: node --test scripts/composer-predict.test.mjs
 */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { build } from 'esbuild';
import { createBundleOptions } from '../build-clients.mjs';
import { clientRequire } from './primitives-stub.mjs';
import { withRuntime } from './runtime-fixture.mjs';
import {
  apply, name, inject, ROUTE_PATH, TOKEN_GLOBAL, TOKEN_HEADER, LIMITS,
  buildTranscript, createTextCollector, finalizeSuggestion,
} from '../packages/composer-predict-silicon-based/index.js';

// ---- 构建产物 ----
{
test('CRLF checkout preserves Composer Predict and its settings model picker bundles', async t => {
  const packages = fileURLToPath(new URL('../packages/', import.meta.url))
  const root = mkdtempSync(join(tmpdir(), 'composer-predict-crlf-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const checkoutPackages = join(root, 'packages')
  cpSync(join(packages, '../package.json'), join(root, 'package.json'))
  mkdirSync(join(root, 'assets'), { recursive: true })
  cpSync(join(packages, '../assets/icon.svg'), join(root, 'assets/icon.svg'))
  cpSync(join(packages, '../shared'), join(root, 'shared'), { recursive: true })
  const predict = 'composer-predict-silicon-based'
  const settings = 'settings-silicon-based'
  const picker = 'model-picker-silicon-based'
  for (const name of [predict, settings, picker]) {
    cpSync(join(packages, name, 'src'), join(checkoutPackages, name, 'src'), { recursive: true })
    cpSync(join(packages, name, 'package.json'), join(checkoutPackages, name, 'package.json'))
  }
  // The shared settings bundle embeds the picker stylesheet, not the prediction dock.
  const repoRoot = join(packages, '..')
  for (const file of [
    `packages/${predict}/src/main.js`,
    'shared/model-picker/styles/picker.css',
    `packages/${settings}/icon.svg`,
  ]) {
    const source = readFileSync(join(repoRoot, file), 'utf8')
    writeFileSync(join(root, file), source.replace(/\r?\n/g, '\r\n'))
  }
  for (const name of [predict, settings]) {
    const options = createBundleOptions(join(checkoutPackages, name), name)
    const { outputFiles } = await build({ ...options, write: false })
    assert.equal(outputFiles[0].text, readFileSync(join(packages, name, 'client.js'), 'utf8'), name)
  }
})
}

// ---- 客户端预测 UI ----
{
const PREF_KEY = 'dsh.composer-predict.enabled';
const DEBUG_KEY = 'dsh.composer-predict.debug';

/* ------------------------------- fake clock ------------------------------- */

function createClock() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  const schedule = (fn, delay, repeat = false) => {
    const id = nextId++;
    const wait = Number(delay) || 0;
    tasks.set(id, { fn, at: now + wait, repeat, wait: Math.max(1, wait) });
    return id;
  };
  return {
    now: () => now,
    setTimeout: (fn, delay) => schedule(fn, delay),
    setInterval: (fn, delay) => schedule(fn, delay, true),
    clearTimeout: (id) => { tasks.delete(id); },
    clearInterval: (id) => { tasks.delete(id); },
    advance(ms) {
      const until = now + ms;
      for (let steps = 0; steps < 5000; steps += 1) {
        let nextIdFound = null;
        let nextTask = null;
        for (const [id, task] of tasks) {
          if (task.at > until) continue;
          if (nextTask === null || task.at < nextTask.at || (task.at === nextTask.at && id < nextIdFound)) {
            nextIdFound = id;
            nextTask = task;
          }
        }
        if (nextTask === null) { now = until; return; }
        now = nextTask.at;
        if (nextTask.repeat) nextTask.at += nextTask.wait;
        else tasks.delete(nextIdFound);
        nextTask.fn();
      }
      throw new Error('fake clock: too many timer callbacks');
    },
    pending: () => tasks.size,
  };
}

/* -------------------------------- fake DOM -------------------------------- */

class FakeEventTarget {
  constructor() { this._listeners = new Map(); }
  addEventListener(type, callback, options) {
    const capture = options === true || options?.capture === true;
    const list = this._listeners.get(type) ?? [];
    if (!list.some((item) => item.callback === callback && item.capture === capture)) list.push({ callback, capture });
    this._listeners.set(type, list);
  }
  removeEventListener(type, callback, options) {
    const capture = options === true || options?.capture === true;
    const list = (this._listeners.get(type) ?? []).filter((item) => item.callback !== callback || item.capture !== capture);
    this._listeners.set(type, list);
  }
  _emit(event, capture) {
    for (const item of [...(this._listeners.get(event.type) ?? [])]) {
      if (item.capture !== capture) continue;
      item.callback(event);
      if (event.immediatePropagationStopped) break;
    }
  }
}

function makeStyle() {
  return {
    minHeight: '', position: '', cssText: '',
    setProperty(name, value) { this[name] = value; },
    removeProperty(name) { delete this[name]; },
  };
}

function createDOM() {
  const clock = createClock();
  let current = { inst: null, hooks: [], index: 0, pendingEffects: [], pendingSubs: [] };
  const window = new FakeEventTarget();
  const document = new FakeEventTarget();
  const domListeners = { mutation: new Set(), resize: new Set() };
  let mutationScheduled = false;

  class MutationObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.records = []; }
    observe(target, options = {}) { this.targets.push({ target, options }); domListeners.mutation.add(this); }
    disconnect() { this.targets = []; this.records = []; domListeners.mutation.delete(this); }
  }
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = new Set(); }
    observe(target) { this.targets.add(target); domListeners.resize.add(this); }
    disconnect() { this.targets.clear(); domListeners.resize.delete(this); }
  }

  function deliverMutations() {
    for (const observer of [...domListeners.mutation]) {
      const records = observer.records.splice(0);
      if (records.length > 0) observer.callback(records, observer);
    }
  }
  function mutate(target) {
    for (const observer of domListeners.mutation) {
      const hit = observer.targets.some((item) => item.target === target
        || (item.options.subtree && item.target.contains(target)));
      if (hit) observer.records.push({ type: 'childList', target });
    }
    if (!mutationScheduled) {
      mutationScheduled = true;
      queueMicrotask(() => { mutationScheduled = false; deliverMutations(); });
    }
  }
  function deliverResize(target) {
    for (const observer of [...domListeners.resize]) {
      if (observer.targets.has(target)) observer.callback([{ target }], observer);
    }
  }

  class Element extends FakeEventTarget {
    constructor(tagName) {
      super();
      this.tagName = String(tagName).toUpperCase();
      this.nodeType = 1;
      this._attrs = new Map();
      this.childNodes = [];
      this.parentElement = null;
      this.ownerDocument = document;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this.clientWidth = 500;
      this.rectHeight = 24;
      this.style = makeStyle();
      this.isContentEditable = false;
    }
    get id() { return this._attrs.get('id') ?? ''; }
    set id(value) { this.setAttribute('id', value); }
    get children() { return this.childNodes.filter((child) => child.nodeType === 1); }
    get firstChild() { return this.childNodes[0] ?? null; }
    get parentNode() { return this.parentElement; }
    get isConnected() { return this === document.documentElement || Boolean(this.parentElement?.isConnected); }
    get textContent() {
      return this.childNodes.map((child) => (child.nodeType === 3 ? child.nodeValue : child.textContent)).join('');
    }
    set textContent(value) {
      this.childNodes = value === '' || value === null || value === undefined
        ? []
        : [{ nodeType: 3, nodeValue: String(value), parentElement: this }];
      mutate(this);
    }
    setAttribute(name, value) { this._attrs.set(name, String(value)); }
    getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
    hasAttribute(name) { return this._attrs.has(name); }
    removeAttribute(name) { this._attrs.delete(name); }
    appendChild(child) {
      if (child.parentElement && typeof child.parentElement.removeChild === 'function') child.parentElement.removeChild(child);
      child.parentElement = this;
      this.childNodes.push(child);
      mutate(this);
      return child;
    }
    removeChild(child) {
      this.childNodes = this.childNodes.filter((item) => item !== child);
      child.parentElement = null;
      mutate(this);
      return child;
    }
    remove() { if (this.parentElement) this.parentElement.removeChild(this); }
    contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
    matches(selector) {
      return selector.split(',').some((raw) => {
        const part = raw.trim();
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part.startsWith('.')) return (this.getAttribute('class') ?? '').split(/\s+/).includes(part.slice(1));
        const attr = part.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
        if (attr) return attr[2] === undefined ? this.hasAttribute(attr[1]) : this.getAttribute(attr[1]) === attr[2];
        return this.tagName.toLowerCase() === part.toLowerCase();
      });
    }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    querySelector(selector) {
      for (const child of this.children) {
        if (child.matches(selector)) return child;
        const found = child.querySelector(selector);
        if (found !== null) return found;
      }
      return null;
    }
    querySelectorAll(selector) {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector),
      ]);
    }
    getBoundingClientRect() {
      return { x: 0, y: 0, top: 0, left: 0, right: this.clientWidth, bottom: this.rectHeight, width: this.clientWidth, height: this.rectHeight };
    }
    focus() { document.activeElement = this; }
  }

  document.createElement = (tag) => new Element(tag);
  document.createTextNode = (text) => ({ nodeType: 3, nodeValue: String(text), parentElement: null });
  document.documentElement = new Element('html');
  document.documentElement.parentElement = null;
  document.head = document.documentElement.appendChild(new Element('head'));
  document.body = document.documentElement.appendChild(new Element('body'));
  document.querySelector = (selector) => document.documentElement.querySelector(selector);
  document.querySelectorAll = (selector) => document.documentElement.querySelectorAll(selector);
  document.getElementById = (id) => document.documentElement.querySelector(`#${id}`);

  function createComposer() {
    const seat = document.body.appendChild(new Element('div'));
    seat.setAttribute('data-composer-seat', '');
    const dockContainer = seat.appendChild(new Element('div'));
    const card = seat.appendChild(new Element('div'));
    card.setAttribute('data-composer-card', 'true');
    const grow = card.appendChild(new Element('div'));
    grow.setAttribute('class', 'grow');
    const editor = grow.appendChild(new Element('div'));
    editor.offsetLeft = 12;
    editor.offsetTop = 7;
    editor.clientWidth = 500;
    editor.setAttribute('data-composer-input', 'true');
    editor.setAttribute('contenteditable', 'true');
    editor.isContentEditable = true;
    const placeholder = grow.appendChild(new Element('div'));
    placeholder.setAttribute('data-composer-placeholder', 'true');
    const button = card.appendChild(new Element('button'));
    return { seat, dockContainer, card, grow, editor, placeholder, button };
  }
  const composer = createComposer();
  document.activeElement = composer.editor;

  const EDITOR_METRICS = {
    fontFamily: 'Inter, sans-serif', fontSize: '14px', fontWeight: '400', fontStyle: 'normal',
    lineHeight: '20px', letterSpacing: '0.2px', textAlign: 'start', direction: 'ltr',
    borderLeftWidth: '1px', borderTopWidth: '1px', borderRightWidth: '1px', borderBottomWidth: '1px',
    paddingLeft: '8px', paddingRight: '8px', paddingTop: '6px', paddingBottom: '6px',
    boxSizing: 'border-box', minHeight: '28px',
  };
  function getComputedStyle(element) {
    if (element?.getAttribute?.('data-composer-input') !== null) return { ...EDITOR_METRICS };
    return { position: element?.style?.position || 'static' };
  }

  window.requestAnimationFrame = (callback) => clock.setTimeout(() => callback(clock.now()), 16);
  window.cancelAnimationFrame = (id) => clock.clearTimeout(id);
  window.addEventListener = window.addEventListener.bind(window);
  window.removeEventListener = window.removeEventListener.bind(window);
  window.setTimeout = clock.setTimeout;
  window.clearTimeout = clock.clearTimeout;
  window.document = document;
  window.fetch = null; // filled by createClientEnv
  window.localStorage = (() => {
    let data = {};
    return {
      getItem: (key) => (Object.hasOwn(data, key) ? data[key] : null),
      setItem: (key, value) => { data[key] = String(value); },
      removeItem: (key) => { delete data[key]; },
      _seed(entries) { data = { ...entries }; },
      _snapshot() { return { ...data }; },
    };
  })();

  function makeEvent(type, init = {}) {
    return {
      type,
      target: init.target ?? document.activeElement,
      key: '', keyCode: 0,
      altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
      isComposing: false, defaultPrevented: false,
      propagationStopped: false, immediatePropagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      stopImmediatePropagation() { this.immediatePropagationStopped = true; this.propagationStopped = true; },
      ...init,
    };
  }

  function dispatch(type, init = {}) {
    const event = makeEvent(type, init);
    const chain = [];
    for (let node = event.target; node; node = node.parentElement) chain.push(node);
    const path = [window, document, ...chain.reverse()];
    for (const node of path) {
      node._emit?.(event, true);
      if (event.propagationStopped) return event;
    }
    for (const node of [...path].reverse()) {
      node._emit?.(event, false);
      if (event.propagationStopped) return event;
    }
    return event;
  }

  return {
    window, document, clock, Element,
    MutationObserver, ResizeObserver,
    deliverMutations, deliverResize, dispatch, getComputedStyle,
    createComposer, ...composer,
    setCurrent(next) { current = next; },
    getCurrent: () => current,
  };
}

/* ------------------------------- fake React ------------------------------- */

function sameDeps(a, b) {
  if (a === undefined || b === undefined) return false;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((value, index) => Object.is(value, b[index]));
}

function findNode(tree, predicate) {
  if (tree === null || tree === undefined) return null;
  if (Array.isArray(tree)) {
    for (const item of tree) { const hit = findNode(item, predicate); if (hit !== null) return hit; }
    return null;
  }
  if (typeof tree !== 'object') return null;
  if (predicate(tree)) return tree;
  return findNode(tree.props?.children, predicate);
}

function createReact(dom) {
  let current = null;
  const hookSlot = (factory) => {
    const index = current.index++;
    if (!(index in current.hooks)) current.hooks[index] = factory();
    return current.hooks[index];
  };
  const React = {
    createElement(type, props, ...children) {
      const result = props ? { ...props } : {};
      if (children.length > 0) result.children = children.length === 1 ? children[0] : children;
      return { type, props: result };
    },
    useRef(initial) { return hookSlot(() => ({ current: initial })); },
    useCallback(fn, deps) {
      const slot = hookSlot(() => ({ fn, deps }));
      if (!sameDeps(slot.deps, deps)) { slot.fn = fn; slot.deps = deps; }
      return slot.fn;
    },
    useEffect(fn, deps) {
      const slot = hookSlot(() => ({ deps: undefined, cleanup: null, started: false }));
      const changed = !slot.started || !sameDeps(slot.deps, deps);
      slot.started = true;
      slot.deps = deps;
      current.pendingEffects.push({ slot, fn, changed });
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const slot = hookSlot(() => ({ subscribe: null, unsubscribe: null }));
      current.pendingSubs.push({ slot, subscribe });
      return getSnapshot();
    },
  };

  function mount(Component, initialProps, container) {
    const inst = {
      props: initialProps,
      hooks: [],
      mounted: true,
      rendering: false,
      dirty: false,
      tree: null,
    };
    let ref = null;
    let element = null;

    function renderOnce() {
      const ctx = { inst, hooks: inst.hooks, index: 0, pendingEffects: [], pendingSubs: [] };
      current = ctx;
      dom.setCurrent(ctx);
      let tree;
      try {
        tree = Component(inst.props);
      } finally {
        current = null;
      }
      inst.tree = tree;
      const nextRef = container ? tree?.props?.ref ?? null : null;
      if (nextRef !== ref) {
        if (ref !== null) ref.current = null;
        element?.remove();
        element = nextRef === null ? null : container.appendChild(dom.document.createElement(tree.type));
        if (nextRef !== null) nextRef.current = element;
        ref = nextRef;
      }
      // External-store subscriptions are committed before passive effects,
      // so an effect that updates a store can schedule a re-render just as it
      // does in React.
      for (const { slot, subscribe } of ctx.pendingSubs) {
        if (slot.subscribe === subscribe) continue;
        if (typeof slot.unsubscribe === 'function') slot.unsubscribe();
        slot.subscribe = subscribe;
        slot.unsubscribe = subscribe(() => {
          if (!inst.mounted) return;
          if (inst.rendering) { inst.dirty = true; return; }
          render();
        }) ?? null;
      }
      for (const { slot, fn, changed } of ctx.pendingEffects) {
        if (!changed) continue;
        if (typeof slot.cleanup === 'function') {
          const cleanup = slot.cleanup;
          slot.cleanup = null;
          cleanup();
        }
        const cleanup = fn();
        slot.cleanup = typeof cleanup === 'function' ? cleanup : null;
      }
    }

    function render(patch) {
      if (!inst.mounted) return;
      if (patch !== undefined) inst.props = { ...inst.props, ...patch };
      if (inst.rendering) { inst.dirty = true; return; }
      inst.rendering = true;
      try {
        for (let round = 0; round < 30; round += 1) {
          inst.dirty = false;
          renderOnce();
          if (!inst.dirty) return;
        }
        throw new Error('fake React: render loop did not converge');
      } finally {
        inst.rendering = false;
      }
    }

    function unmount() {
      if (!inst.mounted) return;
      inst.mounted = false;
      if (ref !== null) ref.current = null;
      element?.remove();
      for (const slot of inst.hooks) {
        if (!slot || typeof slot !== 'object') continue;
        if (typeof slot.cleanup === 'function') {
          const cleanup = slot.cleanup;
          slot.cleanup = null;
          try { cleanup(); } catch { /* test cleanup is best-effort */ }
        }
        if (typeof slot.unsubscribe === 'function') {
          try { slot.unsubscribe(); } catch { /* ignore */ }
          slot.unsubscribe = null;
          slot.subscribe = null;
        }
      }
    }

    render();
    return {
      render,
      unmount,
      get props() { return inst.props; },
      get tree() { return inst.tree; },
    };
  }

  return { React, mount };
}

/* ------------------------------- client env ------------------------------- */

async function settleAsync() {
  for (let i = 0; i < 3; i += 1) {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Load client.js in a fresh VM sandbox, activate it against a mock slot host
 * and mount both contributed components.
 */
async function createClientEnv(options = {}) {
  const dom = createDOM();
  const { window, document, clock } = dom;
  if (options.BroadcastChannel) window.__DSH_BOOT__ = {};
  window.localStorage._seed({
    ...(options.enabled === false ? { [PREF_KEY]: '0' } : {}),
    ...(options.debug === true ? { [DEBUG_KEY]: '1' } : {}),
    ...(options.storage ?? {}),
  });
  if (!('token' in options)) window.__DSH_SILICON_COMPOSER_PREDICT_TOKEN__ = 'test-token-123';
  else if (options.token !== null) window.__DSH_SILICON_COMPOSER_PREDICT_TOKEN__ = options.token;

  const react = createReact(dom);
  const requests = [];
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    const entry = {
      url,
      init,
      signal: init?.signal,
      aborted: false,
      settled: false,
      resolve(value) {
        if (entry.settled) return;
        entry.settled = true;
        resolve({ ok: true, status: 200, json: async () => value });
      },
      respond(status, body) {
        if (entry.settled) return;
        entry.settled = true;
        resolve({ ok: false, status, json: async () => body });
      },
      reject(error) {
        if (entry.settled) return;
        entry.settled = true;
        reject(error);
      },
    };
    if (init?.signal) {
      init.signal.addEventListener('abort', () => {
        entry.aborted = true;
        entry.reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      }, { once: true });
    }
    requests.push(entry);
  });
  window.fetch = fetchImpl;

  let factoryResult = null;
  window.__ModuleLoader__ = {
    load(definition) {
      factoryResult = definition.factory((id) => {
        return clientRequire(react.React, id);
      });
    },
  };

  const source = readFileSync(new URL('../packages/composer-predict-silicon-based/client.js', import.meta.url), 'utf8');
  const sandbox = {
    window,
    document,
    getComputedStyle: dom.getComputedStyle,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    BroadcastChannel: options.BroadcastChannel,
    localStorage: window.localStorage,
    fetch: fetchImpl,
    AbortController,
    AbortSignal,
    Promise,
    console: { info() {}, warn() {}, log() {}, error() {} },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    queueMicrotask,
    URL,
    TextEncoder,
    TextDecoder,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  if (factoryResult === null) throw new Error('client.js did not register a module');

  const registered = { locale: null, slots: new Map() };
  const ctx = {
    effect(callback) { return callback(); },
    inject() {},
    locale: {
      bind() { return key => registered.locale.dictionaries.zh[key]; },
      register(namespace, dictionaries) { registered.locale = { namespace, dictionaries }; return () => {}; },
    },
    slots: {
      inject(_name, callback) { return callback(); },
      register(slotOptions, component) {
        registered.slots.set(slotOptions.name, { options: slotOptions, component });
        return () => {};
      },
    },
  };
  const dispose = await factoryResult.apply(ctx);
  const dockSlot = registered.slots.get('conversation.input.dock');
  const dict = registered.locale.dictionaries.zh;
  const t = (key) => dict[key] ?? key;
  const pluginSettingsSlot = registered.slots.get('plugins.bundle.settings');
  const preferences = dockSlot?.options.inject().preferences;
  if (!dockSlot || !pluginSettingsSlot || !preferences || registered.slots.size !== 2) {
    throw new Error('unexpected registrations');
  }
  // Compatibility view over the same preference store used by the new
  // Plugins-page settings section, so the existing preference tests stay
  // focused on behavior rather than on DOM shape.
  const settings = {
    title: () => dict['settings.section'],
    store: { subscribe: preferences.subscribe, getSnapshot: preferences.getSnapshot },
    rows: [
      { field: 'enabled', onChange: preferences.set },
      { field: 'model', control: 'model', onChange: preferences.setModel },
      {
        field: 'messages', control: 'number', min: 2, max: 50,
        when: snapshot => snapshot.enabled === true, onChange: preferences.setMessages,
      },
    ],
  };

  const inputActions = {
    inserted: [],
    rejectInsert: false,
    captureInsertion() { return { token: 'capture' }; },
    insertText(text, capture) {
      if (inputActions.rejectInsert) return false;
      inputActions.inserted.push({ text, capture });
      return true;
    },
  };

  const baseProps = {
    sessionId: 'session-a',
    session: { running: false },
    input: { draft: '' },
    inputActions,
    t,
    ...dockSlot.options.inject(),
    ...options.props,
  };
  const docks = new Set();
  function mountDock(props, composer = dom) {
    const instance = react.mount(dockSlot.component, { ...baseProps, ...props }, composer.dockContainer);
    docks.add(instance);
    return instance;
  }
  let dock = mountDock();

  const env = {
    dom, window, document, clock, dock, settings,
    get card() { return dom.card; }, get grow() { return dom.grow; }, get editor() { return dom.editor; },
    get placeholder() { return dom.placeholder; }, get button() { return dom.button; },
    registered, module: factoryResult, inputActions, baseProps, requests, mountDock,
    pluginSettings: pluginSettingsSlot, preferences,
    mountSettings() {
      const page = pluginSettingsSlot.component({
        ...pluginSettingsSlot.options.inject(), t,
        subject: { kind: 'bundle', pkg: { name: 'composer-predict-silicon-based' } },
      });
      const view = react.mount(page.type, page.props, dom.dockContainer);
      docks.add(view);
      return view;
    },
    slotComponent: dockSlot.component,
    t,

    async flush() { await settleAsync(); },

    async advance(ms) { clock.advance(ms); await settleAsync(); },

    async update(patch) {
      dock.render(patch);
      await settleAsync();
    },

    async remount(patch = {}) {
      const previous = { ...dock.props };
      dock.unmount();
      docks.delete(dock);
      await settleAsync();
      env.dock = dock = mountDock({ ...previous, ...patch });
      await settleAsync();
    },

    async beginTurn() { await env.update({ session: { running: true } }); },

    async finishTurn() {
      await env.update({ session: { running: true } });
      await env.update({ session: { running: false } });
    },

    async resolve(index, value) {
      requests[index].resolve(value);
      await settleAsync();
    },

    async reject(index) {
      requests[index].reject(new Error('network down'));
      await settleAsync();
    },

    async toggle() {
      settings.rows[0].onChange(!settings.store.getSnapshot().enabled);
      await settleAsync();
    },

    async storageChange(key, value, storage = window.localStorage) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      window._emit({ type: 'storage', key, newValue: value, storageArea: storage }, false);
      await settleAsync();
    },

    async event(type, init = {}) { const event = dom.dispatch(type, init); await settleAsync(); return event; },

    ghost() { return document.querySelector('[data-composer-predict="ghost"]'); },
    ghostTextBox() { return document.querySelector('[data-composer-predict="ghost-text"]'); },
    ghostHint() { return document.querySelector('[data-composer-predict="ghost-hint"]'); },
    ghostText() {
      const box = env.ghostTextBox();
      return box === null ? null : box.textContent;
    },
    async deliverResize(target = document.querySelector('[data-composer-input]')) {
      dom.deliverResize(target);
      clock.advance(16);
      await settleAsync();
    },
    async unmount() { dock.unmount(); await settleAsync(); },
    async disposeAll() {
      for (const instance of docks) instance.unmount();
      if (typeof dispose === 'function') dispose();
      await settleAsync();
    },
  };
  return env;
}

const TEST_KEYS = { PREF_KEY, DEBUG_KEY };

function debugText(env) {
  return findNode(env.dock.tree, (node) => node.props?.['data-composer-predict'] === 'debug')?.props.children;
}

async function setup(t, options) {
  const env = await createClientEnv(options);
  t.after(() => env.disposeAll());
  return env;
}

async function ready(env, text = '接下来补齐测试用例。') {
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1, 'one prediction request after the turn ends');
  await env.resolve(0, { suggestion: text });
  assert.ok(env.ghostText()?.includes(text), 'ghost text is shown');
}

test('mounting an idle session requests nothing', async (t) => {
  const env = await setup(t);
  await env.advance(1000);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
  assert.equal(env.document.querySelector('[data-composer-card]').textContent.includes('接下来'), false);
});

test('unloading prediction closes its preferences channel and removes storage observation', async () => {
  let closed = 0;
  const env = await createClientEnv({ BroadcastChannel: class { close() { closed++; } } });
  await env.resolve(0, { ok: true, revision: 1, data: {} });
  await env.disposeAll();
  assert.equal(closed, 1);
  assert.equal(env.window._listeners.get('storage').length, 0);
});

const withHost = { BroadcastChannel: class { close() {} } };
const pendingDisableKey = 'dsh.composer-predict.pendingDisable';

test('#50: a failed disable survives a new page, rebases other fields and never predicts', async (t) => {
  const first = await createClientEnv(withHost);
  await first.resolve(0, { ok: true, revision: 1, data: { enabled: true } });
  await first.toggle();
  assert.equal(JSON.parse(first.requests[1].init.body).data.enabled, false);
  first.requests[1].respond(503, { ok: false });
  await first.flush();
  assert.equal(first.preferences.get(), false);
  const storage = first.window.localStorage._snapshot();
  await first.disposeAll();

  const next = await setup(t, { ...withHost, storage });
  const model = { provider: 'other', model: 'small' };
  await next.resolve(0, { ok: true, revision: 2, data: { enabled: true, model, messages: 9 } });
  await next.finishTurn();
  await next.advance(500);
  assert.equal(next.requests.filter(req => req.url.endsWith('/predict')).length, 0);
  assert.equal(next.preferences.get(), false);
  const saved = JSON.parse(next.requests[1].init.body);
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.data, { enabled: false, model, messages: 9 });

  next.requests[1].respond(409, { ok: false, code: 'conflict' });
  await next.flush();
  await next.resolve(2, { ok: true, revision: 3, data: { enabled: true, model, messages: 14 } });
  const retry = JSON.parse(next.requests[3].init.body);
  assert.equal(retry.revision, 3);
  assert.deepEqual(retry.data, { enabled: false, model, messages: 14 });
  await next.resolve(3, { ok: true, revision: 4, data: retry.data });
  assert.equal(next.window.localStorage.getItem(pendingDisableKey), null);

  const last = await setup(t, { ...withHost, storage: next.window.localStorage._snapshot() });
  await last.resolve(0, { ok: true, revision: 4, data: retry.data });
  await last.finishTurn();
  await last.advance(500);
  assert.equal(last.preferences.get(), false);
  assert.equal(last.requests.length, 1, 'only the initial configuration read');
});

test('#50: the plugin page offers a retry after a failed save or initial read', async (t) => {
  const first = await setup(t, withHost);
  const page = first.mountSettings();
  const status = view => findNode(view.tree, node => node.props?.role === 'status');
  const button = view => findNode(view.tree, node => node.props?.children === '重试');
  await first.resolve(0, { ok: true, revision: 1, data: {} });
  await first.toggle();
  await first.reject(1);
  assert.match(status(page).props.children, /尚未同步/);
  const storage = first.window.localStorage._snapshot();
  assert.ok(storage[pendingDisableKey]);

  const env = await setup(t, { ...withHost, storage });
  const settings = env.mountSettings();
  await env.reject(0);
  assert.equal(env.requests.length, 1, 'avoid pushing stale preferences after a failed read');
  assert.match(status(settings).props.children, /尚未同步/);
  button(settings).props.onClick();
  await env.flush();
  await env.resolve(1, { ok: true, revision: 7, data: { enabled: true, messages: 19 } });
  const post = JSON.parse(env.requests[2].init.body);
  assert.equal(post.revision, 7);
  assert.deepEqual(post.data, { enabled: false, model: null, messages: 19 });
  await env.resolve(2, { ok: true, data: post.data, revision: 8 });
  assert.ok(!status(settings));
  assert.equal(env.window.localStorage.getItem(pendingDisableKey), null);
});

test('#50: an earlier acknowledgement cannot clear a newer disable', async (t) => {
  const env = await setup(t, withHost);
  const pending = () => env.window.localStorage.getItem(pendingDisableKey);
  await env.resolve(0, { ok: true, revision: 1, data: {} });
  await env.toggle();
  const first = pending();
  assert.ok(first);
  await env.toggle();
  assert.equal(pending(), null);
  await env.toggle();
  const latest = pending();
  assert.ok(latest && latest !== first);
  await env.resolve(1, { ok: true, revision: 2, data: { enabled: false } });
  await env.reject(2);
  assert.equal(pending(), latest);
  await env.storageChange(PREF_KEY, '1');
  assert.equal(env.preferences.get(), false);
  await env.toggle();
  assert.equal(env.preferences.get(), true);
  assert.equal(pending(), null);
  assert.equal(JSON.parse(env.requests[3].init.body).data.enabled, true);
  await env.resolve(3, { ok: true, revision: 3, data: { enabled: true } });
});

test('#50: absent Host preferences seed once, a local-only save never acknowledges a pending write', async (t) => {
  const storage = { [pendingDisableKey]: 'pending', [PREF_KEY]: '0' };
  const local = await setup(t, { storage });
  await local.preferences.persist();
  assert.equal(local.window.localStorage.getItem(pendingDisableKey), 'pending');
  assert.equal(local.requests.length, 0);

  const env = await setup(t, { ...withHost, storage });
  await env.resolve(0, { ok: true, absent: true, revision: 0 });
  const saved = JSON.parse(env.requests[1].init.body);
  assert.equal(saved.data.enabled, false);
  await env.resolve(1, { ok: true, revision: 1, data: saved.data });
  assert.equal(env.window.localStorage.getItem(pendingDisableKey), null);
  assert.equal(env.requests.length, 2);
});

test('#50: a confirmed disable repairs a stale cache before other windows see the marker disappear', async (t) => {
  const writer = await setup(t, withHost);
  await writer.resolve(0, { ok: true, revision: 1, data: {} });
  await writer.toggle();
  const cache = writer.window.localStorage;
  const peer = await setup(t);
  await peer.storageChange(pendingDisableKey, cache.getItem(pendingDisableKey));
  await writer.storageChange(PREF_KEY, '1');
  const messages = 'dsh.silicon-based.composer-predict.contextMessages';
  cache.setItem(messages, '16');
  await writer.resolve(1, { ok: true, revision: 2, data: { enabled: false } });
  assert.equal(cache.getItem(PREF_KEY), '0');
  assert.equal(cache.getItem(messages), '16', 'the acknowledgement only repairs the switch');
  assert.equal(cache.getItem(pendingDisableKey), null);
  peer.window.localStorage._seed(cache._snapshot());
  await peer.storageChange(pendingDisableKey, null);
  await peer.finishTurn();
  await peer.advance(500);
  assert.equal(peer.requests.length, 0);
});

test('#50: only the live owner may acknowledge a disable, and plain cached off stays overridable', async (t) => {
  const env = await setup(t, { ...withHost, enabled: false });
  await env.resolve(0, { ok: true, revision: 1, data: { enabled: true } });
  assert.equal(env.preferences.get(), true);
  await env.toggle();
  const cache = env.window.localStorage;
  cache.setItem(pendingDisableKey, 'another-window');
  await env.resolve(1, { ok: true, revision: 2, data: { enabled: false } });
  assert.equal(cache.getItem(pendingDisableKey), 'another-window');

  const old = await createClientEnv(withHost);
  await old.resolve(0, { ok: true, revision: 1, data: {} });
  await old.toggle();
  const token = old.window.localStorage.getItem(pendingDisableKey);
  await old.disposeAll();
  await old.resolve(1, { ok: true, revision: 2, data: { enabled: false } });
  assert.ok(token);
  assert.equal(old.window.localStorage.getItem(pendingDisableKey), token);
});

test('#50: reopening while the disable conflicts keeps the explicit choice and fresh fields', async (t) => {
  const env = await setup(t, withHost);
  await env.resolve(0, { ok: true, revision: 1, data: { enabled: true } });
  await env.toggle();
  await env.toggle();
  env.requests[1].respond(409, { ok: false, code: 'conflict' });
  await env.flush();
  await env.resolve(2, { ok: true, revision: 2, data: { enabled: false, messages: 11 } });
  const retry = JSON.parse(env.requests[3].init.body);
  assert.deepEqual(retry.data, { enabled: true, model: null, messages: 11 });
  await env.resolve(3, { ok: true, revision: 3, data: retry.data });
  const latest = JSON.parse(env.requests[4].init.body);
  assert.equal(latest.data.enabled, true);
  await env.resolve(4, { ok: true, revision: 4, data: latest.data });
  assert.equal(env.preferences.get(), true);
  assert.equal(env.window.localStorage.getItem(pendingDisableKey), null);
});

test('a running -> idle transition predicts once after the settle delay', async (t) => {
  const env = await setup(t);
  await env.beginTurn();
  await env.advance(600);
  assert.equal(env.requests.length, 0, 'still running: no request');

  await env.update({ session: { running: false } });
  await env.advance(349);
  assert.equal(env.requests.length, 0, 'waits for the transcript to settle');
  await env.advance(1);
  assert.equal(env.requests.length, 1);

  const [request] = env.requests;
  assert.equal(request.url, '/composer-predict-silicon-based/predict');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.priority, 'low');
  assert.equal(request.init.credentials, 'same-origin');
  assert.equal(request.init.headers['content-type'], 'application/json');
  assert.equal(request.init.headers['x-composer-predict-token'], 'test-token-123');
  assert.deepEqual(JSON.parse(request.init.body), {
    sessionId: 'session-a', messages: 18,
  });

  await env.resolve(0, { suggestion: '  请补充错误处理。  ', model: { provider: 'p', model: 'm' } });
  assert.match(env.ghostText(), /请补充错误处理。/);
  assert.match(env.ghostText(), /按 Tab 接受/);
  assert.ok(env.ghostHint());
  assert.equal(env.ghostHint().textContent, '  按 Tab 接受');
  assert.ok(env.placeholder.hasAttribute('data-composer-predict-hidden'));

  // A second finished turn asks again.
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(1, { suggestion: '再检查一遍边界条件。' });
  assert.match(env.ghostText(), /再检查一遍边界条件。/);
});

test('an existing draft (including whitespace) suppresses prediction', async (t) => {
  const env = await setup(t);
  await env.update({ input: { draft: '用户已经写了一半' } });
  await env.finishTurn();
  await env.advance(500);
  assert.equal(env.requests.length, 0);

  await env.update({ input: { draft: '' } });
  await env.finishTurn();
  await env.update({ input: { draft: '   ' } });
  await env.advance(500);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
});

test('typing during the settle delay cancels the pending prediction', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(100);
  await env.event('beforeinput', { target: env.dom.editor });
  await env.advance(500);
  assert.equal(env.requests.length, 0);
  assert.equal(env.ghost(), null);
});

test('disabling prediction removes global editor handlers and re-enabling restores them once', async (t) => {
  const env = await setup(t, { enabled: false });
  for (const expected of [0, 1, 0]) {
    for (const type of ['keydown', 'beforeinput', 'compositionstart', 'submit']) {
      assert.equal(env.window._listeners.get(type)?.length ?? 0, expected, type);
    }
    await env.toggle();
  }
});

test('typing cancels an in-flight prediction and clearing the draft ignores the late response', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);

  await env.event('beforeinput', { inputType: 'insertText' });
  assert.equal(env.requests[0].aborted, true);
  await env.update({ input: { draft: '自己写的内容' } });
  await env.update({ input: { draft: '' } });
  await env.resolve(0, { suggestion: '迟到的建议' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a non-empty live editor suppresses prediction even before the draft prop updates', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  env.dom.editor.textContent = '半句';
  await env.advance(500);
  assert.equal(env.requests.length, 0);
});

test('turning predictions off while loading aborts the request and ignores its late result', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '0');
  assert.equal(env.requests[0].aborted, true);

  await env.resolve(0, { suggestion: '迟到的建议不应显示' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('disabling predictions clears a visible ghost and cached suggestions in inactive sessions', async (t) => {
  const env = await setup(t);
  await ready(env, '会话 A 的建议');
  assert.ok(env.ghost());
  await env.toggle();
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  await env.advance(600);
  assert.equal(env.requests.length, 1, 're-enabling does not request by itself');
  assert.equal(env.ghost(), null);

  // A cached suggestion in another session is forgotten when turned off.
  await env.update({ sessionId: 'session-b' });
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  assert.ok(env.ghost());
  await env.toggle();
  await env.toggle();
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.ghost(), null);
});

test('disabling in another tab cancels requests and clears cached suggestions in this tab', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ sessionId: 'session-b' });
  await env.finishTurn();
  await env.advance(350);
  await env.storageChange('unrelated-preference', '0');
  assert.equal(env.requests[1].aborted, false);

  await env.storageChange(TEST_KEYS.PREF_KEY, '0');
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.requests[1].aborted, true);
  await env.resolve(1, { suggestion: '另一页停用后迟到的建议' });
  assert.equal(env.ghost(), null);

  await env.storageChange(TEST_KEYS.PREF_KEY, '1');
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 2);
});

test('empty, SKIP, or failed predictions render no ghost', async (t) => {
  for (const outcome of [{ suggestion: null, reason: 'skipped' }, { suggestion: '   ' }, {}]) {
    const env = await setup(t);
    await env.finishTurn();
    await env.advance(350);
    await env.resolve(0, outcome);
    assert.equal(env.ghost(), null);
  }

  const failed = await setup(t);
  await failed.finishTurn();
  await failed.advance(350);
  await failed.reject(0);
  assert.equal(failed.ghost(), null);
  assert.ok(failed.requests[0].aborted === false || failed.requests[0].aborted === true);
  await failed.finishTurn();
  await failed.advance(350);
  assert.equal(failed.requests.length, 2, 'a failed prediction does not break the next turn');
  await failed.resolve(1, { suggestion: '重试成功' });
  assert.match(failed.ghostText(), /重试成功/);

  const tokenless = await createClientEnv({ token: null });
  t.after(() => tokenless.disposeAll());
  await tokenless.finishTurn();
  await tokenless.advance(350);
  assert.equal(tokenless.requests.length, 0, 'missing capability token fails before fetch');
  assert.equal(tokenless.ghost(), null);
});

test('HTTP errors surface in state and leave no ghost', async (t) => {
  const env = await setup(t, { debug: true });
  await env.finishTurn();
  await env.advance(350);
  env.requests[0].respond(503, { error: { code: 'prediction-failed', message: 'provider overloaded' } });
  await env.flush();
  assert.equal(env.ghost(), null);
  assert.match(debugText(env), /error=provider overloaded/);
  assert.match(debugText(env), /status=idle/);
});

test('switching sessions hides the ghost and restores each cached suggestion without re-requesting', async (t) => {
  const env = await setup(t);
  await ready(env, '会话 A 的建议');
  await env.update({ sessionId: 'session-b' });
  assert.equal(env.ghost(), null);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  assert.deepEqual(JSON.parse(env.requests[1].init.body).sessionId, 'session-b');
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  assert.match(env.ghostText(), /会话 B 的建议/);

  await env.update({ sessionId: 'session-a' });
  assert.match(env.ghostText(), /会话 A 的建议/);
  await env.update({ sessionId: 'session-b' });
  assert.match(env.ghostText(), /会话 B 的建议/);
  assert.equal(env.requests.length, 2);
});

test('ready suggestions survive unmount and remount', async (t) => {
  const env = await setup(t);
  await ready(env, '返回后仍然显示');
  await env.remount({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
  assert.equal(env.ghost(), null);
  await env.remount({ sessionId: 'session-a' });
  assert.match(env.ghostText(), /返回后仍然显示/);
  assert.equal(env.requests.length, 1);
});

for (const action of ['Tab', 'running', 'submit']) {
  test(`a suggestion invalidated by ${action} is not resurrected after navigation`, async (t) => {
    const env = await setup(t);
    await ready(env);
    if (action === 'submit') await env.event('submit', { target: env.dom.editor });
    else if (action === 'running') await env.update({ session: { running: true } });
    else await env.event('keydown', { key: action });

    await env.update({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
    await env.update({ sessionId: 'session-a', session: { running: false }, input: { draft: '' } });
    assert.equal(env.ghost(), null);
    assert.equal(env.requests.length, 1);
    if (action !== 'Tab') assert.equal(env.inputActions.inserted.length, 0);
  });
}

test('returning to a running session invalidates its cached suggestion', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ sessionId: 'session-b' });
  await env.update({ sessionId: 'session-a', session: { running: true } });
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-b', session: { running: false } });
  await env.update({ sessionId: 'session-a', session: { running: false } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a cached suggestion remains hidden when returning to a session with a draft, then restores when cleared', async (t) => {
  const env = await setup(t);
  await ready(env, '返回会话后的建议');
  await env.update({ sessionId: 'session-b' });
  await env.update({ sessionId: 'session-a', input: { draft: '保留我的草稿' } });
  assert.equal(env.ghost(), null);
  await env.update({ input: { draft: '' } });
  assert.match(env.ghostText(), /返回会话后的建议/);
  assert.equal(env.requests.length, 1);
});

test('Tab inserts the suggestion through the editor input action and never sends', async (t) => {
  const env = await setup(t);
  await ready(env, '请解释这个错误的原因。');
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.propagationStopped, true);
  assert.deepEqual(env.inputActions.inserted, [{ text: '请解释这个错误的原因。', capture: { token: 'capture' } }]);
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
  assert.equal(env.document.activeElement, env.dom.editor);

  // The accepted suggestion is gone from the cache too.
  await env.update({ input: { draft: '请解释这个错误的原因。' } });
  await env.update({ sessionId: 'session-b', session: { running: false }, input: { draft: '' } });
  await env.update({ sessionId: 'session-a', input: { draft: '' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('two mounted composers keep requests, suggestions and editing events scoped to their session', async (t) => {
  const env = await setup(t);
  const other = env.dom.createComposer();
  // The first editor in document order belongs to the other session.
  env.document.body.appendChild(env.dom.seat);
  const inserted = [];
  const otherDock = env.mountDock({
    sessionId: 'session-b',
    inputActions: { insertText(text) { inserted.push(text); return true; } },
  }, other);
  await env.finishTurn();
  otherDock.render({ session: { running: true } });
  otherDock.render({ session: { running: false } });
  await env.advance(350);

  assert.deepEqual(env.requests.map(({ init }) => JSON.parse(init.body).sessionId), ['session-a', 'session-b']);
  assert.equal(env.requests[0].aborted, false);
  await env.resolve(0, { suggestion: '会话 A 的建议' });
  await env.resolve(1, { suggestion: '会话 B 的建议' });
  const ghost = (composer) => composer.grow.querySelector('[data-composer-predict="ghost"]');
  assert.match(ghost(env).textContent, /会话 A 的建议/);
  assert.match(ghost(other).textContent, /会话 B 的建议/);

  await env.event('beforeinput', { target: env.editor });
  assert.equal(ghost(env), null);
  assert.ok(ghost(other));
  other.editor.focus();
  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, true);
  assert.deepEqual(inserted, ['会话 B 的建议']);
  assert.deepEqual(env.inputActions.inserted, []);
});

test('Tab keeps native behaviour outside the editor, with modifiers, during IME, or when insertion is rejected', async (t) => {
  const env = await setup(t);
  await ready(env, '建议文本');

  const tryTab = async (init) => {
    const event = await env.event('keydown', { key: 'Tab', ...init });
    assert.equal(event.defaultPrevented, false);
  };

  env.document.activeElement = env.dom.button;
  await tryTab({ target: env.dom.button });
  env.document.activeElement = env.dom.editor;

  for (const mod of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    await tryTab(mod);
  }
  env.inputActions.rejectInsert = true;
  const rejected = await env.event('keydown', { key: 'Tab' });
  assert.equal(rejected.defaultPrevented, false, 'native Tab proceeds when the editor rejects insertion');
  env.inputActions.rejectInsert = false;

  assert.equal(env.inputActions.inserted.length, 0);
  assert.ok(env.ghost(), 'ghost stays visible after non-accepted Tab presses');
  assert.equal(env.requests.length, 1);
});

test('a non-empty live editor blocks acceptance even while the draft prop still says empty', async (t) => {
  const env = await setup(t);
  await ready(env, '不应被插入');
  env.dom.editor.textContent = '用户正在输入';
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, false);
  assert.equal(env.inputActions.inserted.length, 0);
  await env.advance(20);
  assert.equal(env.ghost(), null, 'the DOM change hides the ghost on the next frame');
  env.editor.textContent = '';
  await env.flush();
  await env.advance(20);
  assert.match(env.ghostText(), /不应被插入/);
  assert.equal(env.requests.length, 1);
});

test('erasing an unsent draft restores the original suggestion and Tab accepts it', async (t) => {
  const env = await setup(t);
  await ready(env, '同一条输入预测');
  await env.event('beforeinput', { inputType: 'insertText' });
  env.editor.textContent = '我另写了几句';
  await env.event('input', { inputType: 'insertText' });
  await env.update({ input: { draft: env.editor.textContent } });
  assert.equal(env.ghost(), null);
  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, false);
  const newline = await env.event('keydown', { key: 'Enter', shiftKey: true });
  assert.equal(newline.defaultPrevented, false);

  await env.event('beforeinput', { inputType: 'deleteContentBackward' });
  env.editor.textContent = '我';
  await env.event('input', { inputType: 'deleteContentBackward' });
  await env.update({ input: { draft: '我' } });
  assert.equal(env.ghost(), null);
  env.editor.textContent = '';
  await env.event('input', { inputType: 'deleteContentBackward' });
  assert.equal(env.ghost(), null, 'waits for the draft snapshot to catch up');
  await env.update({ input: { draft: '' } });
  assert.match(env.ghostText(), /同一条输入预测/);
  assert.equal(env.requests.length, 1);

  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, true);
  assert.deepEqual(env.inputActions.inserted, [{ text: '同一条输入预测', capture: { token: 'capture' } }]);
  assert.equal(env.ghost(), null);
});

test('cancelling IME composition restores the suggestion even without an editor DOM change', async (t) => {
  const env = await setup(t);
  await ready(env, '输入法取消后恢复');
  await env.event('compositionstart');
  await env.advance(20);
  assert.equal(env.ghost(), null);
  await env.event('compositionend');
  await env.advance(20);
  assert.match(env.ghostText(), /输入法取消后恢复/);
  assert.equal(env.requests.length, 1);
});

test('submitting a draft clears its hidden suggestion before the editor empties', async (t) => {
  const env = await setup(t);
  await ready(env);
  env.editor.textContent = '要发送的新消息';
  await env.update({ input: { draft: env.editor.textContent } });
  await env.event('submit');
  env.editor.textContent = '';
  await env.update({ input: { draft: '' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('DSH sending clears a hidden suggestion before the next turn starts', async (t) => {
  const env = await setup(t);
  await ready(env);
  await env.update({ input: { draft: '从工具栏发送' } });
  await env.update({ input: { draft: '', phase: 'sending' } });
  assert.equal(env.ghost(), null);
  await env.update({ input: { draft: '', phase: 'plain' } });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('Escape reaches other plugins without cancelling or dismissing a prediction', async (t) => {
  const env = await setup(t);
  let received = 0;
  env.document.addEventListener('keydown', event => {
    if (event.key === 'Escape') received++;
  });
  async function pressEscape() {
    const event = await env.event('keydown', { key: 'Escape' });
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.propagationStopped, false);
  }

  await env.finishTurn();
  await pressEscape();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await pressEscape();
  assert.equal(env.requests[0].init.signal.aborted, false);
  await env.resolve(0, { suggestion: '建议一' });
  await pressEscape();
  assert.equal(received, 3);
  assert.match(env.ghostText(), /建议一/);
  assert.equal(env.inputActions.inserted.length, 0);
});

test('Enter dismisses without swallowing submit', async (t) => {
  const enterEnv = await setup(t);
  await ready(enterEnv, '建议二');
  const enter = await enterEnv.event('keydown', { key: 'Enter' });
  assert.equal(enter.defaultPrevented, false);
  assert.equal(enterEnv.ghost(), null);
  assert.equal(enterEnv.inputActions.inserted.length, 0);
});

for (const type of ['beforeinput', 'input', 'paste', 'drop', 'compositionstart']) {
  test(`${type} inside the editor hides a visible ghost immediately`, async (t) => {
    const env = await setup(t);
    await ready(env);
    await env.event(type, { target: env.dom.editor });
    assert.equal(env.ghost(), null);
    assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
    assert.equal(env.inputActions.inserted.length, 0);
  });
}

test('leaving a session aborts its in-flight request; a late answer is ignored and not cached', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.update({ sessionId: 'session-b' });
  assert.equal(env.requests[0].aborted, true);
  await env.resolve(0, { suggestion: '迟到的 A 建议' });
  assert.equal(env.ghost(), null);
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null);
  assert.equal(env.requests.length, 1);
});

test('a new turn in the same session supersedes a pending prediction', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.beginTurn();
  assert.equal(env.requests[0].aborted, true);
  await env.update({ session: { running: false } });
  await env.advance(350);
  assert.equal(env.requests.length, 2);
  await env.resolve(0, { suggestion: '旧请求的建议' });
  assert.equal(env.ghost(), null);
  await env.resolve(1, { suggestion: '新请求的建议' });
  assert.match(env.ghostText(), /新请求的建议/);
});

test('a request that outlives the client deadline is aborted and cannot publish late output', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 1);
  await env.advance(34999);
  assert.equal(env.requests[0].aborted, false);
  await env.advance(1);
  assert.equal(env.requests[0].aborted, true);
  await env.resolve(0, { suggestion: '超时后的建议' });
  assert.equal(env.ghost(), null);

  await env.finishTurn();
  await env.advance(350);
  assert.equal(env.requests.length, 2, 'the next turn can predict again after a timeout');
});

test('unmount aborts a pending request and removes a visible ghost', async (t) => {
  const env = await setup(t);
  await ready(env, '可见建议');
  assert.ok(env.ghost());
  await env.unmount();
  assert.equal(env.ghost(), null);
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);

  const other = await setup(t);
  await other.finishTurn();
  await other.advance(350);
  assert.equal(other.requests.length, 1);
  await other.unmount();
  assert.equal(other.requests[0].aborted, true);
  await other.resolve(0, { suggestion: '卸载后的建议' });
  assert.equal(other.ghost(), null);
});

test('ghost text copies editor metrics, grows for wrapped lines, shrinks back, and restores styles', async (t) => {
  const env = await setup(t);
  await ready(env, '这是一条很长很长的预测建议，用来验证自动换行时的排版。');
  const editor = env.dom.editor;
  const grow = env.dom.grow;
  const box = env.ghostTextBox();

  assert.equal(box.style.left, '21px');
  assert.equal(box.style.top, '14px');
  assert.equal(box.style.width, '484px');
  assert.equal(box.style.fontFamily, 'Inter, sans-serif');
  assert.equal(box.style.fontSize, '14px');
  assert.equal(box.style.fontWeight, '400');
  assert.equal(box.style.fontStyle, 'normal');
  assert.equal(box.style.lineHeight, '20px');
  assert.equal(box.style.letterSpacing, '0.2px');
  assert.equal(box.style.textAlign, 'start');
  assert.equal(box.style.direction, 'ltr');
  assert.equal(grow.style.position, 'relative');
  assert.equal(editor.style.minHeight, '38px', 'base 28px vs ghost 24px + 14px chrome');

  box.rectHeight = 60;
  await env.deliverResize(editor);
  assert.equal(editor.style.minHeight, '74px', 'grows to fit wrapped ghost text');

  box.rectHeight = 10;
  await env.deliverResize(grow);
  assert.equal(editor.style.minHeight, '28px', 'shrinks again against the original minimum');

  await env.event('keydown', { key: 'Enter' });
  assert.equal(env.ghost(), null);
  assert.equal(editor.style.minHeight, '', 'inline min-height restored');
  assert.equal(grow.style.position, '', 'container position restored');
  assert.equal(env.placeholder.hasAttribute('data-composer-predict-hidden'), false);
});

test('pre-existing inline editor height and container position are restored exactly', async (t) => {
  const env = await setup(t);
  const { editor, grow } = env.dom;
  editor.style.minHeight = '40px';
  grow.style.position = 'absolute';
  await ready(env);
  assert.equal(grow.style.position, 'absolute', 'non-static container is left alone');
  assert.equal(editor.style.minHeight, '38px');
  await env.event('keydown', { key: 'Enter' });
  assert.equal(editor.style.minHeight, '40px');
  assert.equal(grow.style.position, 'absolute');
});

test('a suggestion survives a gap between editor removal and replacement', async (t) => {
  const env = await setup(t);
  await ready(env, '重挂载后继续显示');
  const { grow, placeholder, document } = env.dom;
  const oldEditor = env.dom.editor;
  assert.equal(oldEditor.style.minHeight, '38px');

  const replacement = document.createElement('div');
  replacement.setAttribute('data-composer-input', 'true');
  replacement.setAttribute('contenteditable', 'true');
  oldEditor.remove();
  await env.flush();
  await env.advance(20);
  assert.equal(env.ghost(), null);
  assert.equal(placeholder.hasAttribute('data-composer-predict-hidden'), false);

  grow.appendChild(replacement);
  await env.flush();
  await env.advance(20);

  const ghost = env.ghost();
  assert.ok(ghost);
  assert.equal(ghost.parentElement, grow);
  assert.match(env.ghostText(), /重挂载后继续显示/);
  assert.ok(placeholder.hasAttribute('data-composer-predict-hidden'));
  assert.equal(oldEditor.style.minHeight, '', 'detached editor gets its own style back');
  assert.equal(replacement.style.minHeight, '38px', 'replacement editor is measured again');
  assert.equal(env.requests.length, 1);

  document.activeElement = replacement;
  const event = await env.event('keydown', { key: 'Tab' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(env.inputActions.inserted.length, 1);
  assert.equal(env.ghost(), null);
  assert.equal(replacement.style.minHeight, '');
});

test('predictions work without the optional settings plugin, with plugin-page settings, and respect a saved opt-out', async (t) => {
  const env = await setup(t, { standalone: true });
  assert.ok(env.pluginSettings, '插件自身页面的设置项独立于 DSH 硅基配置插件');
  await ready(env);
  const disabled = await setup(t, { standalone: true, enabled: false });
  await disabled.finishTurn();
  await disabled.advance(500);
  assert.equal(disabled.requests.length, 0);
});

test('plugin page registers its settings section on its own bundle only', async (t) => {
  const env = await setup(t);
  assert.equal(env.pluginSettings.options.name, 'plugins.bundle.settings');
  assert.equal(env.pluginSettings.options.id, 'composer-predict-silicon-based');
  assert.equal(env.pluginSettings.options.locale, 'composer-predict-silicon-based');
  assert.equal(env.pluginSettings.options.inject().preferences, env.preferences);
  assert.equal(env.pluginSettings.component({
    subject: { kind: 'bundle', pkg: { name: 'another-plugin' } },
    t: env.t,
  }), null);
});

test('the prediction model persists independently and can return to following the session', async (t) => {
  const env = await setup(t);
  const row = env.settings.rows.find(row => row.field === 'model');
  const key = 'dsh.silicon-based.composer-predict.model';
  const model = { provider: 'other', model: 'small' };
  assert.equal(row.control, 'model');
  assert.equal(env.settings.store.getSnapshot().model, null);
  assert.equal(row.onChange({ provider: 'other', model: ' ' }), false);
  assert.equal(row.onChange(model), true);
  const saved = env.window.localStorage.getItem(key);
  assert.deepEqual(JSON.parse(saved), model);
  const restored = await setup(t, { standalone: true, storage: { [key]: saved } });
  await ready(restored);
  assert.deepEqual(JSON.parse(restored.requests[0].init.body).model, model);

  await ready(env);
  assert.equal(row.onChange(null), true);
  assert.equal(env.ghost(), null);
  assert.equal(env.window.localStorage.getItem(key), null);
  await env.finishTurn();
  await env.advance(350);
  assert.equal('model' in JSON.parse(env.requests[1].init.body), false);
});

test('changing the prediction model in another window aborts the old request', async (t) => {
  const env = await setup(t);
  await env.finishTurn();
  await env.advance(350);
  const model = { provider: 'other', model: 'small' };
  await env.storageChange('dsh.silicon-based.composer-predict.model', JSON.stringify(model));
  assert.equal(env.requests[0].signal.aborted, true);
  await env.finishTurn();
  await env.advance(350);
  assert.deepEqual(JSON.parse(env.requests[1].init.body).model, model);
});

test('the context message count persists, bounds requests, and invalidates cached suggestions', async (t) => {
  const env = await setup(t);
  const row = env.settings.rows.find(item => item.field === 'messages');
  const key = 'dsh.silicon-based.composer-predict.contextMessages';
  assert.equal(row.control, 'number');
  assert.equal(row.min, 2);
  assert.equal(row.max, 50);
  assert.equal(row.when({ enabled: false }), false);
  assert.equal(row.when({ enabled: true }), true);
  assert.equal(env.settings.store.getSnapshot().messages, 18);

  for (const invalid of [0, 1, 51, 3.5, '6', null]) {
    assert.equal(row.onChange(invalid), false, String(invalid));
  }
  assert.equal(env.window.localStorage.getItem(key), null);

  assert.equal(row.onChange(6), true);
  assert.equal(env.window.localStorage.getItem(key), '6');
  assert.equal(env.settings.store.getSnapshot().messages, 6);

  await env.finishTurn();
  await env.advance(350);
  assert.equal(JSON.parse(env.requests[0].init.body).messages, 6);
  await env.resolve(0, { suggestion: '先补测试。' });
  assert.ok(env.ghost());

  // Changing the count discards the cached suggestion and updates the next request.
  await env.storageChange(key, '20');
  assert.equal(env.ghost(), null);
  assert.equal(env.settings.store.getSnapshot().messages, 20);

  await env.finishTurn();
  await env.advance(350);
  assert.equal(JSON.parse(env.requests[1].init.body).messages, 20);

  // A second change while a request is pending aborts it.
  await env.storageChange(key, '7');
  assert.equal(env.requests[1].signal.aborted, true);
  await env.finishTurn();
  await env.advance(350);
  assert.equal(JSON.parse(env.requests[2].init.body).messages, 7);

  const restored = await setup(t, { storage: { [key]: '9' } });
  assert.equal(restored.settings.store.getSnapshot().messages, 9);
  await ready(restored);
  assert.equal(JSON.parse(restored.requests[0].init.body).messages, 9);
});

test('settings switch reflects and persists the preference', async (t) => {
  const env = await setup(t);
  assert.equal(env.settings.store.getSnapshot().enabled, true);
  assert.equal(env.settings.rows[0].field, 'enabled');
  assert.deepEqual(env.settings.rows.map(row => row.field), ['enabled', 'model', 'messages']);
  assert.equal(env.settings.title(), '输入预测');
  assert.equal(env.settings.store.getSnapshot(), env.settings.store.getSnapshot());
  await env.toggle();
  assert.equal(env.settings.store.getSnapshot().enabled, false);
  assert.equal(env.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '0');
  await env.finishTurn();
  await env.advance(500);
  assert.equal(env.requests.length, 0, 'disabled preference suppresses prediction');
  assert.equal(env.ghost(), null);

  const disabled = await setup(t, { enabled: false });
  assert.equal(disabled.settings.store.getSnapshot().enabled, false);
  await disabled.finishTurn();
  await disabled.advance(500);
  assert.equal(disabled.requests.length, 0);
  await disabled.toggle();
  assert.equal(disabled.settings.store.getSnapshot().enabled, true);
  assert.equal(disabled.window.localStorage.getItem(TEST_KEYS.PREF_KEY), '1');
});

test('the cache keeps the 100 most recently used suggestions', async (t) => {
  const env = await setup(t);
  for (let i = 0; i < 101; i += 1) {
    if (i === 100) {
      await env.update({ sessionId: 's-0' });
      assert.match(env.ghostText(), /建议 0/);
    }
    await env.update({ sessionId: `s-${i}`, session: { running: false }, input: { draft: '' } });
    await env.finishTurn();
    await env.advance(350);
    assert.equal(env.requests.length, i + 1);
    await env.resolve(i, { suggestion: `建议 ${i}` });
    assert.ok(env.ghostText()?.includes(`建议 ${i}`));
  }
  await env.update({ sessionId: 's-0' });
  assert.match(env.ghostText(), /建议 0/, 'recently visited suggestion stays cached');
  await env.update({ sessionId: 's-1' });
  assert.equal(env.ghost(), null, 'least recently visited suggestion was evicted');
  await env.update({ sessionId: 's-100' });
  assert.match(env.ghostText(), /建议 100/);
  assert.equal(env.requests.length, 101);
});

test('会话版本推进后切回不显示旧建议，版本未变则继续复用缓存', async (t) => {
  const versions = { 'session-a': 10, 'session-b': 20 };
  const env = await setup(t, { props: { getSessionVersion: id => versions[id] ?? null } });
  await ready(env, '第一版的建议');
  assert.equal(env.requests.length, 1);

  // Unchanged version: switching away and back keeps showing cached suggestion.
  await env.update({ sessionId: 'session-b' });
  await env.update({ sessionId: 'session-a' });
  assert.ok(env.ghostText()?.includes('第一版的建议'), '版本未变切回仍显示缓存');

  // Session advances in the background: cached suggestion must be discarded.
  await env.update({ sessionId: 'session-b' });
  versions['session-a'] = 11;
  await env.update({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null, '版本已变不显示过期幽灵文本');
  assert.equal(env.requests.length, 1, '切回不盲目重发模型请求');
  await env.remount({ sessionId: 'session-a' });
  assert.equal(env.ghost(), null, '重新挂载后过期缓存也不会复活');
});

test('草稿含附件时视为非空：不请求预测且不显示幽灵层', async (t) => {
  const env = await setup(t);
  await ready(env, '一条建议');
  await env.update({ input: { draft: '', attachmentIds: ['att-1'] } });
  assert.equal(env.ghost(), null, '有附件时不绘制已有建议的幽灵层');
  await env.finishTurn();
  await env.advance(1000);
  assert.equal(env.requests.length, 1, '附件草稿阻止新预测请求');

  // Attachments present from mount also suppress prediction after a turn ends.
  const fresh = await setup(t, { props: { input: { draft: '', attachmentIds: ['img-1'] } } });
  await fresh.finishTurn();
  await fresh.advance(1000);
  assert.equal(fresh.requests.length, 0);
});

test('a queued message blocks prediction and a stale Tab does not overwrite the draft', async t => {
  let version = 1;
  const env = await setup(t, { props: { getSessionVersion: () => version } });
  await ready(env);
  version++;
  assert.equal((await env.event('keydown', { key: 'Tab' })).defaultPrevented, false);
  assert.equal(env.inputActions.inserted.length, 0);
  assert.equal(env.ghost(), null);
  await env.update({ input: { draft: '', queue: [{}] } });
  await env.finishTurn();
  await env.update({ input: { draft: '', queue: [] } });
  await env.advance(1000);
  assert.equal(env.requests.length, 1);
});

test('debug overlay reports state without replacing the ghost', async (t) => {
  const env = await setup(t, { debug: true });
  await ready(env, '调试建议');
  const text = debugText(env);
  assert.match(text, /running=false/);
  assert.match(text, /status=ready/);
  assert.match(text, /text="调试建议"/);
  assert.match(text, /sessionId=session-a/);
  assert.ok(env.ghost(), 'DOM ghost layer is still attached in debug mode');
});
}

// ---- Host 预测路由 ----
{
const user = (text) => ({ type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } });
const assistant = (text) => ({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } });
const ROUTE = { provider: 'test-provider', model: 'test-model' };
const DEFAULT_EVENTS = [user('帮我实现登录功能'), assistant('登录功能已经完成。')];
const OWNER = { principal: { kind: 'owner' } };

async function drainRequest() {
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function createHost(options = {}) {
  const calls = [];
  const lookedUp = [];
  const preparations = [];
  const events = options.events ?? DEFAULT_EVENTS;
  const reads = [];
  const session = {
    id: 'session-1',
    get seq() { return events.length; },
    async readEvents(from, to) { reads.push([from, to]); return events.slice(from, to); },
  };
  const agent = {
    session,
    model: { current: () => Object.hasOwn(options, 'sessionRoute') ? options.sessionRoute : ROUTE },
    status: options.agentStatus ?? 'idle',
    inbox: { nextTurn: [], nextStep: [] },
    ...options.agentExtras,
  };
  let handler;
  let token;
  let injectIndex;
  let routeRegistration;
  const cleanups = [];
  function stream(args) {
    calls.push(args);
    if (options.stream) return options.stream(args);
    return (async function* () {
      yield { type: 'text-delta', text: options.text ?? '请补充登录失败时的提示。' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  }
  const ctx = {
    agents: { get: (id) => {
      lookedUp.push(id);
      if (id !== 'session-1' || options.sessionMissing) return undefined;
      return agent;
    } },
    llm: {
      async prepareCall({ provider, model, ...controls }, signal, configure) {
        const modelInfo = options.modelInfo ?? {};
        const selected = configure(controls, modelInfo);
        preparations.push({ provider, model, signal, selected });
        if (options.prepare) await options.prepare();
        const config = { provider, model, ...selected };
        if (config.reasoningEffort === undefined && modelInfo.reasoning?.defaultEffort !== undefined) {
          config.reasoningEffort = modelInfo.reasoning.defaultEffort;
        }
        return { config, stream };
      },
    },
    inject: (services, activate) => {
      assert.deepEqual(services, ['webServer']);
      const scope = {
        effect(callback, label) {
          const dispose = callback();
          if (typeof dispose === 'function') cleanups.push(dispose);
          return dispose;
        },
        on(event, callback) {
          assert.equal(event, 'webserver/index-inject');
          injectIndex = callback;
          const table = indexFor(OWNER);
          assert.equal(table.length, 1);
          assert.equal(table[0].kind, 'global');
          assert.equal(table[0].name, TOKEN_GLOBAL);
          token = table[0].value;
        },
        webServer: {
          register(registration) {
            routeRegistration = registration;
            handler = registration.handler;
            return () => {};
          },
        },
      };
      activate(scope);
    },
  };
  if (!options.noWebServer) apply(ctx);
  else ctx.inject = () => { throw new Error('should not inject when disabled'); };

  function indexFor(peer) {
    const table = [];
    injectIndex(table, peer);
    return table;
  }

  function begin(options = {}) {
    const { method = 'POST', auth = token, headers = {} } = options;
    const peer = Object.hasOwn(options, 'peer') ? options.peer : OWNER;
    const req = new PassThrough();
    req.method = method;
    req.headers = { [TOKEN_HEADER]: auth, ...headers };
    const res = new EventEmitter();
    Object.assign(res, { writableEnded: false, destroyed: false, headers: {}, writes: 0, statusCode: undefined });
    res.setHeader = (key, value) => { res.headers[key] = value; };
    res.end = (text) => {
      res.writes += 1;
      res.writableEnded = true;
      res.body = JSON.parse(text);
    };
    const done = handler(req, res, peer);
    return { req, res, done };
  }

  async function request(body = { sessionId: 'session-1' }, beginOptions) {
    const pending = begin(beginOptions);
    pending.req.end(typeof body === 'string' ? body : JSON.stringify(body));
    await pending.done;
    return pending.res;
  }

  return { request, begin, calls, preparations, reads, lookedUp, indexFor, session, cleanups, getToken: () => token, getHandler: () => handler, getRegistration: () => routeRegistration };
}

/* ------------------------------ activation ------------------------------- */

test('真实 DSH 完成一轮后切换模型，预测使用新路由且不写入会话', {
  skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR, timeout: 10000,
}, () => withRuntime(async ({ ctx, create, requireDsh, mount }) => {
  await mount('tool-registry-native');
  const calls = [];
  const { LlmAdapter } = requireDsh('@deepseek-ai/dsh-llm');
  class LocalAdapter extends LlmAdapter {
    async *stream(options) {
      calls.push(options);
      const text = options.model === 'chat' ? '已完成排序。' : '再测试一下空数组。';
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'text-delta', index: 0, text };
      yield { type: 'block-end', index: 0, block: { type: 'text', text } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }
  ctx.llm.registerAdapter(['local'], new LocalAdapter());
  let endpoint;
  ctx.provide('webServer', { register(route) { endpoint = route; return () => { endpoint = undefined; }; } });
  const fiber = await ctx.plugin({ name, inject, apply });
  assert.equal(fiber.state, 2);
  assert.equal(endpoint.path, ROUTE_PATH);
  const table = [];
  ctx.emit('webserver/index-inject', table, OWNER);
  const token = table.find(row => row.name === TOKEN_GLOBAL).value;
  const handle = await create('predict', { agentOptions: { provider: 'local', model: 'chat' } });
  const { agent } = handle;
  agent.followup({ id: 'question', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请实现排序。' }] });
  await agent.whenIdle();
  const turn = (await agent.session.readEvents()).find(event => event.type === 'turn/end');
  assert.equal(turn?.data.reason.kind, 'completed', JSON.stringify(turn));
  const next = { provider: 'local', model: 'other' };
  agent.model.select(next);
  const before = await agent.session.readEvents();
  const req = Object.assign(new PassThrough(), { method: 'POST', headers: { [TOKEN_HEADER]: token } });
  const res = Object.assign(new PassThrough(), { setHeader() {} });
  const pending = endpoint.handler(req, res, OWNER);
  req.end(JSON.stringify({ sessionId: agent.id }));
  await pending;
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.read().toString());
  assert.equal(body.suggestion, '再测试一下空数组。', body.reason);
  assert.deepEqual(body.model, next);
  assert.deepEqual(calls.map(call => call.model), ['chat', 'other']);
  assert.match(calls[1].messages[0].content[0].text, /请实现排序。.*已完成排序。/);
  assert.deepEqual(await agent.session.readEvents(), before);
  await handle.dispose();
  await fiber.dispose();
  assert.equal(endpoint, undefined);
}));

test('activation registers one exact route and publishes a fresh capability token', () => {
  assert.equal(name, 'composer-predict-silicon-based');
  assert.deepEqual(inject, ['llm', 'agents']);
  const host = createHost();
  const registration = host.getRegistration();
  assert.equal(registration.kind, 'exact');
  assert.equal(registration.path, ROUTE_PATH);
  assert.equal(registration.auth, 'required');
  assert.match(host.getToken(), /^[A-Za-z0-9_-]{43}$/);

  const second = createHost();
  assert.notEqual(second.getToken(), host.getToken(), 'each host start gets its own token');
});

test('Peer-aware hosts inject tokens and run predictions only for the owner', async () => {
  const host = createHost();
  for (const peer of [{ principal: { kind: 'restricted' } }, {}, undefined]) {
    assert.deepEqual(host.indexFor(peer), []);
    const denied = await host.request({ sessionId: 'session-1' }, { peer });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.error.code, 'forbidden');
  }
  assert.deepEqual(host.lookedUp, []);
  assert.deepEqual(host.calls, []);

  assert.equal(host.indexFor(OWNER)[0].value, host.getToken());
  assert.equal((await host.request()).statusCode, 200);
  assert.equal(host.calls.length, 1);
});

test('profiles without a web server leave the plugin dormant', () => {
  const host = createHost({ noWebServer: true });
  assert.equal(host.getHandler(), undefined);
  assert.deepEqual(host.calls, []);
});

/* ------------------------------ transport -------------------------------- */

test('rejects wrong methods and bad capability tokens before reading the session or calling the model', async () => {
  const host = createHost();
  const wrongMethod = await host.request({ sessionId: 'session-1' }, { method: 'GET' });
  assert.equal(wrongMethod.statusCode, 405);
  assert.equal(wrongMethod.headers.allow, 'POST');
  assert.equal(wrongMethod.body.error.code, 'method-not-allowed');

  for (const auth of ['', 'wrong-token', host.getToken() + 'x', null]) {
    const denied = await host.request({ sessionId: 'session-1' }, { auth });
    assert.equal(denied.statusCode, 401);
    assert.equal(denied.body.error.code, 'unauthorized');
  }
  assert.equal(host.calls.length, 0);
});

test('validates the JSON body: malformed, oversized, and missing sessionId', async () => {
  const host = createHost();
  const malformed = await host.request('{not json');
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.body.error.code, 'invalid-request');

  const missing = await host.request({});
  assert.equal(missing.statusCode, 400);
  assert.equal(missing.body.error.message, 'sessionId is required');

  const blank = await host.request({ sessionId: '   ' });
  assert.equal(blank.statusCode, 400);

  const oversized = await host.request(JSON.stringify({ sessionId: 'session-1', pad: 'x'.repeat(LIMITS.bodyBytes) }));
  assert.equal(oversized.statusCode, 413);
  assert.equal(oversized.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(oversized.headers['cache-control'], 'no-store');
  assert.equal(host.calls.length, 0);
});

test('returns 409 when the session is not live or has no usable model route', async () => {
  const missing = await createHost({ sessionMissing: true }).request();
  assert.equal(missing.statusCode, 409);
  assert.match(missing.body.error.message, /not live/);

  const routeless = await createHost({ sessionRoute: undefined, events: [user('hi'), { type: 'request/header', data: { header: { config: null } } }] }).request();
  assert.equal(routeless.statusCode, 409);
  assert.match(routeless.body.error.message, /No model route/);
});

test('stream failure becomes a 500 without leaking partial output', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '半句' };
      throw Object.assign(new Error('socket closed: PRIVATE'), { statusCode: 99999 });
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.code, 'prediction-failed');
  assert.equal(response.body.error.message, 'prediction failed');
  assert.equal('suggestion' in response.body, false);
});

test('a provider finish error is reported as a failed prediction', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '部分' };
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited' } } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.message, 'prediction failed');
});

/* ------------------------------ request shape ----------------------------- */

test('calls the llm with the session model, bounded tokens, conversation prompt, and no durable side effects', async () => {
  const host = createHost();
  const response = await host.request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.suggestion, '请补充登录失败时的提示。');
  assert.deepEqual(response.body.model, ROUTE);

  assert.equal(host.calls.length, 1);
  const call = host.calls[0];
  assert.equal(call.provider, ROUTE.provider);
  assert.equal(call.model, ROUTE.model);
  assert.equal(call.maxTokens, LIMITS.outputTokens);
  assert.equal(Object.hasOwn(call, 'reasoningEffort'), false, 'models without reasoning keep their adapter defaults');
  assert.equal(call.sessionId, 'session-1');
  assert.ok(call.signal instanceof AbortSignal);
  assert.match(call.system, /Predict the single next message/i);
  assert.match(call.system, /conversation data/i);
  assert.equal(call.messages.length, 1);
  assert.equal(call.messages[0].role, 'user');
  assert.equal(call.messages[0].content[0].type, 'text');
  assert.match(call.messages[0].content[0].text, /帮我实现登录功能/);
  assert.match(call.messages[0].content[0].text, /登录功能已经完成/);
  assert.equal(response.body.debug.finishKind, 'stop');
  assert.deepEqual(response.body.debug.route, ROUTE);
});

for (const { description, effortIds, defaultEffort, override } of [
  { description: 'uses low even when the conversation uses high', effortIds: ['off', 'low', 'high'], defaultEffort: 'high', override: 'low' },
  { description: 'uses minimal when low is unavailable', effortIds: ['minimal', 'medium', 'high'], defaultEffort: 'high', override: 'minimal' },
  { description: 'keeps an adapter default of off', effortIds: ['off', 'low', 'high'], defaultEffort: 'off' },
  { description: 'keeps an adapter default of none', effortIds: ['none', 'low', 'high'], defaultEffort: 'none' },
  { description: 'keeps an adapter default of minimal', effortIds: ['minimal', 'low', 'high'], defaultEffort: 'minimal' },
  { description: 'uses the adapter default when lower levels are unavailable', effortIds: ['medium', 'high'], defaultEffort: 'medium' },
  { description: 'omits the effort for a model without reasoning controls' },
]) {
  test(`prediction ${description}`, async () => {
    const modelInfo = effortIds === undefined ? {} : {
      reasoning: { efforts: effortIds.map((id) => ({ id })), defaultEffort },
    };
    const host = createHost({ sessionRoute: { ...ROUTE, reasoningEffort: 'high' }, modelInfo });
    assert.equal((await host.request()).statusCode, 200);
    assert.equal(host.preparations.length, 1);
    assert.equal(host.calls.length, 1);
    const [{ provider, model, signal, selected }] = host.preparations;
    assert.deepEqual({ provider, model }, ROUTE);
    assert.deepEqual(selected, {
      maxTokens: LIMITS.outputTokens,
      ...(override === undefined ? {} : { reasoningEffort: override }),
    });
    assert.equal(host.calls[0].signal, signal);
    assert.equal(host.calls[0].reasoningEffort, override ?? defaultEffort);
  });
}

test('runtime context never enters the model prompt or displaces the latest user message', async () => {
  const events = [
    user('真实用户的问题'),
    { type: 'user/message', data: { content: 'runtime snapshot', source: { kind: 'runtime-context' } } },
    { type: 'user/message', data: { message: { content: 'runtime clear', source: { kind: 'runtime-context' } } } },
    ...Array.from({ length: 19 }, () => assistant('a'.repeat(2000))),
  ];
  const host = createHost({ events });
  assert.equal((await host.request()).statusCode, 200);
  const prompt = host.calls[0].messages[0].content[0].text;
  assert.match(prompt, /真实用户的问题/);
  assert.doesNotMatch(prompt, /runtime snapshot|runtime clear/);

  const contextOnly = createHost({ events: events.slice(1, 3) });
  assert.equal((await contextOnly.request()).body.reason, 'empty-thread');
  assert.deepEqual(contextOnly.calls, []);
});

test('only direct human prompts count as user messages', () => {
  const event = (content, source) => ({ type: 'user/message', data: { content, source } });
  const events = [
    event('用户真正的目标', { kind: 'user' }),
    assistant('好的'),
    ...['goal', 'skill', 'agent-instructions', 'webhook'].map((kind) => event(`injected ${kind}`, { kind })),
  ];
  assert.deepEqual(JSON.parse(buildTranscript(events, 2)), [
    { role: 'user', text: '用户真正的目标' }, { role: 'assistant', text: '好的' },
  ]);
});

test('a prediction override selects its own adapter without changing the session model', async () => {
  const host = createHost({ modelInfo: {} });
  const model = { provider: 'other', model: 'small' };
  const response = await host.request({ sessionId: 'session-1', model: { ...model, maxTokens: 1 } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.model, model);
  assert.equal(host.preparations[0].provider, model.provider);
  assert.equal(host.calls[0].model, model.model);
  assert.equal(host.calls[0].maxTokens, LIMITS.outputTokens);
  assert.deepEqual((await host.request()).body.model, ROUTE);
});

test('invalid or unavailable prediction models never retry with the session model', async () => {
  const host = createHost({ stream() { throw new Error('unavailable'); } });
  const sessionId = 'session-1';
  for (const model of [{ provider: 'other' }, { provider: ' ', model: 'small' }, 'small']) {
    assert.equal((await host.request({ sessionId, model })).statusCode, 400);
  }
  assert.equal(host.calls.length, 0);
  const model = { provider: 'other', model: 'small' };
  assert.equal((await host.request({ sessionId, model })).statusCode, 500);
  assert.equal(host.calls.length, 1);
  assert.equal(host.calls[0].provider, model.provider);
});

test('the current agent selection takes precedence over the previous request header', async () => {
  const direct = createHost({ sessionRoute: { provider: ' direct ', model: ' m1 ' }, events: [...DEFAULT_EVENTS, { type: 'request/header', data: { header: { config: { provider: 'event', model: 'm0' } } } }] });
  assert.equal((await direct.request()).statusCode, 200);
  assert.deepEqual({ provider: direct.calls[0].provider, model: direct.calls[0].model }, { provider: 'direct', model: 'm1' });

  const missing = createHost({ sessionRoute: null, events: [...DEFAULT_EVENTS, { type: 'request/header', data: { header: { config: ROUTE } } }] });
  assert.equal((await missing.request()).statusCode, 409);
  assert.equal(missing.calls.length, 0);
  assert.deepEqual(missing.reads, []);
});

test('empty conversation returns no suggestion without calling the model', async () => {
  for (const events of [[], [{ type: 'assistant/message', data: { message: { content: [{ type: 'tool-call', id: 'x' }] } } }], [{ type: 'user/message', data: { content: '   ' } }]]) {
	  const host = createHost({ events });
	  const response = await host.request();
	  assert.equal(response.statusCode, 200);
	  assert.equal(response.body.suggestion, null);
	  assert.equal(response.body.reason, 'empty-thread');
	  assert.equal(host.calls.length, 0);
  }
});

test('an explicit context message count bounds the transcript sent to the model', async () => {
  const events = [];
  for (let i = 0; i < 12; i += 1) {
    events.push(user(`用户消息 ${i}`));
    events.push(assistant(`助手回复 ${i}`));
  }
  const host = createHost({ events });
  const response = await host.request({ sessionId: 'session-1', messages: 4 });
  assert.equal(response.statusCode, 200);
  const prompt = host.calls[0].messages[0].content[0].text;
  const rows = JSON.parse(prompt.split('\n')[1]);
  assert.equal(rows.length, 4);
  assert.equal(response.body.debug.messages, 4);
});

test('the context message count defaults to 18 and rejects values outside the supported range', async () => {
  const host = createHost();
  const ok = await host.request();
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.debug.messages, LIMITS.messages);

  for (const messages of [0, 1, 51, 4.5, '6']) {
    const rejected = await host.request({ sessionId: 'session-1', messages });
    assert.equal(rejected.statusCode, 400, String(messages));
    assert.match(rejected.body.error.message, /messages must be an integer between 2 and 50/);
  }
  // null is treated like an omitted field and keeps the default.
  const nulled = await host.request({ sessionId: 'session-1', messages: null });
  assert.equal(nulled.statusCode, 200);
  assert.equal(nulled.body.debug.messages, LIMITS.messages);
});

/* ------------------------------ transcript ------------------------------- */

test('transcript keeps only plain user and assistant text as JSON rows', () => {
  const events = [
    user('第一条问题'),
    { type: 'tool/call', data: { content: '工具输出不应出现' } },
    assistant('第一条回答'),
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'image', data: 'xxx' }, { type: 'text', text: '带图的追问' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'reasoning', text: '思考过程' }, { type: 'text', text: '带推理的回答' }] } } },
    { type: 'assistant/message', data: { content: '纯字符串回答' } },
    { type: 'user/message', data: { message: { content: [{ type: 'text', text: '嵌套结构' }] } } },
  ];
  const rows = JSON.parse(buildTranscript(events));
  assert.deepEqual(rows, [
    { role: 'user', text: '第一条问题' },
    { role: 'assistant', text: '第一条回答' },
    { role: 'user', text: '带图的追问' },
    { role: 'assistant', text: '带推理的回答' },
  ]);
  for (const excluded of ['工具输出不应出现', '思考过程', 'image']) {
    assert.equal(buildTranscript(events).includes(excluded), false);
  }
  assert.equal(buildTranscript([]), '');
  assert.equal(buildTranscript(null), '');
});

test('transcript keeps the latest user goal and at most 18 newest messages inside 12000 characters', () => {
  const events = [user('最初的目标：把登录和注册都做完并补充文档。')];
  for (let i = 0; i < 40; i += 1) {
    events.push(assistant(`第 ${i} 段很长的回答 ` + '甲'.repeat(900)));
  }
  events.push(assistant('最后一次回答'));
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars, `transcript is ${transcript.length} chars`);
  const rows = JSON.parse(transcript);
  assert.ok(rows.length <= LIMITS.messages);
  assert.equal(rows[0].role, 'user');
  assert.match(rows[0].text, /最初的目标/);
  assert.equal(rows.at(-1).text, '最后一次回答');
  // The retained rows remain in chronological order.
  const indices = rows.slice(1).map((row) => (row.text === '最后一次回答' ? 'last' : Number(row.text.match(/^第 (\d+) 段/)?.[1])));
  const numeric = indices.filter((value) => Number.isInteger(value));
  assert.deepEqual(numeric, [...numeric].sort((a, b) => a - b));
  assert.equal(indices.at(-1), 'last');
});

test('a bounded prediction never extracts text outside the selected history', () => {
  const old = { get type() { assert.fail('old history must not be read'); } };
  const events = [old, user('新问题'), assistant('新回答')];
  assert.equal(JSON.parse(buildTranscript(events, 2)).length, 2);
});

test('an explicit message limit caps the transcript rows without exceeding the character budget', () => {
  const events = [user('最初的目标')];
  for (let i = 0; i < 30; i += 1) events.push(assistant(`第 ${i} 段回答 ` + '乙'.repeat(1500)));
  for (const limit of [2, 5, 50]) {
    const transcript = buildTranscript(events, limit);
    const rows = JSON.parse(transcript);
    assert.ok(rows.length <= limit, `${limit}: ${rows.length} rows`);
    assert.ok(transcript.length <= LIMITS.transcriptChars);
  }
  // A value outside the supported range falls back to the default.
  assert.equal(JSON.parse(buildTranscript(events, 0)).length, JSON.parse(buildTranscript(events)).length);
});

test('transcript bounds each message by its escaped JSON size and handles control characters', () => {
  const huge = '换行\n\t"quote"\\slash' + '😀'.repeat(5000);
  const events = [user(huge), assistant('好')];
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars);
  const rows = JSON.parse(transcript);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.ok(JSON.stringify(row).length <= LIMITS.messageChars, `row costs ${JSON.stringify(row).length}`);
  }
  assert.match(rows[0].text, /^换行\n\t"quote"\\slash/);
  assert.ok(rows[0].text.includes('… omitted …'));
  const escaped = buildTranscript([user('"'.repeat(3000)), assistant('ok')]);
  for (const row of JSON.parse(escaped)) assert.ok(JSON.stringify(row).length <= LIMITS.messageChars);
});

test('transcript budget accounts for JSON punctuation between rows', () => {
  const events = [];
  for (let i = 0; i < 18; i += 1) events.push(user('用户消息 ' + i + ' ' + '字'.repeat(1500)));
  const transcript = buildTranscript(events);
  assert.ok(transcript.length <= LIMITS.transcriptChars);
  const rows = JSON.parse(transcript);
  assert.ok(rows.length >= 2 && rows.length <= 18);
  assert.equal(rows.at(-1).role, 'user');
});

/* ------------------------------ stream output ----------------------------- */

test('collector: indexed deltas interleaved with authoritative completed blocks and non-text blocks', () => {
  const collector = createTextCollector();
  collector.push({ type: 'text-delta', index: 2, text: '再检查' });
  collector.push({ type: 'text-delta', index: 0, text: '先测试，' });
  collector.push({ type: 'block-end', index: 1, block: { type: 'reasoning', text: 'private' } });
  collector.push({ type: 'block-end', index: 0, block: { type: 'text', text: '先测试，' } });
  collector.push({ type: 'block-end', index: 2, block: { type: 'text', text: '再检查结果。' } });
  assert.equal(collector.text(), '先测试，再检查结果。');
  assert.equal(collector.deltaCount, 2);
});

test('collector: completed block replaces streamed deltas at the same index instead of duplicating', () => {
  const collector = createTextCollector();
  collector.push({ type: 'text-delta', index: 0, text: '你要我帮' });
  collector.push({ type: 'text-delta', index: 0, text: '你做什么？' });
  collector.push({ type: 'block-end', index: 0, block: { type: 'text', text: '你要我帮你做什么？' } });
  assert.equal(collector.text(), '你要我帮你做什么？');
  collector.push({ type: 'block-end', index: 0, block: { type: 'text', text: '改写' } });
  assert.equal(collector.length, 2);
});

test('collector: unindexed providers emit ordered blocks and indexed deltas feed unindexed block-end', () => {
  const plain = createTextCollector();
  plain.push({ type: 'block-end', block: { type: 'text', text: '请补充测试，' } });
  plain.push({ type: 'block-end', block: { type: 'text', text: '然后解释结果。' } });
  assert.equal(plain.text(), '请补充测试，然后解释结果。');

  const mixed = createTextCollector();
  mixed.push({ type: 'text-delta', text: '第一块' });
  mixed.push({ type: 'text-delta', text: '拼接' });
  mixed.push({ type: 'block-end', block: { type: 'text', text: '第一块拼接' } });
  mixed.push({ type: 'text-delta', text: '第二块' });
  mixed.push({ type: 'block-end', block: { type: 'text', text: '第二块' } });
  assert.equal(mixed.text(), '第一块拼接第二块');
});

test('finalizeSuggestion follows the output contract', () => {
  assert.equal(finalizeSuggestion('  ').suggestion, null);
  assert.equal(finalizeSuggestion('  ').reason, 'empty-output');
  for (const skip of ['SKIP', 'skip', 'Skip', '  SKIP\n']) {
    assert.deepEqual(finalizeSuggestion(skip).suggestion, null);
    assert.equal(finalizeSuggestion(skip).reason, 'skipped');
  }
  assert.equal(finalizeSuggestion('SKIP this thought')?.suggestion, 'SKIP this thought');
  assert.equal(finalizeSuggestion('  `npm test`  ')?.suggestion, '`npm test`', 'backticks preserved');
  assert.equal(finalizeSuggestion('"为什么？"')?.suggestion, '"为什么？"', 'quotes preserved');
  const max = '😀'.repeat(LIMITS.suggestionChars);
  assert.equal(finalizeSuggestion(max).suggestion, max, 'limit counts code points');
  assert.equal(finalizeSuggestion(max + 'x').reason, 'too-long');
  assert.equal(finalizeSuggestion('a'.repeat(LIMITS.suggestionChars + 1)).suggestion, null);
});

test('block-end-only streams are supported end to end', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'block-end', block: { type: 'text', text: '请补充测试，' } };
      yield { type: 'block-end', block: { type: 'text', text: '然后解释结果。' } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, '请补充测试，然后解释结果。');
  assert.equal(response.body.debug.textDeltas, 0);
});

test('exhausted token budget reports incomplete even when the partial text looks short', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', index: 0, text: '请执行 `npm' };
      yield { type: 'finish', reason: { kind: 'max-tokens' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.suggestion, null);
  assert.equal(response.body.reason, 'incomplete');
});

test('a missing finish or a tool request cannot yield a partial suggestion', async () => {
  for (const reason of [null, { kind: 'tool-calls' }]) {
    const host = createHost({ stream: async function* () {
      yield { type: 'text-delta', text: 'partial' };
      if (reason) yield { type: 'finish', reason };
    } });
    assert.deepEqual((await host.request()).body, { suggestion: null, reason: 'incomplete' });
  }
});

test('runaway output is abandoned as soon as it passes the early-stop bound', async () => {
  let pulled = 0;
  let closed = false;
  const host = createHost({
    stream: () => (async function* () {
      try {
        for (;;) {
          pulled += 1;
          yield { type: 'text-delta', text: '很长'.repeat(100) };
        }
      } finally {
        closed = true;
      }
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, null);
  assert.equal(response.body.reason, 'too-long');
  assert.ok(pulled < 15, `stopped early after ${pulled} chunks`);
  assert.equal(closed, true, 'the provider stream is closed on early return');
});

test('provider-reported aborts return 499 cancelled', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', text: '部分' };
      yield { type: 'finish', reason: { kind: 'aborted' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.statusCode, 499);
  assert.equal(response.body.error.code, 'cancelled');
});

test('usage and finish metadata are reported in debug', async () => {
  const host = createHost({
    stream: () => (async function* () {
      yield { type: 'text-delta', index: 0, text: ' 再跑一次测试。 ' };
      yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 8, reasoningTokens: 0 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  });
  const response = await host.request();
  assert.equal(response.body.suggestion, '再跑一次测试。');
  assert.deepEqual(response.body.debug.usage, { inputTokens: 120, outputTokens: 8, reasoningTokens: 0 });
  assert.equal('rawText' in response.body.debug, false);
  assert.equal(response.body.debug.textDeltas, 1);
});

/* ------------------------------ cancellation ------------------------------ */

test('a stuck preparation is evicted at the deadline so the same cursor can be retried', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const host = createHost({ prepare: () => ++attempts === 1 ? new Promise(() => {}) : undefined });
  const pending = host.request();
  await drainRequest();
  t.mock.timers.tick(LIMITS.requestMs);
  assert.equal((await pending).statusCode, 504);
  assert.equal((await host.request()).statusCode, 200);
  assert.equal(attempts, 2);
  assert.equal(host.calls.length, 1);
});

test('unloading the plugin aborts pending reads and model preparations', async () => {
  const host = createHost({ prepare: () => new Promise(() => {}) });
  const body = host.begin();
  const pending = host.request();
  await drainRequest();
  for (const dispose of host.cleanups) dispose();
  assert.equal((await pending).statusCode, 499);
  await body.done;
  assert.equal(body.res.statusCode, 499);
  assert.equal(host.preparations[0].signal.aborted, true);
  assert.equal(host.calls.length, 0);
});

test('new activity during model preparation skips dispatch of a stale transcript', async () => {
  const events = [...DEFAULT_EVENTS];
  const host = createHost({ events, prepare: () => events.push(user('新任务')) });
  assert.deepEqual((await host.request()).body, { suggestion: null, reason: 'session-changed' });
  assert.equal(host.calls.length, 0);
});

test('a model stream that ignores cancellation is bounded by the 30 second deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let providerSignal;
  const host = createHost({
    stream: (args) => {
      providerSignal = args.signal;
      return (async function* () {
        yield { type: 'text-delta', text: '一直不结束' };
        await new Promise(() => {});
      })();
    },
  });
  const pending = host.begin();
  pending.req.end(JSON.stringify({ sessionId: 'session-1' }));
  await drainRequest();
  assert.ok(providerSignal instanceof AbortSignal, 'the model call started');
  t.mock.timers.tick(LIMITS.requestMs - 1);
  assert.equal(pending.res.writes, 0);
  t.mock.timers.tick(1);
  await pending.done;
  assert.equal(pending.res.statusCode, 504);
  assert.equal(pending.res.body.error.code, 'prediction-timeout');
  assert.equal(providerSignal.aborted, true);
});

test('a request body that never finishes is bounded by the same deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = createHost();
  const pending = host.begin();
  pending.req.write('{"sessionId":"session-1"');
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
  t.mock.timers.tick(LIMITS.requestMs);
  await pending.done;
  assert.equal(pending.res.statusCode, 504);
  assert.equal(host.calls.length, 0);
});

test('closing the response early cancels the prediction without writing to a dead response', async () => {
  let providerSignal;
  let release;
  const stalled = new Promise((resolve) => { release = resolve; });
  const host = createHost({
    stream: (args) => {
      providerSignal = args.signal;
      return (async function* () {
        yield { type: 'text-delta', text: '部分' };
        await stalled;
        yield { type: 'text-delta', text: '迟到' };
      })();
    },
  });
  const pending = host.begin();
  pending.req.end(JSON.stringify({ sessionId: 'session-1' }));
  await drainRequest();
  assert.ok(providerSignal instanceof AbortSignal, 'the model call started');
  pending.res.destroyed = true;
  pending.res.emit('close');
  await pending.done;
  release();
  assert.equal(providerSignal.aborted, true);
  assert.equal(pending.res.writes, 0, 'no response is written after the client went away');
});

test('两个窗口并发请求同一游标时合并为一次底层模型调用，完成后可再次预测', async () => {
  const host = createHost({
    stream: () => (async function* () {
      await new Promise(resolve => setTimeout(resolve, 15));
      yield { type: 'text-delta', text: '合并后的建议' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  });
  const [first, second] = await Promise.all([
    host.request({ sessionId: 'session-1' }),
    host.request({ sessionId: 'session-1' }),
  ]);
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(first.body.suggestion, '合并后的建议');
  assert.deepEqual(first.body, second.body);
  assert.equal(host.calls.length, 1, '并发相同参数只调用一次模型');
  assert.deepEqual(host.reads, [[0, 2]], '并发相同参数只读取一次会话');

  // Settled entry removed from pool: a later request makes a fresh call.
  const third = await host.request({ sessionId: 'session-1' });
  assert.equal(third.statusCode, 200);
  assert.equal(host.calls.length, 2);
});

test('单飞合并中单个窗口取消不会中断另一窗口的预测流', async () => {
  let closedEarly = false;
  const host = createHost({
    stream: () => (async function* () {
      try {
        yield { type: 'text-delta', text: '窗口共享' };
        await new Promise(resolve => setTimeout(resolve, 20));
        yield { type: 'text-delta', text: '的建议' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } finally {
        closedEarly = true;
      }
    })(),
  });
  const a = host.begin();
  const b = host.begin();
  a.req.end(JSON.stringify({ sessionId: 'session-1' }));
  b.req.end(JSON.stringify({ sessionId: 'session-1' }));
  await drainRequest();
  assert.equal(host.calls.length, 1);
  a.req.emit('aborted');
  await a.done;
  assert.equal(closedEarly, false, '另一窗口仍在订阅时底层流不被取消');
  await b.done;
  assert.equal(b.res.statusCode, 200);
  assert.equal(b.res.body.suggestion, '窗口共享的建议');
  assert.equal(closedEarly, true);
});

test('会话运行中或收件箱有待处理输入时不做预测', async () => {
  const running = await createHost({ agentStatus: 'running' }).request();
  assert.equal(running.statusCode, 200);
  assert.equal(running.body.suggestion, null);
  assert.equal(running.body.reason, 'agent-busy');
  for (const queue of ['nextStep', 'nextTurn']) {
    const hostBusy = createHost({ agentExtras: { inbox: { nextTurn: [], nextStep: [], [queue]: [user('排队中')] } } });
    const pendingInbox = await hostBusy.request();
    assert.equal(pendingInbox.body.suggestion, null);
    assert.equal(pendingInbox.body.reason, 'agent-busy');
    assert.deepEqual(hostBusy.reads, []);
    assert.equal(hostBusy.calls.length, 0);
  }
});

test('取消或客户端断开时忽略 signal 的底层生成器也通过 iterator.return 关闭', async () => {
  let closed = false;
  let iterations = 0;
  const host = createHost({
    stream: () => (async function* () {
      try {
        for (;;) {
          iterations += 1;
          // Ignore `signal` deliberately; yields at 5ms keep event loop responsive.
          await new Promise(resolve => setTimeout(resolve, 5));
          yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } };
        }
      } finally {
        closed = true;
      }
    })(),
  });
  const pending = host.begin();
  pending.req.end(JSON.stringify({ sessionId: 'session-1' }));
  while (iterations < 2) await new Promise(resolve => setTimeout(resolve, 5));
  pending.req.emit('aborted');
  await pending.done;
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(closed, true, '底层 async generator 的 finally 在取消后执行');
});
}
