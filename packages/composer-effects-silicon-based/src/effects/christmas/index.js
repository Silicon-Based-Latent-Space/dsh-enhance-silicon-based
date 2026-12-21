import React from 'react'
import { particles, range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import ribbon from './ribbon.webp'
import holly from './holly.webp'
import flake from './flake.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// Snow on the top edge, a ribbon winding along it just inside the card and a
// sprig of holly where it ends. The ribbon grows from the left corner to the
// right the first time the atmosphere is shown.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    h('div', { key: 'ribbon', className: 'sce-xmas-ribbon', style: { backgroundImage: `url("${ribbon}")` } }),
    h('img', { key: 'holly', className: 'sce-xmas-holly', src: holly, alt: '', draggable: false }),
  )
}

// A few snowflakes and gilt stars just inside the card's edges. They sit
// behind the text.
function inside() {
  const flakes = ['a', 'b', 'c', 'd', 'e'].map(key => h('img', {
    key, className: `sce-xmas-inner sce-xmas-inner-${key}`, src: flake, alt: '', draggable: false,
  }))
  const stars = ['a', 'b'].map(key => h('i', { key: `star-${key}`, className: `sce-xmas-inner-star sce-xmas-inner-star-${key}` }))
  return [...flakes, ...stars]
}

// Soft snowflakes in three depths: far ones are small, faint and blurred,
// near ones are large and quicker. A few gilt stars breathe in place, a little
// gilt dust drifts down, one shooting star crosses now and then and Santa's
// sleigh flies from right to left every 46 seconds.
function sky() {
  const rnd = seededRandom(0x5c2)
  const depths = [
    { count: 12, size: [2.5, 4], o: [0.25, 0.4], blur: 0.8, dur: [14, 22], drift: 18 },
    { count: 9, size: [4, 6], o: [0.4, 0.55], blur: 0.4, dur: [11, 17], drift: 26 },
    { count: 5, size: [6, 8.5], o: [0.5, 0.7], blur: 0, dur: [8, 12], drift: 34 },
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
  const stars = Array.from({ length: 5 }, (_, key) => h('i', {
    key: `star${key}`, className: 'sce-xmas-star',
    style: {
      '--sce-x': `${round(4 + rnd() * 92, 1)}%`,
      '--sce-y': `${round(8 + rnd() * 68, 1)}%`,
      '--sce-size': `${round(5 + rnd() * 4, 1)}px`,
      '--sce-dur': `${round(3.6 + rnd() * 3, 2)}s`,
      '--sce-delay': `-${round(rnd() * 6, 2)}s`,
    },
  }))
  const dust = particles('sce-fall sce-xmas-dust', 10, 0x7c1, rnd => {
    const duration = 10 + rnd() * 12
    return {
      '--sce-x': `${round(rnd() * 100, 1)}%`,
      '--sce-size': `${round(0.9 + rnd() ** 1.8 * 1.4, 1)}px`,
      '--sce-dur': `${round(duration, 2)}s`,
      '--sce-delay': `-${round(rnd() * duration, 2)}s`,
      '--sce-drift': `${round((rnd() - 0.5) * 22, 1)}px`,
      '--sce-o': String(round(0.35 + rnd() * 0.4, 2)),
    }
  })
  const sleigh = h(
    'div',
    { key: 'santa', className: 'sce-xmas-santa', 'aria-hidden': 'true' },
    h('img', { src: santa, alt: '', draggable: false }),
  )
  return [...flakes, ...stars, ...dust, h('i', { key: 'shooting', className: 'sce-xmas-shooting' }), sleigh]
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
