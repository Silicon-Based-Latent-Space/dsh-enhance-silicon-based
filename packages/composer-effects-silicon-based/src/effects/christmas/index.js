import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import ribbon from './ribbon.webp'
import holly from './holly.webp'
import pile from './pile.webp'
import tuft from './tuft.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// A warm glow behind the top edge, a thin drift of snow on it, a satin ribbon
// lying on the snow with a clump of snow over each end, three sprigs of holly
// at the right and gilt sparks on the snow. The ribbon grows from its left end
// to its right the first time the atmosphere is shown.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    h('div', { key: 'ribbon', className: 'sce-xmas-ribbon', style: { backgroundImage: `url("${ribbon}")` } }),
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
