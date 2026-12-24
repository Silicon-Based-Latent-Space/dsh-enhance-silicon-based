import React from 'react'
import { ModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import { MODEL_DICTIONARIES } from './locale.js'
import { pickerPreferences, setShowModelIcons } from './preferences.js'
import { TeamModeButton } from './TeamModeButton.js'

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
 *
 * The optional official Agent teamwork entry (`id: 'agent-team'` in
 * `conversation.input.model.options`) is promoted to an icon switch in
 * `conversation.input.right` directly left of the prompt-optimizer wand.
 * When the optional team bundle is not active (`remote.agentTeams`
 * unavailable), neither the icon nor the menu row exists.
 * ------------------------------------------------------------------ */
const MODEL_NS = 'model-picker-silicon-based'
const OPTIONS_SLOT = 'conversation.input.model.options'
const TEAM_ID = 'agent-team'

function optionIdsExcept(ctx, excludedId) {
  if (typeof ctx.slots.entriesOfSlot !== 'function') return undefined
  const ids = []
  const seen = new Set()
  for (const entry of ctx.slots.entriesOfSlot(OPTIONS_SLOT)) {
    const id = entry.options?.id
    if (typeof id !== 'string' || id === excludedId || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

function createModelSeat(ctx) {
  const subscribe = callback => typeof ctx.slots.subscribe === 'function'
    ? ctx.slots.subscribe(OPTIONS_SLOT, callback) : () => {}
  const getVersion = () => typeof ctx.slots.getVersion === 'function'
    ? ctx.slots.getVersion(OPTIONS_SLOT) : 0
  return function ModelSeat(props) {
    React.useSyncExternalStore(subscribe, getVersion)
    const optionsIds = optionIdsExcept(ctx, TEAM_ID)
    return props.available ? h(ModelPicker, { ...props, optionsIds, key: props.sessionId }) : null
  }
}

function registerTeamToolbarButton(ctx) {
  ctx.inject(['remote', 'remote.agentTeams'], scope => {
    const selectTeamMode = async (sessionId, enabled) => {
      const response = await scope.remote.agentTeams.setEnabled(sessionId, enabled)
      return response?.ok ? null : response?.error?.message ?? String(response?.error ?? 'unknown')
    }
    const tTeam = scope.locale.bind('agent-team')
    scope.effect(() => scope.slots.inject('conversation.input.right', () => scope.slots.register({
      name: 'conversation.input.right', id: `${MODEL_NS}:${TEAM_ID}`, order: 15, locale: MODEL_NS,
    }, props => h(TeamModeButton, {
      ...props,
      selectTeamMode: enabled => selectTeamMode(props.sessionId, enabled),
      tTeam,
    }))), `${MODEL_NS}: agent-team toolbar switch`)
  })
}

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
      // Keep the shipped selector's child slots declared so other menu
      // contributions keep their slot tree when this picker shadows the seat.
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
    }, createModelSeat(pctx)))
    registerTeamToolbarButton(pctx)
  },
}
