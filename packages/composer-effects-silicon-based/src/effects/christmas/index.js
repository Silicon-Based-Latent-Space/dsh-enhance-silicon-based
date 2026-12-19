import React from 'react'
import { createFrost } from '../snow-frost/frost.js'
import { particles, range, round, seededRandom } from '../particles.js'
import snowCss from '../snow-frost/snow.css'
import flakesCss from '../snow-frost/flakes.css'
import css from './christmas.css'

const h = React.createElement

// Baubles cluster near both top corners so the middle of the card stays calm.
const ORNAMENT_SLOTS = [4, 9, 14, 20, 26, 74, 80, 86, 95]
const ORNAMENT_TONES = [
  'var(--sce-xmas-red)',
  'var(--sce-xmas-gold)',
  'var(--sce-xmas-green)',
  'var(--sce-xmas-cream)',
]

// Fixed festive palette for the edge scene so the tree and Santa read on both
// light and dark cards; every fill is literal so nothing can resolve to NaN.
const TREE_BAUBLES = [
  { x: 15.5, y: 58, r: 2.9, fill: '#e04a4f', delay: '0s' },
  { x: 23, y: 62, r: 2.7, fill: '#6fd39a', delay: '.8s' },
  { x: 32, y: 61, r: 3, fill: '#f4c452', delay: '1.4s' },
  { x: 39.5, y: 57.5, r: 2.9, fill: '#fbeed2', delay: '.4s' },
  { x: 20, y: 44, r: 2.8, fill: '#f4c452', delay: '1.7s' },
  { x: 28.5, y: 46, r: 2.9, fill: '#e04a4f', delay: '1s' },
  { x: 36.5, y: 43, r: 2.7, fill: '#fbeed2', delay: '2s' },
  { x: 24.5, y: 29, r: 2.6, fill: '#e04a4f', delay: '.2s' },
  { x: 31.5, y: 26, r: 2.5, fill: '#f4c452', delay: '1.2s' },
]

// Same seeded ridge as snow-frost so the holiday card keeps the wintry crest.
function crestPath() {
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

// A decorated fir standing on the snow edge: a brown trunk, three layered
// bough tiers with lighter left highlights, a gold star on top, twinkling
// baubles and two little gift boxes tucked at its base.
function tree() {
  return h(
    'svg',
    {
      key: 'sce-xmas-tree', className: 'sce-xmas-tree', viewBox: '0 0 56 76',
      'aria-hidden': 'true',
    },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-xmas-tree-fill', x1: 0, y1: 0, x2: 1, y2: 0.3 },
        h('stop', { offset: '0%', stopColor: '#74cc94' }),
        h('stop', { offset: '48%', stopColor: '#3fa06b' }),
        h('stop', { offset: '100%', stopColor: '#22744c' }),
      ),
      h(
        'linearGradient',
        { id: 'sce-xmas-tree-light', x1: 0, y1: 0, x2: 0, y2: 1 },
        h('stop', { offset: '0%', stopColor: '#b6efc4' }),
        h('stop', { offset: '100%', stopColor: '#6cc78e' }),
      ),
      h(
        'linearGradient',
        { id: 'sce-xmas-tree-trunk', x1: 0, y1: 0, x2: 1, y2: 0 },
        h('stop', { offset: '0%', stopColor: '#8b5a2f' }),
        h('stop', { offset: '100%', stopColor: '#5d3a1c' }),
      ),
      h(
        'radialGradient',
        { id: 'sce-xmas-tree-star', cx: '50%', cy: '42%', r: '62%' },
        h('stop', { offset: '0%', stopColor: '#fff4b8' }),
        h('stop', { offset: '55%', stopColor: '#f6c84f' }),
        h('stop', { offset: '100%', stopColor: '#d99a28' }),
      ),
    ),
    h('rect', {
      key: 'trunk', x: 23.5, y: 61, width: 9, height: 15, rx: 1.6,
      fill: 'url(#sce-xmas-tree-trunk)',
    }),
    h('path', {
      key: 'tier-bottom',
      d: 'M28 37 L50.5 66 Q40 60.5 34.5 67 Q31 62.5 28 67.5 Q25 62.5 21.5 67 Q16 60.5 5.5 66 Z',
      fill: 'url(#sce-xmas-tree-fill)',
    }),
    h('path', {
      key: 'tier-bottom-light', d: 'M27.5 44 L10.5 62.5 L18.5 61 Z',
      fill: 'url(#sce-xmas-tree-light)', opacity: 0.55,
    }),
    h('path', {
      key: 'tier-middle',
      d: 'M28 22.5 L45 52 Q36.5 47.5 32 53 Q30 49 28 53.5 Q26 49 24 53 Q19.5 47.5 11 52 Z',
      fill: 'url(#sce-xmas-tree-fill)',
    }),
    h('path', {
      key: 'tier-middle-light', d: 'M27.5 29 L15.5 48.5 L22.5 47.5 Z',
      fill: 'url(#sce-xmas-tree-light)', opacity: 0.55,
    }),
    h('path', {
      key: 'tier-top',
      d: 'M28 9 L39 36.5 Q33.5 33 30.5 37.5 Q29 34 28 37.5 Q27 34 25.5 37.5 Q22.5 33 17 36.5 Z',
      fill: 'url(#sce-xmas-tree-fill)',
    }),
    h('path', {
      key: 'tier-top-light', d: 'M27.5 14 L20.5 34 L25.5 33.5 Z',
      fill: 'url(#sce-xmas-tree-light)', opacity: 0.55,
    }),
    h('rect', { key: 'gift-left', x: 4, y: 65.5, width: 13.5, height: 10.5, rx: 1.6, fill: '#d9414a' }),
    h('rect', { key: 'gift-left-v', x: 9.85, y: 65.5, width: 1.8, height: 10.5, fill: '#f4c452' }),
    h('rect', { key: 'gift-left-h', x: 4, y: 69.4, width: 13.5, height: 1.8, fill: '#f4c452' }),
    h('circle', { key: 'gift-left-bow-a', cx: 9.2, cy: 65.4, r: 1.6, fill: '#f4c452' }),
    h('circle', { key: 'gift-left-bow-b', cx: 12.4, cy: 65.4, r: 1.6, fill: '#f4c452' }),
    h('rect', { key: 'gift-right', x: 38, y: 68, width: 13.5, height: 8, rx: 1.6, fill: '#f0dfb8' }),
    h('rect', { key: 'gift-right-v', x: 43.85, y: 68, width: 1.9, height: 8, fill: '#d9414a' }),
    h('rect', { key: 'gift-right-h', x: 38, y: 71.2, width: 13.5, height: 1.7, fill: '#d9414a' }),
    ...TREE_BAUBLES.map((b, i) => h('circle', {
      key: `bauble${i}`,
      className: 'sce-xmas-bauble',
      cx: b.x, cy: b.y, r: b.r, fill: b.fill,
      style: { '--sce-delay': b.delay },
    })),
    h('polygon', {
      key: 'star',
      className: 'sce-xmas-tree-star',
      points: '28 0 29.65 4.23 34.18 4.49 30.66 7.37 31.82 11.76 28 9.3 24.18 11.76 25.34 7.37 21.82 4.49 26.35 4.23',
      fill: 'url(#sce-xmas-tree-star)',
    }),
  )
}

// A cute Santa standing beside the tree: floppy red hat with a white fur brim
// and pom-pom, rosy face with dark eyes and a round nose, white moustache and
// beard, red suit with fur cuffs and hem, black belt with gold buckle, black
// boots and red mittens.
function santa() {
  return h(
    'svg',
    {
      key: 'sce-xmas-santa', className: 'sce-xmas-santa', viewBox: '0 0 44 58',
      'aria-hidden': 'true',
    },
    h(
      'defs',
      null,
      h(
        'linearGradient',
        { id: 'sce-xmas-santa-red', x1: 0, y1: 0, x2: 0, y2: 1 },
        h('stop', { offset: '0%', stopColor: '#f25a5e' }),
        h('stop', { offset: '100%', stopColor: '#c62d36' }),
      ),
      h(
        'linearGradient',
        { id: 'sce-xmas-santa-fur', x1: 0, y1: 0, x2: 0, y2: 1 },
        h('stop', { offset: '0%', stopColor: '#ffffff' }),
        h('stop', { offset: '100%', stopColor: '#e3e7ee' }),
      ),
      h(
        'linearGradient',
        { id: 'sce-xmas-santa-skin', x1: 0, y1: 0, x2: 0, y2: 1 },
        h('stop', { offset: '0%', stopColor: '#ffd9b8' }),
        h('stop', { offset: '100%', stopColor: '#f2b88d' }),
      ),
      h(
        'radialGradient',
        { id: 'sce-xmas-santa-nose', cx: '38%', cy: '32%', r: '70%' },
        h('stop', { offset: '0%', stopColor: '#ffad96' }),
        h('stop', { offset: '100%', stopColor: '#e56350' }),
      ),
      h(
        'linearGradient',
        { id: 'sce-xmas-santa-gold', x1: 0, y1: 0, x2: 0, y2: 1 },
        h('stop', { offset: '0%', stopColor: '#ffe08a' }),
        h('stop', { offset: '100%', stopColor: '#dca43a' }),
      ),
    ),
    h('rect', { key: 'boot-left', x: 11.5, y: 51.5, width: 9.5, height: 6.5, rx: 2.4, fill: '#26211e' }),
    h('rect', { key: 'boot-right', x: 23, y: 51.5, width: 9.5, height: 6.5, rx: 2.4, fill: '#26211e' }),
    h('path', {
      key: 'arm-left', d: 'M13 38.5 L7 45',
      stroke: 'url(#sce-xmas-santa-red)', strokeWidth: 5.6, strokeLinecap: 'round', fill: 'none',
    }),
    h('path', {
      key: 'arm-right', d: 'M31 38.5 L37 45',
      stroke: 'url(#sce-xmas-santa-red)', strokeWidth: 5.6, strokeLinecap: 'round', fill: 'none',
    }),
    h('circle', { key: 'cuff-left', cx: 7.2, cy: 44.9, r: 3.2, fill: 'url(#sce-xmas-santa-fur)' }),
    h('circle', { key: 'cuff-right', cx: 36.8, cy: 44.9, r: 3.2, fill: 'url(#sce-xmas-santa-fur)' }),
    h('circle', { key: 'mitten-left', cx: 4.8, cy: 46.8, r: 2.7, fill: '#b92b34' }),
    h('circle', { key: 'mitten-right', cx: 39.2, cy: 46.8, r: 2.7, fill: '#b92b34' }),
    h('path', {
      key: 'coat',
      d: 'M14 34 L30 34 C33.8 38.5 35 45 35 53.5 L9 53.5 C9 45 10.2 38.5 14 34 Z',
      fill: 'url(#sce-xmas-santa-red)',
    }),
    h('rect', { key: 'belt', x: 9.2, y: 45, width: 25.6, height: 4.6, fill: '#2b2523' }),
    h('rect', { key: 'buckle', x: 18.8, y: 44.2, width: 6.4, height: 5.2, rx: 1.4, fill: 'url(#sce-xmas-santa-gold)' }),
    h('rect', { key: 'buckle-hole', x: 20.75, y: 45.9, width: 2.5, height: 2.2, rx: 0.6, fill: '#2b2523' }),
    h('rect', { key: 'hem', x: 8, y: 49.8, width: 28, height: 4.6, rx: 2.3, fill: 'url(#sce-xmas-santa-fur)' }),
    h('ellipse', { key: 'face', cx: 22, cy: 27, rx: 10, ry: 8.6, fill: 'url(#sce-xmas-santa-skin)' }),
    h('circle', { key: 'cheek-left', cx: 15.2, cy: 28.8, r: 1.8, fill: '#f08d7e', opacity: 0.6 }),
    h('circle', { key: 'cheek-right', cx: 28.8, cy: 28.8, r: 1.8, fill: '#f08d7e', opacity: 0.6 }),
    h('circle', { key: 'eye-left', cx: 17.6, cy: 26.4, r: 1.45, fill: '#2a211d' }),
    h('circle', { key: 'eye-right', cx: 26.4, cy: 26.4, r: 1.45, fill: '#2a211d' }),
    h('path', {
      key: 'brow-left', d: 'M15.5 24.1 Q17.6 23 19.7 24',
      stroke: '#f7f4ee', strokeWidth: 1.3, strokeLinecap: 'round', fill: 'none',
    }),
    h('path', {
      key: 'brow-right', d: 'M24.3 24 Q26.4 23 28.5 24.1',
      stroke: '#f7f4ee', strokeWidth: 1.3, strokeLinecap: 'round', fill: 'none',
    }),
    h('path', {
      key: 'beard',
      d: 'M11.6 25.2 C8.4 29.8 8.6 35.2 11.8 39.2 C14.6 42.2 18.3 43.4 22 43.4 C25.7 43.4 29.4 42.2 32.2 39.2 C35.4 35.2 35.6 29.8 32.4 25.2 C31.4 29.4 27.5 32.4 22 32.4 C16.5 32.4 12.6 29.4 11.6 25.2 Z',
      fill: 'url(#sce-xmas-santa-fur)',
    }),
    h('path', {
      key: 'moustache',
      d: 'M22 32.2 C19.4 30.6 15.8 30.9 13.2 33.1 C15.3 35.3 18.5 35.3 22 33.9 C25.5 35.3 28.7 35.3 30.8 33.1 C28.2 30.9 24.6 30.6 22 32.2 Z',
      fill: '#fffdf7', stroke: '#cdd6e4', strokeWidth: 0.6, strokeLinejoin: 'round',
    }),
    h('circle', { key: 'nose', cx: 22, cy: 29.6, r: 2.35, fill: 'url(#sce-xmas-santa-nose)' }),
    h('circle', { key: 'nose-shine', cx: 21.2, cy: 28.8, r: 0.75, fill: '#ffffff', opacity: 0.6 }),
    h('path', {
      key: 'hat',
      d: 'M8.5 20 C10.5 11.5 17 4.5 26.5 4.5 C30.5 4.5 33 5.5 35 8 C32.5 8.5 30.5 10.5 29.5 13.5 C28.5 16.5 31.5 19 35.5 20 Z',
      fill: 'url(#sce-xmas-santa-red)',
    }),
    h('rect', { key: 'brim', x: 7.5, y: 16.5, width: 29, height: 6.4, rx: 3.2, fill: 'url(#sce-xmas-santa-fur)' }),
    h('circle', { key: 'pompom', cx: 35.4, cy: 7.6, r: 4.5, fill: 'url(#sce-xmas-santa-fur)' }),
  )
}

function ornaments() {
  const rnd = seededRandom(0x0c0a5)
  return ORNAMENT_SLOTS.map((slot, i) => {
    const duration = range(rnd, 2.8, 4.8, 2)
    return h('i', {
      key: `o${i}`,
      className: 'sce-xmas-ornament',
      style: {
        '--sce-x': `${range(rnd, slot - 1.2, slot + 1.2, 1)}%`,
        '--sce-len': `${range(rnd, 5, 21, 1)}px`,
        '--sce-size': `${range(rnd, 8, 13.5, 1)}px`,
        '--sce-tone': ORNAMENT_TONES[i % ORNAMENT_TONES.length],
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
      },
    })
  })
}

function sparkles() {
  return particles('sce-xmas-spark', 11, 0x5fa4c1e, rnd => {
    const duration = range(rnd, 1.8, 3.6, 2)
    return {
      '--sce-x': `${range(rnd, 2, 98, 1)}%`,
      '--sce-y': `${range(rnd, 5, 80, 1)}%`,
      '--sce-size': `${range(rnd, 5, 9.5, 1)}px`,
      '--sce-dur': `${duration}s`,
      '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
    }
  })
}

// Soft snow fills the sky, every fifth flake tinted gold, while a few slow
// four-point stars tumble down between them.
function snowfall() {
  const rnd = seededRandom(0xc4a5)
  const flakes = Array.from({ length: 40 }, (_, i) => {
    const duration = range(rnd, 8, 18, 2)
    return h('i', {
      key: `f${i}`,
      className: 'sce-xmas-flake',
      style: {
        '--sce-x': `${range(rnd, 0, 100, 1)}%`,
        '--sce-size': `${range(rnd, 0.8, 3.4, 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
        '--sce-drift': `${range(rnd, -18, 18, 1)}px`,
        '--sce-o': String(range(rnd, 0.3, 0.85, 2)),
        '--sce-tint': i % 5 === 0 ? 'var(--sce-xmas-gold)' : 'var(--sce-xmas-snow)',
      },
    })
  })
  const stars = Array.from({ length: 10 }, (_, i) => {
    const duration = range(rnd, 9, 16, 2)
    return h('i', {
      key: `s${i}`,
      className: 'sce-xmas-starfall',
      style: {
        '--sce-x': `${range(rnd, 2, 98, 1)}%`,
        '--sce-size': `${range(rnd, 3.5, 6.5, 1)}px`,
        '--sce-dur': `${duration}s`,
        '--sce-delay': `-${range(rnd, 0, duration, 2)}s`,
        '--sce-drift': `${range(rnd, -20, 20, 1)}px`,
        '--sce-o': String(range(rnd, 0.45, 0.9, 2)),
      },
    })
  })
  return [...flakes, ...stars]
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    // The zero-height wrapper shares the crest's coordinate system, so the
    // tree and Santa with bottom: 0 stand right on the card's top edge.
    const edge = h(
      'div',
      { key: 'sce-xmas-edge', className: 'sce-xmas-edge', 'aria-hidden': 'true' },
      h(
        'svg',
        {
          key: 'sce-crest', className: 'sce-crest', viewBox: '0 0 1000 14',
          preserveAspectRatio: 'none', 'aria-hidden': 'true',
        },
        h('path', { d: crestPath() }),
      ),
      tree(),
      santa(),
    )
    return { css: snowCss + css, edge, content: [createFrost(), ornaments(), sparkles()] }
  },
  createSky() {
    return { css: flakesCss + css, content: snowfall() }
  },
}
