import React from 'react'
import { particles, range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './spring.css'

const h = React.createElement

// A low bank of cloud scallops along the top edge, tapering into both corners.
function ridgePath() {
  const rnd = seededRandom(0xc1a0d)
  let d = 'M0 14'
  for (let x = 0; x < 1000;) {
    const width = Math.min(1000 - x, 40 + rnd() * 26)
    const taper = Math.min(1, (x + width / 2) / 90, (1000 - x - width / 2) / 90)
    const lift = (3 + rnd() * 3.5) * taper
    d += `Q${round(x + width / 2, 1)} ${round(14 - lift * 2, 1)} ${round(x + width, 1)} 14`
    x += width
  }
  return `${d}L1000 14`
}

// Each thread fades out upward, so the figure seems to hang from out of view.
function threadStops() {
  return [
    h('stop', { key: 'fade', className: 'sce-cny-stop sce-cny-stop-fade', offset: 0 }),
    h('stop', { key: 'end', className: 'sce-cny-stop', offset: 1 }),
  ]
}

// A lantern on a thread, with gilt caps and a tassel.
function lantern() {
  return h(
    'svg',
    { key: 'lantern', className: 'sce-figure sce-cny-lantern', viewBox: '0 0 20 32', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-cny-thread', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: 7 },
        threadStops(),
      ),
    ),
    h('path', { className: 'thread', d: 'M10 0V5' }),
    h('rect', { className: 'gilt', x: 6.5, y: 5, width: 7, height: 2.2, rx: 1 }),
    h('ellipse', { className: 'silk', cx: 10, cy: 14.2, rx: 8, ry: 8.2 }),
    h('path', { className: 'rib', d: 'M10 6Q15.6 14.2 10 22.4M10 6Q4.4 14.2 10 22.4' }),
    h('rect', { className: 'gilt', x: 6.5, y: 21.4, width: 7, height: 2.2, rx: 1 }),
    h('path', { className: 'tassel', d: 'M10 23.6V31M10 24.6L7.6 30M10 24.6L12.4 30' }),
  )
}

// Four crackers twisted down a thread, each tilted away from the last.
const TUBES = [7.5, 12, 16.5, 21].map((y, i) => ({ y, tilt: i % 2 ? 24 : -24 }))

function crackers() {
  return h(
    'svg',
    { key: 'crackers', className: 'sce-figure sce-cny-crackers', viewBox: '0 0 16 32', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-cny-cord', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: 7 },
        threadStops(),
      ),
    ),
    h('path', { className: 'thread', d: 'M8 0V26' }),
    TUBES.map(({ y, tilt }, i) => h('rect', {
      key: i, className: 'tube', x: 2.5, y: y - 1.9, width: 11, height: 3.8, rx: 1.5,
      transform: `rotate(${tilt} 8 ${y})`,
    })),
    h('path', { className: 'tassel', d: 'M8 26V31.5' }),
  )
}

// Sparse gilt dust, with a few plum petals that sway as they fall.
function petals() {
  const rnd = seededRandom(0x9e7a1)
  return Array.from({ length: 4 }, (_, key) => {
    const duration = range(rnd, 12, 20, 2)
    return h('i', {
      key: `p${key}`, className: 'sce-cny-petal',
      style: {
        '--sce-x': `${range(rnd, 6, 94, 1)}%`,
        '--sce-size': `${range(rnd, 3.4, 4.8, 1)}px`,
        '--sce-sway': `${range(rnd, 5, 10, 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
        '--sce-drift': `${range(rnd, -18, 18, 1)}px`,
        '--sce-o': String(range(rnd, 0.35, 0.6, 2)),
      },
    })
  })
}

export default {
  id: 'spring-festival',
  label: { en: 'Spring Festival', zh: '春节' },
  holiday: true,
  createOverlay() {
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-cny-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d: ridgePath() }),
    )
    return { css: holidayCss + css, edge, content: null }
  },
  createSky() {
    const scene = h('div', { key: 'scene', className: 'sce-edge', 'aria-hidden': 'true' }, crackers(), lantern())
    const dust = particles('sce-fall sce-cny-dust', 18, 0x7c1, rnd => {
      const duration = 9 + rnd() * 12
      return {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.9 + rnd() ** 1.8 * 1.8, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 22, 1)}px`,
        '--sce-o': String(round(0.3 + rnd() * 0.45, 2)),
      }
    })
    return { css: holidayCss + css, content: [scene, ...dust, ...petals()] }
  },
}
