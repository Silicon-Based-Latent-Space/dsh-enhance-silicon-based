import React from 'react'
import { disposeDiagrams } from './diagram.js'
import { dictionaries } from './locale.js'
import { openExternalUrl } from './openui/actions.js'
import { MermaidFence } from './openui/fence-mermaid.js'
import { OpenUiFence } from './openui/fence.js'
import { LayoutAction, LayoutPanel } from './openui/manual-view.js'
import { layoutStore, runLayout } from './openui/manual.js'
import { registerSettings, preferences } from './settings.js'

const name = 'gen-ui-silicon-based'
const slot = 'conversation.chat.markdown.fence'
const actionSlot = 'conversation.chat.assistant-actions'
const tailSlot = 'conversation.chat.turnTail'

export default {
  name,
  inject: ['slots', 'locale', 'configForms', 'sessions', 'conversation', 'modelDirectories'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries))
    ctx.effect(() => disposeDiagrams)
    ctx.effect(() => () => layoutStore.clear(), 'gen-ui: layout cache')
    registerSettings(ctx, name)
    const t = ctx.locale.bind(name)
    const form = ctx.configForms.get(name)

    function composer(sessionId) {
      const input = ctx.conversation.input.for(ctx.sessions.scope(sessionId))
      return {
        fillDraft(text) {
          if (typeof text !== 'string' || !text.trim()) return false
          const draft = input.state.getSnapshot().draft.trim()
          input.setDraft(draft ? `${draft}\n${text}` : text)
          return true
        },
        notify: (level, text) => input.notify(level, text),
        openUrl: openExternalUrl,
      }
    }

    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, key: 'mermaid', locale: name,
    }, MermaidFence))
    ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, id: name, key: 'openui', locale: name,
      inject: sessionId => composer(sessionId),
    }, OpenUiFence))
    ctx.slots.inject(actionSlot, () => ctx.slots.register({
      name: actionSlot, id: name, order: 30, locale: name,
      inject: sessionId => {
        const directory = ctx.modelDirectories.directoryFor(sessionId)
        return {
          useEnabled: () => React.useSyncExternalStore(
            listener => form.subscribe(listener), () => form.getSnapshot()?.value?.enabled === true, () => false),
          eventSource: ctx.sessions.binding(sessionId)?.eventSource ?? null,
          startLayout: ({ message, signal }) => runLayout({
            store: layoutStore, sessionId, messageId: message.id, turn: message.turn, text: message.text,
            signal,
            preference: preferences.getSnapshot().model,
            directory: { getSnapshot: () => directory.store.getSnapshot(), load: () => directory.load() },
          }),
          notify: composer(sessionId).notify,
        }
      },
    }, LayoutAction))
    ctx.slots.inject(tailSlot, () => ctx.slots.register({
      name: tailSlot, id: name, order: 20, locale: name,
      inject: sessionId => composer(sessionId),
    }, LayoutPanel))
  },
}
