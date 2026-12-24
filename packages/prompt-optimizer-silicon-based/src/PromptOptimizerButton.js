import React from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './style.css'
import { canOptimize, failureLabelKey, idleLabelKey, implausibleResult, requestOptimization, resolveModel } from './flow.js'
import { failureMessage } from './locale.js'
import { optimizerPreferences } from './preferences.js'

const h = React.createElement

function WandIcon() {
  return h('svg', {
    'aria-hidden': true, width: 18, height: 18, viewBox: '0 0 24 24',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
    strokeLinecap: 'round', strokeLinejoin: 'round',
  },
  h('path', { d: 'M3 18 14 7l3 3L6 21z M11 10l3 3' }),
  h('path', { d: 'M6 3v5 M3.5 5.5h5 M19 2v4 M17 4h4 M18 15v6 M15 18h6' }))
}

// A true SVG ring, mirroring the host StateDot ongoing loader (quiet track +
// one rotating arc). Border-based spinners rely on border-radius, which host
// composer styles can override into a square; SVG geometry cannot be distorted.
function BusySpinner() {
  return h('svg', {
    className: 'spo-spinner', 'aria-hidden': true, width: 16, height: 16,
    viewBox: '0 0 24 24', fill: 'none',
  },
  h('circle', { cx: 12, cy: 12, r: 10, stroke: 'currentColor', strokeWidth: 2, opacity: 0.25 }),
  h('circle', {
    className: 'spo-spinner-arc', cx: 12, cy: 12, r: 10,
    stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeDasharray: '16 47',
  }))
}

export function PromptOptimizerButton({
  t, useInput, readInput, inputActions, modelDirectory, notify, readContext, locked = false,
}) {
  const idle = useInput(state => idleLabelKey(readInput(state)))
  const [busy, setBusy] = React.useState(false)
  const active = React.useRef(null)

  React.useLayoutEffect(() => {
    if (locked) setBusy(false)
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [locked])

  const available = idle === 'button'
  const label = locked ? t('locked') : t(busy ? 'optimizing' : idle)

  async function optimize() {
    if (active.current || !available || locked) return
    const input = readInput()
    if (!canOptimize(input)) return
    const controller = new AbortController()
    active.current = controller
    const draft = input.draft
    const preferences = optimizerPreferences.getSnapshot()
    const context = preferences.injectContext && readContext
      ? readContext({ turns: preferences.contextTurns, maxChars: preferences.contextMaxChars })
      : undefined
    const span = { start: 0, end: draft.length, draftRev: input.draftRev }
    // Adding an attachment does not increment the host editor revision.
    function stillPlain() {
      const latest = readInput()
      return latest.draftRev === span.draftRev && canOptimize(latest)
    }
    setBusy(true)
    try {
      const selection = await resolveModel(preferences.model, modelDirectory, controller.signal)
      if (controller.signal.aborted) return
      if (!stillPlain()) return notify('error', t('stale'))
      if (!selection) {
        notify('error', t('noModel'))
        return
      }
      const optimized = await requestOptimization({
        text: draft, provider: selection.provider, model: selection.model, context, signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!stillPlain()) {
        notify('error', t('stale'))
        return
      }
      if (implausibleResult(draft, optimized)) {
        notify('error', t('implausible'))
        return
      }
      // The rewritten draft is the success feedback. The host's info notice
      // is a persistent inline bar, not a transient toast, so stay silent.
      if (inputActions.insertText(optimized, span)) inputActions.persistDraft()
      else notify('error', t('stale'))
    } catch (error) {
      if (controller.signal.aborted) return
      notify('error', failureMessage(t, { label: failureLabelKey(error) }))
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }

  return h(React.Fragment, null,
    h('style', { key: 'styles' }, css),
    h(Tooltip, { label, side: 'top', delayMs: 500, portal: true },
      h('button', {
        type: 'button', className: 'spo-button', disabled: busy || !available || locked,
        'aria-label': label, 'aria-busy': busy || undefined, onClick: optimize,
        // Keep the editor's caret: native toolbar buttons prevent the focus steal.
        onMouseDown: event => event.preventDefault(),
      }, busy ? h(BusySpinner) : h(WandIcon))))
}
