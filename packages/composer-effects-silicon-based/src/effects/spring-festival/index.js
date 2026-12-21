import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './spring.css'

const h = React.createElement

// A row of cloud scallops along the top edge, tapering into both corners.
// lifts holds the height of each scallop's apex above the edge.
const SCALLOPS = 14

function ridge() {
  const rnd = seededRandom(0xc1a0d)
  const width = 1000 / SCALLOPS
  const lifts = []
  let d = 'M0 14'
  for (let i = 0; i < SCALLOPS; i++) {
    const centre = (i + 0.5) * width
    const taper = Math.min(1, centre / 110, (1000 - centre) / 110)
    const lift = (4 + rnd() * 2.5) * taper
    d += `Q${round(centre, 1)} ${round(14 - lift * 2, 1)} ${round((i + 1) * width, 1)} 14`
    lifts.push(lift)
  }
  return { d: `${d}L1000 14`, lifts }
}

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// Each thread fades out upward, so the figure seems to hang from out of view.
function threadStops() {
  return [
    h('stop', { key: 'fade', className: 'sce-cny-stop sce-cny-stop-fade', offset: 0 }),
    h('stop', { key: 'end', className: 'sce-cny-stop', offset: 1 }),
  ]
}

// Small lanterns perched on every other scallop. The breeze travels along the
// row from left to right.
const LAMPS = [1, 3, 5, 7, 9]

function lamps({ lifts }) {
  return LAMPS.map((scallop, n) => h('i', {
    key: `lamp${n}`, className: 'sce-cny-lamp',
    style: {
      '--sce-k': String(round((scallop + 0.5) / SCALLOPS, 4)),
      '--sce-y': `${round(lifts[scallop], 1)}px`,
      '--sce-delay': `${round(-n * 0.5, 2)}s`,
    },
  }))
}

// A lantern on a thread: a lit silk body with gilt caps, a halo and a tassel.
function lantern() {
  return h(
    'svg',
    { key: 'lantern', className: 'sce-figure sce-cny-lantern', viewBox: '0 0 28 46', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-cny-thread', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: 8 },
        threadStops(),
      ),
      h(
        'radialGradient',
        { id: 'sce-cny-glow', cx: '50%', cy: '44%', r: '60%' },
        h('stop', { className: 'glow-core', offset: 0 }),
        h('stop', { className: 'glow-edge', offset: 1 }),
      ),
      h(
        'radialGradient',
        { id: 'sce-cny-halo' },
        h('stop', { className: 'halo-core', offset: 0 }),
        h('stop', { className: 'halo-edge', offset: 1 }),
      ),
    ),
    h('circle', { className: 'halo', cx: 14, cy: 19.4, r: 22 }),
    h('path', { className: 'thread', d: 'M14 0V7' }),
    h('rect', { className: 'gilt', x: 9.5, y: 6.6, width: 9, height: 3, rx: 1.2 }),
    h('ellipse', { className: 'silk', cx: 14, cy: 19.4, rx: 11.6, ry: 10.6, fill: 'url(#sce-cny-glow)' }),
    h('path', { className: 'rib', d: 'M14 8.8Q6.6 19.4 14 30M14 8.8Q21.4 19.4 14 30M14 8.8V30' }),
    h('rect', { className: 'gilt', x: 9.5, y: 29.4, width: 9, height: 3, rx: 1.2 }),
    h('path', { className: 'tassel', d: 'M14 32.4V44M14 33.6L11.2 41.5M14 33.6L16.8 41.5' }),
  )
}

// Five crackers twisted down a thread, a lit fuse and the sparks it throws.
const TUBES = [9, 13.5, 18, 22.5, 27].map((y, i) => ({ y, tilt: i % 2 ? 22 : -22 }))
const FUSE = [9.8, 39.2]
const SPARKS = [[-7, -6, 0], [6, -8, 0.12], [-4, -11, 0.25], [8, -3, 0.38], [1, -13, 0.5]]

function crackers() {
  return h(
    'svg',
    { key: 'crackers', className: 'sce-figure sce-cny-crackers', viewBox: '0 0 18 40', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-cny-cord', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: 8 },
        threadStops(),
      ),
    ),
    h('path', { className: 'thread', d: 'M9 0V32' }),
    TUBES.map(({ y, tilt }, i) => h(
      'g',
      { key: `tube${i}`, transform: `rotate(${tilt} 9 ${y})` },
      h('rect', { className: 'tube', x: 2.5, y: y - 2, width: 13, height: 4, rx: 1.6 }),
      h('rect', { className: 'band', x: 4.1, y: y - 2, width: 1.5, height: 4 }),
      h('rect', { className: 'band', x: 12.4, y: y - 2, width: 1.5, height: 4 }),
    )),
    h('path', { className: 'tassel', d: 'M9 32V36.5' }),
    h('path', { className: 'fuse', d: 'M9 36.5Q10.6 37.8 9.8 39.2' }),
    h('path', { className: 'spark', d: star(FUSE[0], FUSE[1], 2.2) }),
    SPARKS.map(([dx, dy, delay], i) => h('circle', {
      key: `spark${i}`, className: 'spark-fly', cx: FUSE[0], cy: FUSE[1], r: 0.8,
      style: { '--sce-dx': `${dx}px`, '--sce-dy': `${dy}px`, '--sce-delay': `${delay}s` },
    })),
  )
}

// Gilt dust in two depths; every sixth speck is a soft, near, out-of-focus one.
function dustfall() {
  const rnd = seededRandom(0x7c1)
  return Array.from({ length: 19 }, (_, key) => {
    const soft = key % 6 === 5
    const duration = soft ? 7 + rnd() * 4 : 9 + rnd() * 12
    return h('i', {
      key: `dust${key}`,
      className: soft ? 'sce-fall sce-cny-dust sce-cny-dust-soft' : 'sce-fall sce-cny-dust',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(soft ? 5 + rnd() * 3 : 0.9 + rnd() ** 1.8 * 1.8, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * (soft ? 36 : 22), 1)}px`,
        '--sce-o': String(round(soft ? 0.18 + rnd() * 0.14 : 0.3 + rnd() * 0.45, 2)),
      },
    })
  })
}

// A few plum petals that sway as they fall.
function petals() {
  const rnd = seededRandom(0x9e7a1)
  return Array.from({ length: 4 }, (_, key) => {
    const duration = range(rnd, 12, 20, 2)
    return h('i', {
      key: `petal${key}`, className: 'sce-cny-petal',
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
    const { d } = ridge()
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-cny-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d }),
      h('path', { className: 'sce-glint', d, pathLength: 1000 }),
    )
    return { css: holidayCss + css, edge, content: null }
  },
  createSky() {
    const scene = h('div', { key: 'scene', className: 'sce-edge', 'aria-hidden': 'true' }, crackers(), lantern())
    return { css: holidayCss + css, content: [...lamps(ridge()), scene, ...dustfall(), ...petals()] }
  },
}
