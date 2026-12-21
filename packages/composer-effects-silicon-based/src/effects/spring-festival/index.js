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

// A corner of small fireworks, drawn the way the frost draws its crystals:
// many tiny bursts of thin wedges, densest at the corner, with fine dust
// between them. The bursts are split into three groups so they can breathe
// out of phase. Drawn for the top-left corner; CSS flips it for the others.
function sparkle(seed, width, height) {
  const rnd = seededRandom(seed)
  const groups = [[], [], []]
  const dust = []
  const burst = (x, y, R, group) => {
    const turn = rnd() * TAU
    const rays = R > 9.5 ? 12 : 10
    for (let k = 0; k < rays; k++) {
      const a = turn + k * TAU / rays
      const from = R * 0.2
      const to = R * (k % 2 ? 0.62 : 1)
      const dx = Math.cos(a)
      const dy = Math.sin(a)
      group.push(`M${point(x + dx * from, y + dy * from)}L${point(x + dx * to, y + dy * to)}L${point(x + dx * from - dy * R * 0.07, y + dy * from + dx * R * 0.07)}Z`)
    }
    dust.push(dot(x, y, R * 0.1))
  }
  const start = Math.floor(rnd() * 3)
  for (let i = 0; i < Math.round(width * height / 900); i++) {
    const R = 5.5 + rnd() * 7.5
    burst(R + (width - 2 * R) * rnd() ** 1.3, R + (height - 2 * R) * rnd() ** 1.3, R, groups[(i + start) % 3])
  }
  for (let i = 0; i < width * 1.5; i++) {
    dust.push(dot(width * rnd() ** 2, height * rnd() ** 1.5, 0.3 + rnd() ** 3 * 0.6))
  }
  return { groups: groups.map(group => group.join('')), dust: dust.join('') }
}

const CORNERS = [['tr', 0x7c1a1, 156, 72], ['bl', 0x7c1a2, 68, 43], ['br', 0x7c1a3, 62, 40]]

function corner([key, seed, width, height]) {
  const { groups, dust } = sparkle(seed, width, height)
  return h(
    'svg',
    { key, className: `sce-ornament sce-cny-spark sce-cny-spark-${key}`, width, height, 'aria-hidden': 'true' },
    h('path', { className: 'ray gold sce-twinkle', d: groups[0], style: { '--sce-delay': '0s' } }),
    h('path', { className: 'ray red sce-twinkle', d: groups[1], style: { '--sce-delay': '-1.7s' } }),
    h('path', { className: 'ray gold sce-twinkle', d: groups[2], style: { '--sce-delay': '-3.3s' } }),
    h('path', { className: 'dust', d: dust }),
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
    return { css: holidayCss + css, edge, content: CORNERS.map(corner) }
  },
  createSky() {
    return { css: holidayCss + css, content: dustfall() }
  },
}
