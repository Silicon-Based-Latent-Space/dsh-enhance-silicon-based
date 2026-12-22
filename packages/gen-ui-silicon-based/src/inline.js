import React from 'react'
import { icon } from './icons.js'
import { panAxis, usePan, wheelFactor } from './pan.js'

const h = React.createElement
const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')

export function InlineDiagram({ image, fit, t, open, onWide, onError }) {
  const surface = React.useRef(null)
  const frame = React.useRef(null)
  const img = React.useRef(null)
  const offset = React.useRef({ x: 0, y: 0, scale: 1, left: 0, top: 0 })
  const [badge, setBadge] = React.useState(null)

  function translate(x, y, scale = 1) {
    const { scrollLeft: left, scrollTop: top } = frame.current
    offset.current = { x, y, scale, left, top }
    const transform = `translate(${x}px, ${y}px)`
    img.current.style.transform = scale === 1 ? transform : `${transform} scale(${scale})`
    const moved = Math.abs(x) > 0.01 || Math.abs(y) > 0.01 || left || top
    const percent = Math.max(1, Math.round(100 * scale * img.current.offsetWidth / image.width))
    setBadge(scale !== 1 ? `${percent}%` : moved ? '' : null)
  }

  function reset() {
    frame.current.scrollTo(0, 0)
    translate(0, 0)
  }

  function syncScroll() {
    const el = frame.current
    const { x, y, scale, left, top } = offset.current
    // A scroll event queued by move() already has its fractional translation.
    if (el.scrollLeft === left && el.scrollTop === top) return
    if (scale < 1) {
      const range = panAxis(x, el.scrollLeft, el.scrollWidth, el.clientWidth, img.current.offsetWidth * scale, 0)
      if (Math.abs(range.scroll - el.scrollLeft) > 0.5) el.scrollLeft = range.scroll
    }
    // Wheel/scrollbar movement away from an edge must expose the full
    // opposite edge, even after dragging past the normal scroll range.
    const clearX = el.scrollLeft !== left && (x > 0 ? el.scrollLeft > 0 : el.scrollLeft < el.scrollWidth - el.clientWidth - 1)
    const clearY = el.scrollTop !== top && (y > 0 ? el.scrollTop > 0 : el.scrollTop < el.scrollHeight - el.clientHeight - 1)
    translate(clearX ? 0 : x, clearY ? 0 : y, scale)
  }

  function move({ dx, dy, scale = offset.current.scale }) {
    const el = frame.current
    const x = panAxis(offset.current.x, el.scrollLeft, el.scrollWidth, el.clientWidth, img.current.offsetWidth * scale, dx)
    const y = panAxis(offset.current.y, el.scrollTop, el.scrollHeight, el.clientHeight, img.current.offsetHeight * scale, dy)
    el.scrollTo(x.scroll, y.scroll)
    // Native scroll positions can snap to device pixels. Carry the remainder
    // in the image transform, otherwise tiny wheel steps accumulate drift.
    translate(x.offset + (el.scrollLeft - x.scroll), y.offset + (el.scrollTop - y.scroll), scale)
  }

  // Transform the image inside its original layout box, never the message.
  function zoom(factor, point) {
    const rect = img.current.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const current = offset.current.scale
    const max = 8 * image.width / img.current.offsetWidth
    let scale = Math.max(0.25, Math.min(max, current * factor))
    if (Math.abs(scale - 1) < 1e-6) scale = 1
    const box = frame.current.getBoundingClientRect()
    const x = point?.clientX ?? box.left + box.width / 2
    const y = point?.clientY ?? box.top + box.height / 2
    const shift = 1 - scale / current
    move({ scale, dx: (x - rect.left - rect.width / 2) * shift, dy: (y - rect.top - rect.height / 2) * shift })
  }

  const handlers = usePan(move, open, { allowTouchScroll: true })
  React.useLayoutEffect(() => {
    // Include the reset badge so appearing under the cursor cannot break a gesture.
    const el = surface.current
    const wheel = event => {
      if (event.defaultPrevented || !(event.metaKey || (!mac && event.ctrlKey)) || !event.deltaY) return
      event.preventDefault()
      event.stopPropagation()
      zoom(wheelFactor(event), event)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const observer = new ResizeObserver(([entry]) => {
      if (!frame.current) return
      onWide(image.width > entry.contentRect.width + 1)
      // Widening a fitted diagram can take the current zoom past 800%.
      // Recheck the limit around the new viewport centre before the next wheel step.
      if (offset.current.scale !== 1) zoom(1)
      else if (offset.current.x || offset.current.y) move({ dx: 0, dy: 0 })
    })
    observer.observe(frame.current)
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [image.width, onWide])

  function keyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    // With the whole height in the transcript, vertical arrows scroll chat.
    if (event.key === '0') reset()
    else if (event.key === '+' || event.key === '=') zoom(1.25)
    else if (event.key === '-') zoom(0.8)
    else if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      move({ dx: 0, dy: event.key === 'ArrowUp' ? 48 : -48 })
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      move({ dx: event.key === 'ArrowLeft' ? 48 : -48, dy: 0 })
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const hint = `${t(open ? 'panPreview' : 'pan')} · ${t(mac ? 'zoomWheelMac' : 'zoomWheel')}`
  return h('div', { ref: surface, className: 'smm-inline', style: { backgroundColor: image.background } },
    h('div', { className: 'smm-scroll', ref: frame, onScroll: syncScroll },
      h(open ? 'button' : 'div', {
        ...handlers, onKeyDown: keyDown, className: 'smm-canvas', title: hint,
        'aria-label': `${hint} · ${image.alt}`, style: { minWidth: fit ? 0 : image.width },
        ...(open ? { type: 'button' } : { tabIndex: 0, role: 'group' }),
      }, h('img', { ref: img, src: image.src, width: image.width, height: image.height,
        loading: 'lazy', decoding: 'async', style: { width: image.width, aspectRatio: `${image.width} / ${image.height}` },
        alt: image.alt, draggable: false, onError }))),
    badge !== null && h('button', { className: 'smm-reset', type: 'button', title: `${t('reset')} (0)`,
      'aria-label': badge ? `${badge} · ${t('reset')}` : t('reset'),
      onClick: () => { reset(); img.current.parentElement.focus({ preventScroll: true }) } },
      badge && h('span', { className: 'smm-percent' }, badge), icon('reset'), h('span', { className: 'smm-reset-label' }, t('reset'))))
}
