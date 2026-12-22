/**
 * Test support: a tiny browser-ish environment and hook runner for the client
 * half. It is deliberately dependency-free: the plugin ships no runtime
 * dependencies, so the test suite does not need any either.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js';

const PREF_KEY = 'dsh.composer-predict.enabled';
const DEBUG_KEY = 'dsh.composer-predict.debug';

/* ------------------------------- fake clock ------------------------------- */

export function createClock() {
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

export function createDOM() {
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

export function findNode(tree, predicate) {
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

export async function settleAsync() {
  for (let i = 0; i < 3; i += 1) {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Load client.js in a fresh VM sandbox, activate it against a mock slot host
 * and mount both contributed components.
 */
export async function createClientEnv(options = {}) {
  const dom = createDOM();
  const { window, document, clock } = dom;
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
        if (id === 'react') return react.React;
        throw new Error(`unexpected require(${id})`);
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

  const panels = createPanelRegistry();
  let unregister;
  const registered = { locale: null, slots: new Map() };
  const ctx = {
    effect(callback) { return callback(); },
    inject(services, activate) {
      if (services[0] !== 'siliconSettings') throw new Error('unexpected optional service');
      if (options.standalone) return;
      activate({
        effect(callback) { unregister = callback(); },
        siliconSettings: { registerGeneralSection: panels.register },
      });
    },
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
  const [settings] = panels.getSnapshot();
  if (!dockSlot || registered.slots.size !== 1 || (!options.standalone && !settings)) throw new Error('unexpected registrations');

  const dict = registered.locale.dictionaries.zh;
  const t = (key) => dict[key] ?? key;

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
      unregister?.();
      if (typeof dispose === 'function') dispose();
      await settleAsync();
    },
  };
  return env;
}

export const TEST_KEYS = { PREF_KEY, DEBUG_KEY };
