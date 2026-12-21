import React from 'react'
import { particles, round, seededRandom } from '../particles.js'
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
  return `M${round(x, 1)} ${round(y - r, 1)}L${round(x + k, 1)} ${round(y - k, 1)}L${round(x + r, 1)} ${round(y, 1)}L${round(x + k, 1)} ${round(y + k, 1)}L${round(x, 1)} ${round(y + r, 1)}L${round(x - k, 1)} ${round(y + k, 1)}L${round(x - r, 1)} ${round(y, 1)}L${round(x - k, 1)} ${round(y - k, 1)}Z`
}

// A corner of small firs and stars, drawn the way the frost draws its
// crystals: many tiny shapes of thin wedges, densest at the corner, with a
// lighter facet on one side. Firs, facets and the two star groups are each
// batched into one path. Drawn for the top-left corner; CSS flips it for the
// others.
function firs(seed, width, height) {
  const rnd = seededRandom(seed)
  const needles = []
  const facets = []
  const stars = [[], []]
  const placed = []
  const fir = (x, base, size) => {
    const half = size * 0.36
    for (let i = 0; i < 3; i++) {
      const top = base - size * (1 - i * 0.3)
      const bottom = base - size * (0.62 - i * 0.3)
      const reach = half * (1 - i * 0.28)
      needles.push(`M${point(x, top)}L${point(x + reach, bottom)}L${point(x - reach, bottom)}Z`)
      facets.push(`M${point(x, top)}L${point(x + reach, bottom)}L${point(x, bottom)}Z`)
    }
    const trunk = size * 0.05
    needles.push(`M${point(x - trunk, base - size * 0.04)}L${point(x + trunk, base - size * 0.04)}L${point(x + trunk, base + size * 0.1)}L${point(x - trunk, base + size * 0.1)}Z`)
    stars[i++ % 2].push(star(x, base - size - size * 0.14, size * 0.17))
  }
  let i = 0
  for (let n = Math.round(width * height / 480); n > 0; n--) {
    const size = 6.5 + rnd() * 6.5
    let x = 0
    let y = 0
    // Keep the firs apart so each one stays a readable little tree.
    for (let attempt = 0; attempt < 12; attempt++) {
      x = size * 0.5 + (width - size) * rnd() ** 1.3
      y = size * 1.2 + (height - size * 1.3) * rnd() ** 1.3
      if (placed.every(([px, py, ps]) => Math.hypot(px - x, py - y) > (ps + size) * 0.62)) break
    }
    placed.push([x, y, size])
    fir(x, y, size)
  }
  for (let n = Math.round(width * height / 700); n > 0; n--) {
    stars[i++ % 2].push(star(3 + (width - 6) * rnd() ** 1.5, 3 + (height - 6) * rnd() ** 1.5, 1.5 + rnd() * 1.4))
  }
  return { needles: needles.join(''), facets: facets.join(''), stars: stars.map(group => group.join('')) }
}

const CORNERS = [['tr', 0x9a1e1, 156, 72], ['bl', 0x9a1e2, 68, 43], ['br', 0x9a1e3, 62, 40]]

function corner([key, seed, width, height]) {
  const { needles, facets, stars } = firs(seed, width, height)
  return h(
    'svg',
    { key, className: `sce-ornament sce-xmas-firs sce-xmas-firs-${key}`, width, height, 'aria-hidden': 'true' },
    h('path', { className: 'needle', d: needles }),
    h('path', { className: 'facet', d: facets }),
    h('path', { className: 'star sce-twinkle', d: stars[0], style: { '--sce-delay': '0s' } }),
    h('path', { className: 'star sce-twinkle', d: stars[1], style: { '--sce-delay': '-2.5s' } }),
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
