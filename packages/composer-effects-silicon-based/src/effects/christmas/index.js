import React from 'react'
import { particles, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement
const point = (x, y) => `${round(x, 1)} ${round(y, 1)}`
const dot = (x, y, r) => {
  const s = round(r, 1)
  return `M${point(x - r, y)}a${s} ${s} 0 1 0 ${round(r * 2, 1)} 0a${s} ${s} 0 1 0 ${round(-r * 2, 1)} 0Z`
}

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

// A pine corner, drawn the way the frost draws its crystals: boughs radiate
// from the corner and run along both edges, every bough carries needles on
// both sides and a lighter facet along its stem, and berries sit in small
// clusters. Needles, facets and berries are each batched into one path. The
// corner is always drawn at the top left; CSS flips it for the others.
function pine(seed, width, height) {
  const rnd = seededRandom(seed)
  const needles = []
  const facets = []
  const berries = []
  const shard = (out, x, y, angle, length, thickness) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    out.push(`M${point(x, y)}L${point(x + dx * length, y + dy * length)}L${point(x - dy * thickness, y + dx * thickness)}Z`)
  }
  const bough = (x, y, angle, length, thickness) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    shard(needles, x, y, angle, length, thickness)
    shard(facets, x, y, angle, length, thickness * 0.6)
    for (let d = 2 + rnd() * 2; d < length; d += 1.7 + rnd() * 1.5) {
      const reach = Math.min(7, (length - d) * 0.45 + 2.4) * (0.7 + rnd() * 0.5)
      for (const side of [-1, 1]) {
        shard(needles, x + dx * d, y + dy * d, angle + side * (0.8 + rnd() * 0.3), reach, 0.34)
      }
    }
  }
  for (let i = 0; i < 4; i++) bough(5, 5, (i + rnd()) * Math.PI / 8, 20 + rnd() * 22, 0.9)
  for (let x = 12; x < width; x += 6 + rnd() * 12) bough(x, 0, 1 + rnd() * 0.8, (8 + rnd() * 20) * (1 - 0.65 * x / width), 0.7)
  for (let y = 14; y < height; y += 7 + rnd() * 9) bough(0, y, rnd() * 0.55 - 0.15, 10 + rnd() * 20, 0.7)
  for (let i = 0; i < 7; i++) {
    const x = 12 + (width - 16) * rnd() ** 1.6
    const y = 10 + (height - 14) * rnd() ** 1.4
    for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
      berries.push(dot(x + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 5, 0.8 + rnd() * 0.5))
    }
  }
  return { needles: needles.join(''), facets: facets.join(''), berries: berries.join('') }
}

const CORNERS = [['tr', 0x9a1e1, 156, 72], ['bl', 0x9a1e2, 68, 43], ['br', 0x9a1e3, 62, 40]]

function corner([key, seed, width, height]) {
  const { needles, facets, berries } = pine(seed, width, height)
  return h(
    'svg',
    { key, className: `sce-ornament sce-xmas-pine sce-xmas-pine-${key}`, width, height, 'aria-hidden': 'true' },
    h('path', { className: 'needle', d: needles }),
    h('path', { className: 'facet', d: facets }),
    h('path', { className: 'berry', d: berries }),
  )
}

// The snow drift's own sky, with every seventh flake gilt.
function snowfall() {
  let index = 0
  return particles('sce-fall sce-xmas-flake', 56, 0x5c1, rnd => {
    const duration = 8 + rnd() * 14
    const flake = {
      '--sce-x': `${round(rnd() * 100, 1)}%`,
      '--sce-size': `${round(0.8 + rnd() ** 2.1 * 3.4, 1)}px`,
      '--sce-dur': `${round(duration, 2)}s`,
      '--sce-delay': `-${round(rnd() * duration, 2)}s`,
      '--sce-drift': `${round((rnd() - 0.5) * 30, 1)}px`,
      '--sce-o': String(round(0.25 + rnd() * 0.7, 2)),
    }
    if (index++ % 7 === 6) flake['--sce-tint'] = 'var(--sce-gold)'
    return flake
  })
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-xmas-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d: ridgePath() }),
    )
    return { css: holidayCss + css, edge, content: CORNERS.map(corner) }
  },
  createSky() {
    return { css: holidayCss + css, content: snowfall() }
  },
}
