import React from 'react'
import { particles, range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled to
// 192px tall and cleaned at the alpha edge.
import art from './art.webp'
import css from './christmas.css'

const h = React.createElement
const TAU = Math.PI * 2
const point = (x, y) => `${round(x, 1)} ${round(y, 1)}`

// One six-fold snow crystal, drawn once in a 24 x 24 box: six arms with two
// pairs of side branches and a small hexagon at the centre.
const CRYSTAL = (() => {
  let d = ''
  for (let k = 0; k < 6; k++) {
    const a = k * TAU / 6 + TAU / 4
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    d += `M12 12L${point(12 + dx * 10.5, 12 + dy * 10.5)}`
    for (const [at, reach] of [[0.46, 3.4], [0.74, 2.4]]) {
      for (const side of [-1, 1]) {
        const b = a + side * TAU / 6
        const bx = 12 + dx * 10.5 * at
        const by = 12 + dy * 10.5 * at
        d += `M${point(bx, by)}L${point(bx + Math.cos(b) * reach, by + Math.sin(b) * reach)}`
      }
    }
    d += `${k ? 'L' : 'M'}${point(12 + Math.cos(k * TAU / 6) * 2.6, 12 + Math.sin(k * TAU / 6) * 2.6)}`
  }
  return `${d}Z`
})()

// A low drift along the top edge that tapers into both corners.
function ridgePath() {
  const rnd = seededRandom(0xc0ffee)
  let d = 'M0 14'
  let y = 14
  for (let x = 0; x < 1000; x += 20) {
    const taper = Math.min(1, (x + 20) / 80, (980 - x) / 80)
    const next = 14 - (2 + rnd() * 7) * taper
    d += `Q${x} ${round(y, 1)} ${x + 10} ${round((y + next) / 2, 1)}`
    y = next
  }
  return `${d}L1000 14`
}

// Soft lights resting in the drift: position across the ridge, size, tone
// and delay. They glow and fade one after another, left to right.
const LIGHTS = [[0.1, 13, 'warm', 0], [0.24, 10, 'warm', -1.3], [0.39, 15, 'red', -2.6], [0.53, 11, 'warm', -3.9], [0.67, 14, 'warm', -5.2], [0.81, 10, 'green', -6.5], [0.92, 12, 'warm', -7.8]]

function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    LIGHTS.map(([k, size, tone, delay], i) => h('i', {
      key: `light${i}`, className: `sce-xmas-light sce-xmas-light-${tone}`,
      style: { '--sce-k': String(k), '--sce-size': `${size}px`, '--sce-delay': `${delay}s` },
    })),
    h(
      'svg',
      { key: 'ridge', className: 'sce-ridge sce-xmas-ridge', viewBox: '0 0 1000 14', preserveAspectRatio: 'none' },
      h('path', { d: ridgePath() }),
    ),
  )
}

// The illustration in the card's top-right corner, with a warm glow behind it
// and three glints beside it.
function vignette() {
  return h(
    'div',
    { key: 'art', className: 'sce-art', 'aria-hidden': 'true' },
    h('img', { src: art, alt: '', draggable: false }),
    h('i', { className: 'sce-spark sce-spark-a' }),
    h('i', { className: 'sce-spark sce-spark-b' }),
    h('i', { className: 'sce-spark sce-spark-c' }),
  )
}

// Snow crystals in three depths: far ones are small, faint and soft, near
// ones are large, crisp and quicker. A few gilt stars breathe in place, a
// little gilt dust drifts down and one shooting star crosses now and then.
function sky() {
  const rnd = seededRandom(0x5c2)
  const depths = [
    { count: 12, size: [5, 8], o: [0.3, 0.45], blur: 0.7, dur: [14, 22], drift: 18 },
    { count: 8, size: [8.5, 12], o: [0.45, 0.65], blur: 0.3, dur: [11, 17], drift: 26 },
    { count: 4, size: [13, 18], o: [0.6, 0.8], blur: 0, dur: [8, 12], drift: 34 },
  ]
  const crystals = depths.flatMap((depth, layer) => Array.from({ length: depth.count }, (_, key) => {
    const duration = range(rnd, depth.dur[0], depth.dur[1], 2)
    return h(
      'svg',
      {
        key: `crystal${layer}${key}`, className: 'sce-fall sce-xmas-crystal', viewBox: '0 0 24 24',
        style: {
          '--sce-x': `${round(rnd() * 100, 1)}%`,
          '--sce-size': `${range(rnd, depth.size[0], depth.size[1], 1)}px`,
          '--sce-dur': `${duration}s`,
          '--sce-delay': `-${round(rnd() * duration, 2)}s`,
          '--sce-drift': `${round((rnd() - 0.5) * 2 * depth.drift, 1)}px`,
          '--sce-turn': `${round((rnd() < 0.5 ? -1 : 1) * (60 + rnd() * 120), 0)}deg`,
          '--sce-o': String(range(rnd, depth.o[0], depth.o[1], 2)),
          '--sce-blur': `${depth.blur}px`,
        },
        'aria-hidden': 'true',
      },
      h('path', { d: CRYSTAL }),
    )
  }))
  const stars = Array.from({ length: 8 }, (_, key) => h('i', {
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
  return [...crystals, ...stars, ...dust, h('i', { key: 'shooting', className: 'sce-xmas-shooting' })]
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    return { css: holidayCss + css, edge: edge(), content: vignette() }
  },
  createSky() {
    return { css: holidayCss + css, content: sky() }
  },
}
