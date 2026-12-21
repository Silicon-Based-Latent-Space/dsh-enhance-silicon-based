import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import flake from './flake.webp'
import holly from './holly.webp'
import tuft from './tuft.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// 'left: 28px; top: -13px' -> a style object
const at = text => Object.fromEntries(text.split(';').map(rule => rule.split(':').map(part => part.trim())))

// The corners follow the reference picture: a frosty line round the card's
// top, clumps of snow on the edge at both corners, snowflakes lying on the
// edge and inside along the sides, gilt stars, three sprigs of holly at the
// right and gilt sparks on the snow.
const ON_EDGE = [['a', 'left: 28px; top: -13px; --sce-size: 16px'], ['b', 'left: 52px; top: -8px; --sce-size: 10px'], ['c', 'right: 34px; top: -11px; --sce-size: 13px'], ['d', 'right: 60px; top: -7px; --sce-size: 9px']]
const TUFTS = [['a', 'left: 4px; width: 46px'], ['b', 'left: 50px; width: 34px'], ['c', 'right: 4px; width: 46px'], ['d', 'right: 50px; width: 34px']]
const INSIDE = [['a', 'left: 5px; top: 34%; --sce-size: 11px'], ['b', 'left: 10px; top: 62%; --sce-size: 8px'], ['c', 'left: 24px; bottom: 5px; --sce-size: 9px'], ['d', 'left: 44px; bottom: 9px; --sce-size: 7px'], ['e', 'right: 7px; top: 40%; --sce-size: 10px'], ['f', 'right: 20px; top: 58%; --sce-size: 8px'], ['g', 'right: 6px; top: 72%; --sce-size: 9px'], ['h', 'right: 30px; bottom: 6px; --sce-size: 8px']]
const STARS = [['a', 'left: 6px; top: 22%; --sce-size: 8px'], ['b', 'left: 13px; top: 48%; --sce-size: 6px'], ['c', 'right: 14px; top: 26%; --sce-size: 7px'], ['d', 'right: 6px; top: 55%; --sce-size: 6px']]

function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'halo', className: 'sce-xmas-halo' }),
    h('div', { key: 'frost', className: 'sce-xmas-frostline' }),
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    TUFTS.map(([key, position]) => h('img', {
      key: `tuft-${key}`, className: `sce-xmas-tuft sce-xmas-tuft-${key}`, src: tuft, alt: '', draggable: false, style: at(position),
    })),
    ON_EDGE.map(([key, position]) => h('img', {
      key: `flake-${key}`, className: `sce-xmas-flake sce-xmas-flake-${key}`, src: flake, alt: '', draggable: false, style: at(position),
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

// Snowflakes and gilt stars inside the card, along its sides and in its
// bottom corners, clear of every line of text. They sit behind the text.
function inside() {
  return [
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
