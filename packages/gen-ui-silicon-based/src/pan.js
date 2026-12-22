import React from 'react'

// Let a fitted diagram move too. Keep at least half the smaller dimension
// visible, so the image can always be grabbed again.
export function panLimit(size, viewport) {
  return Math.max(size, viewport) / 2
}

// Use the same response for high-resolution trackpads and notched wheels.
export function wheelFactor(event) {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1
  const delta = Math.max(-120, Math.min(120, event.deltaY * unit))
  return Math.exp(-delta / 400)
}

// Pointer capture keeps the gesture alive outside the frame. The synthetic
// click follows pointerup and lostpointercapture, so remember drags separately.
export function usePan(move, open, { allowTouchScroll = false } = {}) {
  const pointer = React.useRef(null)
  const dragged = React.useRef(false)
  function end(event) {
    if (pointer.current?.id === event.pointerId) pointer.current = null
  }
  return {
    onPointerDown(event) {
      if (event.button !== 0 || event.isPrimary === false || pointer.current) return
      event.currentTarget.setPointerCapture(event.pointerId)
      dragged.current = false
      pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    },
    onPointerMove(event) {
      const point = pointer.current
      if (point?.id !== event.pointerId) return
      const dx = event.clientX - point.x, dy = event.clientY - point.y
      if (!dragged.current && Math.hypot(dx, dy) < 4) return
      dragged.current = true
      point.x = event.clientX
      point.y = event.clientY
      move({ dx, dy: allowTouchScroll && event.pointerType === 'touch' ? 0 : dy })
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onClick(event) {
      if (dragged.current && event.detail !== 0) {
        event.preventDefault()
        event.stopPropagation()
      } else open?.()
    },
  }
}

// Preserve native wheel/scrollbar access to large diagrams. Only the part
// of the drag outside the native scroll range needs a CSS translation.
export function panAxis(offset, scroll, extent, viewport, size, delta) {
  const max = Math.max(0, extent - viewport)
  // The scaled drawing can be narrower than the unscaled scroll surface.
  // Clamp the centre first so zooming out cannot leave the drawing offscreen.
  const room = panLimit(size, viewport) - max / 2
  const target = Math.max(-room, Math.min(max + room, scroll - offset - delta))
  const position = Math.min(max, Math.max(0, target))
  return { scroll: position, offset: position - target }
}
