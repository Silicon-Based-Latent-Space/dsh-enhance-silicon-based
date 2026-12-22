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
// The decorations inside the card below the top edge, cut from the same
// reference picture with its text, icons and buttons taken out.
import insideDeco from './inside-deco.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// The band along the card's top edge.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'band', className: 'sce-xmas-band', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark', className: 'sce-xmas-band sce-xmas-band-dark', style: { backgroundImage: `url("${bandDark}")` } }),
  )
}

// The part of each band that hangs below the card's edge, and the card's
// inside decorations (star, snowflakes, corner frost, rim), are drawn inside
// the card behind the text, so they never cover what the user types.
function inside() {
  return [
    h('div', { key: 'band-under', className: 'sce-xmas-band-under', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark-under', className: 'sce-xmas-band-under sce-xmas-band-under-dark', style: { backgroundImage: `url("${bandDark}")` } }),
    h('div', { key: 'inside-deco', className: 'sce-xmas-inside', style: { backgroundImage: `url("${insideDeco}")` } }),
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
