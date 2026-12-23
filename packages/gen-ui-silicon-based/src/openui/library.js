import { createLibrary } from '@openuidev/react-lang'
import { OPENUI_BASELINE, OPENUI_COMPONENT_GROUPS, openUiComponents } from './catalog.js'

export const OPENUI_LIBRARY_VERSION = `${OPENUI_BASELINE.package}@${OPENUI_BASELINE.version}`

// Module-scoped singleton: the contract must be built once, never per render.
export const openUiLibrary = createLibrary({
  root: OPENUI_BASELINE.root,
  components: openUiComponents,
  componentGroups: OPENUI_COMPONENT_GROUPS,
})
