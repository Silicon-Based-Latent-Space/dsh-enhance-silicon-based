import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Hand-drawn ink line art generated with gpt-image-2.6, turned into masks so
// the ink takes the host's colours.
import etch from './etch.png'
import top from './string-top.png'
import side from './string-side.png'
import css from './spring.css'

const h = React.createElement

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

// The card is wrapped in a string of line-drawn ornaments: swags along the
// top edge, a string down each side, and the main drawing inside the top-right
// corner. Every piece is a mask, so the ink takes the host's colour.
function wrap() {
  const run = (key, className, mask) => h('div', { key, className, style: { '--sce-string-mask': `url("${mask}")` } })
  return {
    edge: h('div', { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' }, run('top', 'sce-string sce-string-top', top)),
    content: [
      h('div', { key: 'etch', className: 'sce-etch', style: { '--sce-etch-mask': `url("${etch}")` }, 'aria-hidden': 'true' }),
      run('left', 'sce-string sce-string-side sce-string-left', side),
      run('right', 'sce-string sce-string-side sce-string-right', side),
    ],
  }
}

export default {
  id: 'spring-festival',
  label: { en: 'Spring Festival', zh: '春节' },
  holiday: true,
  createOverlay() {
    const { edge, content } = wrap()
    return { css: holidayCss + css, edge, content }
  },
  createSky() {
    return { css: holidayCss + css, content: [fireworks(), ...dustfall(), ...petals()] }
  },
}
