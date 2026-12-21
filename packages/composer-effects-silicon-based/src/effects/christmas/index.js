import React from 'react'
import { round, seededRandom } from '../particles.js'
import holidayCss from '../holiday.css'
import css from './christmas.css'

const h = React.createElement

// A low drift along the top edge that tapers into both corners. heightAt
// gives the drift's height above the edge at x, in ridge units (0–1000).
function ridge() {
  const rnd = seededRandom(0xc0ffee)
  const spans = []
  let d = 'M0 14'
  let y = 14
  for (let x = 0; x < 1000; x += 20) {
    const taper = Math.min(1, (x + 20) / 80, (980 - x) / 80)
    const next = 14 - (2 + rnd() * 7) * taper
    d += `Q${x} ${round(y, 1)} ${x + 10} ${round((y + next) / 2, 1)}`
    spans.push([x, y, next])
    y = next
  }
  // Each span is a quadratic from (x, y) with its control point straight
  // above the start, so x grows with t squared and y is linear in t squared.
  const heightAt = x => {
    const [x0, y0, next] = spans[Math.min(spans.length - 1, Math.max(0, Math.floor(x / 20)))]
    const t = Math.min(1, Math.max(0, (x - x0) / 10))
    return 14 - (y0 + (next - y0) / 2 * t)
  }
  return { d: `${d}L1000 14`, heightAt }
}

// A four-point star centred on (x, y).
function star(x, y, r) {
  const k = r * 0.32
  return `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`
}

// A string of lights resting on the drift. The bright phase travels along it
// from left to right.
const LIGHTS = 18
const BULBS = ['warm', 'warm', 'red', 'warm', 'warm', 'green']

function lights(heightAt) {
  return Array.from({ length: LIGHTS }, (_, i) => {
    const k = 0.04 + (0.92 * i) / (LIGHTS - 1)
    return h('i', {
      key: `light${i}`, className: 'sce-xmas-light',
      style: {
        '--sce-k': String(round(k, 4)),
        '--sce-y': `${round(heightAt(k * 1000), 1)}px`,
        '--sce-bulb': `var(--sce-bulb-${BULBS[i % BULBS.length]})`,
        '--sce-delay': `${round(-i * 0.2, 2)}s`,
      },
    })
  })
}

// Three bough tiers with a shaded right half, snow on the tips, four lights
// and a star with a soft halo.
const TIERS = [
  {
    bough: 'M16 17L29 38Q25.5 35.5 23 38.5Q19.5 36 16 38.5Q12.5 36 9 38.5Q6.5 35.5 3 38Z',
    shade: 'M16 17L29 38Q25.5 35.5 23 38.5Q19.5 36 16 38.5Z',
  },
  {
    bough: 'M16 8.5L25.5 27Q22.5 25 20.5 27.5Q18 25.5 16 27.5Q14 25.5 11.5 27.5Q9.5 25 6.5 27Z',
    shade: 'M16 8.5L25.5 27Q22.5 25 20.5 27.5Q18 25.5 16 27.5Z',
  },
  {
    bough: 'M16 3L22 16.5Q19.8 15 18 17Q17 15.8 16 17Q15 15.8 14 17Q12.2 15 10 16.5Z',
    shade: 'M16 3L22 16.5Q19.8 15 18 17Q17 15.8 16 17Z',
  },
]
const TIPS = [[3.6, 37.7], [28.4, 37.7], [7.1, 26.8], [24.9, 26.8], [10.5, 16.3], [21.5, 16.3]]
const TREE_LIGHTS = [[11.5, 31.5, 0], [20.5, 33, -0.9], [13.5, 22, -1.8], [18.5, 12.5, -2.7]]

function fir() {
  return h(
    'svg',
    { key: 'fir', className: 'sce-figure sce-xmas-fir', viewBox: '0 0 32 46', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'radialGradient',
        { id: 'sce-xmas-halo' },
        h('stop', { className: 'halo-core', offset: 0 }),
        h('stop', { className: 'halo-edge', offset: 1 }),
      ),
      h(
        'radialGradient',
        { id: 'sce-xmas-bulb' },
        h('stop', { className: 'bulb-core', offset: 0 }),
        h('stop', { className: 'bulb-core', offset: 0.4 }),
        h('stop', { className: 'bulb-edge', offset: 1 }),
      ),
    ),
    h('circle', { className: 'halo', cx: 16, cy: 4.6, r: 9 }),
    h('rect', { className: 'trunk', x: 14.2, y: 37, width: 3.6, height: 7, rx: 1 }),
    TIERS.flatMap(({ bough, shade }, i) => [
      h('path', { key: `bough${i}`, className: 'bough', d: bough }),
      h('path', { key: `shade${i}`, className: 'shade', d: shade }),
    ]),
    h('path', { className: 'tip', d: TIPS.map(([x, y]) => `M${x - 1.5} ${y}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0Z`).join('') }),
    TREE_LIGHTS.map(([x, y, delay], i) => h('circle', {
      key: `bulb${i}`, className: 'bulb', cx: x, cy: y, r: 2.3, fill: 'url(#sce-xmas-bulb)',
      style: { '--sce-delay': `${delay}s` },
    })),
    h('path', { className: 'star', d: star(16, 4.6, 4.4) }),
  )
}

// A bell coat with a belt and a fur hem, a face with eyes and a nose, a beard
// and a hat with a fur brim and pom-pom.
function santa() {
  return h(
    'svg',
    { key: 'santa', className: 'sce-figure sce-xmas-santa', viewBox: '0 0 28 34', 'aria-hidden': 'true' },
    h('path', { className: 'coat', d: 'M9.5 20H18.5Q22.5 25.5 22.5 31.5H5.5Q5.5 25.5 9.5 20Z' }),
    h('rect', { className: 'belt', x: 6, y: 25.2, width: 16, height: 2, rx: 1 }),
    h('rect', { className: 'buckle', x: 12.4, y: 24.6, width: 3.2, height: 3.2, rx: 0.8 }),
    h('rect', { className: 'fur', x: 4.6, y: 29.6, width: 18.8, height: 3.4, rx: 1.7 }),
    h('circle', { className: 'skin', cx: 14, cy: 14.2, r: 5.4 }),
    h('path', { className: 'fur', d: 'M8.4 14.6Q8.8 22 14 22.8Q19.2 22 19.6 14.6Q14 18 8.4 14.6Z' }),
    h('circle', { className: 'eye', cx: 11.9, cy: 13.2, r: 0.6 }),
    h('circle', { className: 'eye', cx: 16.1, cy: 13.2, r: 0.6 }),
    h('circle', { className: 'nose', cx: 14, cy: 15, r: 0.9 }),
    h('path', { className: 'coat', d: 'M8 11.2Q9 3.4 17.2 3.2Q21.6 3.2 23.4 7.4Q20 7.2 19.6 9.8Q19.4 11 19.8 11.2Z' }),
    h('rect', { className: 'fur', x: 7, y: 9.4, width: 14, height: 3.6, rx: 1.8 }),
    h('circle', { className: 'fur', cx: 23.6, cy: 7.8, r: 2.3 }),
  )
}

// Slow snow in three depths; every tenth flake is a soft, near, out-of-focus
// one and every fifth of the rest carries the warm tone.
function snowfall() {
  const rnd = seededRandom(0x5c2)
  return Array.from({ length: 30 }, (_, key) => {
    const soft = key % 10 === 9
    const duration = soft ? 7 + rnd() * 4 : 10 + rnd() * 12
    const flake = {
      '--sce-x': `${round(rnd() * 100, 1)}%`,
      '--sce-size': `${round(soft ? 5 + rnd() * 3.5 : 0.8 + rnd() ** 2 * 2.4, 1)}px`,
      '--sce-dur': `${round(duration, 2)}s`,
      '--sce-delay': `-${round(rnd() * duration, 2)}s`,
      '--sce-drift': `${round((rnd() - 0.5) * (soft ? 40 : 26), 1)}px`,
      '--sce-o': String(round(soft ? 0.16 + rnd() * 0.14 : 0.3 + rnd() * 0.55, 2)),
    }
    if (!soft && key % 5 === 4) flake['--sce-tint'] = 'var(--sce-gold)'
    return h('i', {
      key: `flake${key}`,
      className: soft ? 'sce-fall sce-xmas-flake sce-xmas-flake-soft' : 'sce-fall sce-xmas-flake',
      style: flake,
    })
  })
}

export default {
  id: 'christmas',
  label: { en: 'Christmas', zh: '圣诞节' },
  holiday: true,
  createOverlay() {
    const { d } = ridge()
    const edge = h(
      'svg',
      {
        key: 'ridge', className: 'sce-ridge sce-xmas-ridge', viewBox: '0 0 1000 14',
        preserveAspectRatio: 'none', 'aria-hidden': 'true',
      },
      h('path', { d }),
      h('path', { className: 'sce-glint', d, pathLength: 1000 }),
    )
    return { css: holidayCss + css, edge, content: null }
  },
  createSky() {
    const scene = h('div', { key: 'scene', className: 'sce-edge', 'aria-hidden': 'true' }, santa(), fir())
    return { css: holidayCss + css, content: [...lights(ridge().heightAt), scene, ...snowfall()] }
  },
}
