import React from 'react'
import {
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  PermissionIconAutoReviewRegular,
  PermissionIconFullAccessRegular,
  PermissionIconReadOnlyRegular,
  PermissionIconWorkspaceWriteRegular,
  RiskConfirmation,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './permission.css'
import { autoReviewPreferences } from './auto-review-preferences.js'
import {
  AUTO_REVIEW_PRESET, FULL_ACCESS_PRESET, needsPermissionConfirmation,
} from './permission-logic.js'

const h = React.createElement

const PRESET_LABEL_KEYS = new Map([
  ['read-only', 'preset.readOnly'],
  ['workspace-write', 'preset.workspaceWrite'],
  [FULL_ACCESS_PRESET, 'preset.fullAccess'],
])

const DEFAULT_PRESET_LABELS = {
  'preset.readOnly': 'Read Only',
  'preset.workspaceWrite': 'Workspace Write',
  'preset.fullAccess': 'Full access',
}

const PERMISSION_ICONS = new Map([
  ['read-only', PermissionIconReadOnlyRegular],
  ['workspace-write', PermissionIconWorkspaceWriteRegular],
  [FULL_ACCESS_PRESET, PermissionIconFullAccessRegular],
  [AUTO_REVIEW_PRESET, PermissionIconAutoReviewRegular],
])

function permissionIcon(value, size) {
  const Icon = PERMISSION_ICONS.get(value)
  return Icon === undefined ? null : h(Icon, size === undefined ? {} : { size })
}

function displayPresetName(name) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return name
  return name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

function displayPermissionPreset(value, name, t) {
  const key = PRESET_LABEL_KEYS.get(value)
  if (key !== undefined && (name === value || name === DEFAULT_PRESET_LABELS[key])) {
    return t?.(key) ?? DEFAULT_PRESET_LABELS[key]
  }
  return displayPresetName(name)
}

function permissionLabel(value, name, t) {
  if (value === AUTO_REVIEW_PRESET) return t('auto.label')
  return displayPermissionPreset(value, name, key => t(key))
}

function optionDescription(option, t) {
  return option.value === AUTO_REVIEW_PRESET ? t('auto.description') : option.description
}

/**
 * Replacement for the shipped `conversation.input.permission` single slot.
 *
 * It follows the shipped picker's catalog, optimistic pick, busy state and
 * risk gates, using the official RiskConfirmation modal (which owns modal layer
 * registration so global shortcuts do not leak through), but consults the
 * Silicon-based preference before opening the Auto review risk gate.
 */
export function PermissionSelect({
  locked, select, usePermissionCatalog, useProjection, useDocumentPortal, t,
}) {
  const selection = useProjection('permissions')
  const catalog = usePermissionCatalog(state => state.value)
  const preferences = React.useSyncExternalStore(
    autoReviewPreferences.subscribe, autoReviewPreferences.getSnapshot)
  const skipAutoReviewConfirmation = preferences.skipAutoReviewConfirmation
  const Portal = useDocumentPortal()
  const id = React.useId()
  const menuId = id + '-menu'
  const anchorName = '--sbc-perm-' + String(id).replace(/[^a-zA-Z0-9_-]/g, '-')
  const itemRefs = React.useRef([])
  const triggerRef = React.useRef(null)
  const rootRef = React.useRef(null)
  const menuRef = React.useRef(null)
  const [pick, setPick] = React.useState(null)
  const [open, setOpen] = React.useState(false)
  const [confirmation, setConfirmation] = React.useState(null)
  const [acknowledged, setAcknowledged] = React.useState(false)

  React.useEffect(() => {
    if (!locked && selection !== undefined && catalog !== null
      && (confirmation === null || catalog.options.some(option => option.value === confirmation))) return
    setOpen(false)
    setAcknowledged(false)
    setConfirmation(null)
  }, [catalog, confirmation, locked, selection])

  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      const target = event.target
      if (rootRef.current?.contains?.(target) || menuRef.current?.contains?.(target)) return
      setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus?.()
    }
    const onWindowBlur = () => { setOpen(false) }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [open])

  React.useEffect(() => {
    if (!open) return
    const items = itemRefs.current.filter(Boolean)
    if (items.length === 0) return
    const index = catalog?.options.findIndex(option => option.value === (
      pick !== null && catalog.options.some(item => item.value === pick)
        ? pick : selection?.currentValue
    )) ?? -1
    items[index >= 0 ? index : 0]?.focus?.()
  }, [open])

  const submit = React.useCallback((preset) => {
    setPick(preset)
    void select(preset)
      .catch(() => false)
      .then(() => { setPick(null) })
  }, [select])

  const closeConfirmation = React.useCallback(() => {
    setAcknowledged(false)
    setConfirmation(null)
  }, [])

  const choose = React.useCallback((preset) => {
    if (selection === undefined) return
    setOpen(false)
    triggerRef.current?.focus?.()
    if (preset === selection.currentValue) return
    if (needsPermissionConfirmation(preset, skipAutoReviewConfirmation)) {
      setAcknowledged(false)
      setConfirmation(preset)
      return
    }
    submit(preset)
  }, [selection, skipAutoReviewConfirmation, submit])

  const confirmationPreset = confirmation === AUTO_REVIEW_PRESET
    ? AUTO_REVIEW_PRESET
    : FULL_ACCESS_PRESET
  const confirmSelection = React.useCallback(() => {
    closeConfirmation()
    submit(confirmationPreset)
  }, [closeConfirmation, confirmationPreset, submit])

  if (selection === undefined || catalog === null) return null

  const currentValue = pick !== null && catalog.options.some(option => option.value === pick)
    ? pick : selection.currentValue
  const current = catalog.options.find(option => option.value === currentValue)
  const currentLabel = current === undefined
    ? permissionLabel(currentValue, currentValue, t)
    : permissionLabel(current.value, current.name, t)
  const busy = pick !== null || confirmation !== null

  const onMenuKeyDown = (event) => {
    const items = itemRefs.current.filter(Boolean)
    const index = items.indexOf(event.target)
    if (index < 0 || items.length === 0) return
    let next
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % items.length; break
      case 'ArrowUp': next = (index + items.length - 1) % items.length; break
      case 'Home': next = 0; break
      case 'End': next = items.length - 1; break
      default: return
    }
    event.preventDefault()
    items[next]?.focus?.()
  }

  const items = catalog.options.map((option, index) => {
    const icon = permissionIcon(option.value)
    const label = permissionLabel(option.value, option.name, t)
    const badge = option.value === AUTO_REVIEW_PRESET ? t('auto.badge') : undefined
    const checked = option.value === currentValue
    return h('button', {
      key: option.value,
      ref: node => { itemRefs.current[index] = node },
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': checked,
      className: 'sbc-perm-item',
      title: optionDescription(option, t),
      onClick: () => { choose(option.value) },
    },
    h('span', { className: 'sbc-perm-item-icon', 'aria-hidden': 'true' }, icon),
    h('span', { className: 'sbc-perm-item-label' },
      h('span', { className: 'sbc-perm-item-text' }, label),
      badge === undefined ? null : h('span', { className: 'sbc-perm-badge' }, badge)),
    h('span', {
      className: 'sbc-perm-check', 'aria-hidden': 'true',
      'data-checked': checked ? '' : undefined,
    }, h(IconCheckOutlineRegular)))
  })

  const trigger = h('button', {
    ref: triggerRef,
    type: 'button',
    className: 'sbc-perm-trigger',
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    'aria-label': t('mode', { name: currentLabel }),
    title: current === undefined ? undefined : optionDescription(current, t),
    disabled: locked || busy,
    style: { '--sbc-perm-anchor': anchorName },
    onClick: () => { setOpen(value => !value) },
    onKeyDown: (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      setOpen(true)
    },
  },
  h('span', { className: 'sbc-perm-trigger-icon', 'aria-hidden': 'true' },
    permissionIcon(currentValue, 16)),
  h('span', { className: 'sbc-perm-trigger-label' }, currentLabel),
  h('span', {
    className: 'sbc-perm-chevron' + (open ? ' sbc-perm-chevron-open' : ''), 'aria-hidden': 'true',
  }, h(IconChevronDownOutlineRegular)))

  const menu = open && h(Portal, null,
    h('div', {
      ref: menuRef,
      id: menuId,
      className: 'sbc-perm-menu',
      role: 'menu',
      'aria-label': t('mode', { name: currentLabel }),
      style: { '--sbc-perm-anchor': anchorName },
      onKeyDown: onMenuKeyDown,
      onBlur: (event) => {
        const next = event.relatedTarget
        if (next && (rootRef.current?.contains?.(next) || menuRef.current?.contains?.(next))) return
        setOpen(false)
      },
    }, items))

  const confirmationAuto = confirmation === AUTO_REVIEW_PRESET
  const confirmationTitle = confirmationAuto ? t('auto.confirm.title') : t('confirm.title')
  const confirmationDescription = confirmationAuto ? t('auto.confirm.description') : t('confirm.description')
  const confirmationAcknowledge = confirmationAuto ? t('auto.confirm.acknowledge') : t('confirm.acknowledge')
  const confirmationEnable = confirmationAuto ? t('auto.confirm.enable') : t('confirm.enable')

  return h(React.Fragment, null,
    h('style', null, css),
    h('div', { ref: rootRef, className: 'sbc-perm-root' },
      trigger,
      menu,
      confirmation !== null && h(RiskConfirmation, {
        open: true,
        title: confirmationTitle,
        description: confirmationDescription,
        acknowledgeLabel: confirmationAcknowledge,
        cancelLabel: t('confirm.cancel'),
        closeLabel: t('close'),
        confirmLabel: confirmationEnable,
        acknowledged,
        disabled: locked,
        onAcknowledgedChange: setAcknowledged,
        onCancel: closeConfirmation,
        onConfirm: confirmSelection,
      })))
}
