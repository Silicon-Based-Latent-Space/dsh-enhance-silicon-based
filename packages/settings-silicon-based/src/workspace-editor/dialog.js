import React from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconFolderCloseRegular,
  IconPlusOutlineRegular,
  Input,
  Modal,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { COLORS } from './colors.js'
import { ICON_CHOICES } from './icons.js'
import { DEFAULT_ICON_ID } from './icon-ids.js'
import { EMPTY_META } from './meta.js'
import { styles } from './styles.js'

const h = React.createElement

function folderLabel(path) {
  const clean = String(path).replace(/[\\/]+$/, '')
  const parts = clean.split(/[\\/]/)
  return parts[parts.length - 1] || clean
}

/**
 * Edit one Workspace's name, source folders, icon and color.
 *
 * The name goes through WorkspaceController.rename (the only Host mutation);
 * appearance and extra source folders stay in the browser-local meta store.
 */
export function WorkspaceEditorDialog({
  request, t, workspaces, list, initialMeta, metaStore, pickDirectory, onClose,
}) {
  const workspaceId = request.workspaceId
  const current = list.items.find(item => item.workspaceId === workspaceId)
  const primary = current?.path ?? request.path
  const baseMeta = initialMeta ?? EMPTY_META
  // The menu target carries the host's localized display title (for example
  // the default workspace's translated name), so seed the field from it.
  const [name, setName] = React.useState(
    () => request.displayTitle || current?.title || '',
  )
  const [icon, setIcon] = React.useState(() => baseMeta.icon ?? DEFAULT_ICON_ID)
  const [color, setColor] = React.useState(() => baseMeta.color ?? null)
  const [folders, setFolders] = React.useState(
    () => baseMeta.folders.filter(path => path !== primary),
  )
  const [picking, setPicking] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState(null)
  const busy = picking || saving

  const trimmed = name.trim()
  const duplicate = trimmed !== ''
    && list.items.some(item => item.workspaceId !== workspaceId && item.title === trimmed)
  const nameError = trimmed === '' ? t('nameRequired') : duplicate ? t('nameDuplicate') : null
  const invalid = nameError !== null
  const inputId = React.useId()
  const nameErrorId = `${inputId}-error`

  React.useEffect(() => {
    if (list.phase === 'ready' && current === undefined) onClose()
  }, [list.phase, current, onClose])

  async function addFolder() {
    if (busy) return
    setPicking(true)
    setError(null)
    try {
      const path = await pickDirectory()
      if (typeof path !== 'string' || path === '' || path === primary) return
      setFolders(previous => previous.includes(path) ? previous : [...previous, path])
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : t('pickFailed'))
    } finally {
      setPicking(false)
    }
  }

  async function save() {
    if (busy || invalid) return
    if (current === undefined) {
      onClose()
      return
    }
    setSaving(true)
    setError(null)
    try {
      metaStore.set(workspaceId, {
        icon: icon === DEFAULT_ICON_ID ? null : icon,
        color,
        folders,
      })
    } catch {
      setSaving(false)
      setError(t('saveFailed'))
      return
    }
    try {
      if (trimmed !== current.title) {
        if (!workspaces?.rename) throw new Error(t('saveFailed'))
        await workspaces.rename(workspaceId, trimmed)
      }
      onClose()
    } catch (reason) {
      // Restore the previous appearance when the name could not be written.
      try { metaStore.set(workspaceId, baseMeta) } catch { /* keep the rename failure */ }
      setSaving(false)
      setError(reason instanceof Error && reason.message ? reason.message : t('saveFailed'))
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void save()
    }
  }

  const sourceFolders = [primary, ...folders].filter(path => typeof path === 'string' && path !== '')

  const footer = h(React.Fragment, null,
    h(Button, {
      variant: 'outline', disabled: busy, onClick: onClose,
    }, t('cancel')),
    h(Button, {
      variant: 'primary', disabled: busy || invalid, onClick: save,
    }, saving ? t('saving') : t('save')),
  )

  return h(Modal, {
    open: true,
    onClose: () => { if (!busy) onClose() },
    title: t('title'),
    closeLabel: t('close'),
    className: 'wsed-dialog',
    contentClassName: 'wsed-content',
    footer,
  },
  h('style', null, styles),
  h('div', { className: 'wsed-form', onKeyDown },
    h('section', { className: 'wsed-section', 'aria-labelledby': `${inputId}-sources` },
      h('div', { className: 'wsed-section-head' },
        h('h3', { className: 'wsed-section-title', id: `${inputId}-sources` }, t('sources')),
        h(Button, {
          variant: 'ghost',
          size: 'sm',
          icon: h(IconPlusOutlineRegular, { size: 14 }),
          disabled: busy,
          onClick: addFolder,
        }, t('addFolder')),
      ),
      h('div', { className: 'wsed-folder-list' },
        sourceFolders.map((path, index) => {
          const primaryRow = path === primary && index === 0
          const label = folderLabel(path)
          return h('div', {
            key: primaryRow ? 'primary' : `extra:${path}`,
            className: 'wsed-folder',
          },
          h('span', { className: 'wsed-folder-icon' }, h(IconFolderCloseRegular, { size: 16 })),
          h('span', { className: 'wsed-folder-name', title: path }, label),
          primaryRow
            ? h(Tag, { tone: 'info', className: 'wsed-folder-tag' }, t('primary'))
            : h(React.Fragment, null,
              h(Tag, { tone: 'neutral', className: 'wsed-folder-tag' }, t('secondary')),
              h('button', {
                type: 'button',
                className: 'wsed-folder-remove',
                'aria-label': t('removeFolder', { name: label }),
                disabled: busy,
                onClick: () => { setFolders(previous => previous.filter(item => item !== path)) },
              }, h(IconCloseOutlineRegular, { size: 14 }))),
          )
        }),
      ),
      folders.length > 0 && h('p', { className: 'wsed-hint' }, t('foldersHint')),
    ),

    h('div', { className: 'wsed-section' },
      h('label', { className: 'wsed-section-title', htmlFor: inputId }, t('name')),
      h(Input, {
        id: inputId,
        className: 'wsed-name',
        value: name,
        disabled: saving,
        'data-modal-autofocus': '',
        'aria-invalid': invalid || undefined,
        'aria-describedby': nameError ? nameErrorId : undefined,
        onFocus: event => event.target.select(),
        onChange: event => { setName(event.target.value); setError(null) },
      }),
      nameError !== null && h('p', { className: 'wsed-error', id: nameErrorId, role: 'alert' }, nameError),
    ),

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
