import React from 'react'
import { round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// The corner vignette, drawn in a 120 x 84 box: Santa beside a fir, a gift at
// its foot, all standing on a short drift. The fir's star and baubles breathe.
const BAUBLES = [[80.5, 46.5, 'red', 0], [91.5, 49, 'gold', -1.1], [78, 64.5, 'gold', -2.2], [94.5, 65.5, 'red', -3.3]]

function vignette() {
  return h(
    'svg',
    { key: 'hero', className: 'sce-hero', width: 120, height: 84, viewBox: '0 0 120 84', 'aria-hidden': 'true' },
    // Santa: boots, coat, belt, beard, face, hat with a brim and a pom-pom.
    h('path', { className: 'line', d: 'M46.5 74.5V78H50.5V74.5M53.5 74.5V78H57.5V74.5' }),
    h('path', { className: 'tint', d: 'M46 61.5Q42.5 66.5 42.5 74.5H61.5Q61.5 66.5 58 61.5Z' }),
    h('path', { className: 'line', d: 'M42.8 69.8H61.2' }),
    h('rect', { className: 'line', x: 50.3, y: 68.2, width: 3.4, height: 3.2, rx: 0.7 }),
    h('path', { className: 'line', d: 'M45.6 55Q45 62.5 52 64.5Q59 62.5 58.4 55' }),
    h('path', { className: 'line', d: 'M46.6 53.5Q46.6 58.6 52 58.6Q57.4 58.6 57.4 53.5' }),
    h('circle', { className: 'ink', cx: 49.6, cy: 55.6, r: 0.65 }),
    h('circle', { className: 'ink', cx: 54.4, cy: 55.6, r: 0.65 }),
    h('circle', { className: 'red', cx: 52, cy: 57, r: 0.9 }),
    h('path', { className: 'tint', d: 'M44.6 50Q46.5 39.5 55.5 40.2Q60 40.8 61.2 44.6Q58 44.4 57.4 47.2L57 50Z' }),
    h('path', { className: 'line', d: 'M44.2 53.5V52Q44.2 50 46.2 50H57.8Q59.8 50 59.8 52V53.5Z' }),
    h('circle', { className: 'line', cx: 61.6, cy: 44.2, r: 2.2 }),
    // The fir: trunk and three bough tiers, widest at the base.
    h('path', { className: 'line', d: 'M83 72.5V78H89V72.5' }),
    h('path', { className: 'leaf', d: 'M86 43L106 72Q100.5 69 95.5 72.8Q86 69.6 76.5 72.8Q71.5 69 66 72Z' }),
    h('path', { className: 'leaf', d: 'M86 31L101 54Q96.5 51.6 92.5 54.6Q86 52 79.5 54.6Q75.5 51.6 71 54Z' }),
    h('path', { className: 'leaf', d: 'M86 20L96 38Q92.5 36.2 89.5 38.6Q86 36.6 82.5 38.6Q79.5 36.2 76 38Z' }),
    h('path', { className: 'gold sce-twinkle', d: star(86, 13.5, 5.4) }),
    BAUBLES.map(([x, y, tone, delay], i) => h('circle', {
      key: `bauble${i}`, className: `${tone} sce-twinkle`, cx: x, cy: y, r: 1.9,
      style: { '--sce-delay': `${delay}s` },
    })),
    // The gift: box, ribbon and bow.
    h('rect', { className: 'tint', x: 107.5, y: 67, width: 12, height: 11, rx: 1.6 }),
    h('path', { className: 'line', d: 'M113.5 67V78M113.5 67Q110 63.4 111.2 61.6Q113 62.8 113.5 67Q114 62.8 115.8 61.6Q117 63.4 113.5 67' }),
    // The drift they stand on.
    h('path', { className: 'line fine', d: 'M36 78.4Q54 76 74 78.4T119.5 77.6' }),
  )
}

// A quiet sky: a few stars that breathe in place and a little slow snow.
function sky() {
  const rnd = seededRandom(0x57a2)
  const stars = Array.from({ length: 10 }, (_, key) => h('i', {
    key: `star${key}`, className: 'sce-xmas-star',
    style: {
      '--sce-x': `${round(4 + rnd() * 92, 1)}%`,
      '--sce-y': `${round(8 + rnd() * 68, 1)}%`,
      '--sce-size': `${round(5 + rnd() * 4, 1)}px`,
      '--sce-dur': `${round(3.6 + rnd() * 3, 2)}s`,
      '--sce-delay': `-${round(rnd() * 6, 2)}s`,
    },
  }))
  const dots = Array.from({ length: 10 }, (_, key) => {
    const duration = 10 + rnd() * 12
    return h('i', {
      key: `dot${key}`, className: 'sce-fall sce-xmas-dot',
      style: {
        '--sce-x': `${round(rnd() * 100, 1)}%`,
        '--sce-size': `${round(0.8 + rnd() ** 2 * 2, 1)}px`,
        '--sce-dur': `${round(duration, 2)}s`,
        '--sce-delay': `-${round(rnd() * duration, 2)}s`,
        '--sce-drift': `${round((rnd() - 0.5) * 26, 1)}px`,
        '--sce-o': String(round(0.3 + rnd() * 0.45, 2)),
      },
    })
  })
  return [...stars, ...dots]
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    return { css: holidayCss + css, edge: null, content: vignette() }
  },
  createSky() {
    return { css: holidayCss + css, content: sky() }
  },
}
