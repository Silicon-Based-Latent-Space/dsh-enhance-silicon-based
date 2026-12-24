import React from 'react'
import { ModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import { MODEL_DICTIONARIES } from './locale.js'
import { pickerPreferences, setShowModelIcons } from './preferences.js'
import { PluginSettings } from './plugin-settings.js'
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
const TEAM_ID = 'agent-team'

function createModelSeat() {
  return function ModelSeat(props) {
    // DSH 0.4 allows exactly one entry to declare a slot's child keys. The
    // shipped model selector already declares conversation.input.model.*;
    // a shadowing seat cannot redeclare them, so it renders no extra menu
    // slots. The one option that lived there, agent-team, is provided by this
    // plugin's own toolbar switch below.
    return props.available ? h(ModelPicker, {
      ...props, optionsIds: undefined, renderSlot: undefined, key: props.sessionId,
    }) : null
  }
}

function registerTeamToolbarButton(ctx) {
  ctx.inject(['remote', 'remote:agentTeams'], scope => {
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
    // This bundle's own Plugins page settings. DSH renders this slot on every
    // bundle page, so the contribution renders only for this package.
    pctx.slots.inject('plugins.bundle.settings', () => pctx.slots.register({
      name: 'plugins.bundle.settings',
      id: MODEL_NS,
      order: 10,
      locale: MODEL_NS,
      inject: () => ({
        preferences: pickerPreferences,
        setShowModelIcons,
      }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === MODEL_NS
      ? h(PluginSettings, props)
      : null))
    pctx.slots.inject('conversation.input.model', () => pctx.slots.register({
      name: 'conversation.input.model',
      // Lower than the shipped selector's priority 0: a `single` slot
      // renders only its lowest-priority occupant, so ours replaces it
      // (the shipped one stays registered and returns if we unload).
      priority: -10,
      locale: MODEL_NS,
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
    }, createModelSeat()))
    registerTeamToolbarButton(pctx)
  },
}
