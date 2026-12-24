import React from 'react'

const h = React.createElement

export function PickerCheckIcon() {
  return h(
    'svg',
    { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M3 8.5l3.2 3.2L13 4.8',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
  )
}

export function PickerSearchIcon() {
  return h(
    'svg',
    { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': true },
    h('circle', { cx: 8, cy: 8, r: 5, stroke: 'currentColor', strokeWidth: 1.4 }),
    h('path', { d: 'M11.6 11.6L15.5 15.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
  )
}
