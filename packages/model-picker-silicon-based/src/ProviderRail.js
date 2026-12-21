import React from 'react'
import { isComposing } from './keyboard.js'
import { syncModelPickerHost } from './preferences.js'

const h = React.createElement

/* The provider rail's width is a user preference: keep it in localStorage,
 * the same place DSH stores its own UI state, so it survives reopening the
 * panel and restarting the app. Values are clamped to the drag limits. */
const RAIL_WIDTH_KEY = 'dsh.silicon-based.model-picker.rail-width'
const RAIL_WIDTH_DEFAULT = 176
const RAIL_WIDTH_MIN = 110
const RAIL_WIDTH_MAX = 360
const clampRailWidth = (value) => Math.min(RAIL_WIDTH_MAX, Math.max(RAIL_WIDTH_MIN, value))
const readRailWidth = () => {
  try {
    const raw = window.localStorage?.getItem(RAIL_WIDTH_KEY)
    const value = raw === null || raw === undefined ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? clampRailWidth(value) : RAIL_WIDTH_DEFAULT
  } catch {
    return RAIL_WIDTH_DEFAULT
  }
}
const writeRailWidth = (value) => {
  try {
    window.localStorage?.setItem(RAIL_WIDTH_KEY, String(clampRailWidth(value)))
  } catch {
    // Storage can be unavailable in a sandboxed realm; the current run still keeps the width.
  }
  syncModelPickerHost()
}

// The width preference stays subscribed even while the popup is closed.
export function useRailWidth(viewportWidth) {
  const [railW, setRailW] = React.useState(readRailWidth)
  const resize = React.useRef(null)

  // Another DSH window may change the same preference: follow its value.
  React.useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== RAIL_WIDTH_KEY) return
      const next = event.newValue === null ? RAIL_WIDTH_DEFAULT : Number(event.newValue)
      if (Number.isFinite(next)) setRailW(clampRailWidth(next))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Keep the stored preference intact when the layout viewport narrows.
  // The separator announces the same effective bounds that it enforces.
  const panelWidth = Math.max(0, Math.min(520, viewportWidth - 24))
  const railMax = Math.round(Math.max(panelWidth * 0.35, panelWidth - 160))
  const railMin = Math.min(RAIL_WIDTH_MIN, railMax)
  const railWidth = Math.min(railW, railMax)
  const canResize = railMin < railMax
  const boundWidth = width => Math.max(railMin, Math.min(railMax, width))
  return { railWidth, railMin, railMax, canResize, setRailW, resize, boundWidth }
}

export function ProviderRail({ sizing, anchorName, groups, activeRail, chooseRail, t }) {
  const { railWidth, railMin, railMax, canResize, setRailW, resize, boundWidth } = sizing
  const providerButton = (id, label) => h('button', {
    key: JSON.stringify(id), type: 'button', className: 'lmp-pnav', title: label,
    'aria-pressed': activeRail === id,
    'data-active': activeRail === id ? '' : undefined,
    onClick: () => chooseRail(id),
  }, label)

  return h(
    React.Fragment,
    null,
    h(
      'div',
      { className: 'lmp-rail', id: `${anchorName}-rail`, role: 'group', 'aria-label': t('all'), style: { flex: `0 0 ${railWidth}px` } },
      providerButton(null, t('all')),
      groups.map(group => providerButton(group.id, group.displayName)),
    ),
    h('div', {
      className: 'lmp-resizer', role: 'separator', 'aria-orientation': 'vertical',
      'aria-label': t('resize'), title: t('resize'),
      tabIndex: canResize ? 0 : -1, 'aria-controls': `${anchorName}-rail`, 'aria-disabled': !canResize,
      'aria-valuemin': railMin, 'aria-valuemax': railMax, 'aria-valuenow': railWidth,
      onKeyDown: event => {
        if (!canResize || isComposing(event)) return
        let next = railWidth
        if (event.key === 'ArrowLeft') next -= 10
        else if (event.key === 'ArrowRight') next += 10
        else if (event.key === 'Home') next = railMin
        else if (event.key === 'End') next = railMax
        else return
        event.preventDefault()
        event.stopPropagation()
        next = boundWidth(next)
        if (next === railWidth) return
        setRailW(next)
        writeRailWidth(next)
      },
      onPointerDown: event => {
        if (!canResize || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        resize.current = { pointerId: event.pointerId, x: event.clientX, width: railWidth }
      },
      onPointerMove: event => {
        const drag = resize.current
        if (drag?.pointerId !== event.pointerId) return
        drag.last = boundWidth(drag.width + event.clientX - drag.x)
        setRailW(drag.last)
      },
      onLostPointerCapture: event => {
        const drag = resize.current
        if (drag?.pointerId !== event.pointerId) return
        resize.current = null
        if (drag.last !== undefined) writeRailWidth(drag.last)
      },
    }),
  )
}
