import React from 'react'
import {
  Button, IconCloseOutlineRegular, IconFolderCloseRegular, IconPlusOutlineRegular,
  IconWarningTriangleOutlineRegular, Input, Modal, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { COLORS } from './colors.js'
import { ICON_CHOICES } from './icons.js'
import { DEFAULT_ICON_ID } from './icon-ids.js'
import { EMPTY_META } from './meta.js'
import { styles } from './styles.js'

const h = React.createElement
const ROOT = /^(?:[/\\]|[A-Za-z]:[/\\])$/
const DEFAULT_WORKSPACE_DIRECTORY = 'default-workspace'

function isWindowsStylePath(value) {
  return /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\')
}

function abbreviateHomePath(path, home) {
  if (home === undefined || home === '') return path
  if (isWindowsStylePath(path) || isWindowsStylePath(home)) return path
  const root = home.replace(/\/+$/, '')
  if (root === '' || root === '/') return path
  if (path.replace(/\/+$/, '') === root) return '~'
  if (path.startsWith(`${root}/`)) return `~${path.slice(root.length)}`
  return path
}

function pathPartsOf(path) {
  const trimmed = path.replace(/[/\\]+$/, '')
  if (trimmed === '') return { directory: '', name: path }
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1
  return { directory: trimmed.slice(0, cut), name: trimmed.slice(cut) }
}

function workspaceDisplayTitle(title, localizedDefault) {
  return title === DEFAULT_WORKSPACE_DIRECTORY ? localizedDefault : title
}

/** Why the dialog shows its error line: a refused save by its kind, or a failed folder pick in the picker's words. */
function failureOf(reason) {
  const code = reason?.name === 'WorkspaceCommandError' ? reason?.rpcError?.code : undefined
  if (code === 'workspace/environment-resources-invalid') return { kind: 'foldersInvalid' }
  if (code === 'workspace/not-found' || code === 'workspace/environment-not-found') return { kind: 'gone' }
  return { kind: 'saveFailed' }
}

function errorText(error, anyUnavailable, t, appearanceT) {
  if (error.kind === 'pick') return error.message
  if (error.kind === 'appearanceSave') return appearanceT('appearanceSaveFailed')
  if (error.kind === 'foldersInvalid' && anyUnavailable) return t('project.error.foldersUnavailable')
  return t(`project.error.${error.kind}`)
}

function folderParts(path, home) {
  const { directory, name } = pathPartsOf(abbreviateHomePath(path, home))
  return { name, parent: ROOT.test(directory) ? directory : directory.replace(/[/\\]+$/, '') }
}

function resourceListKey(resources) {
  return resources.map(resource => `${resource.kind}\0${resource.path}`).join('\0')
}

function sameResources(left, right) {
  return resourceListKey(left) === resourceListKey(right)
}

function folderRow({ path, home, main, sole, editable, unavailable, busy, onMakeMain, onRemove, t }) {
  const { name, parent } = folderParts(path, home)
  return h('li', { className: 'wsed-folder-row', key: path, 'data-project-folder': '', 'data-unavailable': unavailable ? '' : undefined },
    h('span', { className: 'wsed-folder-icon', 'aria-hidden': 'true' },
      unavailable ? h(IconWarningTriangleOutlineRegular, { size: 16 }) : h(IconFolderCloseRegular, { size: 16 })),
    h('span', { className: 'wsed-folder', title: path },
      h('span', { className: 'wsed-folder-name' }, name),
      unavailable
        ? h('span', { className: 'wsed-unavailable', title: t('project.folder.unavailableReason') }, t('project.folder.unavailable'))
        : parent !== '' ? h('span', { className: 'wsed-folder-parent' }, parent) : null),
    main && !sole && h('span', { className: 'wsed-main-tag' }, t('project.folder.main')),
    !main && editable && h(Button, { size: 'sm', disabled: busy || unavailable, onClick: onMakeMain }, t('project.folder.makeMain')),
    editable && h(Tooltip, { label: t('project.folder.remove', { name }), side: 'bottom', delayMs: 500, portal: true },
      h(Button, {
        size: 'sm', className: 'wsed-remove-folder', 'aria-label': t('project.folder.remove', { name }),
        disabled: busy || sole, onClick: onRemove,
      }, h(IconCloseOutlineRegular, { size: 14 }))))
}

/**
 * The combined Edit workspace dialog: official name and folder editing first,
 * then workspace icon and accent color. Triggered through the official edit
 * request store; folder picking runs through the official `directory.browser`
 * Factory via `renderFactorySlot`.
 */
export function WorkspaceEditorDialog(props) {
  const workspaceId = props.useEditProjectRequest(value => value)
  const project = props.useWorkspaces(snapshot => snapshot.items.find(item => item.workspaceId === workspaceId))
  if (project === undefined) return null
  return h(ProjectForm, { key: project.workspaceId, ...props, project })
}

function ProjectForm({
  project, useEnvironments, useHostInfo, useDirectoryFlow, useUnavailableDirectories, useRemoteAccess,
  renderFactorySlot, saveProject, settleEditProject, checkFolders, t, metaStore, appearanceT,
}) {
  const savedResources = useEnvironments(list => list.find(row => row.environmentId === project.defaultEnvironmentId)?.resources)
  const home = useHostInfo(info => info.home)
  const flowAvailable = useDirectoryFlow(occupied => occupied)
  const mayChangeFolders = useRemoteAccess('workspace/updateEnvironment')
  const foldersEditable = mayChangeFolders && savedResources !== undefined
  const listedFolders = savedResources ?? [{ kind: 'dir', path: project.path }]
  const listedKey = resourceListKey(listedFolders)
  const shownTitle = workspaceDisplayTitle(project.title, t('workspace.defaultName'))
  const [editedName, setEditedName] = React.useState(null)
  const draft = editedName ?? shownTitle
  const [editedFolders, setEditedFolders] = React.useState(null)
  const folders = editedFolders ?? listedFolders
  const [flowOpen, setFlowOpen] = React.useState(false)
  const unavailable = useUnavailableDirectories(paths => paths)
  const mayCheckFolders = useRemoteAccess('workspace/checkResources')
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState(null)
  const composing = React.useRef(false)
  const savingRef = React.useRef(false)
  const appliedTitleRef = React.useRef(null)
  const appliedResourcesRef = React.useRef(null)
  const foldersLabelId = React.useId()

  const initialMetaRef = React.useRef(null)
  if (initialMetaRef.current === null) {
    initialMetaRef.current = metaStore.get?.(project.workspaceId) ?? EMPTY_META
  }
  const baseMeta = initialMetaRef.current
  const [icon, setIcon] = React.useState(() => baseMeta.icon ?? DEFAULT_ICON_ID)
  const [color, setColor] = React.useState(() => baseMeta.color ?? null)
  const appliedMetaRef = React.useRef({ icon: baseMeta.icon ?? null, color: baseMeta.color ?? null })

  React.useEffect(() => {
    if (!mayCheckFolders || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const check = () => { checkFolders(listedFolders) }
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [listedKey, mayCheckFolders, checkFolders])

  React.useEffect(() => {
    if (flowOpen && !flowAvailable) setFlowOpen(false)
  }, [flowOpen, flowAvailable])

  const close = () => {
    if (!saving && !savingRef.current) settleEditProject()
  }

  async function save() {
    if (savingRef.current || saving || draft.trim() === '') return false
    const trimmed = draft.trim()
    const iconToSave = icon === DEFAULT_ICON_ID ? null : icon
    const appliedMeta = appliedMetaRef.current
    const metaPending = iconToSave !== appliedMeta.icon || color !== appliedMeta.color
    const titlePending = (trimmed !== project.title && trimmed !== shownTitle) && appliedTitleRef.current !== trimmed
    const foldersKey = resourceListKey(folders)
    const foldersPending = !sameResources(folders, listedFolders) && appliedResourcesRef.current !== foldersKey

    if (!titlePending && !foldersPending && !metaPending) {
      settleEditProject()
      return true
    }

    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      if (titlePending || foldersPending) {
        await saveProject(project, {
          ...titlePending ? { title: trimmed } : {},
          ...foldersPending ? { resources: folders } : {},
        })
        if (titlePending) appliedTitleRef.current = trimmed
        if (foldersPending) appliedResourcesRef.current = foldersKey
      }
    } catch (reason) {
      const failure = failureOf(reason)
      setSaving(false)
      setError(failure)
      if (failure.kind === 'foldersInvalid' && mayCheckFolders) checkFolders(folders)
      savingRef.current = false
      return false
    }

    try {
      if (metaPending) {
        await metaStore.set(project.workspaceId, { icon: iconToSave, color })
        appliedMetaRef.current = { icon: iconToSave, color }
      }
      settleEditProject()
      return true
    } catch {
      setSaving(false)
      setError({ kind: 'appearanceSave' })
      savingRef.current = false
      return false
    }
  }

  const blocked = saving || draft.trim() === ''
  const footer = h(React.Fragment, null,
    h(Button, { variant: 'outline', disabled: saving, onClick: close }, t('cancel')),
    h(Button, { variant: 'primary', disabled: blocked, onClick: () => { void save() } },
      saving ? appearanceT('saving') : t('save')),
  )

  const flowOwner = {
    open: flowOpen,
    busy: false,
    onPicked: (path) => {
      setFlowOpen(false)
      setError(null)
      if (!folders.some(other => other.path === path)) setEditedFolders([...folders, { kind: 'dir', path }])
    },
    onCancel: () => setFlowOpen(false),
    onError: (message) => {
      setFlowOpen(false)
      setError({ kind: 'pick', message })
    },
  }
  const isUnavailable = path => typeof unavailable?.has === 'function' && unavailable.has(path)

  return h(React.Fragment, null,
    h(Modal, {
      open: true,
      onClose: close,
      title: t('project.edit.title'),
      closeLabel: t('close'),
      className: 'wsed-dialog',
      contentClassName: 'wsed-content',
      footer,
    },
    h('style', null, styles),
    h('div', {
      className: 'wsed-form',
      onKeyDown: (event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          void save()
        }
      },
    },
    h(Input, {
      className: 'wsed-name-input',
      value: draft,
      'aria-label': t('field.workspaceName'),
      'data-modal-autofocus': true,
      disabled: saving,
      onFocus: event => event.target.select(),
      onChange: (event) => { setEditedName(event.target.value); setError(null) },
      onCompositionStart: () => { composing.current = true },
      onCompositionEnd: () => { composing.current = false },
      onKeyDown: (event) => {
        if (event.key !== 'Enter' || composing.current) return
        event.preventDefault()
        void save()
      },
    }),
    h('div', { className: 'wsed-field-label', id: foldersLabelId }, t('project.field.folders')),
    h('div', { className: 'wsed-folder-list' },
      h('ul', { className: 'wsed-folders', 'aria-labelledby': foldersLabelId },
        folders.map(({ path }, index) => folderRow({
          path,
          home,
          main: index === 0,
          sole: folders.length === 1,
          editable: foldersEditable,
          unavailable: isUnavailable(path),
          busy: saving,
          onMakeMain: () => setEditedFolders([...folders.filter(other => other.path === path), ...folders.filter(other => other.path !== path)]),
          onRemove: () => setEditedFolders(folders.filter(other => other.path !== path)),
          t,
        }))),
      foldersEditable && flowAvailable && h('div', { className: 'wsed-add-row' },
        h(Button, {
          variant: 'ghost', className: 'wsed-add-folder', icon: h(IconPlusOutlineRegular, { size: 14 }),
          disabled: saving || flowOpen, onClick: () => setFlowOpen(true),
        }, t('project.folder.add'))),
    ),
    foldersEditable && h('p', { className: 'wsed-hint' }, t('project.field.foldersHint')),

    h('div', { className: 'wsed-appearance' },
      h('div', { className: 'wsed-section' },
        h('h3', { className: 'wsed-section-title', id: `${foldersLabelId}-icons` }, appearanceT('icon')),
        h('div', {
          className: 'wsed-icon-grid', role: 'group', 'aria-labelledby': `${foldersLabelId}-icons`,
        }, ICON_CHOICES.map(choice => h('button', {
          key: choice.id,
          type: 'button',
          className: 'wsed-icon-choice',
          'aria-label': choice.id === DEFAULT_ICON_ID ? appearanceT('systemIcon') : appearanceT(`icon.${choice.id}`),
          'aria-pressed': icon === choice.id,
          style: icon === choice.id && color !== null ? { '--wsed-choice-color': color } : undefined,
          disabled: saving,
          onClick: () => setIcon(choice.id),
        }, h(choice.Icon, { size: 18 })))),
      ),
      h('div', { className: 'wsed-section' },
        h('h3', { className: 'wsed-section-title', id: `${foldersLabelId}-colors` }, appearanceT('color')),
        h('div', {
          className: 'wsed-color-grid', role: 'group', 'aria-labelledby': `${foldersLabelId}-colors`,
        },
        h('button', {
          key: 'system',
          type: 'button',
          className: 'wsed-color-choice',
          'aria-label': appearanceT('systemColor'),
          'aria-pressed': color === null,
          disabled: saving,
          onClick: () => setColor(null),
        }, h('span', { className: 'wsed-swatch', 'data-system': 'true' })),
        COLORS.map(hex => h('button', {
          key: hex,
          type: 'button',
          className: 'wsed-color-choice',
          'aria-label': appearanceT('colorLabel', { color: hex }),
          'aria-pressed': color === hex,
          disabled: saving,
          style: { '--wsed-swatch-color': hex },
          onClick: () => setColor(hex),
        }, h('span', { className: 'wsed-swatch' })))),
      ),
    ),

    error !== null && h('p', { className: 'wsed-error', role: 'alert' },
      errorText(error, folders.some(folder => isUnavailable(folder.path)), t, appearanceT)),
    )),
    typeof renderFactorySlot === 'function' ? renderFactorySlot('directory.browser', flowOwner, { fallback: null }) : null,
  )
}
