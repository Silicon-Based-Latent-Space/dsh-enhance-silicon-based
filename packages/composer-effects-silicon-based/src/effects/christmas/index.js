import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import holly from './holly.webp'
import frost from './frost.webp'
import flake from './flake.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// The ribbon is drawn, not painted: a centre line runs through these points
// (x across the card in 0..1000, y in a 40px box whose edge line is 14). The
// ribbon flips where it is thinnest, at each point; between two points it
// shows one face and swells to the width given.
const EDGE = 14
const TWISTS = [[30, 11], [170, 6], [330, 21], [480, 8], [640, 24], [790, 7], [960, 18]]
const FACES = ['back', 'front', 'back', 'front', 'back', 'front']
const WIDTHS = [4, 5, 4.5, 5.5, 4.5, 5]

// One stretch of ribbon between two neighbouring points: its outline, the
// line of its sheen and the gradient across its width.
function stretch(index) {
  const [p0, p1, p2, p3] = [0, 1, 2, 3].map(k => TWISTS[Math.min(Math.max(index + k - 1, 0), TWISTS.length - 1)])
  const steps = 22
  const top = []
  const bottom = []
  const sheen = []
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const t2 = t * t
    const t3 = t2 * t
    const at = axis => 0.5 * (2 * p1[axis] + (p2[axis] - p0[axis]) * t + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2 + (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t3)
    const slope = axis => 0.5 * ((p2[axis] - p0[axis]) + 2 * (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t + 3 * (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t2)
    const x = at(0)
    const y = at(1)
    const dx = slope(0)
    const dy = slope(1)
    const length = Math.hypot(dx, dy) || 1
    const half = WIDTHS[index] * Math.sin(Math.PI * t) ** 0.4
    const nx = -dy / length
    const ny = dx / length
    top.push([x - nx * half, y - ny * half])
    bottom.push([x + nx * half, y + ny * half])
    if (k >= 4 && k <= steps - 4) sheen.push([x - nx * half * 0.36, y - ny * half * 0.36])
  }
  const line = points => points.map(([x, y], k) => `${k ? 'L' : 'M'}${round(x, 1)} ${round(y, 1)}`).join('')
  const chord = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1
  const width = WIDTHS[index]
  const nx = -(p2[1] - p1[1]) / chord
  const ny = (p2[0] - p1[0]) / chord
  const mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2]
  return {
    face: FACES[index],
    d: `${line(top)}${line(bottom.reverse()).replace('M', 'L')}Z`,
    sheen: line(sheen),
    gradient: { x1: round(mid[0] - nx * width, 1), y1: round(mid[1] - ny * width, 1), x2: round(mid[0] + nx * width, 1), y2: round(mid[1] + ny * width, 1) },
  }
}

let ribbons = 0

function ribbon() {
  const uid = `sce-xmas-r${++ribbons}`
  const stretches = FACES.map((_, index) => stretch(index))
  const gradient = (s, index) => h(
    'linearGradient',
    { key: `g${index}`, id: `${uid}-g${index}`, gradientUnits: 'userSpaceOnUse', ...s.gradient },
    h('stop', { offset: '0', className: `${s.face}-lo` }),
    h('stop', { offset: '0.2', className: s.face }),
    h('stop', { offset: '0.42', className: `${s.face}-hi` }),
    h('stop', { offset: '0.72', className: s.face }),
    h('stop', { offset: '1', className: `${s.face}-lo` }),
  )
  const group = (face, key) => h(
    'g',
    { key, className: face === 'back' ? 'sce-xmas-back' : 'sce-xmas-front', clipPath: face === 'back' ? `url(#${uid}-edge)` : undefined },
    stretches.map((s, index) => (s.face === face
      ? [h('path', { key: `band${index}`, d: s.d, fill: `url(#${uid}-g${index})` }), h('path', { key: `sheen${index}`, className: 'sce-xmas-sheen', d: s.sheen })]
      : null)).filter(Boolean),
  )
  return h(
    'svg',
    { key: 'ribbon', className: 'sce-xmas-ribbon', viewBox: '0 0 1000 40', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    h(
      'defs',
      { key: 'defs' },
      stretches.map(gradient),
      h('clipPath', { key: 'edge', id: `${uid}-edge` }, h('rect', { x: 0, y: 0, width: 1000, height: EDGE })),
    ),
    group('back', 'back'),
    group('front', 'front'),
  )
}

// A warm glow behind the top edge, a drift of snow on it, the ribbon winding
// through the snow with a sprig of holly where it ends. The ribbon's red face
// passes in front of the card; its green back runs behind the edge. The ribbon
// grows from the left corner to the right the first time the atmosphere is
// shown.
function edge() {
  const drift = { backgroundImage: `url("${snow}")` }
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: drift }),
    ribbon(),
    h('div', { key: 'snow-top', className: 'sce-xmas-snow sce-xmas-snow-top', style: drift }),
    h('img', { key: 'holly', className: 'sce-xmas-holly', src: holly, alt: '', draggable: false }),
  )
}

// Frost in both bottom corners, and small snowflakes and gilt stars along the
// edges. All of it sits behind the text.
function inside() {
  const frosts = ['bl', 'br'].map(key => h('img', {
    key: `frost-${key}`, className: `sce-xmas-frost sce-xmas-frost-${key}`, src: frost, alt: '', draggable: false,
  }))
  const flakes = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(key => h('img', {
    key, className: `sce-xmas-inner sce-xmas-inner-${key}`, src: flake, alt: '', draggable: false,
  }))
  const stars = ['a', 'b', 'c', 'd'].map(key => h('i', { key: `star-${key}`, className: `sce-xmas-inner-star sce-xmas-inner-star-${key}` }))
  return [...frosts, ...flakes, ...stars]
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
