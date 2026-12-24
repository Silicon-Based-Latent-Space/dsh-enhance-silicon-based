import React from 'react'
import { createModelCatalog } from '../../../shared/model-catalog.js'
import { dictionaries } from './locale.js'
import { PluginSettings } from './plugin-settings.js'
import { PromptOptimizerButton } from './PromptOptimizerButton.js'
import { optimizerPreferences } from './preferences.js'
import { readConversationContext } from './context.js'

const name = 'prompt-optimizer-silicon-based'
// Registered in the right-hand list inside .standardControls; CSS `order: 1`
// on .spo-button places the wand after the model selector (before the coffee
// cup) while leaving the exclusive conversation.input.activity seat to native UI.
const slot = 'conversation.input.right'
const h = React.createElement

export default {
  name,
  inject: ['slots', 'locale', 'modelDirectories', 'sessions', 'conversation'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries))
    const modelCatalog = createModelCatalog(() => ctx.get('remote:models'))
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
      name: 'plugins.bundle.settings',
      id: name,
      order: 10,
      locale: name,
      inject: () => ({ preferences: optimizerPreferences, catalog: modelCatalog }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
      ? h(PluginSettings, props)
      : null))
    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, order: 20, locale: name,
      inject: sessionId => {
        const directory = ctx.modelDirectories.directoryFor(sessionId)
        const input = ctx.conversation.input.for(ctx.sessions.scope(sessionId))
        return {
          modelDirectory: {
            getSnapshot: () => directory.store.getSnapshot(),
            load: () => directory.load(),
          },
          // rc.4 keeps atomic quotes outside InputState. The semantic snapshot
          // is available on its input shell, but optional on the public facade.
          readInput: (state = input.state.getSnapshot()) => ({
            ...state, quotes: state.quotes ?? input.draftSnapshot?.quotes,
          }),
          readContext: options => readConversationContext(ctx, sessionId, options),
          notify: (level, text) => input.notify(level, text),
        }
      },
    }, props => h(PromptOptimizerButton, { ...props, key: props.sessionId })))
  },
}
