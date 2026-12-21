import React from 'react'
import { particles, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement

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

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// Three bough tiers and a star: the whole fir, with no trunk to hide in the snow.
function fir() {
  return h(
    'svg',
    { key: 'fir', className: 'sce-figure sce-xmas-fir', viewBox: '0 0 24 30', 'aria-hidden': 'true' },
    h('path', { className: 'bough', d: 'M12 13L22 28H2Z' }),
    h('path', { className: 'bough', d: 'M12 6.5L19.5 20H4.5Z' }),
    h('path', { className: 'bough', d: 'M12 2L16.5 11.5H7.5Z' }),
    h('path', { className: 'star', d: star(12, 1.6, 2.6) }),
  )
}

// Hat with a fur brim and pom-pom, a face, a beard and a coat with a fur hem.
function santa() {
  return h(
    'svg',
    { key: 'santa', className: 'sce-figure sce-xmas-santa', viewBox: '0 0 22 26', 'aria-hidden': 'true' },
    h('path', { className: 'coat', d: 'M6.5 13H15.5L17.5 25H4.5Z' }),
    h('rect', { className: 'fur', x: 4, y: 22.4, width: 14, height: 2.8, rx: 1.4 }),
    h('circle', { className: 'skin', cx: 11, cy: 10, r: 3.4 }),
    h('path', { className: 'fur', d: 'M7.4 10.4Q11 18.6 14.6 10.4Q11 12.4 7.4 10.4Z' }),
    h('path', { className: 'coat', d: 'M6.6 8Q8.4 1.6 14.6 2Q12.6 4.6 15.6 8Z' }),
    h('rect', { className: 'fur', x: 5.8, y: 6.4, width: 10.4, height: 2.6, rx: 1.3 }),
    h('circle', { className: 'fur', cx: 15.4, cy: 2.2, r: 1.6 }),
  )
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-xmas-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d: ridgePath() }),
    )
    return { css: holidayCss + css, edge, content: null }
  },
  createSky() {
    const scene = h('div', { key: 'scene', className: 'sce-edge', 'aria-hidden': 'true' }, santa(), fir())
    let index = 0
    const flakes = particles('sce-fall sce-xmas-flake', 28, 0x5c2, rnd => {
      const duration = 10 + rnd() * 14
      const flake = {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.8 + rnd() ** 2.1 * 2.6, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 26, 1)}px`,
        '--sce-o': String(round(0.25 + rnd() * 0.55, 2)),
      }
      // Every fifth flake carries the warm tone; the rest stay snow.
      if (index++ % 5 === 4) flake['--sce-tint'] = 'var(--sce-gold)'
      return flake
    })
    return { css: holidayCss + css, content: [scene, ...flakes] }
  },
}
