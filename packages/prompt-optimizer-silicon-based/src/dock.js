import React from 'react'
import { SparkleIcon } from './icons.js'
import { buildReplacePayload, shouldAutoClose } from './controller.js'
import { NS, DIRECTION_KEYS } from './locale.js'
import css from './prompt.css'

const h = React.createElement

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** Result panel above the composer card: streams the rewrite, then offers replace / undo / copy / retry. */
export function createDock(controller, directions) {
  return function OptimizerDock(props) {
    const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot)
    const t = props.t
    const [copied, setCopied] = React.useState(false)
    const [analysisOpen, setAnalysisOpen] = React.useState(true)
    const [undoneFlash, setUndoneFlash] = React.useState(false)
    const [elapsed, setElapsed] = React.useState(0)
    const [test, setTest] = React.useState({ status: 'idle', message: '' })

    const input = (props.useInput ? props.useInput(snapshot => snapshot) : props.input) ?? {}
    const session = (props.useSession ? props.useSession(snapshot => snapshot) : props.session) ?? {}
    const inputActions = props.inputActions
    const draft = typeof input.draft === 'string' ? input.draft : ''
    const phase = input.phase
    const queued = input.queue?.length ?? 0
    const running = Boolean(session.running)
    const owns = state.open && state.last?.sessionId === props.sessionId
    const loading = state.status === 'loading'
    const applied = state.applied

    React.useEffect(() => {
      if (!owns || typeof document === 'undefined') return undefined
      const onKey = event => {
        if (event.key !== 'Escape' || event.isComposing) return
        if (controller.getSnapshot().status === 'loading') controller.cancel()
        else controller.close()
      }
      document.addEventListener('keydown', onKey)
      return () => document.removeEventListener('keydown', onKey)
    }, [owns])

    const prevRef = React.useRef({ running, queued })
    React.useEffect(() => {
      const previous = prevRef.current
      prevRef.current = { running, queued }
      if (!owns) return
      if (shouldAutoClose({ open: true, status: state.status, draft, phase, prevRunning: previous.running, running, prevQueued: previous.queued, queued })) {
        controller.close()
        return
      }
      if (applied && draft !== applied.text) controller.clearApplied()
    }, [draft, phase, applied, owns, state.status, running, queued])

    React.useEffect(() => {
      if (state.status !== 'loading') return undefined
      const started = Date.now()
      setElapsed(0)
      const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
      return () => clearInterval(timer)
    }, [state.status])

    React.useEffect(() => {
      if (!undoneFlash) return undefined
      const timer = setTimeout(() => setUndoneFlash(false), 2500)
      return () => clearTimeout(timer)
    }, [undoneFlash])

    React.useEffect(() => {
      setTest(previous => (previous.status === 'idle' ? previous : { status: 'idle', message: '' }))
    }, [state.status])

    const liveBoxRef = React.useRef(null)
    const stickRef = React.useRef(true)
    React.useEffect(() => {
      if (state.status === 'loading') stickRef.current = true
    }, [state.status])
    React.useEffect(() => {
      const element = liveBoxRef.current
      if (!element || state.status !== 'loading') return
      if (stickRef.current) element.scrollTop = element.scrollHeight
    }, [state.live, state.status])
    const onLiveScroll = () => {
      const element = liveBoxRef.current
      if (element) stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 28
    }

    if (!owns) return null
    const { result } = state
    const stage = state.live?.optimized ? t('stageWriting') : state.live?.analysis ? t('stageAnalyzing') : t('stageWaiting')

    const liveBody = state.live && (state.live.analysis || state.live.optimized)
      ? h('div', { ref: liveBoxRef, onScroll: onLiveScroll, className: 'spo-body spo-live' },
        state.live.analysis && h(React.Fragment, null,
          h('div', { className: 'spo-section-title' }, t('analysisLabel')),
          h('pre', { className: 'spo-pre' }, state.live.analysis)),
        state.live.optimized && h(React.Fragment, null,
          h('div', { className: 'spo-section-title' }, t('optimizedLabel')),
          h('div', { className: 'spo-optimized-box' }, h('pre', { className: 'spo-pre' }, state.live.optimized))))
      : null

    const onCopy = async () => {
      if (!result) return
      setCopied(await copyText(result.optimized))
      setTimeout(() => setCopied(false), 1500)
    }
    const onReplace = () => {
      if (!result) return
      const replacement = buildReplacePayload(state.last, result, input)
      controller.markApplied({ backup: replacement.backup, text: replacement.text })
      inputActions?.setDraft(replacement.payload)
    }
    const onUndo = () => {
      if (!applied) return
      inputActions?.setDraft(applied.backup)
      controller.clearApplied()
      setUndoneFlash(true)
    }
    const runTest = async () => {
      setTest({ status: 'testing', message: '' })
      try {
        const response = await fetch(`api/${NS}/test`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        const data = await response.json().catch(() => null)
        if (data?.ok) {
          setTest({
            status: 'ok',
            message: t('testOk', { provider: data.provider, model: data.model, latencyMs: data.latencyMs }),
          })
        } else {
          setTest({ status: 'fail', message: String(data?.error ?? `HTTP ${response.status}`) })
        }
      } catch (cause) {
        setTest({ status: 'fail', message: cause instanceof Error ? cause.message : String(cause) })
      }
    }

    const closeButton = h('button', { className: 'spo-btn', type: 'button', onClick: () => controller.close() }, t('panelClose'))

    return h('section', { className: 'spo-panel', role: 'region', 'aria-label': t('panelAria') },
      h('style', null, css),
      h('div', { className: 'spo-head' },
        h(SparkleIcon, { size: 15 }),
        h('span', { className: 'spo-title' }, t('panelTitle')),
        h('select', {
          className: 'spo-select',
          value: state.direction,
          disabled: loading,
          title: t('directionTitle'),
          'aria-label': t('directionLabel'),
          onChange: event => controller.changeDirection(event.target.value),
        }, directions.map(id => h('option', { key: id, value: id }, t(DIRECTION_KEYS[id])))),
        result && h('span', {
          className: 'spo-badge',
          title: result.fallbackUsed && result.fallbackReason ? `${t('fallbackUsed')}: ${result.fallbackReason}` : undefined,
        }, `${result.provider} / ${result.model}${result.fallbackUsed ? ` · ${t('fallbackUsed')}` : ''}${typeof result.durationMs === 'number' ? ` · ${t('duration')} ${(result.durationMs / 1000).toFixed(1)}s` : ''}`),
        applied && h('span', { className: 'spo-chip' }, t('applied')),
        !applied && undoneFlash && h('span', { className: 'spo-chip' }, t('undone')),
        h('button', { className: 'spo-icon-btn', type: 'button', title: t('panelCloseTitle'), 'aria-label': t('panelClose'), onClick: () => controller.close() }, '✕')),

      loading && h(React.Fragment, null,
        h('div', { className: 'spo-loading' }, h(SparkleIcon, { spinning: true }), `${stage}…(${elapsed}s,${t('escCancel')})`),
        h('progress', { 'aria-label': stage, style: { width: '100%', height: 4 } }),
        liveBody),

      state.status === 'cancelled' && h(React.Fragment, null,
        h('div', { className: 'spo-cancelled' }, t('panelCancelled')),
        liveBody,
        h('div', { className: 'spo-actions' },
          h('button', { className: 'spo-btn spo-primary', type: 'button', title: t('reoptimizeTitle'), onClick: () => controller.retry() }, t('reoptimize')),
          closeButton)),

      state.status === 'error' && h(React.Fragment, null,
        h('div', { className: 'spo-section-title' }, t('panelError')),
        h('div', { className: 'spo-error' }, state.error),
        test.message && h('div', { className: 'spo-test', 'data-status': test.status, role: 'status' }, test.message),
        h('div', { className: 'spo-actions' },
          h('button', { className: 'spo-btn spo-primary', type: 'button', title: t('reoptimizeTitle'), onClick: () => controller.retry() }, t('retry')),
          h('button', { className: 'spo-btn', type: 'button', disabled: test.status === 'testing', onClick: () => { void runTest() } }, test.status === 'testing' ? t('testing') : t('testConnection')),
          closeButton)),

      state.status === 'done' && result && h(React.Fragment, null,
        !result.wellFormed && h('div', { className: 'spo-warn', style: { marginTop: 0, marginBottom: 8 } },
          h('span', { 'aria-hidden': true }, '⚠'), h('span', null, t('notWellFormed'))),
        result.protectedLost && h('div', { className: 'spo-warn', style: { marginTop: 0, marginBottom: 8 } },
          h('span', { 'aria-hidden': true }, '⚠'), h('span', null, t('protectedLost'))),
        h('div', { className: 'spo-body' },
          result.analysis && h(React.Fragment, null,
            h('button', {
              className: 'spo-section-title spo-section-toggle', type: 'button', 'aria-expanded': analysisOpen,
              onClick: () => setAnalysisOpen(value => !value),
            }, h('span', { className: 'spo-chevron', style: { transform: analysisOpen ? 'rotate(90deg)' : 'none' } }, '▸'), t('analysisLabel')),
            analysisOpen && h('div', { className: 'spo-analysis-body' }, h('pre', { className: 'spo-pre' }, result.analysis))),
          h('div', { className: 'spo-section-title' }, t('optimizedLabel')),
          h('div', { className: 'spo-optimized-box' }, h('pre', { className: 'spo-pre' }, result.optimized)),
          result.truncated && h('div', { className: 'spo-warn' },
            h('span', { 'aria-hidden': true }, '⚠'), h('span', null, t('truncated')))),
        h('div', { className: 'spo-actions' },
          applied
            ? [
              h('button', { key: 'undo', className: 'spo-btn spo-primary', type: 'button', onClick: onUndo }, t('undo')),
              h('button', { key: 'retry', className: 'spo-btn', type: 'button', title: t('reoptimizeTitle'), onClick: () => controller.retry() }, t('reoptimize')),
              h('button', { key: 'close', className: 'spo-btn', type: 'button', onClick: () => controller.close() }, t('panelClose')),
            ]
            : [
              h('button', { key: 'replace', className: 'spo-btn spo-primary', type: 'button', onClick: onReplace }, t('replace')),
              h('button', { key: 'copy', className: 'spo-btn', type: 'button', onClick: onCopy }, copied ? t('copied') : t('copy')),
              h('button', { key: 'retry', className: 'spo-btn', type: 'button', title: t('reoptimizeTitle'), onClick: () => controller.retry() }, t('reoptimize')),
              h('button', { key: 'close', className: 'spo-btn', type: 'button', onClick: () => controller.close() }, t('panelClose')),
            ])))
  }
}
