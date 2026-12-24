import React from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { COLORS } from './colors.js'
import { ICON_CHOICES } from './icons.js'
import { DEFAULT_ICON_ID } from './icon-ids.js'
import { EMPTY_META } from './meta.js'
import { styles } from './styles.js'

const h = React.createElement

/**
 * Edit one Workspace's icon and accent color.
 *
 * DSH's own Edit workspace dialog owns the workspace name and its folders, so
 * this dialog only persists the appearance keys through the plugin's unified
 * Host config. localStorage is the synchronous cache.
 *
 * The Host write is awaited before the dialog closes; on failure the dialog
 * stays open with a localized error and keeps the chosen appearance.
 */
export function WorkspaceEditorDialog({ request, t, initialMeta, metaStore, onClose }) {
  const workspaceId = request.workspaceId
  const baseMeta = initialMeta ?? EMPTY_META
  const [icon, setIcon] = React.useState(() => baseMeta.icon ?? DEFAULT_ICON_ID)
  const [color, setColor] = React.useState(() => baseMeta.color ?? null)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState(null)
  const savingRef = React.useRef(false)
  const inputId = React.useId()

  async function save() {
    if (savingRef.current) return false
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      await metaStore.set(workspaceId, {
        icon: icon === DEFAULT_ICON_ID ? null : icon,
        color,
      })
      onClose()
      return true
    } catch {
      setSaving(false)
      setError(t('saveFailed'))
      return false
    } finally {
      savingRef.current = false
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void save()
    }
  }

  const footer = h(React.Fragment, null,
    h(Button, {
      variant: 'outline', disabled: saving, onClick: onClose,
    }, t('cancel')),
    h(Button, {
      variant: 'primary', disabled: saving, onClick: () => { void save() },
    }, saving ? t('saving') : t('save')),
  )

  return h(Modal, {
    open: true,
    onClose: () => { if (!saving) onClose() },
    title: t('title'),
    closeLabel: t('close'),
    className: 'wsed-dialog',
    contentClassName: 'wsed-content',
    footer,
  },
  h('style', null, styles),
  h('div', { className: 'wsed-form', onKeyDown },
    h('p', { className: 'wsed-lede' }, t('lede')),

    h('div', { className: 'wsed-section' },
      h('h3', { className: 'wsed-section-title', id: `${inputId}-icons` }, t('icon')),
      h('div', {
        className: 'wsed-icon-grid', role: 'group', 'aria-labelledby': `${inputId}-icons`,
      }, ICON_CHOICES.map(choice => h('button', {
        key: choice.id,
        type: 'button',
        className: 'wsed-icon-choice',
        'aria-label': choice.id === DEFAULT_ICON_ID ? t('systemIcon') : t(`icon.${choice.id}`),
        'aria-pressed': icon === choice.id,
        // The selected tile previews the workspace's chosen accent. The
        // selection ring stays on the theme accent so it is always visible.
        style: icon === choice.id && color !== null ? { '--wsed-choice-color': color } : undefined,
        disabled: saving,
        onClick: () => setIcon(choice.id),
      }, h(choice.Icon, { size: 18 })))),
    ),

    h('div', { className: 'wsed-section' },
      h('h3', { className: 'wsed-section-title', id: `${inputId}-colors` }, t('color')),
      h('div', {
        className: 'wsed-color-grid', role: 'group', 'aria-labelledby': `${inputId}-colors`,
      },
      h('button', {
        key: 'system',
        type: 'button',
        className: 'wsed-color-choice',
        'aria-label': t('systemColor'),
        'aria-pressed': color === null,
        disabled: saving,
        onClick: () => setColor(null),
      }, h('span', { className: 'wsed-swatch', 'data-system': 'true' })),
      COLORS.map(hex => h('button', {
        key: hex,
        type: 'button',
        className: 'wsed-color-choice',
        'aria-label': t('colorLabel', { color: hex }),
        'aria-pressed': color === hex,
        disabled: saving,
        style: { '--wsed-swatch-color': hex },
        onClick: () => setColor(hex),
      }, h('span', { className: 'wsed-swatch' })))),
    ),

    error !== null && h('p', { className: 'wsed-error', role: 'alert' }, error),
  ))
}
