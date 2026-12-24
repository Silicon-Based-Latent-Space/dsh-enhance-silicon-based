import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import { createFrost } from '../snow-frost/frost.js'
import holidayCss from '../holiday.css'
import { Garland } from './garland.js'
import santa from './santa.webp'
import css from './christmas.css'
import skyCss from './sky.css'

const h = React.createElement

// 'left: 28px; top: -13px' -> a style object
const at = text => Object.fromEntries(text.split(';').map(rule => rule.split(':').map(part => part.trim())))

// Anchor the clusters to their corners even when attachments make the card taller.
const INSIDE = [
  'left: 8px; bottom: 45px; --sce-size: 10px; rotate: 12deg',
  'left: 40px; bottom: 1px; --sce-size: 14px; rotate: -8deg',
  'left: 57px; bottom: 13px; --sce-size: 9px; rotate: 20deg',
  'right: 92px; top: 15px; --sce-size: 10px; rotate: 9deg',
  'right: 36px; top: 38px; --sce-size: 13px; rotate: -16deg',
  'right: 5px; top: 34px; --sce-size: 8px; rotate: 11deg',
  'right: 6px; top: 52px; --sce-size: 9px; rotate: 23deg',
  'right: 43px; bottom: 2px; --sce-size: 10px; rotate: 12deg',
]

function crystal(key, position) {
  return snowflake({ key, className: 'sce-xmas-flake', style: at(position) })
}

function snowflake(props) {
  return h('svg', { ...props, viewBox: '-12 -12 24 24' },
    h('path', { d: 'M0-3.6 3.1-1.8V1.8L0 3.6-3.1 1.8V-1.8Z' }),
    [0, 60, 120].map(angle => h('path', {
      key: angle, transform: `rotate(${angle})`,
      d: 'M0-11V11M-3-8.7L0-6 3-8.7M-2-11L0-9 2-11M-3 8.7L0 6 3 8.7M-2 11L0 9 2 11',
    })),
  )
}

// Like the card interior, the edge is already behind the composer text.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h(Garland),
    crystal('left', 'left: 6%; top: -3px; --sce-size: 14px'),
    crystal('small', 'left: 9%; top: -5px; --sce-size: 9px'),
    crystal('middle', 'left: 39%; top: 6px; --sce-size: 10px'),
    crystal('right', 'right: 44%; top: 8px; --sce-size: 9px'),
    h('i', { className: 'sce-xmas-star' }),
  )
}

function inside() {
  return [
    h('div', { key: 'rim', className: 'sce-xmas-rim' }),
    ...createFrost(),
    h('svg', { key: 'sprig', className: 'sce-xmas-sprig', viewBox: '0 0 32 16' },
      h('path', { d: 'M1 14Q16 13 31 2M10 13L5 9M14 12L8 6M19 10L14 3M24 7L21 1M14 12L12 16M19 10L18 15M24 7V12' }),
    ),
    ...INSIDE.map((position, key) => crystal(`in-${key}`, position)),
    h('i', { key: 'star', className: 'sce-xmas-star', style: at('left: 7px; top: 34px; --sce-size: 11px') }),
  ]
}

function snowSpray() {
  return h(
    'svg',
    { className: 'sce-xmas-snow-spray', viewBox: '0 0 40 20', 'aria-hidden': 'true' },
    h('g', { className: 'sce-xmas-powder' },
      h('path', { d: 'M1 17Q10 16 15 10Q18 7 18 12C22 10 23 4 29 5Q25 7 25 11C29 9 34 10 35 13Q31 12 28 15C23 19 12 19 1 17Z' }),
      h('path', { className: 'sce-xmas-crest', d: 'M4 17Q14 16 17 13L16 15Q21 14 24 10L22 14Q27 12 31 13Q24 18 4 17Z' }),
    ),
    h('path', { className: 'sce-xmas-spindrift', d: 'M11 10Q12 6 16 6Q15 9 11 10ZM28 8Q31 4 34 6Q33 8 28 8ZM19 5Q19 2 22 2Q22 4 19 5Z' }),
  )
}

// A few soft snowflakes drifting down, and Santa's sleigh swooping from right
// to left every 60 seconds, kicking up a little snow behind its runners.
function sky() {
  const rnd = seededRandom(0x5c2)
  const depths = [
    { count: 7, size: [1.8, 2.8], crystal: 8, o: [0.4, 0.5], blur: 0.35, dur: [14, 22], drift: 18 },
    { count: 5, size: [2.8, 4], crystal: 10, o: [0.5, 0.65], blur: 0.2, dur: [11, 17], drift: 26 },
    { count: 2, size: [4, 5], crystal: 12, o: [0.55, 0.75], blur: 0, dur: [8, 12], drift: 34 },
  ]
  // Pick once per cached sky so typing never swaps a particle mid-flight.
  const crystals = depths.map(depth => Math.floor(Math.random() * depth.count))
  const flakes = depths.flatMap((depth, layer) => Array.from({ length: depth.count }, (_, key) => {
    const isCrystal = key === crystals[layer]
    const duration = range(rnd, depth.dur[0], depth.dur[1], 2)
    const x = isCrystal ? layer * 30 + range(rnd, 8, 31, 1) : round(rnd() * 100, 1)
    const size = range(rnd, depth.size[0], depth.size[1], 1)
    const style = {
      '--sce-x': `${x}%`,
      '--sce-size': `${isCrystal ? depth.crystal : size}px`,
      '--sce-dur': `${duration}s`,
      '--sce-delay': `-${round(rnd() * duration, 2)}s`,
      '--sce-drift': `${round((rnd() - 0.5) * 2 * depth.drift, 1)}px`,
      '--sce-o': String(range(rnd, depth.o[0], depth.o[1], 2)),
    }
    const props = { key: `flake${layer}${key}`, 'aria-hidden': 'true', style }
    if (isCrystal) {
      style['--sce-turn'] = layer === 1 ? '-80deg' : '70deg'
      return snowflake({ ...props, className: 'sce-fall sce-xmas-flake-crystal' })
    }
    style['--sce-blur'] = `${depth.blur}px`
    return h('i', { ...props, className: 'sce-fall sce-xmas-flake-soft' })
  }))
  const sleigh = h(
    'div',
    { key: 'santa', className: 'sce-xmas-santa', 'aria-hidden': 'true' },
    h('div', { className: 'sce-xmas-sleigh' },
      snowSpray(),
      h('img', { className: 'sce-xmas-santa-art', src: santa, alt: '', draggable: false }),
    ),
  )
  return [...flakes, sleigh]
}

export default {
  id: 'christmas',
  label: { en: 'Holiday atmosphere', zh: '节日氛围' },
  season: { month: 12, from: 20, through: 26 },
  createOverlay() {
    return { css: holidayCss + css, edge: edge(), content: inside() }
  },
  createSky() {
    return { css: skyCss, content: sky() }
  },
}
