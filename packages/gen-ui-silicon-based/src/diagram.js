import React from 'react'
import { draw, disposeRenderer } from './renderer.js'
import { createDiagramStore, estimateSize } from './diagram-store.js'
import { makeImage } from './image.js'
import { Preview } from './preview.js'
import { InlineDiagram } from './inline.js'
import { useActions } from './actions.js'
import { useSettings } from './settings.js'
import { icon } from './icons.js'
import css from './diagram.css'

const h = React.createElement

function Tools({ t, code, image, open, fit, toggleWidth, loading }) {
  const { perform, status, busy } = useActions(image, code)
  function button(key, content, action) {
    const disabled = loading && key !== 'copy'
    const usesActions = key === 'copy' || key === 'downloadSvg' || key === 'downloadPng'
    return h('button', { type: 'button', title: t(key), 'aria-label': t(key), onClick: action,
      disabled, 'aria-disabled': disabled || (usesActions && busy) }, content)
  }
  return h('div', { className: 'smm-tools' },
    h('span', { role: 'status', className: 'smm-feedback' }, status && t(status)),
    button('copy', icon(status === 'copied' ? 'copied' : 'copy'), () => perform()),
    image && toggleWidth && button(fit ? 'actualSize' : 'fitWidth', fit ? '1:1' : icon('fitWidth'), toggleWidth),
    (image || loading) && button('downloadSvg', h(React.Fragment, null, icon('download'), 'SVG'), () => perform('svg')),
    (image || loading) && button('downloadPng', h(React.Fragment, null, icon('download'), 'PNG'), () => perform('png')),
    (image || loading) && open && button('preview', icon('preview'), open))
}

// Calculate the geometry of all settled fences immediately. Only image decoding
// is lazy: scrolling into an already laid-out diagram cannot expand the reply.
const diagrams = createDiagramStore(async (code, dark, signal) => {
  const data = await draw(code, dark, signal)
  if (signal.aborted || !data || data.error) return data
  return { image: makeImage(data) }
})

export function disposeDiagrams() {
  diagrams.dispose()
  disposeRenderer()
}

function useDiagram(code, dark, enabled) {
  const subscribe = React.useCallback(listener => enabled
    ? diagrams.subscribe(code, dark, listener) : () => {}, [code, dark, enabled])
  return React.useSyncExternalStore(subscribe, () => enabled ? diagrams.getSnapshot(code, dark) : null)
}

// A theme switch can reuse the exact size of the other theme.
function Loading({ code, dark, fit, t }) {
  const { width, height } = diagrams.getSnapshot(code, !dark)?.image ?? estimateSize(code)
  const style = { width, maxWidth: fit ? '100%' : 'none', aspectRatio: `${width} / ${height}` }
  return h('div', { className: 'smm-loading', role: 'status' }, h('div', { style }), h('span', null, t('loading')))
}

export function Diagram({ t, code, children, useTheme }) {
  const settings = useSettings()
  const scheme = useTheme(theme => theme.active.colorScheme)
  const dark = (settings.theme === 'auto' ? scheme : settings.theme) === 'dark'
  const [selection, setSelection] = React.useState(null)
  const [expanded, setExpanded] = React.useState(false)
  const [failedSrc, setFailedSrc] = React.useState(null)
  const [wide, setWide] = React.useState(false)
  const [fitOverride, setFitOverride] = React.useState(null)
  const fit = fitOverride ?? settings.fit
  React.useEffect(() => setFitOverride(null), [settings.fit])
  const view = selection ?? settings.view
  const result = useDiagram(code, dark, view === 'diagram')
  const error = result?.image?.src === failedSrc ? 'unavailable' : result?.error
  const image = !error && view === 'diagram' && result?.image
  const loading = view === 'diagram' && !error && !image
  const open = settings.preview ? () => setExpanded(true) : null
  const tab = key => h('button', { type: 'button', 'aria-pressed': view === key,
    onClick: () => setSelection(key) }, t(key))
  return h('div', { className: 'smm-card' },
    h('style', null, css),
    h('div', { className: 'smm-bar' },
      h('span', { className: 'smm-brand' }, 'Mermaid'),
      h('div', { className: 'smm-tabs' }, tab('diagram'), tab('source')),
      settings.toolbar && h(Tools, { code, image, t, open, fit, loading, toggleWidth: wide && (() => setFitOverride(!fit)) })),
    view === 'diagram' && error && h('div', { className: 'smm-error', role: 'status' }, t(error),
      result.detail && h('details', null, h('summary', null, t('detail')), h('div', null, result.detail))),
    view === 'source' || error ? children : !image ? h(Loading, { code, dark, fit, t }) :
      h(InlineDiagram, { key: String(fit), image, fit, t, open, onWide: setWide, onError: () => setFailedSrc(image.src) }),
    expanded && image && open && h(Preview, { image, t, onClose: () => setExpanded(false) }))
}
