/**
 * Turn the browser-local appearance into CSS for the host's workspace rows.
 *
 * DSH's workspace browser marks each row with
 * `data-row-key="workspace:<workspaceId>"` (the same key its own drag and drop
 * uses). The decorator relies on that stable attribute, not on generated
 * class names; if a future host drops the attribute the decoration stops
 * applying and the native sidebar keeps working.
 */
import { DEFAULT_ICON_ID, iconDef } from './icon-ids.js'

function cssAttribute(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/** Encode a product-icon SVG as a mask that inherits the chosen color. */
export function svgMaskDataUrl(svg) {
  if (typeof svg !== 'string' || svg === '') return null
  const opaque = svg.replaceAll('currentColor', '#000000')
  return `url("data:image/svg+xml,${encodeURIComponent(opaque)}")`
}

/**
 * @param {object} input
 * @param {Record<string, {icon: string|null, color: string|null, folders: readonly string[]}>} input.meta
 * @param {{ items?: readonly { workspaceId: string }[] } | undefined} input.workspaces
 * @param {(glyph: string) => string | null} input.maskFor
 * @returns {string} rules, or an empty string when no workspace is decorated
 */
export function buildDecorationCss({ meta, workspaces, maskFor }) {
  const items = workspaces?.items ?? []
  if (!meta || items.length === 0) return ''
  const rules = []
  for (const workspace of items) {
    const entry = meta[workspace.workspaceId]
    if (!entry || (entry.icon === null && entry.color === null)) continue
    const key = `workspace:${cssAttribute(workspace.workspaceId)}`
    const color = entry.color === null ? '' : `--wsed-color:${entry.color};`
    const icon = entry.icon ?? DEFAULT_ICON_ID
    if (icon === DEFAULT_ICON_ID) {
      // Keep the host's two-state folder and its active blue: only recolor it.
      rules.push(`[data-row-key="${key}"] > span:first-child{${color}color:var(--wsed-color,var(--dsw-alias-label-tertiary))}`)
      continue
    }
    const mask = maskFor(iconDef(icon).glyph)
    if (typeof mask !== 'string' || mask === '') continue
    rules.push(`[data-row-key="${key}"] > span:first-child{${color}--wsed-mask:${mask}}`)
    rules.push(`[data-row-key="${key}"] > span:first-child>svg{display:none}`)
    rules.push(
      `[data-row-key="${key}"] > span:first-child::before{content:"";display:block;width:16px;height:16px;`
      + 'background-color:var(--wsed-color,var(--dsw-alias-label-tertiary));'
      + '-webkit-mask:var(--wsed-mask) center/16px 16px no-repeat;'
      + 'mask:var(--wsed-mask) center/16px 16px no-repeat}',
    )
  }
  return rules.join('\n')
}
