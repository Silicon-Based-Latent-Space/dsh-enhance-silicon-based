import React from 'react'
import { ModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import { MODEL_DICTIONARIES } from './locale.js'
import { pickerPreferences, setShowModelIcons } from './preferences.js'

const h = React.createElement

/* ------------------------------------------------------------------
 * Model picker — the model-picker-silicon-based client plugin.
 *
 * It replaces the composer model seat (`conversation.input.model`) by
 * registering at a lower priority than the shipped selector: a `single`
 * slot renders only its lowest-priority occupant, so this shadows the
 * shipped menu without touching host code (the documented
 * "shadows-shipped-ui" path). The panel is an anchored overlay — search on
 * top, a provider rail on the left, the model list on the right, and a
 * thinking-effort slider at the bottom — reading the SAME shared
 * `modelDirectories` state as the /model popup, so a switch made here shows
 * up there and vice versa.
 * ------------------------------------------------------------------ */
const MODEL_NS = 'model-picker-silicon-based'

/** The client plugin for this package: the model seat replacement. */
export default {
  name: MODEL_NS,
  inject: ['slots', 'locale', 'modelDirectories', 'sessions'],
  apply(pctx) {
    pctx.effect(
      () => pctx.locale.register(MODEL_NS, MODEL_DICTIONARIES),
      'model-picker-silicon-based: dictionaries',
    )
    pctx.inject(['siliconSettings'], child => {
      const t = pctx.locale.bind(MODEL_NS)
      child.effect(() => child.siliconSettings.registerGeneralSection({
        id: MODEL_NS, order: 20, title: () => t('settingsTitle'),
        store: pickerPreferences,
        rows: [{
          field: 'showModelIcons', label: () => t('showModelIcons'),
          hint: () => t('modelIconsHint'), onChange: setShowModelIcons,
        }],
      }))
    })
    pctx.slots.inject('conversation.input.model', () => pctx.slots.register({
      name: 'conversation.input.model',
      // Lower than the shipped selector's priority 0: a `single` slot
      // renders only its lowest-priority occupant, so ours replaces it
      // (the shipped one stays registered and returns if we unload).
      priority: -10,
      locale: MODEL_NS,
      // Declare the shipped selector's child slots so registrations targeting
      // the model menu (e.g. the agent-team toggle and pane) keep their slot
      // tree when this picker shadows the default seat. `renderSlot` is passed
      // to entry components via the standard slot kit and spread below.
      children: {
        'conversation.input.model.label': { kind: 'single', scope: 'session', inline: true },
        'conversation.input.model.options': { kind: 'list', scope: 'session' },
        'conversation.input.model.pane': { kind: 'keyed', scope: 'session' },
      },
      inject: (sessionId) => {
        const address = pctx.sessions.subagentAddress(sessionId)
        if (address !== undefined && address.mode !== 'continuable') return { available: false }
        const directory = pctx.modelDirectories.directoryFor(sessionId)
        return {
          available: true,
          directory: directory.store,
          // Catalog failures are exposed on the same store as /model.
          load: () => { directory.load().catch(() => undefined) },
          select: (selection) => directory.select(selection),
        }
      },
    }, props => props.available ? h(ModelPicker, { ...props, key: props.sessionId }) : null))
  },
}
