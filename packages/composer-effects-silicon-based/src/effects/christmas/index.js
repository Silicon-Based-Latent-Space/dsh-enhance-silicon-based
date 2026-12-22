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
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge; shown without its blue.
import flake from './flake-white.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// 'left: 28px; top: -13px' -> a style object
const at = text => Object.fromEntries(text.split(';').map(rule => rule.split(':').map(part => part.trim())))

// Inside the card, as in the reference picture: one gilt star on the left,
// snowflakes down the left side and the right side, clear of the buttons and
// of every line of text. All of them are the same white snowflake.
const INSIDE = [['a', 'left: 15px; top: 61%; --sce-size: 14px'], ['b', 'left: 58px; bottom: 3%; --sce-size: 13px'],
  ['c', 'right: 72px; top: 22%; --sce-size: 12px'], ['d', 'right: 48px; top: 29%; --sce-size: 10px'], ['e', 'right: 12px; top: 48%; --sce-size: 14px'],
  ['f', 'right: 28px; top: 59%; --sce-size: 12px'], ['g', 'right: 3px; top: 59%; --sce-size: 11px'], ['h', 'right: 3px; bottom: 6%; --sce-size: 13px']]
const STARS = [['a', 'left: 12px; top: 35%; --sce-size: 9px']]

// A frost fern of our own for the card's bottom corners: a corner rosette of
// slender ice fronds, each feathered with paired barbs that shorten towards
// the tip, and a scatter of tiny ice specks.
function frostFern(seed) {
  const rnd = seededRandom(seed)
  const p = (x, y) => `${round(x, 1)} ${round(y, 1)}`
  const ox = 3, oy = 97
  let fronds = ''
  let barbs = ''
  let specks = ''
  for (let i = 0; i < 6; i++) {
    const a = (-86 + i * 16.5 + rnd() * 5) * Math.PI / 180
    const len = 38 + rnd() * 38 + i * 4
    const dx = Math.cos(a), dy = Math.sin(a)
    const bend = (rnd() - .5) * 10
    const mx = ox + dx * len * .55 - dy * bend, my = oy + dy * len * .55 + dx * bend
    const tx = ox + dx * len, ty = oy + dy * len
    fronds += `M${p(ox, oy)}Q${p(mx, my)} ${p(tx, ty)}`
    for (const side of [-1, 1]) {
      for (let d = 9 + rnd() * 4; d < len - 5; d += 6 + rnd() * 3) {
        const k = d / len
        const px = ox + dx * d - dy * bend * 4 * k * (1 - k)
        const py = oy + dy * d + dx * bend * 4 * k * (1 - k)
        const bl = (len - d) * .42
        const ba = a + side * (0.72 + rnd() * .18)
        barbs += `M${p(px, py)}L${p(px + Math.cos(ba) * bl, py + Math.sin(ba) * bl)}`
      }
    }
  }
  for (let i = 0; i < 14; i++) {
    const a = (-88 + rnd() * 88) * Math.PI / 180
    const r = 12 + rnd() * rnd() * 80
    specks += `M${p(ox + Math.cos(a) * r, oy + Math.sin(a) * r)}h.01`
  }
  return { fronds, barbs, specks }
}

function frostCorner(corner) {
  const f = frostFern(corner === 'bl' ? 0xf00571 : 0xf00572)
  return h(
    'svg',
    { key: `frost-${corner}`, className: `sce-xmas-frost sce-xmas-frost-${corner}`, viewBox: '0 0 150 100', 'aria-hidden': 'true' },
    h('path', { className: 'frond', d: f.fronds }),
    h('path', { className: 'barb', d: f.barbs }),
    h('path', { className: 'speck', d: f.specks }),
  )
}

// The band along the card's top edge.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'band', className: 'sce-xmas-band', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark', className: 'sce-xmas-band sce-xmas-band-dark', style: { backgroundImage: `url("${band}")` } }),
  )
}

// The part of each band that hangs below the card's edge is drawn inside the
// card, behind the text, so it never covers what the user types. Then
// snowflakes and stars along the card's sides.
function inside() {
  return [
    h('div', { key: 'band-under', className: 'sce-xmas-band-under', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'band-dark-under', className: 'sce-xmas-band-under sce-xmas-band-under-dark', style: { backgroundImage: `url("${band}")` } }),
    h('div', { key: 'rim', className: 'sce-xmas-rim' }),
    frostCorner('bl'),
    frostCorner('br'),
    ...INSIDE.map(([key, position]) => h('img', {
      key: `in-${key}`, className: 'sce-xmas-flake', src: flake, alt: '', draggable: false, style: at(position),
    })),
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
