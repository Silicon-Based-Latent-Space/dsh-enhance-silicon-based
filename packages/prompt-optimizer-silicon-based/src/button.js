import React from 'react'
import { SparkleIcon } from './icons.js'
import css from './prompt.css'

const h = React.createElement

/** Toolbar entry next to the composer: optimizes the current draft through the shared controller. */
export function createButton(controller) {
  return function OptimizeButton(props) {
    const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot)
    const input = props.useInput ? props.useInput(snapshot => snapshot) : props.input
    const draft = typeof input?.draft === 'string' ? input.draft : ''
    const empty = !draft.trim()
    const loading = state.status === 'loading'
    const t = props.t
    const title = loading ? t('buttonOptimizing') : empty ? t('buttonTitleEmpty') : t('buttonTitle')
    return h('span', { className: 'spo-btn-wrap' },
      h('style', null, css),
      h('button', {
        className: 'spo-opt-btn',
        type: 'button',
        disabled: empty || loading,
        title,
        'aria-label': t('buttonOptimize'),
        onClick: () => { void controller.optimize(input, props.sessionId) },
      }, h(SparkleIcon, { spinning: loading }), t('buttonOptimize')))
  }
}
