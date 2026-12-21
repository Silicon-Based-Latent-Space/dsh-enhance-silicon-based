import React from 'react'
import { round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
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

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// The corner vignette, drawn in a 120 x 84 box: a string of crackers and a
// lantern, both hanging from the card's top edge and swaying a little. The
// lantern's inner light breathes and the fuse spark flickers.
const TUBES = [16, 23.5, 31, 38.5, 46].map((y, i) => ({ y, tilt: i % 2 ? 22 : -22 }))

function vignette() {
  return h(
    'svg',
    { key: 'hero', className: 'sce-hero', width: 120, height: 84, viewBox: '0 0 120 84', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'radialGradient',
        { id: 'sce-cny-glow', cx: '50%', cy: '46%', r: '58%' },
        h('stop', { className: 'glow-core', offset: 0 }),
        h('stop', { className: 'glow-edge', offset: 1 }),
      ),
    ),
    h(
      'g',
      { className: 'sway', style: { '--sce-px': '38px', '--sce-py': '0px', '--sce-delay': '-1.4s' } },
      h('path', { className: 'line', d: 'M38 0V54' }),
      TUBES.map(({ y, tilt }, i) => h(
        'g',
        { key: `tube${i}`, transform: `rotate(${tilt} 38 ${y})` },
        h('rect', { className: 'tint', x: 31.5, y: y - 2.3, width: 13, height: 4.6, rx: 1.7 }),
        h('rect', { className: 'gold', x: 33.4, y: y - 2.3, width: 1.5, height: 4.6 }),
        h('rect', { className: 'gold', x: 41.1, y: y - 2.3, width: 1.5, height: 4.6 }),
      )),
      h('path', { className: 'line', d: 'M38 54V63M38 56L35.6 61.5M38 56L40.4 61.5' }),
      h('path', { className: 'line fine', d: 'M38 63Q39.8 65 38.9 67.2' }),
      h('path', { className: 'gold sce-twinkle', d: star(38.9, 67.6, 2.4), style: { '--sce-delay': '-0.8s' } }),
    ),
    h(
      'g',
      { className: 'sway', style: { '--sce-px': '78px', '--sce-py': '0px' } },
      h('path', { className: 'line', d: 'M78 0V13' }),
      h('rect', { className: 'gold', x: 71.5, y: 13, width: 13, height: 4.2, rx: 1.6 }),
      h('ellipse', { className: 'tint', cx: 78, cy: 33.5, rx: 20, ry: 17.5 }),
      h('ellipse', { className: 'glow', cx: 78, cy: 33.5, rx: 20, ry: 17.5 }),
      h('path', { className: 'line fine', d: 'M78 16Q64 33.5 78 51M78 16Q92 33.5 78 51M78 16V51' }),
      h('rect', { className: 'gold', x: 71.5, y: 50.6, width: 13, height: 4.2, rx: 1.6 }),
      h('path', { className: 'line', d: 'M78 54.8V76M78 58L74.4 72M78 58L81.6 72' }),
    ),
  )
}

// Gilt dust in two depths; every sixth speck is a soft, near, out-of-focus one.
function dustfall() {
  const rnd = seededRandom(0x7c1)
  return Array.from({ length: 16 }, (_, key) => {
    const soft = key % 6 === 5
    const duration = soft ? 7 + rnd() * 4 : 9 + rnd() * 12
    return h('i', {
      key: `dust${key}`,
      className: soft ? 'sce-fall sce-cny-dust sce-cny-dust-soft' : 'sce-fall sce-cny-dust',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(soft ? 5 + rnd() * 3 : 0.9 + rnd() ** 1.8 * 1.6, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * (soft ? 36 : 22), 1)}px`,
        '--sce-o': String(round(soft ? 0.16 + rnd() * 0.12 : 0.3 + rnd() * 0.4, 2)),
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
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-cny-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d }),
      h('path', { className: 'sce-glint', d, pathLength: 1000 }),
    )
    return { css: holidayCss + css, edge, content: vignette() }
  },
  createSky() {
    return { css: holidayCss + css, content: dustfall() }
  },
}
