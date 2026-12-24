import React from 'react'

const h = React.createElement

// The right-to-left drift stays active at maximum effort, independently
// of the one-shot ripple and the two gradient passes.
const EFFORT_PARTICLES = [
  { x: 9, y: 34, opacity: 0.5, duration: 0.8, delay: 0 },
  { x: 15, y: 62, opacity: 0.35, duration: 0.95, delay: 0.2 },
  { x: 22, y: 24, opacity: 0.3, duration: 1.15, delay: 0.5 },
  { x: 30, y: 72, opacity: 0.45, duration: 0.85, delay: 0.1 },
  { x: 36, y: 42, opacity: 0.28, duration: 1.05, delay: 0.7 },
  { x: 43, y: 58, opacity: 0.4, duration: 0.75, delay: 0.35 },
  { x: 49, y: 30, opacity: 0.5, duration: 0.9, delay: 0.15 },
  { x: 55, y: 68, opacity: 0.26, duration: 1.2, delay: 0.65 },
  { x: 61, y: 46, opacity: 0.42, duration: 0.8, delay: 0.3 },
  { x: 67, y: 26, opacity: 0.3, duration: 1.05, delay: 0.8 },
  { x: 72, y: 64, opacity: 0.36, duration: 0.85, delay: 0.05 },
  { x: 78, y: 40, opacity: 0.28, duration: 1.1, delay: 0.45 },
  { x: 84, y: 70, opacity: 0.4, duration: 0.8, delay: 0.25 },
  { x: 89, y: 30, opacity: 0.26, duration: 1.0, delay: 0.6 },
  { x: 94, y: 56, opacity: 0.34, duration: 1.05, delay: 0.35 },
]

/**
 * Diameter of one particle, shrinking toward the left of the track.
 * @param {number} x - the seed's horizontal position, in percent of the track.
 * @returns {number} diameter in px: 2.4px at the far left, 6.6px at the right.
 */
const effortParticleSize = (x) => Math.round((2.4 + 4.2 * (x / 100)) * 100) / 100

export function EffortParticles() {
  return h(
    'div',
    { className: 'lmp-effort-particles', 'aria-hidden': 'true' },
    EFFORT_PARTICLES.map((seed, index) => h('span', {
      key: `particle:${index}`,
      className: 'lmp-effort-particle',
      style: {
        '--lmp-x': `${seed.x}%`,
        '--lmp-y': `${seed.y}%`,
        '--lmp-size': `${effortParticleSize(seed.x)}px`,
        '--lmp-opacity': String(seed.opacity),
        '--lmp-duration': `${seed.duration}s`,
        '--lmp-delay': `${-seed.delay}s`,
      },
    })),
  )
}
