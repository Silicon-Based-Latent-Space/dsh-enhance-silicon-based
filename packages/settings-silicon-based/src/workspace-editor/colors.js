/**
 * Workspace accent palette. These literal colors are user content chosen in
 * the picker, not theme chrome: every surrounding surface, border, focus ring
 * and text color still comes from the host's --dsw-alias-* tokens.
 *
 * `null` means "follow the system": the native folder keeps its tertiary
 * color and its blue active state.
 */
export const COLORS = Object.freeze([
  '#3fb950',
  '#56d364',
  '#2f81f7',
  '#d29922',
  '#f85149',
  '#db61a2',
  '#a371f7',
  '#e3b341',
  '#f0883e',
  '#39c5cf',
  '#58a6ff',
  '#8b949e',
  '#6e7681',
  '#b392f0',
])

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i

/** @param {unknown} value @returns {boolean} */
export function isColor(value) {
  return typeof value === 'string' && COLOR_PATTERN.test(value)
}

/** @param {unknown} value @returns {string | null} */
export function normalizeColor(value) {
  return isColor(value) ? value.toLowerCase() : null
}
