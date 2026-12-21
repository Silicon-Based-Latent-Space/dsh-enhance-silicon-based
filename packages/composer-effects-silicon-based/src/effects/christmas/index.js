import React from 'react'
import { particles, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement
const TAU = Math.PI * 2
const point = (x, y) => `${round(x, 1)} ${round(y, 1)}`

// A low drift along the top edge that tapers into both corners.
function ridgePath() {
  const rnd = seededRandom(0xc0ffee)
  let d = 'M0 14'
  let y = 14
  for (let x = 0; x < 1000; x += 20) {
    const taper = Math.min(1, (x + 20) / 80, (980 - x) / 80)
    const next = 14 - (2 + rnd() * 7) * taper
    d += `Q${x} ${round(y, 1)} ${x + 10} ${round((y + next) / 2, 1)}`
    y = next
  }
  return `${d}L1000 14`
}

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// A six-fold snow crystal in the frost's own language: every arm is a thin
// kite with a lighter facet along one side and carries three pairs of
// branches. The kites are batched into one path per tone.
const BRANCHES = [[0.36, 0.4], [0.58, 0.3], [0.78, 0.17]]

function snowflake(cx, cy, radius, seed) {
  const rnd = seededRandom(seed)
  const ice = []
  const facets = []
  const arm = (x, y, angle, length, half) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const px = -dy * half
    const py = dx * half
    const mx = x + dx * length * 0.16
    const my = y + dy * length * 0.16
    const tip = point(x + dx * length, y + dy * length)
    ice.push(`M${point(x, y)}L${point(mx + px, my + py)}L${tip}L${point(mx - px, my - py)}Z`)
    facets.push(`M${point(x, y)}L${point(mx + px, my + py)}L${tip}Z`)
  }
  for (let k = 0; k < 6; k++) {
    const angle = k * TAU / 6 + TAU / 4
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    arm(cx, cy, angle, radius, radius * 0.034)
    for (const [at, reach] of BRANCHES) {
      const length = radius * reach * (0.92 + rnd() * 0.16)
      for (const side of [-1, 1]) {
        arm(cx + dx * radius * at, cy + dy * radius * at, angle + side * TAU / 12, length, radius * 0.022)
      }
    }
    // A short spike between neighbouring arms completes the core.
    arm(cx + dx * radius * 0.1, cy + dy * radius * 0.1, angle + TAU / 12, radius * 0.2, radius * 0.02)
  }
  return { ice: ice.join(''), facets: facets.join('') }
}

// One corner crystal, with a few warm sparks that breathe beside it.
function ornament({ key, width, height, cx, cy, radius, seed, sparks }) {
  const { ice, facets } = snowflake(cx, cy, radius, seed)
  return h(
    'svg',
    {
      key, className: `sce-ornament sce-xmas-flake sce-xmas-flake-${key}`, width, height,
      viewBox: `0 0 ${width} ${height}`,
      style: { '--sce-ox': `${cx}px`, '--sce-oy': `${cy}px` },
      'aria-hidden': 'true',
    },
    h('path', { className: 'ice', d: ice }),
    h('path', { className: 'facet', d: facets }),
    sparks.map(([x, y, r, delay], i) => h('path', {
      key: `spark${i}`, className: 'spark sce-twinkle', d: star(x, y, r), style: { '--sce-delay': `${delay}s` },
    })),
  )
}

const CORNERS = [
  { key: 'tr', width: 176, height: 100, cx: 132, cy: 42, radius: 46, seed: 0x5f10c, sparks: [[88, 20, 3.6, 0], [152, 80, 3, -1.7], [100, 74, 2.5, -3.1]] },
  { key: 'bl', width: 84, height: 60, cx: 30, cy: 34, radius: 26, seed: 0x5f10b, sparks: [[60, 12, 2.4, -2.2]] },
  { key: 'br', width: 64, height: 48, cx: 38, cy: 28, radius: 18, seed: 0x5f10a, sparks: [] },
]

// Slow snow: fine dots, every eighth of them gilt, and a few whole crystals
// that turn as they fall.
function snowfall() {
  let index = 0
  const dots = particles('sce-fall sce-xmas-dot', 24, 0x5c2, rnd => {
    const duration = 10 + rnd() * 12
    const dot = {
      '--sce-x': `${round(rnd() * 100, 1)}%`,
      '--sce-size': `${round(0.8 + rnd() ** 2 * 2.2, 1)}px`,
      '--sce-dur': `${round(duration, 2)}s`,
      '--sce-delay': `-${round(rnd() * duration, 2)}s`,
      '--sce-drift': `${round((rnd() - 0.5) * 26, 1)}px`,
      '--sce-o': String(round(0.3 + rnd() * 0.5, 2)),
    }
    if (index++ % 8 === 7) dot['--sce-tint'] = 'var(--sce-gold)'
    return dot
  })
  const rnd = seededRandom(0xf1ec)
  const flecks = Array.from({ length: 5 }, (_, key) => {
    const duration = 13 + rnd() * 9
    return h(
      'svg',
      {
        key: `fleck${key}`, className: 'sce-fall sce-xmas-fleck', width: 12, height: 12, viewBox: '0 0 12 12',
        style: {
          '--sce-x': `${round(4 + rnd() * 92, 1)}%`,
          '--sce-dur': `${round(duration, 2)}s`,
          '--sce-delay': `-${round(rnd() * duration, 2)}s`,
          '--sce-drift': `${round((rnd() - 0.5) * 30, 1)}px`,
          '--sce-o': String(round(0.4 + rnd() * 0.3, 2)),
        },
        'aria-hidden': 'true',
      },
      h('path', { d: snowflake(6, 6, 3.4 + rnd() * 2, 0xa11ce + key).ice }),
    )
  })
  return [...dots, ...flecks]
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    const d = ridgePath()
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-xmas-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d }),
      h('path', { className: 'sce-glint', d, pathLength: 1000 }),
    )
    return { css: holidayCss + css, edge, content: CORNERS.map(ornament) }
  },
  createSky() {
    return { css: holidayCss + css, content: snowfall() }
  },
}
