import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import ribbon from './ribbon.webp'
import holly from './holly.webp'
import frost from './frost.webp'
import flake from './flake.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// A warm glow behind the top edge, a drift of snow on it, a satin ribbon
// winding through the snow, three sprigs of holly at the right end and gilt
// sparks on the snow. The ribbon's red face passes in front of the card; its
// green back runs behind the edge. The ribbon grows from the left corner to
// the right the first time the atmosphere is shown.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    h('div', { key: 'ribbon', className: 'sce-xmas-ribbon', style: { backgroundImage: `url("${ribbon}")` } }),
    ['a', 'b', 'c'].map(key => h('img', {
      key: `holly-${key}`, className: `sce-xmas-holly sce-xmas-holly-${key}`, src: holly, alt: '', draggable: false,
    })),
    Array.from({ length: 12 }, (_, key) => h('i', {
      key: `spark${key}`, className: 'sce-xmas-spark',
      style: { '--sce-x': `${round(4 + key * 8 + (key % 3) * 1.6, 1)}%`, '--sce-delay': `${-round(key * 0.37, 2)}s` },
    })),
  )
}

// Snowflakes and gilt stars along the card's inner edges, frost in both
// bottom corners. All of it sits behind the text.
const FLAKES = [['8.1%', 5, 8], ['10.1%', 3, 6], ['3.1%', 28, 7], ['6%', 39, 6], ['7.6%', 44, 7], ['39.6%', 12, 8], ['55.1%', 14, 7], ['88.6%', 18, 7], ['90.7%', 12, 6], ['94.3%', 21, 6], ['95.3%', 26, 7]]
const STARS = [['2.9%', 15], ['12.5%', 10], ['44%', 13], ['65.9%', 19], ['85.3%', 20]]

function inside() {
  const frosts = ['bl', 'br'].map(key => h('img', {
    key: `frost-${key}`, className: `sce-xmas-frost sce-xmas-frost-${key}`, src: frost, alt: '', draggable: false,
  }))
  const flakes = FLAKES.map(([left, top, size], key) => h('img', {
    key: `flake${key}`, className: 'sce-xmas-inner', src: flake, alt: '', draggable: false,
    style: { left, top: `${top}px`, '--sce-size': `${size}px` },
  }))
  const stars = STARS.map(([left, top], key) => h('i', {
    key: `star${key}`, className: 'sce-xmas-inner-star',
    style: { left, top: `${top}px`, '--sce-delay': `${-round(key * 1.3, 2)}s` },
  }))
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
