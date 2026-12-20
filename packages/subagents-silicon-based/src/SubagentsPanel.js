import React from 'react'
import { SubagentsSettings } from './SubagentsSettings.js'
import { TemplatesManager } from './TemplatesManager.js'
import css from './styles.css'

const h = React.createElement
const tabs = ['settings', 'templates']

function navigate(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const buttons = [...event.currentTarget.querySelectorAll('[role="tab"]')]
  const index = buttons.indexOf(event.target)
  if (index < 0) return
  let target
  switch (event.key) {
    case 'Home': target = buttons[0]; break
    case 'End': target = buttons.at(-1); break
    case 'ArrowLeft': target = buttons.at(index - 1); break
    case 'ArrowRight': target = buttons[(index + 1) % buttons.length]; break
    default: return
  }
  event.preventDefault()
  target.focus()
  target.click()
}

export function SubagentsPanel({ controller, templateStore, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }) {
  const [tab, setTab] = React.useState('settings')
  const id = React.useId()
  const generation = React.useSyncExternalStore(controller.store.subscribe, () => controller.store.getSnapshot().generation)
  React.useEffect(() => () => controller.discard(), [controller])
  const mobile = useMobile()
  const inset = mobile ? 20 : 'max(clamp(24px, 4vw, 48px), (100% - 960px) / 2)'
  const hooks = { useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery }
  return h('div', { className: 'sbs-page' },
    h('style', null, css),
    h('header', { className: 'sbs-head', 'data-window-drag': '', style: { paddingInline: inset } },
      h('h1', { className: 'sbs-title' }, t('title')),
      h('p', { className: 'sbs-desc' }, t('description'))),
    h('div', { className: 'sbs-body', style: { paddingInline: inset } },
      h('div', { className: 'sbs-tabs', role: 'tablist', 'aria-label': t('title'), onKeyDown: navigate },
        tabs.map(key => h('button', {
          key, type: 'button', role: 'tab', id: `${id}-${key}`, 'aria-selected': tab === key,
          'aria-controls': `${id}-${key}-panel`, tabIndex: tab === key ? 0 : -1, onClick: () => setTab(key),
        }, t(key === 'settings' ? 'tabSettings' : 'tabTemplates')))),
      tabs.map(key => h('section', {
        key, id: `${id}-${key}-panel`, role: 'tabpanel', 'aria-labelledby': `${id}-${key}`,
        hidden: tab !== key, tabIndex: 0,
      }, key === 'settings'
        ? tab === key && h(SubagentsSettings, { controller, t, ...hooks })
        : h(TemplatesManager, { key: generation, active: tab === key, store: templateStore, controller, t, ...hooks })))))
}
