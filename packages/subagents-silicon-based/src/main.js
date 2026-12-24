import React from 'react'
import icon from '../icon.svg'
import { dictionaries } from './locale.js'
import { createSettingsController } from './settings.js'
import { SubagentsPanel } from './SubagentsPanel.js'
import { createDraftStore, createTemplateStore } from './templates.js'

const name = 'subagents-silicon-based'
const h = React.createElement

function SubagentsIcon({ size }) {
  return h('img', {
    src: icon, width: size, height: size, alt: '', draggable: false,
    style: { display: 'block', objectFit: 'contain' },
  })
}

export default {
  name,
  inject: ['slots', 'locale', 'configForms', 'remote', 'remote.models'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, dictionaries))
    const t = ctx.locale.bind(name)
    const controller = createSettingsController(ctx)
    ctx.effect(() => () => controller.dispose(), `${name}: settings controller`)
    const templateStore = createTemplateStore()
    ctx.effect(() => () => templateStore.dispose(), `${name}: template store`)
    const templateDraft = createDraftStore()
    ctx.effect(() => () => templateDraft.dispose(), `${name}: template draft`)
    const refresh = () => { void controller.refreshCatalog() }
    ctx.effect(() => ctx.remote.$on('llm/adapters-updated', refresh), `${name}: adapter invalidations`)
    ctx.effect(() => ctx.remote.$on('settings/document-updated', refresh), `${name}: settings invalidations`)
    ctx.effect(() => ctx.on('connection/reset', () => {
      templateStore.reset()
      templateDraft.clear()
      controller.resetConnection()
    }), `${name}: connection generation`)

    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: name, locale: name,
    }, props => h(SubagentsPanel, {
      controller, templateStore, templateDraft, t: props.t,
      useDocumentPortal: props.useDocumentPortal,
      useDocumentViewport: props.useDocumentViewport,
      useMobile: props.useMobile,
      useMediaQuery: props.useMediaQuery,
    })))
    // DSH orders Plugins at 0 and Schedules at 10.
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id: name, order: 5, label: () => t('title'), locale: name,
    }, SubagentsIcon))
  },
}
