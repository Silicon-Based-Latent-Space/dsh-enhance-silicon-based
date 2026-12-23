import snowFrost from './snow-frost/index.js'
import rain from './rain/index.js'
import christmas from './christmas/index.js'

// One atmosphere per directory: each imports its own CSS and exports a
// definition from index.js. Shared plumbing (particles, holiday.css, this
// registry) stays at the effects root. Registration order is the order in
// Settings. Each layer factory returns { css, content } and an overlay can
// also put an edge outside the clipped card. Seasonal atmospheres stay out of
// the picker and appear automatically inside their month/day window.
const definitions = [
  { id: 'off', label: { en: 'Off', zh: '关闭' } },
  snowFrost,
  rain,
  christmas,
]

// Slots can mount independently. Build a layer only on its first render and
// keep its seeded React elements across changes of selection and session.
function lazyLayer(create) {
  if (!create) return () => null
  let layer
  return () => (layer ??= create())
}

const registry = new Map()
const picker = new Map()
const seasonal = new Map()
for (const { id, label, season, createOverlay, createSky } of definitions) {
  if (registry.has(id)) throw new Error(`Duplicate composer effect: ${id}`)
  const effect = { id, label, overlay: lazyLayer(createOverlay), sky: lazyLayer(createSky) }
  registry.set(id, effect)
  if (season) seasonal.set(effect, season)
  else picker.set(id, effect)
}

// Settings and locale only offer the atmospheres a user can pick.
export const effects = Array.from(picker.values())

// The durable preference only accepts an atmosphere from the picker, so a
// seasonal layer or a value saved before this change cannot be kept active.
export function resolveSelectable(id) {
  return picker.get(id) ?? picker.get(snowFrost.id)
}

// Stable references also serve as useSyncExternalStore snapshots. Layers can
// resolve the seasonal atmosphere for the active local date.
export function resolveEffect(id) {
  return registry.get(id) ?? registry.get(snowFrost.id)
}

export function seasonalEffect(date = new Date()) {
  for (const [effect, { month, from, through }] of seasonal) {
    if (date.getMonth() + 1 === month && date.getDate() >= from && date.getDate() <= through) {
      return effect
    }
  }
}
