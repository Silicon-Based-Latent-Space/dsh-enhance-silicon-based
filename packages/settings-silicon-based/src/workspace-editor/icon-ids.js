/**
 * Workspace icon identities. The glyph names are the official
 * ui-primitives artwork keys, so the picker and the sidebar mask show the
 * same product set the rest of DSH uses.
 *
 * The first entry is the native folder icon: choosing it stores no icon and
 * keeps the host's own folder (including its expanded and active states).
 */
export const DEFAULT_ICON_ID = 'folder'

export const ICON_DEFS = Object.freeze([
  { id: 'folder', glyph: 'folder-close' },
  { id: 'code', glyph: 'code-outline' },
  { id: 'terminal', glyph: 'terminal-outline' },
  { id: 'database', glyph: 'database-outline' },
  { id: 'globe', glyph: 'globe-outline' },
  { id: 'layers', glyph: 'layers-outline' },
  { id: 'plan', glyph: 'plan-outline' },
  { id: 'skill', glyph: 'skill-outline' },
  { id: 'sparkle', glyph: 'sparkle' },
  { id: 'gauge', glyph: 'gauge-outline' },
  { id: 'hub', glyph: 'hub-outline' },
  { id: 'tree', glyph: 'workspace-tree-outline' },
  { id: 'shield', glyph: 'shield-outline' },
  { id: 'plugin', glyph: 'cordis-plugin-outline' },
  { id: 'personalization', glyph: 'personalization-outline' },
])

const ICON_IDS = new Set(ICON_DEFS.map(def => def.id))

/** @param {unknown} value @returns {boolean} */
export function isIconId(value) {
  return typeof value === 'string' && ICON_IDS.has(value)
}

/** @param {string | null | undefined} id @returns {{ id: string, glyph: string }} */
export function iconDef(id) {
  return ICON_DEFS.find(def => def.id === id) ?? ICON_DEFS[0]
}
