import React from 'react'
import { particles, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './spring.css'

const h = React.createElement
const TAU = Math.PI * 2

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

// A round paper-cut medallion drawn as lace: a scalloped rim, two rings of
// petals and a six-petal core, with a gilt bead in every outer petal.
function medallion(cx, cy, R, petals) {
  const at = (r, a) => `${round(cx + Math.cos(a) * r, 1)} ${round(cy + Math.sin(a) * r, 1)}`
  const dot = (r, a, size) => {
    const s = round(size, 1)
    return `M${at(r - size, a)}a${s} ${s} 0 1 0 ${round(size * 2, 1)} 0a${s} ${s} 0 1 0 ${round(-size * 2, 1)} 0Z`
  }
  const ring = r => {
    const s = round(r, 1)
    return `M${at(r, 0)}a${s} ${s} 0 1 0 ${round(r * 2, 1)} 0a${s} ${s} 0 1 0 ${round(-r * 2, 1)} 0Z`
  }
  const lace = []
  const beads = []
  const rim = petals * 2
  for (let i = 0; i < rim; i++) {
    const a = i / rim * TAU
    lace.push(`${i ? 'L' : 'M'}${at(R, a)}Q${at(R * 1.12, a + TAU / rim / 2)} ${at(R, a + TAU / rim)}`)
  }
  lace.push('Z', ring(R * 0.86))
  for (let i = 0; i < petals; i++) {
    const a = i / petals * TAU
    const b = a + TAU / petals / 2
    lace.push(`M${at(R * 0.38, a)}Q${at(R * 0.66, a - 0.3)} ${at(R * 0.8, a)}Q${at(R * 0.66, a + 0.3)} ${at(R * 0.38, a)}Z`)
    lace.push(`M${at(R * 0.22, b)}Q${at(R * 0.42, b - 0.24)} ${at(R * 0.54, b)}Q${at(R * 0.42, b + 0.24)} ${at(R * 0.22, b)}Z`)
    beads.push(dot(R * 0.62, a, R * 0.035))
  }
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU
    lace.push(`M${at(R * 0.05, a)}Q${at(R * 0.14, a - 0.5)} ${at(R * 0.19, a)}Q${at(R * 0.14, a + 0.5)} ${at(R * 0.05, a)}Z`)
  }
  beads.push(dot(0, 0, R * 0.04))
  return { lace: lace.join(''), beads: beads.join('') }
}

function ornament({ key, width, height, cx, cy, radius, petals }) {
  const { lace, beads } = medallion(cx, cy, radius, petals)
  return h(
    'svg',
    {
      key, className: `sce-ornament sce-cny-lace sce-cny-lace-${key}`, width, height,
      viewBox: `0 0 ${width} ${height}`,
      style: { '--sce-ox': `${cx}px`, '--sce-oy': `${cy}px` },
      'aria-hidden': 'true',
    },
    h('path', { className: 'lace', d: lace }),
    h('path', { className: 'bead', d: beads }),
  )
}

const CORNERS = [
  { key: 'tr', width: 134, height: 110, cx: 90, cy: 48, radius: 41, petals: 8 },
  { key: 'bl', width: 84, height: 70, cx: 36, cy: 37, radius: 26, petals: 8 },
  { key: 'br', width: 68, height: 56, cx: 35, cy: 30, radius: 20, petals: 6 },
]

// Gilt dust in two depths; every sixth speck is a soft, near, out-of-focus one.
function dustfall() {
  const rnd = seededRandom(0x7c1)
  return Array.from({ length: 18 }, (_, key) => {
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
    return { css: holidayCss + css, edge, content: CORNERS.map(ornament) }
  },
  createSky() {
    return { css: holidayCss + css, content: dustfall() }
  },
}
