import snowFrost from './snow-frost/index.js'
import rain from './rain/index.js'
import christmas from './christmas/index.js'
import springFestival from './spring-festival/index.js'

// One atmosphere per directory: each imports its own CSS and exports a
// definition from index.js. Shared plumbing (particles, holiday.css, this
// registry) stays at the effects root. Registration order is the order in
// Settings. Each layer factory returns { css, content } and an overlay can
// also put an edge outside the clipped card. Nothing reads the clock: an
// atmosphere shows only while it is selected.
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
for (const { id, label, createOverlay, createSky } of definitions) {
  if (registry.has(id)) throw new Error(`Duplicate composer effect: ${id}`)
  registry.set(id, { id, label, overlay: lazyLayer(createOverlay), sky: lazyLayer(createSky) })
}

export const effects = Array.from(registry.values())

// Stable references also serve as useSyncExternalStore snapshots.
export function resolveEffect(id) {
  return registry.get(id) ?? registry.get(snowFrost.id)
}
