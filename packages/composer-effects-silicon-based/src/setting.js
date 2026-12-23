import { effects } from './effects/registry.js'
import { isHolidayShowing, readComposerEffect, subscribeComposerEffect, writeComposerEffect } from './preference.js'

export function environmentSettings(t) {
  // Keep effect renderers out of the settings service and snapshots stable.
  const snapshots = new Map()
  const snapshotFor = (id, seasonal) => {
    const key = `${id}:${seasonal}`
    if (!snapshots.has(key)) snapshots.set(key, { environment: id })
    return snapshots.get(key)
  }
  return {
    store: {
      subscribe: subscribeComposerEffect,
      getSnapshot: () => snapshotFor(readComposerEffect().id, isHolidayShowing()),
    },
    rows: [{
      field: 'environment', label: () => t('label'),
      hint: ({ reducedMotion }) => t(reducedMotion ? 'reduced' : isHolidayShowing() ? 'seasonal' : 'description'),
      onChange: writeComposerEffect,
      options: effects.map(({ id }) => ({ id, label: () => t(`option.${id}`) })),
    }],
  }
}
