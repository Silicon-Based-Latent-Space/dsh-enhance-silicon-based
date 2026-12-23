import React from 'react'
import { round, seededRandom } from '../particles.js'

const h = React.createElement
const path = (d, props) => h('path', { d, ...props })
const stop = (offset, stopColor) => h('stop', { offset, stopColor })

// Highlights change sides at the twists in the satin.
function satin(id, color) {
  const shade = `color-mix(in srgb, ${color} 63%, var(--sce-ink))`
  const shine = `color-mix(in srgb, ${color} 85%, var(--sce-snow))`
  return h('linearGradient', { id, x2: '100%', y2: '12%' },
    stop(0, shade), stop(.19, color), stop(.29, shine), stop(.36, color),
    stop(.49, shade), stop(.65, color), stop(.8, shine), stop(.87, color), stop(1, shade),
  )
}

// The ends of the snowbank meet at the same height and slope in each tile.
function snowBank(id) {
  const rnd = seededRandom(0x51ed)
  let specks = ''
  for (let i = 0; i < 100; i++) {
    specks += `M${round(rnd() * 223, 1)} ${round(13 + rnd() * 7, 1)}h.1`
  }
  return h('pattern', { id: `${id}-bank`, width: 224, height: 28, patternUnits: 'userSpaceOnUse' },
    path('M0 15C12 15 16 11 29 14S50 14 56 15Q68 11 87 15C106 18 114 12 126 14S150 14 159 13Q169 12 178 15C199 12 206 15 224 15V20Q209 20 203 21T182 20Q176 25 173 20Q163 19 148 20T115 20Q93 19 74 21Q55 20 46 20Q43 24 38 20Q22 19 0 20Z', { fill: `url(#${id}-ice)` }),
    path(specks, { stroke: 'var(--sce-snow)', strokeWidth: 1.15, strokeLinecap: 'round', opacity: .75 }),
    path('M38 19q3 1 5 2m130-3q1 1 2 3m-68-4h.1m91-3h.1', { fill: 'none', stroke: 'var(--sce-snow)', strokeWidth: 2.2, strokeLinecap: 'round' }),
  )
}

// Draw one curved, veined leaf, then fan it out around the berries.
function holly(id, transform, leaves) {
  const leaf = transform => h('use', { href: `#${id}-leaf`, transform })
  const berry = (cx, cy, r) => h('circle', { cx, cy, r, fill: `url(#${id}-berry)` })
  return h('g', { transform },
    ...leaves.map(leaf),
    berry(-2.6, -.6, 3.1), berry(2.4, -2, 2.85), berry(.9, 2.4, 3.2),
  )
}

function bell(id) {
  return h('g', { className: 'sce-xmas-bell', transform: 'translate(320 27) rotate(-14) scale(.86)' },
    h('circle', { cy: 1, r: 1.8, fill: 'none', stroke: 'var(--sce-gold)', strokeWidth: 1 }),
    path('M-6 12C-2 9-6 2 0 2S2 9 6 12Q0 14-6 12Z', { fill: `url(#${id}-brass)` }),
    h('ellipse', { cy: 12, rx: 5.8, ry: 1.2, fill: 'var(--sce-bronze)' }),
    h('circle', { cy: 13, r: 1.6, fill: 'var(--sce-gold)' }),
    path('M-6 11.8Q0 10 6 11.8M-2 5L-2.6 8', { fill: 'none', stroke: 'var(--sce-flake)', strokeWidth: .7, opacity: .78 }),
  )
}

function paints(id) {
  return h('defs', null,
    satin(`${id}-red`, 'var(--sce-red)'), satin(`${id}-green`, 'var(--sce-green)'),
    h('linearGradient', { id: `${id}-ice`, x2: 0, y2: '100%' },
      stop(0, 'var(--sce-snow)'), stop(.41, 'var(--sce-snow)'), stop(.72, 'var(--sce-ice)'), stop(1, 'var(--sce-snow)'),
    ),
    snowBank(id),
    path('M2 39Q2 26 9 22Q11 18 16 18Q18 14 28 14L28 20Q20 20 18 22Q13 21 12 25Q8 25 7 31Q4 31 2 39Z', {
      id: `${id}-cap`, fill: `url(#${id}-ice)`,
    }),
    h('linearGradient', { id: `${id}-brass` },
      stop(0, 'var(--sce-bronze)'), stop(.28, 'var(--sce-gold)'), stop(.43, 'var(--sce-flake)'),
      stop(.57, 'var(--sce-gold)'), stop(.89, 'var(--sce-bronze)'), stop(1, 'var(--sce-gold)'),
    ),
    h('radialGradient', { id: `${id}-berry`, cx: '.32', cy: '.26', r: '.75' },
      stop(0, 'var(--sce-flake)'), stop(.25, 'var(--sce-red)'), stop(1, 'var(--sce-wine)'),
    ),
    h('g', { id: `${id}-leaf` },
      path('M0 0Q-2-5-7-4Q-4-7-8-10Q-4-10-5-14Q-2-13 1-19Q1-14 5-13Q3-10 7-8Q4-7 5-4Q2-5 0 0Z', { fill: 'var(--sce-pine)' }),
      path('M0 0Q-2-5-7-4Q-4-7-8-10Q-4-10-5-14Q-2-13 1-19Q-2-10 0 0Z', { fill: 'var(--sce-green)' }),
      path('M0 0Q-2-9 1-17M-.6-6L-4-9M-.5-10L2-12', { stroke: 'var(--sce-gold)', strokeWidth: .55, opacity: .66, fill: 'none' }),
    ),
    path('M0-4L.8-1 3-3 1-.5 4 0 1 .6 3 3 .5 1 0 4-.6 1-3 3-1 .5-4 0-1-.6-3-3-.6-1Z', { id: `${id}-glint`, fill: 'var(--sce-gold)' }),
  )
}

// The overlay is cached, but each mounted composer needs its own paint IDs.
export function Garland() {
  const id = `sce-${React.useId()}`
  const red = { fill: `url(#${id}-red)` }
  const green = { fill: `url(#${id}-green)` }
  const glint = transform => h('use', { href: `#${id}-glint`, transform })
  return h('svg', { className: 'sce-xmas-garland', width: '100%', height: 52, 'aria-hidden': 'true' },
    paints(id),
    h('g', { className: 'sce-xmas-bank' },
      h('rect', { x: 27, height: 26, fill: `url(#${id}-bank)` }),
      h('use', { href: `#${id}-cap` }),
      h('use', { href: `#${id}-cap`, className: 'sce-xmas-cap-right' }),
    ),
    path('M14 29Q22 23 38 26T78 23', { stroke: 'var(--sce-gold)', strokeWidth: .5, fill: 'none', opacity: .6 }),
    h('g', { className: 'sce-xmas-loop' },
      path('M0 20C25 12 37 31 58 28C76 25 86 17 104 18C87 20 74 31 53 31C33 31 21 17 0 20Z', green),
      path('M99 19C118 9 129 33 142 28S159 13 182 18C166 17 158 33 143 31S116 15 99 19Z', red),
      glint('translate(71 32) scale(.68)'),
    ),
    path('M0 17C17 14 32 31 47 25S63 17 78 18Q69 17 58 25C40 37 23 17 0 17Z', { ...red, className: 'sce-xmas-fold' }),
    h('g', { className: 'sce-xmas-tail' },
      path('M0 19C20 13 27 31 39 28S61 14 76 19C66 18 53 31 39 30S17 16 0 19Z', { ...red, className: 'sce-xmas-knot' }),
      path('M72 19C92 20 108 38 126 35S164 15 178 19C164 23 151 38 127 38S88 23 72 19Z', green),
      path('M170 20C189 10 209 45 231 34C256 22 272-3 302 18Q324 38 347 27C336 37 320 37 298 22C275-1 260 42 220 40C200 39 185 20 170 20Z', red),
      path('M89 23Q112 37 127 36M182 20L202 33M258 22Q278 5 290 13', { fill: 'none', stroke: 'var(--sce-flake)', strokeWidth: .65, opacity: .5 }),
      path('M259 30Q277 19 301 24T366 39Q379 53 394 52', { fill: 'none', stroke: 'var(--sce-gold)', strokeWidth: .65, opacity: .64 }),
      glint('translate(84 38) scale(.83)'), glint('translate(280 40)'), glint('translate(171 42) scale(.45)'),
      holly(id, 'translate(302 26) scale(.85)', [
        'rotate(-75) scale(.68 1.28)', 'rotate(14) scale(.7 .95)', 'rotate(134) scale(.75 .91)',
      ]),
      holly(id, 'translate(367 37) scale(.94)', [
        'rotate(-99) scale(.67 .98)', 'rotate(-42) scale(.82 1.1)', 'rotate(30)',
        'rotate(89) scale(.85 1.07)', 'rotate(155) scale(.59 .57)',
      ]),
      bell(id),
      path('M60 16q5-5 10 1q-1 5-4 3q-3 3-4-1zM113 16q7-5 14 0q-1 6-5 5q-4 6-6-1zM166 16q4-4 9-1l-4 3-3 3zM344 18q7-7 14-1l-5 4-4-2-2 3z', { fill: 'var(--sce-snow)' }),
    ),
  )
}
