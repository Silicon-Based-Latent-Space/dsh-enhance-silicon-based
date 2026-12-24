import React from 'react'
import {
  FenceCodeBlock, FenceMathBlock, MarkdownDelegateProvider, MarkdownText, useMarkdownDelegate,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MermaidFence } from './fence-mermaid.js'
import { OpenUiFence } from './fence.js'
import {
  failureLabelKey, findAssistantMessage, hashText, layoutStore, renderedOpenUiBlocks, runLayout,
} from './manual.js'
import { openUiSourceViewStore, openUiSourceViewTargets, subscribeOpenUiSourceView } from './fence.js'
import css from './manual.css'

const h = React.createElement
const EMPTY_ENTRIES = Object.freeze([])

const LAYOUT_ICON = h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }),
h('path', { d: 'M3 10h18M10 10v10' }))

function useLayoutEntry(sessionId, turn, hash) {
  const key = layoutStore.keyOf(sessionId, turn)
  return React.useSyncExternalStore(layoutStore.subscribe, () => layoutStore.read(key, hash), () => layoutStore.read(key, hash))
}

export function LayoutAction({ sessionId, messageId, t, eventSource, useEnabled, startLayout, notify }) {
  const enabled = useEnabled()
  const read = React.useCallback(() => eventSource?.getSnapshot?.()?.entries ?? EMPTY_ENTRIES, [eventSource])
  const [entries, setEntries] = React.useState(read)
  const message = React.useMemo(() => findAssistantMessage(entries, messageId), [entries, messageId])
  const openUiBlocks = React.useMemo(() => renderedOpenUiBlocks(message?.text), [message?.text])
  // The reply text of a durable message never changes, so the row only listens
  // to the event window until the message it addresses has loaded.
  React.useEffect(() => {
    if (message || !eventSource) return undefined
    return eventSource.subscribe(() => setEntries(read()))
  }, [eventSource, message, read])
  if (!enabled || !message || !message.text) return null
  return h(LayoutActionControl, { sessionId, messageId, message, t, startLayout, notify, openUiBlocks })
}

function LayoutActionControl({ sessionId, messageId, message, t, startLayout, notify, openUiBlocks }) {
  const hash = React.useMemo(() => hashText(message.text), [message.text])
  const entry = useLayoutEntry(sessionId, message.turn, hash)
  // For a reply that already renders OpenUI, this button toggles source view for
  // that reply's own OpenUI blocks (matched by turn + code multiset), never
  // blocks with identical code belonging to other replies.
  const readSourceView = () => {
    const targets = openUiSourceViewTargets(sessionId, message.turn, openUiBlocks, messageId)
    return targets.instanceKeys.length > 0
      ? targets.instanceKeys.some((key) => openUiSourceViewStore.get(key))
      : openUiSourceViewStore.get(targets.replyKey)
  }
  const sourceView = React.useSyncExternalStore(subscribeOpenUiSourceView, readSourceView, () => false)
  const alreadyOpenUi = openUiBlocks.length > 0
  const abortRef = React.useRef(null)
  const buttonRef = React.useRef(null)
  React.useEffect(() => () => {
    abortRef.current?.abort()
    abortRef.current = null
  }, [])
  const done = entry?.phase === 'done' ? entry : null
  const pending = entry?.phase === 'pending'
  const active = done ? done.open : alreadyOpenUi && !sourceView
  const label = t(pending ? 'layoutPending'
    : done ? (done.open ? 'layoutHide' : 'layoutShow')
      : alreadyOpenUi ? (sourceView ? 'openuiView' : 'openuiSource') : 'layoutAction')
  const onClick = () => {
    if (done) { layoutStore.toggle(layoutStore.keyOf(sessionId, message.turn)); return }
    if (alreadyOpenUi) {
      const targets = openUiSourceViewTargets(sessionId, message.turn, openUiBlocks, messageId)
      if (targets.instanceKeys.length > 0) {
        const showSource = !targets.instanceKeys.every((key) => openUiSourceViewStore.get(key))
        openUiSourceViewStore.setMany(targets.instanceKeys.map((key) => [key, showSource]))
      } else openUiSourceViewStore.set(targets.replyKey, !openUiSourceViewStore.get(targets.replyKey))
      return
    }
    // Starting from an already pending entry cancels it in runLayout; a new
    // controller also aborts when this action unmounts (session switch).
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    void startLayout({ message, signal: controller.signal }).catch((error) => {
      notify('error', t(`layout.${failureLabelKey(error)}`))
    }).finally(() => {
      if (abortRef.current === controller) abortRef.current = null
    })
  }
  return h(React.Fragment, null,
    // The panel that owns this action is not mounted yet, so the shared
    // action-row styles must come with the button itself.
    h('style', null, css),
    h(Tooltip, { label, side: 'bottom' },
      h('button', {
        ref: buttonRef,
        type: 'button',
        className: 'sbm-action',
        'data-layout-action': '',
        'aria-label': label,
        'aria-pressed': active || undefined,
        'aria-busy': pending || undefined,
        'data-action-ongoing': pending ? '' : undefined,
        onClick,
      }, LAYOUT_ICON)))
}

export function LayoutPanel({ sessionId, turn, t, useTheme, fillDraft, openUrl, notify }) {
  // The tail owner hands over the timeline turn object; the store is keyed by its number.
  const turnNumber = typeof turn === 'object' && turn !== null ? turn.turn : turn
  const entry = useLayoutEntry(sessionId, turnNumber)
  if (!entry || entry.phase !== 'done' || !entry.open) return null
  return h(OpenUiLayoutView, { sessionId, turn: turnNumber, text: entry.text, t, useTheme, fillDraft, openUrl, notify })
}

function OpenUiLayoutView({ sessionId, turn, text, t, useTheme, fillDraft, openUrl, notify }) {
  const delegate = useMarkdownDelegate()
  const panelRef = React.useRef(null)
  React.useEffect(() => {
    const panel = panelRef.current
    if (!panel || typeof panel.scrollIntoView !== 'function') return
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // The panel hangs below the action row, so its head is brought into view
    // instead of the nearest edge, which may be far below the fold.
    panel.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  }, [])
  const labels = React.useMemo(() => ({
    code: { copyLabel: t('codeCopy'), copiedLabel: t('codeCopied') },
    footnotes: t('footnotes'),
  }), [t])
  // Fences keep the transcript's renderers. The host slot seat cannot be
  // declared here (a child slot has one owner), so it is reproduced.
  const renderCode = React.useCallback((fence) => {
    const fallback = h(FenceCodeBlock, { lang: fence.lang, code: fence.code, streaming: fence.streaming, labels: labels.code })
    let block = fallback
    if (fence.lang === 'mermaid') block = h(MermaidFence, { code: fence.code, streaming: fence.streaming, t, useTheme }, fallback)
    else if (fence.lang === 'openui') {
      block = h(OpenUiFence, { code: fence.code, streaming: fence.streaming, t, useTheme, fillDraft, openUrl, notify }, fallback)
    } else if (fence.lang === 'math' && !fence.streaming) block = h(FenceMathBlock, { code: fence.code })
    return h('div', { className: 'sbm-fence' }, block)
  }, [t, useTheme, fillDraft, openUrl, notify, labels])
  return h('section', { ref: panelRef, className: 'sbm-panel', 'aria-label': t('layoutTitle') },
    h('style', null, css),
    h('header', { className: 'sbm-panel-head' },
      h('span', { className: 'sbm-panel-title' }, t('layoutTitle')),
      h('button', {
        type: 'button', className: 'sbm-action', title: t('layoutHide'), 'aria-label': t('layoutHide'),
        onClick: () => layoutStore.toggle(layoutStore.keyOf(sessionId, turn)),
      }, h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', 'aria-hidden': true }, h('path', { d: 'M6 6l12 12M18 6L6 18' })))),
    h(MarkdownDelegateProvider, { ...delegate, renderCode },
      h(MarkdownText, { text, labels, variant: 'body' })))
}
