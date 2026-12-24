import React from 'react'
import icon from '../icon.svg'
import { SettingsPage } from './page.js'
import { dictionaries } from './locale.js'
import { dictionaries as workspaceEditorDictionaries } from './workspace-editor/locale.js'
import { installWorkspaceEditor } from './workspace-editor/install.js'
import { createPanelRegistry } from './registry.js'
import { installAppearance } from './appearance.js'
import { createModelCatalog } from '../../../shared/model-catalog.js'
import { menuPreferences, setSiliconMenu } from './preferences.js'
import './host-preferences.js'
import { installAutoReview } from './auto-review.js'

const name = 'settings-silicon-based'
const h = React.createElement

function prefixed(dictionary, prefix) {
  return Object.fromEntries(Object.entries(dictionary).map(([key, value]) => [`${prefix}.${key}`, value]))
}

const settingsDictionaries = {
  zh: { ...dictionaries.zh, ...prefixed(workspaceEditorDictionaries.zh, 'workspaceEditor') },
  en: { ...dictionaries.en, ...prefixed(workspaceEditorDictionaries.en, 'workspaceEditor') },
}

function SettingsIcon({ size }) {
  return h('img', {
    src: icon, width: size, height: size, alt: '', draggable: false,
    style: { display: 'block', objectFit: 'contain' },
  })
}

// The same page is available from the main sidebar, below Subagents.
function SettingsMain({ tabs, sections, modelCatalog, ...props }) {
  const inset = props.useMobile() ? 20 : 'max(clamp(24px, 4vw, 48px), (100% - 960px) / 2)'
  return h('div', { className: 'sbc-main' },
    h('header', { className: 'sbc-main-head', 'data-window-drag': '', style: { paddingInline: inset } },
      h('h1', { className: 'sbc-main-title' }, props.t('title'))),
    h('div', { className: 'sbc-main-body', style: { paddingInline: inset } },
      h(SettingsPage, {
        tabs, sections, modelCatalog, t: props.t, hideTitle: true,
        useMediaQuery: props.useMediaQuery, useDocumentPortal: props.useDocumentPortal,
        useDocumentViewport: props.useDocumentViewport, useMobile: props.useMobile,
      })))
}

export default {
  name,
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, settingsDictionaries), `${name}: dictionaries`)
    const t = ctx.locale.bind(name)
    // Workspace appearance is part of this plugin, but it only installs when
    // the web client has the optional workspace/context-menu services.
    ctx.inject(['slots', 'locale', 'contextMenus', 'workspaces'], child => {
      installWorkspaceEditor(child, { name, t })
    })
    ctx.inject(['theme'], child => child.effect(() => installAppearance(child, t)))
    const tabs = createPanelRegistry()
    const sections = createPanelRegistry()
    ctx.effect(() => sections.register({
      id: `${name}-menu`, order: 1000, title: () => t('menuTitle'),
      store: menuPreferences,
      rows: [{ field: 'menu', label: () => t('menuLabel'), hint: () => t('menuHint'), onChange: setSiliconMenu }],
    }))
    installAutoReview(ctx, sections, t)
    // Optional at the call site so older config hosts still load without a
    // model catalogue. ctx.get bypasses the provider's property access guard.
    const modelCatalog = createModelCatalog(() => ctx.get('remote:models'))
    ctx.provide('siliconSettings', {
      registerTab: tabs.register,
      registerGeneralSection: sections.register,
    })
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: name, order: 30, label: () => t('title'), locale: name,
    }, props => h(SettingsPage, {
      tabs, sections, t: props.t, modelCatalog,
      useMediaQuery: props.useMediaQuery, useDocumentPortal: props.useDocumentPortal,
      useDocumentViewport: props.useDocumentViewport, useMobile: props.useMobile,
    })))
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: name, locale: name,
    }, props => h(SettingsMain, { tabs, sections, modelCatalog, ...props })))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id: name, order: 6, label: () => t('title'), locale: name,
    }, SettingsIcon))
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon', id: name,
    }, SettingsIcon))
  },
}
