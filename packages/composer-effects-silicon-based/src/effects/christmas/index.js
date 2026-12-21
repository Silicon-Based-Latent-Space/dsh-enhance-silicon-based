import React from 'react'
import { range, round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
// Generated with gpt-image-2.6, then trimmed to the subject, downscaled and
// cleaned at the alpha edge.
import snow from './snow.webp'
import ribbon from './ribbon.webp'
import holly from './holly.webp'
import santa from './santa.webp'
import css from './christmas.css'

const h = React.createElement

// Five runs of the ribbon along the top edge. It comes and goes, large in
// some places and small in others, so it does not read as one even line from
// end to end. Each run shows its own stretch of the strip: k is how many
// times the strip is wider than the run, p where that stretch starts.
const RUNS = [
  { left: '3%', width: '19%', height: '24px', k: 5.26, p: 0.037 },
  { left: '27%', width: '13%', height: '18px', k: 7.69, p: 0.31 },
  { left: '44%', width: '23%', height: '30px', k: 4.35, p: 0.571 },
  { left: '70%', width: '11%', height: '20px', k: 9.09, p: 0.787 },
  { left: '83%', width: '13%', height: '26px', k: 7.69, p: 0.954 },
]

// A thin drift of snow on the top edge, the ribbon winding along it and one
// sprig of holly where it ends. The runs appear one after another, left to
// right, the first time the atmosphere is shown. Nothing is drawn inside the
// card.
function edge() {
  return h(
    'div',
    { key: 'edge', className: 'sce-edge', 'aria-hidden': 'true' },
    h('div', { key: 'snow', className: 'sce-xmas-snow', style: { backgroundImage: `url("${snow}")` } }),
    RUNS.map((run, index) => h('div', {
      key: `ribbon${index}`, className: 'sce-xmas-ribbon',
      style: {
        left: run.left, width: run.width, height: run.height,
        backgroundImage: `url("${ribbon}")`,
        '--sce-k': run.k, '--sce-p': run.p, '--sce-delay': `${round(1 + index * 0.62, 2)}s`,
      },
    })),
    h('img', { key: 'holly', className: 'sce-xmas-holly', src: holly, alt: '', draggable: false }),
  )
}

// A few soft snowflakes in the sky, and Santa's sleigh swooping from right to
// left every 46 seconds.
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
      key: `flake${layer}${key}`, className: 'sce-fall sce-xmas-flake', 'aria-hidden': 'true',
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
    return { css: holidayCss + css, edge: edge(), content: [] }
  },
  createSky() {
    return { css: holidayCss + css, content: sky() }
  },
}
