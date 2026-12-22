import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import ribbon from './ribbon.webp'
import flake from './flake.webp'
import holly from './holly.webp'
import tuft from './tuft.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// 'left: 28px; top: -13px' -> a style object
const at = text => Object.fromEntries(text.split(';').map(rule => rule.split(':').map(part => part.trim())))

// The top edge follows the reference picture: a warm glow behind it, snow on
// the edge with a clump at each corner and small clumps along it, a slender
// twisted ribbon of red and green lying on the edge with snow over it in two
// places, snowflakes lying on the edge, two sprigs of holly at the right and
// gilt sparks on the snow. Inside the card, a frosty line runs round the
// edge, with snowflakes and stars along its sides and under the top edge.
const ON_EDGE = [['a', 'left: 28px; top: -13px; --sce-size: 16px'], ['b', 'left: 52px; top: -8px; --sce-size: 10px'], ['c', 'right: 34px; top: -11px; --sce-size: 13px'], ['d', 'right: 60px; top: -7px; --sce-size: 9px']]
const TUFTS = [['a', 'left: 4px; width: 38px'], ['c', 'right: 4px; width: 38px']]
const CLUMPS = [['a', 'left: 9.2%; width: 22px'], ['b', 'left: 22.4%; width: 18px'], ['c', 'left: 33%; width: 24px'], ['d', 'left: 45%; width: 20px'], ['e', 'left: 56%; width: 22px'], ['f', 'left: 67.8%; width: 18px'], ['g', 'left: 80%; width: 24px'], ['h', 'left: 91.6%; width: 20px']]
// Inside the card the flakes and stars stay above the bottom row, so no
// button ever covers one, and clear of every line of text.
const INSIDE = [['a', 'left: 5px; top: 30%; --sce-size: 11px'], ['b', 'left: 12px; top: 43%; --sce-size: 8px'], ['c', 'right: 7px; top: 30%; --sce-size: 10px'], ['d', 'right: 18px; top: 43%; --sce-size: 8px'], ['e', 'left: 48%; top: 15px; --sce-size: 12px'], ['f', 'left: 58%; top: 12px; --sce-size: 9px']]
const STARS = [['a', 'left: 5px; top: 19%; --sce-size: 10px'], ['b', 'left: 15px; top: 37%; --sce-size: 7px'], ['c', 'right: 16px; top: 20%; --sce-size: 9px'], ['d', 'right: 8px; top: 38%; --sce-size: 7px'], ['e', 'left: 52%; top: 18px; --sce-size: 11px'], ['f', 'left: 68%; top: 19px; --sce-size: 9px']]

function edge() {
  const drift = { backgroundImage: `url("${snow}")` }
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: drift }),
    h('div', { key: 'ribbon', className: 'sce-xmas-ribbon', style: { backgroundImage: `url("${ribbon}")` } }),
    h('div', { key: 'snow-front', className: 'sce-xmas-snow sce-xmas-snow-front', style: drift }),
    CLUMPS.map(([key, position]) => h('img', {
      key: `clump-${key}`, className: `sce-xmas-clump sce-xmas-clump-${key}`, src: tuft, alt: '', draggable: false, style: at(position),
    })),
    TUFTS.map(([key, position]) => h('img', {
      key: `tuft-${key}`, className: `sce-xmas-tuft sce-xmas-tuft-${key}`, src: tuft, alt: '', draggable: false, style: at(position),
    })),
    ON_EDGE.map(([key, position]) => h('img', {
      key: `flake-${key}`, className: `sce-xmas-flake sce-xmas-flake-${key}`, src: flake, alt: '', draggable: false, style: at(position),
    })),
    ['a', 'c'].map(key => h('img', {
      key: `holly-${key}`, className: `sce-xmas-holly sce-xmas-holly-${key}`, src: holly, alt: '', draggable: false,
    })),
    Array.from({ length: 12 }, (_, key) => h('i', {
      key: `spark${key}`, className: 'sce-xmas-spark',
      style: { '--sce-x': `${round(4 + key * 8 + (key % 3) * 1.6, 1)}%`, '--sce-delay': `${-round(key * 0.37, 2)}s` },
    })),
  )
}

// Snowflakes and stars inside the card along its sides. They sit behind the
// text.
function inside() {
  return [
    h('div', { key: 'frost', className: 'sce-xmas-frost' }),
    ...INSIDE.map(([key, position]) => h('img', {
      key: `in-${key}`, className: 'sce-xmas-flake', src: flake, alt: '', draggable: false, style: at(position),
    })),
    ...STARS.map(([key, position]) => h('i', { key: `star-${key}`, className: 'sce-xmas-star', style: at(position) })),
  ]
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
      key: `flake${layer}${key}`, className: 'sce-fall sce-xmas-flake-soft', 'aria-hidden': 'true',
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
