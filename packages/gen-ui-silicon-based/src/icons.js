import React from 'react'

// A shared 16px outline set for the code card and the enlarged viewer.
const paths = {
  copy: 'M6.75 5.5h5.5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2ZM2 10V3.75a2 2 0 0 1 2-2h6',
  copied: 'm2.75 8.25 3.5 3.5 7-7.5',
  download: 'M8 1.75v8.5m-3.25-3.2L8 10.3l3.25-3.25M2 10.5V12a1.75 1.75 0 0 0 1.75 1.75h8.5A1.75 1.75 0 0 0 14 12v-1.5',
  preview: 'M9.75 2.5h3.75v3.75M13.5 2.5 9 7M6.25 13.5H2.5V9.75M2.5 13.5 7 9',
  fitWidth: 'M1.5 3v10m13-10v10M4 8h8M6.25 5.75 4 8l2.25 2.25m3.5-4.5L12 8l-2.25 2.25',
  close: 'm3.5 3.5 9 9m0-9-9 9',
  zoomOut: 'M3 8h10',
  zoomIn: 'M3 8h10M8 3v10',
  reset: 'M2 3v4h4M2.25 7A5.75 5.75 0 1 1 3 11',
}

export function icon(name) {
  return React.createElement('svg', { className: `smm-icon smm-icon-${name}`, viewBox: '0 0 16 16', width: 16, height: 16,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true, focusable: false }, React.createElement('path', { d: paths[name] }))
}
