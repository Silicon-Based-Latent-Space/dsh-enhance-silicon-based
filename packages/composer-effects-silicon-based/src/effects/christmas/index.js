import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge; the two strips are cut from the reference image
// the design follows.
import snow from './snow.webp'
import edgeLight from './ref-light.webp'
import edgeDark from './ref-dark.webp'
import frost from './frost.webp'
import flake from './flake.webp'
import holly from './holly.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// The card's top edge as in the reference image: a warm glow behind it, snow,
// the ribbon winding through it, holly and stars. In a light theme the strip
// is shown exactly as it is; in a dark theme only its coloured parts are
// drawn, over a drift of snow. It appears from the left corner to the right
// the first time the atmosphere is shown.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    h('div', { key: 'light', className: 'sce-xmas-edge-light', style: { backgroundImage: `url("${edgeLight}")` } }),
    h('div', { key: 'dark', className: 'sce-xmas-edge-dark', style: { backgroundImage: `url("${edgeDark}")` } }),
  )
}

// What the reference also has inside the card: frost in both bottom corners, a
// sprig of holly at the right, snowflakes and gilt stars along the edges. All
// of it sits behind the text.
function inside() {
  const frosts = ['bl', 'br'].map(key => h('img', {
    key: `frost-${key}`, className: `sce-xmas-frost sce-xmas-frost-${key}`, src: frost, alt: '', draggable: false,
  }))
  const flakes = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(key => h('img', {
    key, className: `sce-xmas-inner sce-xmas-inner-${key}`, src: flake, alt: '', draggable: false,
  }))
  const stars = ['a', 'b', 'c', 'd'].map(key => h('i', { key: `star-${key}`, className: `sce-xmas-inner-star sce-xmas-inner-star-${key}` }))
  return [
    ...frosts,
    ...flakes,
    ...stars,
    h('img', { key: 'holly', className: 'sce-xmas-holly', src: holly, alt: '', draggable: false }),
  ]
}

// A few soft snowflakes drifting down, larger snowflakes hanging in the air
// above the card, and Santa's sleigh swooping from right to left every 46
// seconds.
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
  const hanging = Array.from({ length: 6 }, (_, key) => h('img', {
    key: `hang${key}`, className: 'sce-xmas-hang', src: flake, alt: '', draggable: false,
    style: {
      '--sce-x': `${round(5 + key * 17 + rnd() * 6, 1)}%`,
      '--sce-y': `${round(6 + rnd() * 52, 1)}px`,
      '--sce-size': `${round(9 + rnd() * 6, 1)}px`,
      '--sce-delay': `-${round(rnd() * 6, 2)}s`,
    },
  }))
  const sleigh = h(
    'div',
    { key: 'santa', className: 'sce-xmas-santa', 'aria-hidden': 'true' },
    h('img', { src: santa, alt: '', draggable: false }),
  )
  return [...flakes, ...hanging, sleigh]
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
