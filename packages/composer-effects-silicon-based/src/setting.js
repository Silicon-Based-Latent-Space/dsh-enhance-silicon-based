import { allEffects, effects } from './effects/registry.js'
import { readComposerEffect, subscribeComposerEffect, writeComposerEffect } from './preference.js'

export function environmentSettings(t) {
  // Keep effect renderers out of the settings service and snapshots stable.
  const snapshots = new Map(allEffects.map(({ id }) => [id, { environment: id }]))
  return {
    store: { subscribe: subscribeComposerEffect, getSnapshot: () => snapshots.get(readComposerEffect().id) },
    rows: [{
      field: 'environment', label: () => t('label'),
      hint: ({ reducedMotion }) => t(reducedMotion ? 'reduced' : 'description'),
      onChange: writeComposerEffect,
      options: effects.map(({ id }) => ({ id, label: () => t(`option.${id}`) })),
    }],
  }
}
