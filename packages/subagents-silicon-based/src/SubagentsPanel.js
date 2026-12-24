import React from 'react'
import { SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SubagentsSettings } from './SubagentsSettings.js'
import { TemplatesManager } from './TemplatesManager.js'
import css from './styles.css'

const h = React.createElement
const tabs = ['settings', 'templates']

export function SubagentsPanel({ controller, templateStore, templateDraft, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
  const [tab, setTab] = React.useState('settings')
  const id = React.useId()
  const generation = React.useSyncExternalStore(controller.store.subscribe, () => controller.store.getSnapshot().generation)
  // Keep settings and template drafts across sidebar panel switches. Drafts
  // clear only on explicit discard/save, connection reset, or plugin dispose.
  const mobile = useMobile()
  const inset = mobile ? 20 : 'max(clamp(24px, 4vw, 48px), (100% - 960px) / 2)'
  const hooks = { useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }
  // Official SegmentedTabs owns the tablist markup, sliding indicator and
  // Left/Right/Home/End keyboard walk; the panels below stay caller-owned.
  const items = tabs.map(key => ({
    value: key, label: t(key === 'settings' ? 'tabSettings' : 'tabTemplates'),
    id: `${id}-${key}`, panelId: `${id}-${key}-panel`,
  }))
  return h('div', { className: 'sbs-page' },
    h('style', null, css),
    h('header', { className: 'sbs-head', 'data-window-drag': '', style: { paddingInline: inset } },
      h('h1', { className: 'sbs-title' }, t('title')),
      h('p', { className: 'sbs-desc' }, t('description'))),
    h('div', { className: 'sbs-body', style: { paddingInline: inset } },
      h(SegmentedTabs, { items, value: tab, onChange: setTab, label: t('title'), size: 'sm', className: 'sbs-tablist' }),
      tabs.map(key => h('section', {
        key, id: `${id}-${key}-panel`, role: 'tabpanel', 'aria-labelledby': `${id}-${key}`,
        hidden: tab !== key, tabIndex: 0,
      }, key === 'settings'
        ? tab === key && h(SubagentsSettings, { controller, t, ...hooks })
        : h(TemplatesManager, { key: generation, active: tab === key, store: templateStore, controller, t, draftStore: templateDraft, ...hooks })))))
}