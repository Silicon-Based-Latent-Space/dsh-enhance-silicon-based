import React from 'react'
import { range, round, seededRandom } from '../particles.js'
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

// A plum branch in the frost's own language: an angular bough of thin wedges
// that enters from the corner and thins toward its tip, twigs forking off the
// joints, and a blossom or a bud at every twig end. Wood, petals and stamens
// are each batched into one path. The bough stays shallow so it clears the
// composer's bottom row.
const NODES = [[170, 5], [148, 14], [120, 17], [98, 27], [68, 28], [50, 37], [32, 38]]

function plum() {
  const rnd = seededRandom(0x9b1a)
  const wood = []
  const grain = []
  const petals = []
  const stamens = []
  const crystal = (x, y, angle, length, thickness) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const spine = `M${point(x, y)}L${point(x + dx * length, y + dy * length)}`
    wood.push(`${spine}L${point(x - dy * thickness, y + dx * thickness)}Z`)
    grain.push(`${spine}L${point(x + dy * thickness * .6, y - dx * thickness * .6)}Z`)
  }
  const bloom = (x, y, size) => {
    const turn = rnd() * TAU
    for (let k = 0; k < 5; k++) {
      const a = turn + k * TAU / 5
      petals.push(dot(x + Math.cos(a) * size * 0.62, y + Math.sin(a) * size * 0.62, size * 0.56))
    }
    stamens.push(dot(x, y, size * 0.26))
  }
  const twig = (x, y, angle, length, thickness, depth) => {
    crystal(x, y, angle, length, thickness)
    if (depth > 0 && rnd() < 0.75) {
      const at = 0.3 + rnd() * 0.4
      const turn = (rnd() < 0.5 ? -1 : 1) * (0.55 + rnd() * 0.5)
      twig(x + Math.cos(angle) * length * at, y + Math.sin(angle) * length * at, angle + turn, length * (0.42 + rnd() * 0.2), thickness * 0.62, depth - 1)
    }
    const tip = [x + Math.cos(angle) * length, y + Math.sin(angle) * length]
    if (rnd() < 0.72) bloom(tip[0], tip[1], 2.6 + rnd() * 1.1)
    else petals.push(dot(tip[0], tip[1], 1.6))
  }
  for (let i = 0; i < NODES.length - 1; i++) {
    const [x0, y0] = NODES[i]
    const [x1, y1] = NODES[i + 1]
    const angle = Math.atan2(y1 - y0, x1 - x0)
    crystal(x0, y0, angle, Math.hypot(x1 - x0, y1 - y0), 2.6 - i * 0.34)
    if (i === 0) continue
    for (let k = 0; k < 1 + (rnd() < 0.55 ? 1 : 0); k++) {
      let turn = (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.4)
      const length = 8 + rnd() * 7
      // A twig that would dip into the bottom row turns upward instead.
      if (y0 + Math.sin(angle + turn) * length > 46) turn = -turn
      twig(x0, y0, angle + turn, length, 0.85, 1)
    }
    if (rnd() < 0.4) bloom(x0, y0, 2.8 + rnd() * 0.8)
  }
  bloom(NODES.at(-1)[0], NODES.at(-1)[1], 3.2)
  return { wood: wood.join(''), grain: grain.join(''), petals: petals.join(''), stamens: stamens.join('') }
}

function ornament() {
  const { wood, grain, petals, stamens } = plum()
  return h(
    'svg',
    {
      key: 'plum', className: 'sce-ornament sce-cny-plum', width: 176, height: 64, viewBox: '0 0 176 64',
      'aria-hidden': 'true',
    },
    h('path', { className: 'wood', d: wood }),
    h('path', { className: 'grain', d: grain }),
    h('path', { className: 'petal', d: petals }),
    h('path', { className: 'stamen', d: stamens }),
  )
}

// A few plum petals that sway as they fall, and a little gilt dust.
function sky() {
  const rnd = seededRandom(0x9e7a1)
  const petals = Array.from({ length: 8 }, (_, key) => {
    const duration = range(rnd, 12, 20, 2)
    return h('i', {
      key: `petal${key}`, className: 'sce-cny-petal',
      style: {
        '--sce-x': `${range(rnd, 4, 96, 1)}%`,
        '--sce-size': `${range(rnd, 3.4, 4.8, 1)}px`,
        '--sce-sway': `${range(rnd, 5, 10, 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
        '--sce-drift': `${range(rnd, -18, 18, 1)}px`,
        '--sce-o': String(range(rnd, 0.4, 0.65, 2)),
      },
    })
  })
  const dust = Array.from({ length: 10 }, (_, key) => {
    const duration = 9 + rnd() * 12
    return h('i', {
      key: `dust${key}`, className: 'sce-fall sce-cny-dust',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.9 + rnd() ** 1.8 * 1.6, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 22, 1)}px`,
        '--sce-o': String(round(0.3 + rnd() * 0.4, 2)),
      },
    })
  })
  return [...petals, ...dust]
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
    return { css: holidayCss + css, content: sky() }
  },
}
