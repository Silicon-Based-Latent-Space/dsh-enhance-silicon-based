import { configureOpenUiRenderers, openUiRenderers as layoutRenderers } from './components.js'
import { openUiInteractiveRenderers } from './interactive-renderers.js'
import { openUiDataRenderers } from './data-renderers.js'
import { openUiDrawingRenderers } from './drawing-renderers.js'

export const openUiRenderers = Object.freeze({
  ...layoutRenderers, ...openUiInteractiveRenderers, ...openUiDataRenderers, ...openUiDrawingRenderers,
})

export const OPENUI_IMPLEMENTED_COMPONENTS = Object.freeze(Object.keys(openUiRenderers))

configureOpenUiRenderers(openUiRenderers)
