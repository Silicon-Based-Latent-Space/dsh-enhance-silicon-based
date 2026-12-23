import React from 'react'
import { ICON_SYMBOLS } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { buildDecorationCss, svgMaskDataUrl } from './decoration-css.js'

const maskCache = new Map()

function maskFor(glyph) {
  if (maskCache.has(glyph)) return maskCache.get(glyph)
  const symbol = ICON_SYMBOLS?.[`dsw-icon-${glyph}-regular`]
  const mask = svgMaskDataUrl(symbol)
  maskCache.set(glyph, mask)
  return mask
}

/** Always-mounted style sheet that paints the chosen icon and accent on native workspace rows. */
export function WorkspaceRowDecorator({ meta, workspaces }) {
  const css = React.useMemo(
    () => buildDecorationCss({ meta, workspaces, maskFor }),
    [meta, workspaces],
  )
  if (css === '') return null
  return React.createElement('style', { 'data-workspace-editor-style': '' }, css)
}
