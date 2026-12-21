import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then cropped to the subject, downscaled to
// 216px tall and trimmed at the alpha edge.
import art from './art.webp'
import css from './spring.css'

const h = React.createElement

// A row of cloud scallops along the top edge, tapering into both corners.
const SCALLOPS = 14

function ridgePath() {
  const rnd = seededRandom(0xc1a0d)
  const width = 1000 / SCALLOPS
  let d = 'M0 14'
  for (let i = 0; i < SCALLOPS; i++) {
    const centre = (i + 0.5) * width
    const taper = Math.min(1, centre / 110, (1000 - centre) / 110)
    const lift = (4 + rnd() * 2.5) * taper
    d += `Q${round(centre, 1)} ${round(14 - lift * 2, 1)} ${round((i + 1) * width, 1)} 14`
  }
  return `${d}L1000 14`
}

// Five fireworks on a twelve-second cycle, one every 2.4s: x% across the sky,
// height, reach, tone and delay.
const BURSTS = [
  [18, 34, 22, 'gold', 0],
  [46, 26, 17, 'red', -2.4],
  [72, 36, 24, 'gold', -4.8],
  [34, 40, 15, 'gold', -7.2],
  [88, 24, 16, 'red', -9.6],
]

// Each firework is a rocket streak that rises from below the card, a flash,
// then rays that shoot out, slow down, shorten into sparks, sink and fade.
function fireworks() {
  return h(
    'svg',
    { key: 'fireworks', className: 'sce-cny-fireworks', 'aria-hidden': 'true' },
    BURSTS.map(([x, y, reach, tone, delay], index) => {
      const rnd = seededRandom(0xf1e + index)
      const rays = Math.round(reach * 1.1)
      return h(
        'g',
        {
          key: `burst${index}`, className: `sce-cny-burst ${tone}`,
          style: { '--sce-x': `${x}%`, '--sce-y': `${y}px`, '--sce-delay': `${delay}s` },
        },
        h('path', { className: 'rocket', d: 'M0 64V0' }),
        h('circle', { className: 'flash', r: reach * 0.45 }),
        h(
          'g',
          { className: 'sink' },
          Array.from({ length: rays }, (_, k) => h('line', {
            key: `ray${k}`, className: 'ray', x1: 0, y1: 0, x2: 0, y2: -Math.max(3, reach * 0.32),
            style: {
              '--sce-a': `${round((k + (rnd() - 0.5) * 0.6) / rays * 360, 1)}deg`,
              '--sce-d': `${round(reach * (k % 2 ? 0.62 : 1) * (0.85 + rnd() * 0.15), 1)}px`,
            },
          })),
        ),
      )
    }),
  )
}

// A little gilt dust drifting down between the fireworks.
function dustfall() {
  const rnd = seededRandom(0x7c1)
  return Array.from({ length: 10 }, (_, key) => {
    const duration = 9 + rnd() * 12
    return h('i', {
      key: `dust${key}`, className: 'sce-fall sce-cny-dust',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.9 + rnd() ** 1.8 * 1.6, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 22, 1)}px`,
        '--sce-o': String(round(0.3 + rnd() * 0.4, 2)),
      },
    })
  })
}

// The illustration with a warm glow behind it and three glints beside it.
function vignette() {
  return h(
    'div',
    { key: 'art', className: 'sce-art sce-cny-art', 'aria-hidden': 'true' },
    h('img', { src: art, alt: '', draggable: false }),
    h('i', { className: 'sce-spark sce-spark-a' }),
    h('i', { className: 'sce-spark sce-spark-b' }),
    h('i', { className: 'sce-spark sce-spark-c' }),
  )
}

// A few plum petals that sway as they fall.
function petals() {
  const rnd = seededRandom(0x9e7a1)
  return Array.from({ length: 8 }, (_, key) => {
    const duration = range(rnd, 12, 20, 2)
    return h('i', {
      key: `petal${key}`, className: 'sce-cny-petal',
      style: {
        '--sce-x': `${range(rnd, 4, 96, 1)}%`,
        '--sce-size': `${range(rnd, 3.4, 4.8, 1)}px`,
        '--sce-sway': `${range(rnd, 5, 10, 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
        '--sce-drift': `${range(rnd, -18, 18, 1)}px`,
        '--sce-o': String(range(rnd, 0.4, 0.65, 2)),
      },
    })
  })
}

export default {
  id: 'spring-festival',
  label: { en: 'Spring Festival', zh: '春节' },
  holiday: true,
  createOverlay() {
    const d = ridgePath()
    const edge = h(
      'div',
      { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
      h(
        'svg',
        { key: 'ridge', className: 'sce-ridge sce-cny-ridge', viewBox: '0 0 1000 14', preserveAspectRatio: 'none' },
        h('path', { d }),
        h('path', { className: 'sce-glint', d, pathLength: 1000 }),
      ),
    )
    return { css: holidayCss + css, edge, content: vignette() }
  },
  createSky() {
    return { css: holidayCss + css, content: [fireworks(), ...dustfall(), ...petals()] }
  },
}
