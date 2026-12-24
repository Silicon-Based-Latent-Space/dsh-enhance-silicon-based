import React from 'react'
import { Button, IconSlidersTwoOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import projectLogo from '../../../assets/icon.svg'
import { appearanceGroups, extendMenu, followAccountLauncher, placeChoices } from './launcher.js'
import { menuPreferences } from './preferences.js'
import {
  downloadFont, fontStylePreferences, getFontState, getFontStatus, installFontStyle, loadFontFamily, setFontStyle,
} from './font-style.js'
import fontCss from './font-style.css'
import previewCss from './font-preview.css'
import styles from './appearance.css'

const h = React.createElement
const PROJECT_URL = 'https://github.com/Silicon-Based-Latent-Space/dsh-enhance-silicon-based'
const icons = {
  appearance: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 1v12a6 6 0 0 1 0-12Z',
  light: 'M11.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1m8 8 1 1M3 13l1-1m8-8 1-1',
  dark: 'M14.5 9.2A6.7 6.7 0 0 1 6.8 1.5a6.7 6.7 0 1 0 7.7 7.7Z',
  system: 'M3 2h10q1.5 0 1.5 1.5v6Q14.5 11 13 11H3q-1.5 0-1.5-1.5v-6Q1.5 2 3 2ZM8 11v3m-3 0h6',
  check: 'M2.5 8.2 6 11.7 13.5 4',
  language: 'M15 8A7 7 0 1 1 1 8a7 7 0 0 1 14 0ZM1 8h14M8 1C4 4 4 12 8 15c4-3 4-11 0-14Z',
  font: 'M3 3h10M8 3v10M5.5 13h5',
  textSize: 'M2 4h6M5 4v9M8.5 8 10.5 6 12.5 8M10.5 6v7',
  next: 'm6 3 5 5-5 5',
  back: 'm10 3-5 5 5 5',
}

function icon(name) {
  const filled = name === 'appearance'
  return h('svg', {
    width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true,
    fill: filled ? 'currentColor' : 'none', fillRule: 'evenodd', stroke: filled ? 'none' : 'currentColor',
    strokeWidth: name === 'check' ? 1.6 : 1.2, strokeLinecap: 'round', strokeLinejoin: 'round',
  }, h('path', { d: icons[name] }))
}

function walk(event, rows) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
  const { key } = event
  if (!['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(key)) return
  const step = key === 'ArrowDown' ? 1 : -1
  const next = key === 'Home' ? 0 : key === 'End' ? rows.length - 1
    : (rows.indexOf(event.target) + step + rows.length) % rows.length
  event.preventDefault()
  event.stopPropagation()
  rows[next].focus()
  return true
}

// Pure key plan for the submenu panel: Tab / Shift+Tab close the submenu and
// let focus move naturally without clicking (activating) the focused row.
export function appearanceKeyPlan(event) {
  if (!event || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return null
  if (event.key === 'Tab') return 'close'
  if (event.key === 'ArrowLeft') return 'back'
  if (['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) return 'walk'
  return null
}

const FONT_DOWNLOAD_MB = { 'source-han-serif': 66, 'lxgw-wenkai': 25 }

export function FontDownloadDialog({ download, t, onConfirm, onCancel }) {
  const name = download.id === 'source-han-serif' ? t('fontSourceHanSerif') : t('fontLxgwWenkai')
  const busy = download.phase === 'downloading'
  const failed = download.phase === 'error'
  // Cancelling is always available, including mid-download (aborts the fetch).
  const cancel = onCancel
  const received = Math.max(0, Number(download.progress?.received) || 0)
  const total = Math.max(0, Number(download.progress?.total) || 0)
  const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
  const cancelButton = h(Button, { key: 'cancel', onClick: cancel }, t('fontDownloadCancel'))
  const footer = failed
    ? [cancelButton,
       h(Button, { key: 'retry', variant: 'primary', 'data-modal-autofocus': '', onClick: onConfirm }, t('fontDownloadRetry'))]
    : busy ? [cancelButton]
      : [cancelButton,
         h(Button, { key: 'confirm', variant: 'primary', 'data-modal-autofocus': '', onClick: onConfirm }, t('fontDownloadConfirm'))]
  return h(Modal, {
    open: true, onClose: cancel, title: t('fontDownloadTitle'), closeLabel: t('close'), footer,
    description: t('fontDownloadSize', { name, size: FONT_DOWNLOAD_MB[download.id] ?? '' }),
  },
  // The dialog can outlive the account menu whose submenu owns these styles.
  h('style', null, styles + '\n' + previewCss),
  busy && h('div', { className: 'sbc-font-progress' },
    h('p', { role: 'status', className: 'sbc-font-progress-text' }, `${t('fontDownloading')} ${percent}%`),
    h('div', {
      role: 'progressbar', 'aria-label': t('fontDownloadTitle'), 'aria-valuemin': 0,
      'aria-valuemax': 100, 'aria-valuenow': percent, 'aria-valuetext': `${percent}%`,
    }, h('div', { className: 'sbc-font-progress-fill', style: { inlineSize: `${percent}%` } }))),
  failed && h('p', { role: 'alert', className: 'sbc-font-download-error' }, t('fontDownloadFailed')))
}

function AppearanceGroups({ groups }) {
  const id = React.useId()
  const triggers = React.useRef([])
  const panel = React.useRef(null)
  const restore = React.useRef(null)
  const hoverTimer = React.useRef(null)
  const [open, setOpen] = React.useState(null)
  const group = groups[open?.index]

  function cancelHover() {
    clearTimeout(hoverTimer.current)
    hoverTimer.current = null
  }
  function hover(index) {
    cancelHover()
    if (open?.index === index) return
    if (!open) return setOpen({ index, enter: false })
    // Allow diagonal movement through a neighbouring row to the open panel.
    hoverTimer.current = setTimeout(() => {
      const trigger = triggers.current[index]
      if (panel.current?.contains(trigger.ownerDocument.activeElement)) trigger.focus()
      setOpen({ index, enter: false })
    }, 180)
  }

  function back() {
    cancelHover()
    restore.current = open.index
    setOpen(null)
  }

  React.useLayoutEffect(() => {
    if (!open) {
      if (restore.current !== null) triggers.current[restore.current]?.focus()
      restore.current = null
      return
    }
    const list = panel.current
    const trigger = triggers.current[open.index]
    const win = list.ownerDocument.defaultView
    let observer
    function position() {
      const row = trigger.getBoundingClientRect()
      const inset = parseFloat(win.getComputedStyle(list).getPropertyValue('--dsh-frame-overlay-top')) || 0
      const pos = placeChoices(row, list.offsetWidth, list.offsetHeight, win.innerWidth, win.innerHeight, Math.max(12, inset))
      if (pos) {
        list.style.left = `${pos.left}px`
        list.style.top = `${pos.top}px`
      } else setOpen(open.enter || list.contains(list.ownerDocument.activeElement) ? { ...open, page: true } : null)
    }
    if (!open.page) {
      if (!list.showPopover) {
        setOpen(open.enter ? { ...open, page: true } : null)
        return
      }
      list.showPopover()
      position()
      observer = new win.ResizeObserver(position)
      observer.observe(list)
      observer.observe(trigger)
      win.addEventListener('resize', position)
    }
    if (open.enter || open.page) {
      const selected = list.querySelector('[aria-checked="true"]') ?? list.querySelector('[role="menuitemradio"]')
      selected?.focus()
    }
    // DSH handles Escape on document capture. Return from this level first.
    function escape(event) {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) back()
    }
    win.addEventListener('keydown', escape, true)
    return () => {
      cancelHover()
      win.removeEventListener('keydown', escape, true)
      win.removeEventListener('resize', position)
      observer?.disconnect()
      if (!open.page && list.isConnected) list.hidePopover()
    }
  }, [open])

  function navigate(event) {
    cancelHover()
    const plan = appearanceKeyPlan(event)
    if (plan === null) return
    if (plan === 'close') {
      // Do not preventDefault: Tab/Shift+Tab moves focus to the next/previous
      // focusable element and only dismisses this submenu.
      setOpen(null)
      return
    }
    if (plan === 'back') back()
    else return walk(event, [...panel.current.querySelectorAll('button')])
    event.preventDefault()
    event.stopPropagation()
  }

  return h('div', { className: 'sbc-appearance' },
    h('style', null, styles + '\n' + previewCss),
    !open?.page && groups.map(({ id: key, label }, index) => h('button', {
      key, type: 'button', role: 'menuitem', ref: node => { triggers.current[index] = node },
      'aria-haspopup': 'menu', 'aria-expanded': open?.index === index,
      'aria-controls': open?.index === index ? id : undefined,
      onPointerEnter(event) { if (event.pointerType === 'mouse') hover(index) },
      onKeyDown(event) {
        cancelHover()
        if (open && event.key === 'ArrowLeft') { event.preventDefault(); back() }
        else if (walk(event, triggers.current)) setOpen(null)
      },
      onClick() { cancelHover(); setOpen({ index, enter: true }) },
    }, icon(key === 'mode' ? 'appearance' : key === 'fontStyle' ? 'font' : key === 'textSize' ? 'textSize' : 'language'),
    h('span', null, label), icon('next'))),
    group && h('div', {
      key: `${group.id}-${!!open.page}`, ref: panel, role: 'menu', id, 'aria-label': group.label,
      className: 'sbc-choices', popover: open.page ? undefined : 'manual', onKeyDown: navigate,
      onPointerEnter: cancelHover,
    },
    open.page && h('button', { type: 'button', role: 'menuitem', onClick: back }, icon('back'), group.label),
    group.choices.map(choice => h('button', {
      key: choice.id, type: 'button', role: 'menuitemradio', 'aria-checked': choice.selected,
      onClick() { choice.select(); if (group.id === 'fontStyle') setOpen(null) },
    }, choice.icon && icon(choice.icon),
    h('span', { className: choice.preview ? `sbc-font-preview-${choice.preview}` : undefined }, choice.label),
    choice.selected && icon('check')))))
}

function appearanceMenu(ctx, t, preference, fontStyle, selectFontStyle, fontSize, menu) {
  const appearance = {
    id: 'silicon.appearance', label: ctx.locale.bind('settings.theme')('appearance.title'),
    icon: h(IconSlidersTwoOutlineRegular, { size: 14 }),
    // Stock submenu entries are leaf buttons. Use its presentation container
    // to host both triggers and the next level without nesting buttons.
    submenu: [{ type: 'label', id: 'groups', text: h(AppearanceGroups, {
      groups: appearanceGroups(ctx, preference, t, fontStyle, selectFontStyle, fontSize),
    }) }],
  }
  const project = {
    id: 'silicon.project', label: t('projectLabel'),
    icon: h('img', {
      src: projectLogo, width: 14, height: 14, alt: '', draggable: false,
      style: { display: 'block', objectFit: 'contain' },
    }),
    onSelect: () => window.open(PROJECT_URL, '_blank', 'noopener,noreferrer'),
  }
  return extendMenu(menu, appearance, [project])
}

export function installAppearance(ctx, t) {
  const { slots } = ctx
  const stopFontStyle = installFontStyle(fontCss)
  if (!slots.entries || !slots.subscribe) return stopFontStyle
  let remove
  function sync() {
    const enabled = menuPreferences.getSnapshot().menu
    if (enabled && !remove) {
      remove = slots.inject('settings.launcher', () => followAccountLauncher(slots, useLauncher => {
        // DSH 0.3 has no account-row slot. Keep this adapter tied to one launcher
        // for its full hook lifetime. Preserve its anchor, dialogs and native Menu.
        return function AppearanceLauncher(props) {
          const theme = props.useTheme(snapshot => snapshot)
          const preference = theme.preference
          const fontSize = theme.fontSizes?.text ?? 14
          const fontStyle = React.useSyncExternalStore(
            fontStylePreferences.subscribe, fontStylePreferences.getSnapshot,
          )
          const [download, setDownload] = React.useState(null)
          const downloadAbort = React.useRef(null)
          React.useEffect(() => () => { downloadAbort.current?.abort() }, [])
          const root = useLauncher(props)
          function cancelDownload() {
            downloadAbort.current?.abort()
            downloadAbort.current = null
            setDownload(null)
          }
          const withDialog = content => download
            ? h(React.Fragment, null, content, h(FontDownloadDialog, {
              download, t, onConfirm: confirmDownload, onCancel: cancelDownload,
            }))
            : content
          function chooseFontStyle(value) {
            if (value === 'default') { setFontStyle('default'); return }
            void (async () => {
              try {
                if (await getFontStatus(value)) {
                  if (await loadFontFamily(value)) {
                    setFontStyle(value)
                    return
                  }
                  setDownload({ id: value, phase: 'error' })
                  return
                }
              } catch {}
              setDownload({ id: value, phase: 'confirm' })
            })()
          }
          async function confirmDownload() {
            if (!download || download.phase === 'downloading' || downloadAbort.current) return
            const id = download.id
            const controller = new AbortController()
            downloadAbort.current = controller
            setDownload(current => current?.id === id
              ? { ...current, phase: 'downloading', progress: { received: 0, total: 0 } }
              : current)
            const timer = setInterval(() => {
              if (controller.signal.aborted) return
              void getFontState(id, { signal: controller.signal }).then(state => {
                if (controller.signal.aborted || !state?.progress) return
                setDownload(current => current?.id === id && current.phase === 'downloading'
                  ? { ...current, progress: state.progress }
                  : current)
              }).catch(() => {})
            }, 500)
            try {
              await downloadFont(id, { signal: controller.signal })
              if (controller.signal.aborted) return
              const loaded = await loadFontFamily(id)
              if (controller.signal.aborted) return
              if (!loaded) throw new Error('font load failed')
              setFontStyle(id)
              setDownload(current => current?.id === id ? null : current)
            } catch {
              // Aborted downloads close cleanly; late rejections never resurrect UI.
              setDownload(current => {
                if (current?.id !== id) return current
                if (controller.signal.aborted) return null
                return { ...current, phase: 'error' }
              })
            } finally {
              clearInterval(timer)
              if (downloadAbort.current === controller) downloadAbort.current = null
            }
          }
          const children = root?.props?.children
          if (!Array.isArray(children)) return withDialog(root)
          const menu = children.find(child => child?.props?.open && Array.isArray(child.props.items))
          if (!menu) return withDialog(root)
          const extra = appearanceMenu(ctx, t, preference, fontStyle, chooseFontStyle, fontSize, menu.props)
          if (!extra) return withDialog(root)
          return withDialog(React.cloneElement(root, { children: children.map(child => child === menu ? React.cloneElement(menu, extra) : child) }))
        }
      }))
    } else if (!enabled && remove) {
      remove()
      remove = undefined
    }
  }
  const unsubscribe = menuPreferences.subscribe(sync)
  sync()
  return () => {
    unsubscribe()
    remove?.()
    stopFontStyle()
  }
}
