import React from 'react'
import { useActions } from './actions.js'
import { icon } from './icons.js'
import { panLimit, usePan, wheelFactor } from './pan.js'
import css from './preview.css'

const h = React.createElement
const clamp = (n, limit) => Math.max(-limit, Math.min(limit, n))

// Keep the point under the cursor stationary as we zoom. Start long charts at
// their leading edge instead of shrinking the text to fit the entire sheet.
export function moveView(view, image, box, { scale, factor = 1, x = 0, y = 0, dx = 0, dy = 0 }) {
  const width = Math.min(box.width / image.width, 8)
  const height = Math.min(box.height / image.height, 8)
  const fit = Math.min(width, height)
  if (scale === 'open' || scale === 'width') {
    const long = Math.max(width, height) > fit * 2
    let start = fit
    if (scale === 'width') start = width
    else if (long && fit < 0.75) start = Math.min(1, Math.max(width, 0.75))
    return {
      scale: start,
      x: Math.max(0, (image.width * start - box.width) / 2),
      y: Math.max(0, (image.height * start - box.height) / 2),
    }
  }
  const next = scale === 'fit' ? fit : scale ?? Math.max(Math.min(0.1, fit), Math.min(8, view.scale * factor))
  const ratio = next / view.scale
  const pan = (old, anchor, delta, limit) =>
    scale != null ? 0 : clamp(anchor + (old - anchor) * ratio + delta, limit)
  return {
    scale: next,
    x: pan(view.x, x, dx, panLimit(image.width * next, box.width)),
    y: pan(view.y, y, dy, panLimit(image.height * next, box.height)),
  }
}

export function Preview({ image, t, onClose }) {
  const dialog = React.useRef(null)
  const stage = React.useRef(null)
  const sizing = React.useRef('open')
  const handlers = usePan(move)
  const [view, setView] = React.useState({ scale: 1, x: 0, y: 0 })
  const { perform, status, busy } = useActions(image)

  function move(action) {
    sizing.current = typeof action.scale === 'string' ? action.scale : null
    const box = stage.current.getBoundingClientRect()
    if (!box.width || !box.height) return
    setView(old => moveView(old, image, box, action))
  }

  React.useLayoutEffect(() => {
    const modal = dialog.current
    const previous = modal.ownerDocument.activeElement
    modal.showModal()
    return () => {
      modal.close()
      if (previous?.isConnected && modal.ownerDocument.activeElement === modal.ownerDocument.body) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [])

  React.useLayoutEffect(() => {
    const element = stage.current
    const wheel = event => {
      event.preventDefault()
      event.stopPropagation()
      const box = element.getBoundingClientRect()
      move({ factor: wheelFactor(event),
        x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    // Follow explicit fit modes. A resize after manual zoom or pan (including
    // wrapping of the controls) should preserve the reader's centre point.
    const resize = new ResizeObserver(() => move({ scale: sizing.current }))
    resize.observe(element)
    move({ scale: 'open' })
    return () => {
      resize.disconnect()
      element.removeEventListener('wheel', wheel)
    }
  }, [image.width, image.height])

  function keyDown(event) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const tag = event.target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) return
    const key = typeof event.key === 'string' && event.key.length === 1 ? event.key.toLowerCase() : event.key
    const actions = {
      '+': { factor: 1.25 }, '=': { factor: 1.25 }, '-': { factor: 0.8 },
      '0': { scale: 'fit' }, '1': { scale: 1 }, w: { scale: 'width' }, ArrowLeft: { dx: 48 }, ArrowRight: { dx: -48 },
      ArrowUp: { dy: 48 }, ArrowDown: { dy: -48 },
    }
    if (key !== 'Escape' && !Object.hasOwn(actions, key)) return
    event.preventDefault()
    event.stopPropagation()
    if (key === 'Escape') onClose()
    else move(actions[key])
  }

  const percent = `${Math.round(view.scale * 100)}%`
  function button(label, text, onClick, shortcut, disabled = false) {
    return h('button', {
      type: 'button', 'aria-label': label, title: shortcut ? `${label} (${shortcut})` : label,
      onClick, disabled: disabled || undefined, 'aria-disabled': disabled,
    }, text)
  }

  return h('dialog', {
    ref: dialog, className: 'smm-preview', 'aria-label': t('preview'), onKeyDown: keyDown,
    onCancel(event) { event.preventDefault(); onClose() },
    onClick(event) {
      event.stopPropagation()
      if (event.target !== event.currentTarget) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose()
    },
  },
  h('style', null, css),
  h('div', { className: 'smm-preview-bar' },
    h('strong', null, t('preview')),
    h('span', { role: 'status' }, status && t(status)),
    button(t('downloadSvg'), h(React.Fragment, null, icon('download'), 'SVG'), () => perform('svg'), null, busy),
    button(t('downloadPng'), h(React.Fragment, null, icon('download'), 'PNG'), () => perform('png'), null, busy),
    button(t('close'), icon('close'), onClose, 'Esc')),
  h('div', {
    ref: stage, className: 'smm-preview-stage', style: { backgroundColor: image.background }, ...handlers,
  }, h('img', {
    src: image.src, alt: image.alt, draggable: false,
    style: { width: image.width * view.scale, height: image.height * view.scale,
      transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)` },
  })),
  h('div', { className: 'smm-preview-controls' },
    button(t('zoomOut'), icon('zoomOut'), () => move({ factor: 0.8 }), '−'),
    button(`${percent} · ${t('actualSize')}`, h('span', { 'aria-live': 'polite' }, percent), () => move({ scale: 1 }), '1'),
    button(t('zoomIn'), icon('zoomIn'), () => move({ factor: 1.25 }), '+'),
    button(t('fitWidth'), t('fitWidth'), () => move({ scale: 'width' }), 'W'),
    button(t('fit'), t('fit'), () => move({ scale: 'fit' }), '0')))
}
