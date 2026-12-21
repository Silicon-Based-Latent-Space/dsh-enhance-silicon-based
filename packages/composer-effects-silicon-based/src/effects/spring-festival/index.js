import React from 'react'
import { round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './spring.css'

const h = React.createElement
const TAU = Math.PI * 2
const point = (x, y) => `${round(x, 1)} ${round(y, 1)}`
const dot = (x, y, r) => {
  const s = round(r, 1)
  return `M${point(x - r, y)}a${s} ${s} 0 1 0 ${round(r * 2, 1)} 0a${s} ${s} 0 1 0 ${round(-r * 2, 1)} 0Z`
}

// A row of cloud scallops along the top edge, tapering into both corners.
const SCALLOPS = 14

function ridgePath() {
  const rnd = seededRandom(0xc1a0d)
  const width = 1000 / SCALLOPS
  let d = 'M0 14'
  for (let i = 0; i < SCALLOPS; i++) {
    const centre = (i + 0.5) * width
    const taper = Math.min(1, centre / 110, (1000 - centre) / 110)
    const lift = (4 + rnd() * 2.5) * taper
    d += `Q${round(centre, 1)} ${round(14 - lift * 2, 1)} ${round((i + 1) * width, 1)} 14`
  }
  return `${d}L1000 14`
}

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// One firework in the frost's own language: two rings of thin wedges around an
// open core, a dot beyond the end of every long ray and a small star at the
// centre. Rays and dots are each batched into one path.
function burst(cx, cy, R, rays, seed) {
  const rnd = seededRandom(seed)
  const lines = []
  const tips = []
  const wedge = (angle, from, to, thickness) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    lines.push(`M${point(cx + dx * from, cy + dy * from)}L${point(cx + dx * to, cy + dy * to)}L${point(cx + dx * from - dy * thickness, cy + dy * from + dx * thickness)}Z`)
  }
  for (let i = 0; i < rays; i++) {
    const angle = (i + (rnd() - 0.5) * 0.5) / rays * TAU
    const long = i % 2 === 0
    const from = R * (long ? 0.34 : 0.16)
    const to = R * (long ? 0.86 + rnd() * 0.14 : 0.48 + rnd() * 0.14)
    wedge(angle, from, to, R * (long ? 0.034 : 0.026))
    if (long) tips.push(dot(cx + Math.cos(angle) * (to + R * 0.07), cy + Math.sin(angle) * (to + R * 0.07), R * 0.03))
  }
  return { lines: lines.join(''), tips: tips.join('') }
}

function firework(key, tone, cx, cy, R, rays, seed, delay) {
  const { lines, tips } = burst(cx, cy, R, rays, seed)
  return h(
    'g',
    {
      key, className: `sce-cny-burst ${tone}`,
      style: { '--sce-px': `${cx}px`, '--sce-py': `${cy}px`, '--sce-delay': `${delay}s` },
    },
    h('path', { className: 'ray', d: lines }),
    h('path', { className: 'tip', d: tips }),
    h('path', { className: 'core sce-twinkle', d: star(cx, cy, R * 0.16) }),
  )
}

// The corner piece, drawn in a 176 x 64 box so it clears the composer's
// bottom row: three bursts that bloom, hang and fade in turn.
function ornament() {
  return h(
    'svg',
    {
      key: 'firework', className: 'sce-ornament sce-cny-firework', width: 176, height: 64, viewBox: '0 0 176 64',
      'aria-hidden': 'true',
    },
    firework('gold', 'gold', 126, 26, 21, 28, 0x6f1e, 0),
    firework('red', 'red', 78, 21, 14, 20, 0x6f1f, -3),
    firework('small', 'gold', 48, 34, 8.5, 14, 0x6f20, -6),
  )
}

// Gilt dust in two depths; every sixth speck is a soft, near, out-of-focus one.
function dustfall() {
  const rnd = seededRandom(0x7c1)
  return Array.from({ length: 12 }, (_, key) => {
    const soft = key % 6 === 5
    const duration = soft ? 7 + rnd() * 4 : 9 + rnd() * 12
    return h('i', {
      key: `dust${key}`,
      className: soft ? 'sce-fall sce-cny-dust sce-cny-dust-soft' : 'sce-fall sce-cny-dust',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(soft ? 5 + rnd() * 3 : 0.9 + rnd() ** 1.8 * 1.6, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * (soft ? 36 : 22), 1)}px`,
        '--sce-o': String(round(soft ? 0.16 + rnd() * 0.12 : 0.3 + rnd() * 0.4, 2)),
      },
    })
  })
}

export default {
  id: 'spring-festival',
  label: { en: 'Spring Festival', zh: '春节' },
  holiday: true,
  createOverlay() {
    const d = ridgePath()
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-cny-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d }),
      h('path', { className: 'sce-glint', d, pathLength: 1000 }),
    )
    return { css: holidayCss + css, edge, content: ornament() }
  },
  createSky() {
    return { css: holidayCss + css, content: dustfall() }
  },
}
