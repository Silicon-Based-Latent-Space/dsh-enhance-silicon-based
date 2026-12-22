import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// The top band is cut from the reference picture: snow resting on the edge, a
// red and green satin ribbon waving along it, holly at the right, stars,
// frost and the warm glow, all in one picture.
import band from './band.webp'
// The same band drawn for a dark card, with the snow glowing in the dark and
// warmer light.
import bandDark from './band-dark.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// 'left: 28px; top: -13px' -> a style object
const at = text => Object.fromEntries(text.split(';').map(rule => rule.split(':').map(part => part.trim())))

// Inside the card the flakes and stars stay above the bottom row, so no
// button ever covers one, and clear of every line of text.
const INSIDE = [['a', 'left: 5px; top: 30%; --sce-size: 11px'], ['b', 'left: 12px; top: 43%; --sce-size: 8px'], ['c', 'right: 7px; top: 30%; --sce-size: 10px'], ['d', 'right: 18px; top: 43%; --sce-size: 8px'],
  ['e', 'left: 6px; bottom: 8px; --sce-size: 22px'], ['f', 'left: 32px; bottom: 4px; --sce-size: 12px'], ['g', 'right: 6px; bottom: 8px; --sce-size: 20px'], ['h', 'right: 34px; bottom: 4px; --sce-size: 12px']]
const STARS = [['a', 'left: 6px; top: 19%; --sce-size: 8px'], ['b', 'left: 15px; top: 37%; --sce-size: 6px'], ['c', 'right: 16px; top: 20%; --sce-size: 7px'], ['d', 'right: 8px; top: 38%; --sce-size: 6px']]

// A six-armed snowflake drawn as thin lines in a 24-unit box: three stems,
// each with a small branch on both arms.
const FLAKE = (() => {
  let d = ''
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3
    const dx = Math.cos(a) * 11
    const dy = Math.sin(a) * 11
    d += `M${round(-dx, 1)} ${round(-dy, 1)}L${round(dx, 1)} ${round(dy, 1)}`
    for (const s of [-1, 1]) {
      const bx = s * dx * .55
      const by = s * dy * .55
      for (const t of [-1, 1]) {
        const b = a + (s > 0 ? 0 : Math.PI) + t * .9
        d += `M${round(bx, 1)} ${round(by, 1)}L${round(bx + Math.cos(b) * 11 * .32, 1)} ${round(by + Math.sin(b) * 11 * .32, 1)}`
      }
    }
  }
  return d
})()

// The band along the card's top edge.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'band', className: 'sce-xmas-band', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark', className: 'sce-xmas-band sce-xmas-band-dark', style: { backgroundImage: `url("${bandDark}")` } }),
  )
}

// The part of each band that hangs below the card's edge is drawn inside the
// card, behind the text, so it never covers what the user types. Then
// snowflakes and stars along the card's sides.
function inside() {
  return [
    h('div', { key: 'band-under', className: 'sce-xmas-band-under', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark-under', className: 'sce-xmas-band-under sce-xmas-band-under-dark', style: { backgroundImage: `url("${bandDark}")` } }),
    ...INSIDE.map(([key, position]) => h('svg', {
      key: `in-${key}`, className: 'sce-xmas-flake', viewBox: '-12 -12 24 24', style: at(position),
    }, h('path', { d: FLAKE }))),
    ...STARS.map(([key, position]) => h('i', { key: `star-${key}`, className: 'sce-xmas-star', style: at(position) })),
  ]
}

// A few soft snowflakes drifting down, and Santa's sleigh swooping from right
// to left every 60 seconds.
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
