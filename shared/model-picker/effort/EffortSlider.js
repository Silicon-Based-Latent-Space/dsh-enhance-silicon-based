import React from 'react'
import { stepEffort } from '../keyboard.js'
import { EffortParticles } from './particles.js'

const h = React.createElement

// Reserve violet for the top stop and spread lower levels from green to
// blue. The extra provider-default stop has no specified intensity.
function effortColor(index, count) {
  if (index < 0) return 'var(--dsw-alias-label-secondary)'
  if (index === count - 1) return 'var(--lmp-violet)'
  const percent = count > 2 ? 100 * index / (count - 2) : 0
  return `color-mix(in oklch, var(--lmp-low), var(--lmp-blue) ${percent}%)`
}

export function EffortSlider({
  t, efforts, effortKey, nearestIndex, shownPos, hasDefaultStop, effortLabel, disabled,
  topLabel, isMaxLevel, playPeak, dragging, setDragging, previewEffort, snapEffort, cancelEffort, commitEffort,
}) {
  const effortMax = efforts.length - 1
  const offset = hasDefaultStop ? 1 : 0
  const effortFrac = effortMax > 0 ? shownPos / effortMax : 1
  // Fill to the thumb center while dragging, and cover the rounded ends
  // only at the exact endpoints.
  const fillWidth = effortFrac === 0 ? '0px' : effortFrac === 1 ? '100%'
    : `calc(var(--lmp-inset) + (100% - 2 * var(--lmp-inset)) * ${effortFrac})`

  // Keep the tinted container mounted. Only a new name animates, never
  // fractional pointer moves or the acknowledgement of a saved value.
  return h(
    'div',
    {
      className: 'lmp-effort',
      style: { '--lmp-tone': effortColor(nearestIndex - offset, efforts.length - offset) },
    },
    h(
      'div',
      { className: 'lmp-effort-head' },
      h('span', { className: 'lmp-effort-label' }, t('reasoning')),
      h(
        'span',
        { className: 'lmp-effort-value', title: effortLabel, 'data-max': topLabel ? '' : undefined },
        h('span', { className: 'lmp-effort-name', key: effortLabel, dir: 'auto' }, effortLabel),
        topLabel ? h('svg', {
          className: 'lmp-effort-spark', width: 12, height: 12, viewBox: '0 0 16 16',
          fill: 'currentColor', 'aria-hidden': true,
        }, h('path', {
          d: 'M6.5 2.5Q7.3 7.7 12.5 8.5Q7.3 9.3 6.5 14.5Q5.7 9.3 .5 8.5Q5.7 7.7 6.5 2.5Z '
            + 'M13 0Q13.3 2.7 16 3Q13.3 3.3 13 6Q12.7 3.3 10 3Q12.7 2.7 13 0Z',
        })) : null,
      ),
    ),
    h(
      'div',
      {
        className: 'lmp-effort-bar',
        'data-max': isMaxLevel ? '' : undefined,
        'data-peak': playPeak ? '' : undefined,
        'data-dragging': dragging ? '' : undefined,
        style: { '--lmp-frac': String(effortFrac), '--lmp-fill-width': fillWidth },
      },
      h('div', { className: 'lmp-effort-glow', 'aria-hidden': 'true' }),
      h('div', { className: 'lmp-effort-fill' }, isMaxLevel ? h(EffortParticles) : null),
      h(
        'div',
        { className: 'lmp-effort-dots', 'aria-hidden': 'true' },
        efforts.map((level, index) => h('span', {
          key: `dot:${level.id}`,
          className: 'lmp-effort-dot',
          'data-on': index <= nearestIndex ? '' : undefined,
          style: { left: `calc(var(--lmp-inset) + (100% - 2 * var(--lmp-inset)) * ${effortMax > 0 ? index / effortMax : 1})` },
        })),
      ),
      h('div', { className: 'lmp-effort-thumb' }),
      h('input', {
        key: effortKey,
        className: 'lmp-effort-input',
        type: 'range', min: 0, max: effortMax, step: 0.01, value: shownPos,
        disabled,
        'aria-label': t('reasoning'),
        'aria-valuetext': effortLabel,
        onChange: (event) => previewEffort(Number(event.target.value)),
        // Pointer capture keeps the gesture on the track: the browser
        // maps every move to a fractional value (the 36px thumb gives the
        // same 18px inset the fill and dots use), so the knob tracks the
        // cursor exactly and a release outside the bar still settles.
        onPointerDown: (event) => {
          if (disabled || event.button !== 0) return
          const target = event?.currentTarget
          if (target?.setPointerCapture !== undefined) target.setPointerCapture(event.pointerId)
          setDragging(true)
        },
        onPointerUp: snapEffort,
        onLostPointerCapture: snapEffort,
        onPointerCancel: cancelEffort,
        onBlur: snapEffort,
        onKeyDown: event => stepEffort(event, nearestIndex, effortMax, commitEffort),
      }),
    ),
  )
}
