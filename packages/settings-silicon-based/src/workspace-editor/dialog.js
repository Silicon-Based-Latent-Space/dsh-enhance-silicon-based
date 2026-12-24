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
import { EMPTY_META, MAX_FOLDERS, MAX_FOLDER_LENGTH } from './meta.js'
import { styles } from './styles.js'

const h = React.createElement

function folderLabel(path) {
  const clean = String(path).replace(/[\\/]+$/, '')
  const parts = clean.split(/[\\/]/)
  return parts[parts.length - 1] || clean
}

function isAbsolutePath(path) {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
}

/**
 * Edit one Workspace's name, source folders, icon and color.
 *
 * The name goes through WorkspaceController.rename; appearance and extra
 * source folders are persisted to the unified Host config via metaStore
 * (localStorage is only the synchronous cache).
 *
 * Save semantics:
 * - Host persistence is awaited before the dialog closes.
 * - Rename runs first; a successful rename is remembered so retrying after a
 *   Host metadata failure does not repeat rename errors.
 * - On failure the dialog stays open with a localized error and keeps the
 *   user's edits (no blind rollback to the dialog-open baseMeta snapshot).
 */
export function WorkspaceEditorDialog({
  request, t, workspaces, list, initialMeta, metaStore, pickDirectory, checkDirectory, onClose,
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
  const [folderDraft, setFolderDraft] = React.useState('')
  const [missing, setMissing] = React.useState(() => ({}))
  const [picking, setPicking] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState(null)
  const savingRef = React.useRef(false)
  const renamedToRef = React.useRef(null)
  const busy = picking || saving

  const trimmed = name.trim()
  const duplicate = trimmed !== ''
    && list.items.some(item => item.workspaceId !== workspaceId && item.title === trimmed)
  const nameError = trimmed === '' ? t('nameRequired') : duplicate ? t('nameDuplicate') : null
  const invalid = nameError !== null
  const foldersOverLimit = folders.length > MAX_FOLDERS
  const foldersAtLimit = folders.length >= MAX_FOLDERS
  const inputId = React.useId()
  const nameErrorId = `${inputId}-error`

  React.useEffect(() => {
    if (list.phase === 'ready' && current === undefined) onClose()
  }, [list.phase, current, onClose])

  const foldersKey = JSON.stringify(folders)
  React.useEffect(() => {
    if (typeof checkDirectory !== 'function') return undefined
    let cancelled = false
    const targets = [...new Set([primary, ...folders].filter(path => typeof path === 'string' && path !== ''))]
    void Promise.all(targets.map(async path => {
      let ok = null
      try { ok = await checkDirectory(path) } catch { ok = null }
      return [path, ok === false]
    })).then(entries => {
      if (cancelled) return
      const next = {}
      for (const [path, isMissing] of entries) if (isMissing) next[path] = true
      setMissing(next)
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkDirectory, primary, foldersKey])

  function validateCandidate(path) {
    if (!path) return t('folderEmpty')
    if (path.length > MAX_FOLDER_LENGTH) return t('folderTooLong')
    if (!isAbsolutePath(path)) return t('folderNotAbsolute')
    if (path === primary) return t('folderIsPrimary')
    if (folders.includes(path)) return t('folderDuplicate')
    if (folders.length >= MAX_FOLDERS) return t('foldersTooMany', { max: MAX_FOLDERS })
    return null
  }

  async function addFolder(inputPath) {
    if (busy) return false
    const manual = inputPath !== undefined || folderDraft !== ''
    const raw = inputPath !== undefined ? inputPath : folderDraft
    if (manual) {
      const path = typeof raw === 'string' ? raw.trim() : ''
      const problem = validateCandidate(path)
      if (problem !== null) {
        setError(problem)
        return false
      }
      setFolders(previous => previous.includes(path) ? previous : [...previous, path])
      if (inputPath === undefined) setFolderDraft('')
      setError(null)
      return true
    }
    if (foldersAtLimit) {
      setError(t('foldersTooMany', { max: MAX_FOLDERS }))
      return false
    }
    setPicking(true)
    setError(null)
    try {
      const picked = await pickDirectory()
      // Cancelling the native OS picker simply leaves the list unchanged.
      if (picked === null || picked === undefined || picked === '') return false
      const path = typeof picked === 'string' ? picked.trim() : ''
      const problem = validateCandidate(path)
      if (problem !== null) {
        setError(problem)
        return false
      }
      setFolders(previous => previous.includes(path) ? previous : [...previous, path])
      return true
    } catch {
      setError(t('pickFailed'))
      return false
    } finally {
      setPicking(false)
    }
  }

  async function save() {
    if (savingRef.current || busy) return false
    if (invalid) {
      setError(nameError)
      return false
    }
    if (foldersOverLimit) {
      setError(t('foldersTooMany', { max: MAX_FOLDERS }))
      return false
    }
    if (current === undefined) {
      onClose()
      return false
    }
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      if (trimmed !== current.title && trimmed !== renamedToRef.current) {
        if (!workspaces?.rename) throw Object.assign(new Error('rename'), { stage: 'rename' })
        try {
          await workspaces.rename(workspaceId, trimmed)
        } catch (reason) {
          throw Object.assign(new Error('rename'), { stage: 'rename', cause: reason })
        }
        renamedToRef.current = trimmed
      }
      try {
        await metaStore.set(workspaceId, {
          icon: icon === DEFAULT_ICON_ID ? null : icon,
          color,
          folders,
        })
      } catch (reason) {
        throw Object.assign(new Error('host'), { stage: 'host', cause: reason })
      }
      onClose()
      return true
    } catch (reason) {
      setSaving(false)
      setError(t(reason?.stage === 'rename' ? 'renameFailed' : 'saveFailed'))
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

  const sourceFolders = [primary, ...folders].filter(path => typeof path === 'string' && path !== '')

  const footer = h(React.Fragment, null,
    h(Button, {
      variant: 'outline', disabled: busy, onClick: onClose,
    }, t('cancel')),
    h(Button, {
      variant: 'primary', disabled: busy || invalid, onClick: () => { void save() },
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
          disabled: busy || foldersAtLimit,
          onClick: () => { void addFolder() },
        }, t('addFolder')),
      ),
      h('div', { className: 'wsed-add-row' },
        h(Input, {
          className: 'wsed-folder-input',
          value: folderDraft,
          disabled: busy,
          placeholder: t('folderPathPlaceholder'),
          'aria-label': t('folderPathLabel'),
          onChange: event => { setFolderDraft(event.target.value); setError(null) },
          onKeyDown: event => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault()
              event.stopPropagation()
              void addFolder()
            }
          },
        }),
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
              missing[path] === true && h('span', { className: 'wsed-folder-missing' }, t('folderMissing')),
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
      foldersOverLimit
        ? h('p', { className: 'wsed-error', role: 'alert' }, t('foldersTooMany', { max: MAX_FOLDERS }))
        : foldersAtLimit
          ? h('p', { className: 'wsed-hint' }, t('foldersLimitHint', { max: MAX_FOLDERS }))
          : folders.length > 0 && h('p', { className: 'wsed-hint' }, t('foldersHint')),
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
