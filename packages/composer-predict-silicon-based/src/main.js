/**
 * composer-predict-silicon-based — client half.
 *
 * The `conversation.input.dock` slot watches for the assistant turn to finish,
 * asks the host for one prediction, and paints it as a view-only ghost
 * layer inside the composer.
 *
 * The ghost layer is never part of the Lexical document. It is an absolutely
 * positioned DOM sibling of the editor root, aligned to the editor's content
 * box with the editor's own computed font metrics. Accepting (Tab) inserts
 * the text through the same `inputActions.insertText` path as typing, so the
 * result is an ordinary editable draft and is never sent automatically.
 *
 * Ready predictions are kept in page memory per session (bounded LRU). A
 * pending request is never cached; it is aborted when its session is left or
 * its turn is superseded.
 */
import React from 'react';
import { createHostConfig } from '../../../shared/host-config.js';
import { createModelCatalog } from '../../../shared/model-catalog.js';
import { PluginSettings } from './plugin-settings.js';
const h = React.createElement;

const NS = 'composer-predict-silicon-based';
const ROUTE = '/composer-predict-silicon-based/predict';
const TOKEN_GLOBAL = '__DSH_SILICON_COMPOSER_PREDICT_TOKEN__';
const TOKEN_HEADER = 'x-composer-predict-token';
const PREF_KEY = 'dsh.composer-predict.enabled';
const PENDING_DISABLE_KEY = 'dsh.composer-predict.pendingDisable';
const MODEL_KEY = 'dsh.silicon-based.composer-predict.model';
const CONTEXT_KEY = 'dsh.silicon-based.composer-predict.contextMessages';
const DEBUG_KEY = 'dsh.composer-predict.debug';
const STYLE_ID = 'composer-predict-silicon-based-style';
const HIDE_ATTR = 'data-composer-predict-hidden';

const SETTLE_MS = 350;
const CLIENT_TIMEOUT_MS = 35000;
const MAX_CACHED_SESSIONS = 100;
const DEFAULT_CONTEXT_MESSAGES = 18;
const MIN_CONTEXT_MESSAGES = 2;
const MAX_CONTEXT_MESSAGES = 50;

const zh = {
  'prediction.pressTabToAccept': '按 Tab 接受',
  'settings.section': '输入预测',
  'settings.title': '开启输入预测',
  'settings.notSynced': '输入预测仅在本地关闭，尚未同步到宿主。',
  'settings.retry': '重试',
  'settings.description': '开启后每次预测会额外调用一次模型。按 Tab 填入草稿。',
  'settings.model': '输入预测使用的模型',
  'settings.modelHint': '默认跟随当前会话。指定模型后，近期对话文本会发送给该模型，仅用于预测。',
  'settings.context': '上下文条数',
  'settings.contextHint': '只取最近的用户和助手纯文本消息；数值越大，每次预测消耗的 token 越多。',
  'settings.modelFollow': '跟随当前会话',
  'settings.modelLoadFailed': '模型目录加载失败。',
  'settings.contextInvalid': '请输入 2 到 50 之间的整数。',
  'picker.title': '选择输入预测模型',
  'picker.search': '搜索模型…',
  'picker.saving': '保存中…',
  'picker.empty': '没有可用模型',
  'picker.noResults': '没有匹配的模型',
  'picker.loading': '加载模型…',
  'picker.retry': '重试',
  'picker.providerFailure': '部分模型加载失败',
  'picker.failed': '模型加载失败',
  'picker.select': '选择模型',
  'picker.providerAccount': 'DeepSeek 账号',
  'picker.all': '全部',
  'picker.resize': '调整宽度',
};
const en = {
  'prediction.pressTabToAccept': 'Press Tab to accept',
  'settings.section': 'Composer Predict',
  'settings.title': 'Enable input predictions',
  'settings.notSynced': 'Predictions are off locally. This change has not synced to the Host.',
  'settings.retry': 'Retry',
  'settings.description': 'When enabled, each prediction uses one extra model call. Press Tab to insert the draft.',
  'settings.model': 'Model for input predictions',
  'settings.modelHint': 'Defaults to the session model. Selecting another model sends recent conversation text to it for predictions.',
  'settings.context': 'Context messages',
  'settings.contextHint': 'Only recent plain user and assistant messages are included; a larger value costs more tokens per prediction.',
  'settings.modelFollow': 'Follow the current session',
  'settings.modelLoadFailed': 'Could not load the model catalog.',
  'settings.contextInvalid': 'Enter an integer from 2 to 50.',
  'picker.title': 'Choose a prediction model',
  'picker.search': 'Search models…',
  'picker.saving': 'Saving…',
  'picker.empty': 'No models available',
  'picker.noResults': 'No matching models',
  'picker.loading': 'Loading models…',
  'picker.retry': 'Retry',
  'picker.providerFailure': 'Some models failed to load',
  'picker.failed': 'Could not load models',
  'picker.select': 'Choose model',
  'picker.providerAccount': 'DeepSeek account',
  'picker.all': 'All',
  'picker.resize': 'Resize',
};

function readFlag(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function debugEnabled() {
  return readFlag(DEBUG_KEY) === '1';
}

/* ---------------------------------------------------------------------- */
/* Transport                                                               */
/* ---------------------------------------------------------------------- */

async function requestPrediction(payload, signal) {
  const token = typeof window[TOKEN_GLOBAL] === 'string' ? window[TOKEN_GLOBAL] : '';
  if (token === '') throw new Error('prediction capability token is missing; refresh the page');
  const response = await fetch(ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [TOKEN_HEADER]: token },
    body: JSON.stringify(payload),
    signal,
    priority: 'low',
    credentials: 'same-origin',
  });
  if (!response.ok) {
    let message = `prediction request failed (HTTP ${response.status})`;
    try {
      const body = await response.json();
      if (typeof body?.error?.message === 'string' && body.error.message !== '') message = body.error.message;
    } catch {
      // Keep the status line when the error body is not JSON.
    }
    throw new Error(message);
  }
  return await response.json();
}

/* ---------------------------------------------------------------------- */
/* Tiny external stores                                                    */
/* ---------------------------------------------------------------------- */

function createAtom(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function normalizeModel(value) {
  if (value === null) return null;
  if (typeof value?.provider !== 'string' || typeof value?.model !== 'string') return undefined;
  const provider = value.provider.trim();
  const model = value.model.trim();
  return provider && model ? { provider, model } : undefined;
}

function readModel() {
  try { return normalizeModel(JSON.parse(readFlag(MODEL_KEY))) ?? null; } catch { return null; }
}

function normalizeContextMessages(value) {
  return Number.isInteger(value) && value >= MIN_CONTEXT_MESSAGES && value <= MAX_CONTEXT_MESSAGES
    ? value
    : undefined;
}

function readContextMessages() {
  const raw = readFlag(CONTEXT_KEY);
  if (raw === null) return DEFAULT_CONTEXT_MESSAGES;
  return normalizeContextMessages(Number(raw)) ?? DEFAULT_CONTEXT_MESSAGES;
}

function createPreferences(discardPredictions) {
  // A cached "off" may be stale. Only an unacknowledged user action
  // takes precedence over the Host when a fresh page reads preferences.
  let pendingDisable = readFlag(PENDING_DISABLE_KEY);
  // A quick off/on returns to the previous baseline. Keep the explicit
  // re-enable through a conflicting write, but never persist it as pending.
  let reopening = null;
  let disposed = false;
  const retryNeeded = createAtom(false);
  const atom = createAtom({
    enabled: !pendingDisable && readFlag(PREF_KEY) !== '0',
    model: readModel(),
    messages: readContextMessages(),
  });
  let host = null;

  function markDisable(token) {
    pendingDisable = token;
    retryNeeded.set(false);
    try {
      if (token) window.localStorage.setItem(PENDING_DISABLE_KEY, token);
      else window.localStorage.removeItem(PENDING_DISABLE_KEY);
    } catch { /* memory only */ }
  }

  function acknowledge(token, result) {
    if (!token || disposed || token !== pendingDisable) return;
    if (result?.ok && result.data?.enabled === false) {
      // A different window may already have issued a newer disable.
      const stored = readFlag(PENDING_DISABLE_KEY);
      if (stored && stored !== token) return;
      if (stored === token) {
        // Readers see the switch before they see the pending marker go away.
        try { window.localStorage.setItem(PREF_KEY, '0'); } catch { /* memory only */ }
      }
      markDisable(null);
    } else {
      retryNeeded.set(true);
    }
  }

  async function persist() {
    const token = pendingDisable;
    const attempt = reopening;
    try {
      const result = await host.sync();
      acknowledge(token, result);
      return result;
    } catch (error) {
      acknowledge(token, null);
      throw error;
    } finally {
      if (reopening === attempt) reopening = null;
    }
  }

  // Read the latest revision and unrelated preferences before retrying.
  // An absent configuration may already have been seeded by the bridge.
  async function resume(read) {
    const token = pendingDisable;
    retryNeeded.set(false);
    const result = await read;
    if (disposed || !token || token !== pendingDisable || result.deferredToQueuedPush) return;
    if (!result.ok || result.data) acknowledge(token, result);
    else await persist().catch(() => {});
  }

  const writeCache = (next) => {
    try {
      window.localStorage.setItem(PREF_KEY, next.enabled ? '1' : '0');
      if (next.model === null) window.localStorage.removeItem(MODEL_KEY);
      else window.localStorage.setItem(MODEL_KEY, JSON.stringify(next.model));
      if (next.messages === DEFAULT_CONTEXT_MESSAGES) window.localStorage.removeItem(CONTEXT_KEY);
      else window.localStorage.setItem(CONTEXT_KEY, String(next.messages));
    } catch {
      // Memory only when storage is unavailable.
    }
  };

  const commit = (next, source) => {
    const previous = atom.get();
    const modelChanged = previous.model?.provider !== next.model?.provider || previous.model?.model !== next.model?.model;
    const changed = modelChanged || previous.messages !== next.messages;
    if (!changed && next.enabled === previous.enabled) return false;
    if (source !== 'storage') writeCache(next);
    atom.set(next);
    if (changed || !next.enabled) discardPredictions();
    if (source === 'user') void persist().catch(() => {});
    return true;
  };

  const onStorage = (event) => {
    if (event.key !== null && ![PREF_KEY, PENDING_DISABLE_KEY, MODEL_KEY, CONTEXT_KEY].includes(event.key)) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    const token = readFlag(PENDING_DISABLE_KEY);
    if (token !== pendingDisable) {
      pendingDisable = token;
      if (token) reopening = null;
      retryNeeded.set(false);
    }
    commit({
      enabled: !pendingDisable && readFlag(PREF_KEY) !== '0',
      model: readModel(),
      messages: readContextMessages(),
    }, 'storage');
  };
  window.addEventListener?.('storage', onStorage);

  host = createHostConfig({
    id: 'composer-predict-silicon-based',
    defaults: { enabled: true, model: null, messages: DEFAULT_CONTEXT_MESSAGES },
    collect: () => atom.get(),
    apply: (data) => {
      commit({
        enabled: !pendingDisable && !readFlag(PENDING_DISABLE_KEY) && (reopening !== null || data?.enabled !== false),
        model: normalizeModel(data?.model) ?? null,
        messages: normalizeContextMessages(data?.messages) ?? DEFAULT_CONTEXT_MESSAGES,
      }, 'host');
    },
  });

  if (pendingDisable && window.__DSH_BOOT__) void resume(host.ready);

  return {
    get: () => atom.get().enabled && !readFlag(PENDING_DISABLE_KEY),
    getSnapshot: atom.get,
    subscribe: atom.subscribe,
    set(value) {
      const enabled = value === true;
      if (enabled === atom.get().enabled) return;
      reopening = enabled ? Symbol() : null;
      if (enabled) markDisable(null);
      else if (window.__DSH_BOOT__) markDisable(Math.random().toString(36).slice(2));
      commit({ ...atom.get(), enabled }, 'user');
    },
    setModel(value) {
      const model = normalizeModel(value);
      if (model === undefined) return false;
      commit({ ...atom.get(), model }, 'user');
      return true;
    },
    setMessages(value) {
      const messages = normalizeContextMessages(value);
      if (messages === undefined) return false;
      commit({ ...atom.get(), messages }, 'user');
      return true;
    },
    persist,
    retryNeeded,
    retry() {
      if (retryNeeded.get()) void resume(host.reload());
    },
    dispose() {
      disposed = true;
      window.removeEventListener?.('storage', onStorage);
      host.dispose();
    },
  };
}

const IDLE = Object.freeze({
  sessionId: null, status: 'idle', text: '', error: null,
});

/**
 * Each mounted session has its own request state. Completed suggestions
 * can outlive the composer in a shared, in-memory LRU.
 */
function createPredictionStore() {
  const changes = createAtom(0);
  const ready = new Map(); // sessionId -> ready snapshot, Map order = LRU
  const pending = new Map(); // sessionId -> loading or error snapshot
  const publish = () => changes.set(changes.get() + 1);
  const isCurrent = (sessionId, controller) => pending.get(sessionId)?.controller === controller;

  const clearPending = (sessionId) => {
    const entry = pending.get(sessionId);
    if (entry === undefined) return false;
    pending.delete(sessionId);
    entry.controller?.abort();
    return true;
  };

  return {
    get: (sessionId) => pending.get(sessionId) ?? ready.get(sessionId) ?? IDLE,
    subscribe: changes.subscribe,
    abort(sessionId) {
      if (clearPending(sessionId)) publish();
    },

    /** Refresh the recency of a suggestion when its session is opened. */
    focus(sessionId) {
      const cached = ready.get(sessionId);
      if (cached === undefined) return;
      ready.delete(sessionId);
      ready.set(sessionId, cached);
    },

    isCurrent,

    start(sessionId, controller) {
      clearPending(sessionId);
      ready.delete(sessionId);
      pending.set(sessionId, { ...IDLE, sessionId, status: 'loading', controller });
      publish();
    },

    settle(sessionId, controller, suggestion, version) {
      if (!isCurrent(sessionId, controller) || controller.signal.aborted) return;
      pending.delete(sessionId);
      if (suggestion !== '') {
        ready.set(sessionId, { ...IDLE, sessionId, status: 'ready', text: suggestion, v: version });
        if (ready.size > MAX_CACHED_SESSIONS) ready.delete(ready.keys().next().value);
      }
      publish();
    },

    fail(sessionId, controller, message) {
      if (!isCurrent(sessionId, controller) || controller.signal.aborted) return;
      pending.set(sessionId, { ...IDLE, sessionId, error: message });
      publish();
    },

    /**
     * Drop a suggestion. With a session id only that session is touched;
     * without one every cached suggestion is forgotten.
     */
    discard(sessionId) {
      if (sessionId === undefined) {
        const changed = ready.size > 0 || pending.size > 0;
        ready.clear();
        for (const id of pending.keys()) clearPending(id);
        if (changed) publish();
        return;
      }
      const removed = ready.delete(sessionId);
      if (clearPending(sessionId) || removed) publish();
    },
  };
}

/* ---------------------------------------------------------------------- */
/* Ghost overlay                                                           */
/* ---------------------------------------------------------------------- */

/**
 * View-only ghost text drawn over the composer.
 *
 * The overlay is a sibling of the Lexical root inside the composer's
 * text-area container. It copies the editor's metrics, grows the editor's
 * min-height so wrapped text stays visible, hides the native placeholder
 * while shown, and restores every borrowed style when detached.
 */
function createGhostOverlay(findEditor) {
  let host = null;
  let textBox = null;
  let textNode = null;
  let hintBox = null;
  let input = null;
  let container = null;
  let placeholder = null;
  let savedMinHeight = '';
  let appliedMinHeight = '';
  let baseMinHeight = 0;
  let savedPosition = '';
  let repositioned = false;

  const ensureRule = () => {
    if (document.getElementById(STYLE_ID) !== null) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `[data-composer-placeholder][${HIDE_ATTR}]{display:none!important}`;
    (document.head ?? document.documentElement).appendChild(style);
  };

  const detach = () => {
    if (host !== null) { host.remove(); host = null; }
    textBox = null;
    textNode = null;
    hintBox = null;
    if (placeholder !== null) { placeholder.removeAttribute(HIDE_ATTR); placeholder = null; }
    if (input !== null) {
      if (appliedMinHeight !== '' && input.style.minHeight === appliedMinHeight) input.style.minHeight = savedMinHeight;
      input = null;
    }
    if (repositioned && container !== null && container.style.position === 'relative') {
      container.style.position = savedPosition;
    }
    container = null;
    repositioned = false;
    savedMinHeight = '';
    appliedMinHeight = '';
    baseMinHeight = 0;
  };

  const hidePlaceholder = () => {
    const grow = input === null ? null : input.parentElement;
    const next = grow === null ? null : grow.querySelector('[data-composer-placeholder]');
    if (next !== placeholder) {
      if (placeholder !== null) placeholder.removeAttribute(HIDE_ATTR);
      placeholder = next;
    }
    if (placeholder !== null) placeholder.setAttribute(HIDE_ATTR, '1');
  };

  const reflow = () => {
    if (input === null || textBox === null) return;
    const cs = getComputedStyle(input);
    const num = (value) => Number.parseFloat(value) || 0;
    Object.assign(textBox.style, {
      left: `${input.offsetLeft + num(cs.borderLeftWidth) + num(cs.paddingLeft)}px`,
      top: `${input.offsetTop + num(cs.borderTopWidth) + num(cs.paddingTop)}px`,
      width: `${Math.max(0, input.clientWidth - num(cs.paddingLeft) - num(cs.paddingRight))}px`,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textAlign: cs.textAlign,
      direction: cs.direction,
    });
    const extra = cs.boxSizing === 'border-box'
      ? num(cs.paddingTop) + num(cs.paddingBottom) + num(cs.borderTopWidth) + num(cs.borderBottomWidth)
      : 0;
    const height = Math.ceil(textBox.getBoundingClientRect().height + extra);
    // Always compare against the editor's original minimum so the box can shrink again.
    appliedMinHeight = `${Math.max(baseMinHeight, height)}px`;
    if (input.style.minHeight !== appliedMinHeight) input.style.minHeight = appliedMinHeight;
  };

  const attach = (text, hint) => {
    detach();
    ensureRule();
    const target = findEditor();
    const grow = target === null ? null : target.parentElement;
    if (grow === null) return false;

    const cs = getComputedStyle(target);
    input = target;
    container = grow;
    savedMinHeight = target.style.minHeight;
    baseMinHeight = Number.parseFloat(cs.minHeight) || 0;
    savedPosition = grow.style.position;
    repositioned = getComputedStyle(grow).position === 'static';
    if (repositioned) grow.style.position = 'relative';

    host = document.createElement('div');
    host.setAttribute('data-composer-predict', 'ghost');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3;overflow:hidden;';

    textBox = document.createElement('div');
    textBox.setAttribute('data-composer-predict', 'ghost-text');
    textBox.style.cssText = [
      'position:absolute',
      'white-space:pre-wrap',
      'word-break:break-word',
      'overflow-wrap:anywhere',
      'color:var(--dsw-alias-label-tertiary, #8a8f98)',
      'opacity:.8',
      'pointer-events:none',
      'user-select:none',
    ].join(';');
    textNode = document.createTextNode(text);
    textBox.appendChild(textNode);

    if (typeof hint === 'string' && hint !== '') {
      hintBox = document.createElement('span');
      hintBox.setAttribute('data-composer-predict', 'ghost-hint');
      hintBox.textContent = `  ${hint}`;
      hintBox.style.cssText = 'font-size:11px;letter-spacing:0;white-space:nowrap;margin-inline-start:8px;border:1px solid var(--dsw-alias-border-l2,#c4c7cc);border-radius:4px;padding:1px 4px;';
      textBox.appendChild(hintBox);
    }

    host.appendChild(textBox);
    grow.appendChild(host);
    hidePlaceholder();
    reflow();
    return true;
  };

  const sync = (text, hint) => {
    if (host === null || !host.isConnected || findEditor() !== input || input.parentElement !== container) {
      attach(text, hint);
      return;
    }
    if (textNode !== null && textNode.nodeValue !== text) textNode.nodeValue = text;
    if (hintBox !== null && typeof hint === 'string') {
      const nextHint = `  ${hint}`;
      if (hintBox.textContent !== nextHint) hintBox.textContent = nextHint;
    }
    hidePlaceholder();
    reflow();
  };

  return { sync, detach, isShown: () => host !== null && host.isConnected && findEditor() === input };
}

/* ---------------------------------------------------------------------- */
/* Composer dock                                                           */
/* ---------------------------------------------------------------------- */

// The draft prop can trail the browser input event by a render.
function editorBlank(root) {
  return root !== null && (root.textContent ?? '').replace(/[\r\n\u200b]/g, '') === '';
}

function PredictionDock(props) {
  const { session, input, inputActions, predict, prediction, preferences, t, sessionId, getSessionVersion } = props;
  const enabled = React.useSyncExternalStore(preferences.subscribe, preferences.get);
  const getSnapshot = React.useCallback(() => prediction.get(sessionId), [prediction, sessionId]);
  const state = React.useSyncExternalStore(prediction.subscribe, getSnapshot);

  const running = session.running;
  const { draft } = input;
  const draftEmpty = draft === '' && !input.attachmentIds?.length;
  const submitting = input.queue?.length > 0 || ['adjudicating', 'submitting', 'sending'].includes(input.phase);
  const cacheFresh = state.status !== 'ready' || state.v === getSessionVersion(sessionId);

  const previous = React.useRef({ sessionId, running });
  const timer = React.useRef(null);
  const composing = React.useRef(null);
  const latest = React.useRef(null);
  latest.current = { sessionId, running, draftEmpty, submitting };
  const anchor = React.useRef(null);
  const findSeat = React.useCallback(() => anchor.current?.closest('[data-composer-seat]') ?? null, []);
  const findCard = React.useCallback(() => findSeat()?.querySelector('[data-composer-card]') ?? null, [findSeat]);
  const findEditor = React.useCallback(() => findCard()?.querySelector('[data-composer-input]') ?? null, [findCard]);
  const overlayRef = React.useRef(null);
  if (overlayRef.current === null) overlayRef.current = createGhostOverlay(findEditor);
  const overlay = overlayRef.current;

  const inEditor = React.useCallback((target) => {
    const root = findEditor();
    return root !== null && target !== null && target !== undefined && (target === root || root.contains(target));
  }, [findEditor]);
  const halt = React.useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    prediction.abort(sessionId);
  }, [prediction, sessionId]);

  const dismiss = React.useCallback(() => {
    halt();
    if (sessionId != null) prediction.discard(sessionId);
    overlay.detach();
  }, [halt, prediction, sessionId, overlay]);

  // Session lifecycle: show what is cached for this session, and abort /
  // detach everything belonging to the previous one on switch or unmount.
  React.useEffect(() => {
    prediction.focus(sessionId);
    return () => {
      halt();
      overlay.detach();
    };
  }, [sessionId, prediction, halt, overlay]);

  // Turn watcher: a running -> idle transition schedules exactly one request.
  React.useEffect(() => {
    const prior = previous.current;
    previous.current = { sessionId, running };
    const switched = prior.sessionId !== sessionId;
    if (switched) composing.current = null;
    if (!enabled) {
      halt();
      return;
    }
    if (running || submitting) {
      dismiss();
      return;
    }
    if (!draftEmpty) {
      halt();
      return;
    }
    if (switched) return;
    if (!prior.running || !sessionId || composing.current !== null && composing.current === findEditor()) return;

    // Let the transcript settle for a beat before asking the host.
    timer.current = setTimeout(() => {
      timer.current = null;
      const now = latest.current;
      const editor = findEditor();
      if (now.sessionId !== sessionId || now.running || now.submitting || !preferences.get() || !now.draftEmpty
        || editor === composing.current || !editorBlank(editor)) return;
      if (debugEnabled()) {
        try { console.info('[composer-predict] turn finished, predicting', sessionId); } catch { /* no console */ }
      }

      const controller = new AbortController();
      const versionAtStart = getSessionVersion(sessionId);
      prediction.start(sessionId, controller);
      const deadline = setTimeout(() => {
        if (!prediction.isCurrent(sessionId, controller)) return;
        prediction.fail(sessionId, controller, 'prediction request timed out');
        controller.abort();
      }, CLIENT_TIMEOUT_MS);
      controller.signal.addEventListener('abort', () => clearTimeout(deadline), { once: true });

      Promise.resolve()
        .then(() => {
          if (controller.signal.aborted) return null;
          const { model, messages } = preferences.getSnapshot();
          return predict({ sessionId, model: model ?? undefined, messages }, controller.signal);
        })
        .then((value) => {
          if (controller.signal.aborted || !prediction.isCurrent(sessionId, controller)) return;
          const suggestion = value !== null && value !== undefined && typeof value.suggestion === 'string'
            ? value.suggestion.trim()
            : '';
          prediction.settle(sessionId, controller, suggestion, versionAtStart);
        }, (error) => {
          if (controller.signal.aborted || !prediction.isCurrent(sessionId, controller)) return;
          const message = error instanceof Error ? error.message : String(error);
          prediction.fail(sessionId, controller, message);
          try { console.warn('[composer-predict] prediction failed:', message); } catch { /* no console */ }
        })
        .finally(() => clearTimeout(deadline));
    }, SETTLE_MS);
  }, [sessionId, running, submitting, enabled, draftEmpty, predict, prediction, preferences, halt, dismiss, findEditor, getSessionVersion]);

  // Drop a cached suggestion once its session advances beyond the version it
  // was generated from, so switching away and back cannot resurrect it.
  React.useEffect(() => {
    if (state.status === 'ready' && !cacheFresh) prediction.discard(sessionId);
  }, [state.status, cacheFresh, sessionId, prediction]);

  const active = enabled
    && !running
    && !submitting
    && draftEmpty
    && cacheFresh
    && state.status === 'ready'
    && state.sessionId === sessionId
    && typeof state.text === 'string'
    && state.text !== '';

  // Keep a ready suggestion while edits temporarily hide its overlay.
  React.useEffect(() => {
    if (!enabled) {
      composing.current = null;
      return;
    }
    const hint = active ? t('prediction.pressTabToAccept') : '';
    let frame = null;
    let observed = null;
    const resizeObserver = active && typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    const observeEditor = (target) => {
      if (target === observed) return;
      resizeObserver?.disconnect();
      observed = target;
      if (target !== null) {
        resizeObserver?.observe(target);
        if (target.parentElement) resizeObserver?.observe(target.parentElement);
      }
    };
    const sync = () => {
      const editor = findEditor();
      observeEditor(editor);
      if (!editorBlank(editor) || editor === composing.current) {
        overlay.detach();
      } else {
        overlay.sync(state.text, hint);
      }
    };
    function schedule() {
      if (!active || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        sync();
      });
    }
    const seat = active ? findSeat() : null;
    const mutationObserver = seat !== null && typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
    if (active) {
      sync();
      mutationObserver?.observe(seat, { childList: true, subtree: true, characterData: true });
      window.addEventListener('resize', schedule);
    }

    const onEdit = (event) => {
      if (!inEditor(event.target)) return;
      if (event.type === 'compositionstart') composing.current = findEditor();
      overlay.detach();
      halt();
      schedule();
    };
    const onCompositionEnd = (event) => {
      if (!inEditor(event.target)) return;
      composing.current = null;
      schedule();
    };
    const onSubmit = (event) => {
      const card = findCard();
      if (card !== null && (card.contains(event.target) || card.closest('form') === event.target)) dismiss();
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Enter' && event.key !== 'Tab') return;
      if (!inEditor(document.activeElement) || !inEditor(event.target) || event.defaultPrevented
        || findEditor() === composing.current || event.isComposing || event.keyCode === 229) return;
      const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
      if (event.key === 'Enter') {
        if (!draftEmpty || !editorBlank(findEditor()) || modified) return;
        dismiss();
        return;
      }
      if (!active || !overlay.isShown() || !editorBlank(findEditor())) return;
      if (modified) return;
      if (state.v !== getSessionVersion(sessionId)) return dismiss();
      if (inputActions?.insertText?.(state.text, inputActions.captureInsertion?.())) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        findEditor()?.focus();
      }
    };
    const editEvents = ['beforeinput', 'input', 'paste', 'drop', 'compositionstart'];
    for (const type of editEvents) window.addEventListener(type, onEdit, true);
    window.addEventListener('compositionend', onCompositionEnd, true);
    window.addEventListener('submit', onSubmit, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
      overlay.detach();
      for (const type of editEvents) window.removeEventListener(type, onEdit, true);
      window.removeEventListener('compositionend', onCompositionEnd, true);
      window.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled, active, draftEmpty, state.text, state.v, sessionId, getSessionVersion, inputActions, t, overlay, halt, dismiss, findCard, findEditor, findSeat, inEditor]);

  let announcement = null;
  if (debugEnabled()) {
    announcement = h('div', {
      'data-composer-predict': 'debug',
      style: {
        position: 'fixed',
        left: '8px',
        bottom: '8px',
        zIndex: 99999,
        pointerEvents: 'none',
        font: '11px/14px monospace',
        color: 'var(--dsw-alias-state-warn-primary)',
        background: 'var(--dsw-alias-bg-overlay)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: '6px',
        padding: '4px 6px',
        maxWidth: '80vw',
      },
    }, `running=${String(running)} status=${state.status} error=${state.error ?? ''} text=${JSON.stringify(state.text)} draft=${JSON.stringify(draft)} sessionId=${sessionId}`);
  } else if (active) {
    announcement = h('span', {
      role: 'status',
      'aria-live': 'polite',
      style: {
        position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
        clipPath: 'inset(50%)', whiteSpace: 'nowrap',
      },
    }, `${state.text} — ${t('prediction.pressTabToAccept')}`);
  }
  return h('span', { ref: anchor, style: { display: 'contents' } }, announcement);
}

const inject = ['slots', 'locale', 'sessions', 'modelDirectories'];

function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'composer-predict: dictionaries');

  const prediction = createPredictionStore();
  const preferences = createPreferences(() => prediction.discard());
  const modelCatalog = createModelCatalog(ctx.modelDirectories);
  // Version stamp of a Session row in the Host session list (activity time +
  // blankness). Null when the catalog row is not present yet.
  const getSessionVersion = (id) => {
    try {
      const row = ctx.sessions?.list?.getSnapshot?.()?.byId?.[id];
      if (row && typeof row.updatedAt === 'number') return `${row.updatedAt}:${row.blank ? 1 : 0}`;
    } catch { /* catalog unavailable: fall back to unversioned cache */ }
    return null;
  };

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: NS,
    order: 12,
    locale: NS,
    inject: () => ({ predict: requestPrediction, prediction, preferences, getSessionVersion }),
  }, PredictionDock));

  // The bundle's own Plugins page settings section. DSH renders this slot on
  // every bundle page, so the contribution renders only for this package.
  ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
    name: 'plugins.bundle.settings',
    id: NS,
    order: 10,
    locale: NS,
    inject: () => ({ preferences, catalog: modelCatalog }),
  }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === NS
    ? h(PluginSettings, props)
    : null));

  return () => {
    preferences.dispose();
    prediction.discard();
    globalThis.document?.getElementById(STYLE_ID)?.remove();
  };
}

export default { name: NS, inject, apply };
