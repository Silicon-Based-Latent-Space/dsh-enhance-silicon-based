import React from 'react'
import { disposeDiagrams } from './diagram.js'
import { dictionaries } from './locale.js'
import { openExternalUrl } from './openui/actions.js'
import { MermaidFence } from './openui/fence-mermaid.js'
import { OpenUiFence, clearOpenUiSourceView } from './openui/fence.js'
import { formatFormDraftFields } from './openui/form-draft.js'
import { LayoutAction, LayoutPanel } from './openui/manual-view.js'
import { layoutStore, runLayout } from './openui/manual.js'
import { preferences, setPreference } from './settings.js'
import { PluginSettings } from './plugin-settings.js'
import { createModelCatalog } from '../../../shared/model-catalog.js'
import openUiCss from './openui/openui.css'
import dataCss from './openui/data.css'
import manualCss from './openui/manual.css'
import diagramCss from './diagram.css'
import { openUiInteractiveCss } from './openui/interactive-renderers.js'

const h = React.createElement
const name = 'gen-ui-silicon-based'
const slot = 'conversation.chat.markdown.fence'
const actionSlot = 'conversation.chat.assistant-actions'
const tailSlot = 'conversation.chat.turnTail'

// Styles used by many blocks/cards are mounted once per plugin activation on
// document.head instead of duplicating a <style> node inside every diagram block.
const SHARED_PLUGIN_CSS = [openUiCss, openUiInteractiveCss, dataCss, manualCss, diagramCss].join('\n')
let sharedStyleTag = null
let sharedStyleRefs = 0
function acquireSharedStyles() {
  if (typeof document === 'undefined' || !document.head) return undefined
  if (!sharedStyleTag) {
    sharedStyleTag = document.createElement('style')
    sharedStyleTag.setAttribute('data-sb-gen-ui-styles', '')
    sharedStyleTag.textContent = SHARED_PLUGIN_CSS
    document.head.appendChild(sharedStyleTag)
  }
  sharedStyleRefs += 1
  return () => {
    sharedStyleRefs -= 1
    if (sharedStyleRefs <= 0 && sharedStyleTag) {
      sharedStyleTag.remove()
      sharedStyleTag = null
      sharedStyleRefs = 0
    }
  }
}

export default {
  name,
  inject: ['slots', 'locale', 'configForms', 'sessions', 'conversation', 'modelDirectories'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries))
    ctx.effect(acquireSharedStyles, 'gen-ui: shared styles')
    ctx.effect(() => disposeDiagrams)
    ctx.effect(() => () => {
      layoutStore.clear()
      clearOpenUiSourceView()
    }, 'gen-ui: layout cache')
    const modelCatalog = createModelCatalog(() => ctx.get('remote:models'))
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
      name: 'plugins.bundle.settings', id: name, order: 10, locale: name,
      inject: () => ({ form: ctx.configForms.get(name), preferences, setPreference, catalog: modelCatalog }),
    }, props => props.subject?.kind === 'bundle' && props.subject.pkg?.name === name
      ? h(PluginSettings, props)
      : null))
    const t = ctx.locale.bind(name)
    const form = ctx.configForms.get(name)
    const subscribeForm = form.subscribe.bind(form)
    const getFormEnabled = () => form.getSnapshot()?.value?.enabled === true
    const getFormDisabled = () => false

    function composer(sessionId) {
      const input = ctx.conversation.input.for(ctx.sessions.scope(sessionId))
      return {
        fillDraft(text, meta) {
          if (typeof text !== 'string' || !text.trim()) return false
          const fields = meta && typeof meta === 'object'
            ? formatFormDraftFields(meta.formState, meta.formName)
            : []
          const body = fields.length ? `${text}\n${fields.join('\n')}` : text
          const draft = input.state.getSnapshot().draft.trim()
          input.setDraft(draft ? `${draft}\n${body}` : body)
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
          useEnabled: () => React.useSyncExternalStore(subscribeForm, getFormEnabled, getFormDisabled),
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
