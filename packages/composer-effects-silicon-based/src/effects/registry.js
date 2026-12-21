import snowFrost from './snow-frost/index.js'
import rain from './rain/index.js'
import christmas from './christmas/index.js'
import springFestival from './spring-festival/index.js'

// One atmosphere per directory: each imports its own CSS and exports a
// definition from index.js. Shared plumbing (particles, holiday.css, this
// registry) stays at the effects root. Registration order is the order in
// Settings. Each layer factory returns { css, content } and an overlay can
// also put an edge outside the clipped card. Holiday atmospheres stay out of
// the options so users cannot switch to them, while their ids still resolve
// for a temporary development preview.
const definitions = [
  { id: 'off', label: { en: 'Off', zh: '关闭' } },
  snowFrost,
  rain,
  christmas,
  springFestival,
]

// Slots can mount independently. Build a layer only on its first render and
// keep its seeded React elements across changes of selection and session.
function lazyLayer(create) {
  if (!create) return () => null
  let layer
  return () => (layer ??= create())
}

const registry = new Map()
const selectable = new Map()
for (const { id, label, holiday, createOverlay, createSky } of definitions) {
  if (registry.has(id)) throw new Error(`Duplicate composer effect: ${id}`)
  const effect = { id, label, overlay: lazyLayer(createOverlay), sky: lazyLayer(createSky) }
  registry.set(id, effect)
  if (!holiday) selectable.set(id, effect)
}

// Settings and locale only offer the atmospheres a user can pick.
export const effects = Array.from(selectable.values())

// Snapshots and previews can refer to every atmosphere.
export const allEffects = Array.from(registry.values())

// Stable references also serve as useSyncExternalStore snapshots.
export function resolveEffect(id) {
  return registry.get(id) ?? registry.get(snowFrost.id)
}

// The durable preference only ever holds an atmosphere the user can pick, so
// a temporary holiday preview is never written to it.
export function resolveSelectable(id) {
  return selectable.get(id) ?? registry.get(snowFrost.id)
}
