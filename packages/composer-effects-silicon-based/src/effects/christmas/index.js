import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import holly from './holly.webp'
import pile from './pile.webp'
import tuft from './tuft.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// The ribbon is drawn, not painted: a narrow strip twisted along a centre
// line. The centre line runs through these points (x across the card in
// 0..1000, y in a 32px box whose edge line is 14). The strip turns over at
// each of these x positions, so it shows its red face, then its green back,
// and so on.
const EDGE = 14
const LINE = [[0, 13], [90, 10.5], [200, 14.5], [310, 11], [430, 15.5], [540, 12], [660, 15], [780, 10.5], [890, 14], [1000, 12.5]]
const TURNS = [180, 300, 620, 760]
const WIDTH = 8
const STEPS = 280
const unit = v => { const n = Math.hypot(...v); return v.map(c => c / n) }
const LIGHT = unit([-0.35, -0.65, 0.68])
const GLINT = unit([LIGHT[0], LIGHT[1], LIGHT[2] + 1])

// Where the centre line is at x, and which way it points.
function centre(x) {
  let i = 0
  while (i < LINE.length - 2 && x > LINE[i + 1][0]) i++
  const [p0, p1, p2, p3] = [LINE[Math.max(i - 1, 0)], LINE[i], LINE[i + 1], LINE[Math.min(i + 2, LINE.length - 1)]]
  const t = (x - p1[0]) / (p2[0] - p1[0])
  const t2 = t * t
  const t3 = t2 * t
  const at = k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)
  const slope = k => 0.5 * ((p2[k] - p0[k]) + 2 * (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t + 3 * (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t2) / (p2[0] - p1[0])
  return { x, y: at(1), dx: 1, dy: slope(1) }
}

// One cross-section of the strip: where it is, how wide it looks, which face
// looks at the viewer and how brightly that face is lit.
function section(x) {
  const c = centre(x)
  const length = Math.hypot(c.dx, c.dy)
  const nx = -c.dy / length
  const ny = c.dx / length
  let turn = 0
  while (turn < TURNS.length && x >= TURNS[turn]) turn++
  const from = turn ? TURNS[turn - 1] : 0
  const to = turn < TURNS.length ? TURNS[turn] : 1000
  const back = turn % 2 === 1
  const theta = (back ? 1 : -1) * Math.PI / 2 + Math.PI * (x - from) / (to - from)
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)
  // the normal of the face that looks at the viewer
  const vz = back ? -cos : cos
  const vx = (back ? sin : -sin) * nx
  const vy = (back ? sin : -sin) * ny
  const lit = 0.55 + 0.4 * Math.max(0, vx * LIGHT[0] + vy * LIGHT[1] + vz * LIGHT[2])
    + 0.35 * Math.max(0, vx * GLINT[0] + vy * GLINT[1] + vz * GLINT[2]) ** 40
  return { x: c.x, y: c.y, nx, ny, half: WIDTH / 2 * Math.abs(cos), face: back ? 'green' : 'red', lift: lit - 0.8 }
}

let ribbons = 0

// The ribbon's red face passes in front of the card; its green back is cut
// off at the edge line, so it runs behind the card.
function ribbon() {
  const uid = `sce-xmas-r${++ribbons}`
  const at = (f, side) => `${round(f.x + f.nx * f.half * side, 1)} ${round(f.y + f.ny * f.half * side, 1)}`
  const quad = key => {
    const a = section(Math.max(key * 1000 / STEPS - 0.4, 0))
    const b = section(Math.min((key + 1) * 1000 / STEPS + 0.4, 1000))
    const d = `M${at(a, -1)}L${at(a, 1)}L${at(b, 1)}L${at(b, -1)}Z`
    // lit above the middle of the range: a veil of light; below it: a veil of shade
    const lit = a.lift + 0.8
    const veil = lit >= 0.8
      ? { fill: 'var(--sce-light)', fillOpacity: round(Math.min((lit - 0.8) * 0.7, 0.2), 2) }
      : { fill: 'var(--sce-shade)', fillOpacity: round(Math.min((0.8 - lit) * 1.4, 0.35), 2) }
    return {
      face: a.face,
      nodes: [
        h('path', { key: `${key}-b`, className: 'sce-xmas-quad', d, style: { fill: `var(--sce-${a.face})` } }),
        h('path', { key: `${key}-o`, className: 'sce-xmas-quad', d, style: veil }),
      ],
    }
  }
  const quads = Array.from({ length: STEPS }, (_, key) => quad(key))
  return h(
    'svg',
    { key: 'ribbon', className: 'sce-xmas-ribbon', viewBox: '0 0 1000 32', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    h('defs', { key: 'defs' }, h('clipPath', { id: `${uid}-edge` }, h('rect', { x: 0, y: 0, width: 1000, height: EDGE }))),
    h('g', { key: 'back', clipPath: `url(#${uid}-edge)` }, quads.filter(q => q.face === 'green').flatMap(q => q.nodes)),
    h('g', { key: 'front' }, quads.filter(q => q.face === 'red').flatMap(q => q.nodes)),
  )
}

// A warm glow behind the top edge, a thin drift of snow on it, a short ribbon
// lying on the snow with a clump of snow over each end, three sprigs of holly
// at the right and gilt sparks on the snow. The ribbon grows from its left end
// to its right the first time the atmosphere is shown.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    ribbon(),
    ['a', 'b'].map(key => h('img', {
      key: `tuft-${key}`, className: `sce-xmas-tuft sce-xmas-tuft-${key}`, src: tuft, alt: '', draggable: false,
    })),
    ['a', 'b', 'c'].map(key => h('img', {
      key: `holly-${key}`, className: `sce-xmas-holly sce-xmas-holly-${key}`, src: holly, alt: '', draggable: false,
    })),
    Array.from({ length: 12 }, (_, key) => h('i', {
      key: `spark${key}`, className: 'sce-xmas-spark',
      style: { '--sce-x': `${round(4 + key * 8 + (key % 3) * 1.6, 1)}%`, '--sce-delay': `${-round(key * 0.37, 2)}s` },
    })),
  )
}

// Two small drifts of snow on the card's bottom edge, each with a few
// snowflakes and gold stars. They stand between the buttons and the model
// name, and sit behind the text.
function inside() {
  return ['a', 'b'].map(key => h('img', {
    key, className: `sce-xmas-pile sce-xmas-pile-${key}`, src: pile, alt: '', draggable: false,
  }))
}

// A few soft snowflakes drifting down, and Santa's sleigh swooping from right
// to left every 46 seconds.
function sky() {
  const rnd = seededRandom(0x5c2)
  const depths = [
    { count: 7, size: [3, 4.5], o: [0.3, 0.45], blur: 0.8, dur: [14, 22], drift: 18 },
    { count: 5, size: [4.5, 6.5], o: [0.45, 0.6], blur: 0.4, dur: [11, 17], drift: 26 },
    { count: 2, size: [6.5, 8.5], o: [0.55, 0.75], blur: 0, dur: [8, 12], drift: 34 },
  ]
  const flakes = depths.flatMap((depth, layer) => Array.from({ length: depth.count }, (_, key) => {
    const duration = range(rnd, depth.dur[0], depth.dur[1], 2)
    return h('i', {
      key: `flake${layer}${key}`, className: 'sce-fall sce-xmas-flake', 'aria-hidden': 'true',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${range(rnd, depth.size[0], depth.size[1], 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 2 * depth.drift, 1)}px`,
        '--sce-o': String(range(rnd, depth.o[0], depth.o[1], 2)),
        '--sce-blur': `${depth.blur}px`,
      },
    })
  }))
  const sleigh = h(
    'div',
    { key: 'santa', className: 'sce-xmas-santa', 'aria-hidden': 'true' },
    h('img', { src: santa, alt: '', draggable: false }),
  )
  return [...flakes, sleigh]
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  createOverlay() {
    return { css: holidayCss + css, edge: edge(), content: inside() }
  },
  createSky() {
    return { css: holidayCss + css, content: sky() }
  },
}
