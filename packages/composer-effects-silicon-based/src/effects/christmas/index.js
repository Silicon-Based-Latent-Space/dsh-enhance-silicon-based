import React from 'react'
import { round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement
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

// A fir grown from frost crystals: a trunk, tiers of boughs that shorten
// toward the top, and needles along every bough. Each crystal is a thin wedge
// with a lighter facet along one side, batched into one path per tone.
function fir(cx, base, height, half, tiers) {
  const ice = []
  const facets = []
  const tips = []
  const crystal = (x, y, angle, length, thickness) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const spine = `M${point(x, y)}L${point(x + dx * length, y + dy * length)}`
    ice.push(`${spine}L${point(x - dy * thickness, y + dx * thickness)}Z`)
    facets.push(`${spine}L${point(x + dy * thickness * .6, y - dx * thickness * .6)}Z`)
  }
  crystal(cx, base, -Math.PI / 2, height, 1.3)
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1)
    const y = base - height * (0.12 + 0.74 * t)
    const reach = half * (1 - t * 0.8)
    for (const side of [-1, 1]) {
      const angle = side > 0 ? 0.2 : Math.PI - 0.2
      const dx = Math.cos(angle)
      const dy = Math.sin(angle)
      crystal(cx, y, angle, reach, 0.85)
      for (let d = 3; d < reach - 1.5; d += 3) {
        const needle = Math.min(4.6, (reach - d) * 0.55 + 1.2)
        for (const turn of [-1, 1]) {
          crystal(cx + dx * d, y + dy * d, angle + turn * 1.02, needle, 0.38)
        }
      }
      tips.push([cx + dx * reach, y + dy * reach])
    }
  }
  return { ice: ice.join(''), facets: facets.join(''), tips }
}

// The corner piece, drawn in a 72 x 56 box so it clears the composer's bottom
// row: the fir on a small mound, a star at its tip and a bauble on four bough
// ends.
const BAUBLES = [[0, 'red', 0], [3, 'gold', -1.1], [4, 'red', -2.2], [7, 'gold', -3.3]]

function ornament() {
  const cx = 36
  const { ice, facets, tips } = fir(cx, 48, 39, 17, 5)
  return h(
    'svg',
    {
      key: 'fir', className: 'sce-ornament sce-xmas-fir', width: 72, height: 56, viewBox: '0 0 72 56',
      'aria-hidden': 'true',
    },
    h('path', { className: 'ice', d: ice }),
    h('path', { className: 'facet', d: facets }),
    h('path', { className: 'mound', d: `M8 51Q${cx} 43.5 64 51` }),
    h('path', { className: 'star sce-twinkle', d: star(cx, 5.2, 4.2) }),
    BAUBLES.map(([index, tone, delay], i) => h('circle', {
      key: `bauble${i}`, className: `${tone} sce-twinkle`, cx: tips[index][0], cy: tips[index][1], r: 1.5,
      style: { '--sce-delay': `${delay}s` },
    })),
  )
}

// Slow snow with a few gilt stars that breathe in place.
function sky() {
  const rnd = seededRandom(0x5c2)
  const flakes = Array.from({ length: 40 }, (_, key) => {
    const duration = 8 + rnd() * 14
    return h('i', {
      key: `flake${key}`, className: 'sce-fall sce-xmas-flake',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.8 + rnd() ** 2.1 * 3, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 30, 1)}px`,
        '--sce-o': String(round(0.25 + rnd() * 0.65, 2)),
      },
    })
  })
  const stars = Array.from({ length: 6 }, (_, key) => h('i', {
    key: `star${key}`, className: 'sce-xmas-star',
    style: {
      '--sce-x': `${round(4 + rnd() * 92, 1)}%`,
      '--sce-y': `${round(8 + rnd() * 68, 1)}%`,
      '--sce-size': `${round(5 + rnd() * 4, 1)}px`,
      '--sce-dur': `${round(3.6 + rnd() * 3, 2)}s`,
      '--sce-delay': `-${round(rnd() * 6, 2)}s`,
    },
  }))
  return [...flakes, ...stars]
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
    return { css: holidayCss + css, edge, content: ornament() }
  },
  createSky() {
    return { css: holidayCss + css, content: sky() }
  },
}
