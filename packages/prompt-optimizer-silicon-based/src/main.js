import React from 'react'
import { dictionaries } from './locale.js'
import { PromptOptimizerButton } from './PromptOptimizerButton.js'
import {
  optimizerPreferences, setContextMaxChars, setContextTurns, setInjectContext, setOptimizerModel,
} from './preferences.js'
import { readConversationContext } from './context.js'
import {
  CONTEXT_MAX_CHARS_MAX, CONTEXT_MAX_CHARS_MIN, CONTEXT_TURNS_MAX, CONTEXT_TURNS_MIN,
} from './context-limits.js'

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
    ctx.inject(['siliconSettings'], child => {
      const t = ctx.locale.bind(name)
      child.effect(() => child.siliconSettings.registerGeneralSection({
        id: name, order: 50, title: () => t('settingTitle'),
        store: optimizerPreferences,
        rows: [{
          field: 'model', control: 'model',
          label: () => t('modelLabel'), hint: () => t('modelHint'),
          onChange: setOptimizerModel,
        }, {
          field: 'injectContext',
          label: () => t('contextLabel'), hint: () => t('contextHint'),
          onChange: setInjectContext,
        }, {
          field: 'contextTurns', control: 'number',
          when: snapshot => snapshot.injectContext === true,
          min: CONTEXT_TURNS_MIN, max: CONTEXT_TURNS_MAX, step: 1,
          label: () => t('contextTurnsLabel'), hint: () => t('contextTurnsHint'),
          onChange: setContextTurns,
        }, {
          field: 'contextMaxChars', control: 'number',
          when: snapshot => snapshot.injectContext === true,
          min: CONTEXT_MAX_CHARS_MIN, max: CONTEXT_MAX_CHARS_MAX, step: 100,
          label: () => t('contextMaxCharsLabel'), hint: () => t('contextMaxCharsHint'),
          onChange: setContextMaxChars,
        }],
      }))
    })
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
