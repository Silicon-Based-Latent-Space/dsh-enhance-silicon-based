import React from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SubagentPicker } from './SubagentsSettings.js'
import { routeKey } from './settings.js'
import { PERMISSIONS } from './templates.js'
import { AVATARS, DEFAULT_AVATAR_ID, resolveAvatar } from './avatars.js'
import { ChoiceMenu } from './choice-menu.js'
import { DEFAULT_ID, DEFAULT_NAME } from '../host/default.js'

const h = React.createElement
// A body portal would be inert behind the browser's modal top layer.
const useDialogPortal = () => React.Fragment

function permissionLabel(t, permission) {
  return t(permission ? `perm_${permission}` : 'tplPermissionInherit')
}

const noopSubscribe = () => () => {}

export function TemplatesManager({ active, store, t, controller, draftStore, ...hooks }) {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const { allowed, modelsPending, savedDefault, defaultWritable, generation, modelRevision } =
    React.useSyncExternalStore(controller.store.subscribe, controller.store.getSnapshot)
  const [localEditing, setLocalEditing] = React.useState(null)
  const sharedEditing = React.useSyncExternalStore(
    draftStore ? draftStore.subscribe : noopSubscribe,
    draftStore ? draftStore.getSnapshot : () => null,
  )
  const editing = draftStore ? sharedEditing : localEditing
  const setEditing = next => {
    if (!draftStore) { setLocalEditing(next); return }
    draftStore.set(typeof next === 'function' ? next(draftStore.getSnapshot()) : next)
  }
  const [savingDefault, setSavingDefault] = React.useState(false)
  const submitting = React.useRef(false)
  const [deleting, setDeleting] = React.useState(null)
  const [error, setError] = React.useState(null)
  const id = React.useId()
  const dialog = React.useRef(null)
  const confirmDialog = React.useRef(null)
  const confirmCancel = React.useRef(null)
  const nameInput = React.useRef(null)
  const list = React.useRef(null)
  const returnId = React.useRef(null)
  const busy = state.saving || savingDefault
  const isDefault = editing?.id === DEFAULT_ID
  const displayName = item => item.id === DEFAULT_ID && item.name === DEFAULT_NAME ? t('tplDefaultName') : item.name
  const displayDescription = item => item.id === DEFAULT_ID ? t('tplDefaultDescription') : item.description
  const modelLabel = item => {
    const model = item.id === DEFAULT_ID ? savedDefault : item.model
    return model ? `${model.provider} · ${model.model}` : t(item.id === DEFAULT_ID ? 'defaultInherit' : 'tplModelInherit')
  }
  const unauthorized = route => Boolean(route && allowed && !allowed.some(item => routeKey(item) === routeKey(route)))
  const invalidModel = !isDefault && unauthorized(editing?.model)
  const open = active && Boolean(editing)
  const deletingItem = state.items.find(item => item.id === deleting)
  const confirmOpen = active && Boolean(deletingItem)
  React.useLayoutEffect(() => {
    if (!open) return
    const modal = dialog.current
    modal.showModal()
    nameInput.current.focus({ preventScroll: true })
    return () => modal.close()
  }, [open])
  React.useLayoutEffect(() => {
    if (!confirmOpen) return
    const modal = confirmDialog.current
    modal.showModal()
    confirmCancel.current.focus({ preventScroll: true })
    return () => modal.close()
  }, [confirmOpen])
  React.useLayoutEffect(() => {
    if (open && !busy && error === 'tplDuplicate') nameInput.current?.focus()
  }, [open, busy, error])
  React.useEffect(() => {
    if (active) void store.load()
    if (!active) setDeleting(null)
  }, [active, store])
  React.useEffect(() => {
    if (open && controller.catalog.getSnapshot().status === 'idle') void controller.catalog.load()
  }, [open, controller])
  React.useLayoutEffect(() => {
    if (!active || editing || deleting || busy || returnId.current === null) return
    const buttons = [...list.current.querySelectorAll('[data-template-action]')]
    const target = buttons.find(button => button.dataset.templateAction === returnId.current) ?? buttons[0]
    target?.focus()
    returnId.current = null
  }, [active, editing, busy, deleting])
  if (!active) return null

  const startEdit = item => {
    setError(null)
    setDeleting(null)
    returnId.current = item.id ?? ''
    setEditing(item.id === DEFAULT_ID
      ? { ...item, name: displayName(item), description: displayDescription(item), originalName: item.name,
        model: savedDefault, modelRevision, modelChanged: false }
      : { ...item })
  }
  const dismiss = () => {
    if (submitting.current || store.getSnapshot().saving) return
    setError(null)
    setEditing(null)
  }
  const startCreate = () => startEdit({
    name: '', description: '', systemPrompt: '', avatar: DEFAULT_AVATAR_ID, model: null, permission: 'workspace-write',
  })
  const patch = delta => {
    if (submitting.current || store.getSnapshot().saving) return false
    setEditing(cur => cur && { ...cur, ...delta })
    setError(null)
    return true
  }

  const save = async () => {
    if (!editing || submitting.current || store.getSnapshot().saving || invalidModel || modelsPending) return
    if (!editing.name.trim()) { setError('tplNameRequired'); nameInput.current?.focus(); return }
    if (isDefault && editing.modelChanged && editing.modelRevision !== modelRevision) { setError('tplModelConflict'); return }
    submitting.current = true
    if (isDefault) setSavingDefault(true)
    setError(null)
    try {
      const input = {
        name: isDefault && editing.name === t('tplDefaultName') && editing.originalName === DEFAULT_NAME ? DEFAULT_NAME : editing.name,
        systemPrompt: editing.systemPrompt, avatar: editing.avatar,
        ...(isDefault ? {} : { model: editing.model, description: editing.description }), permission: editing.permission,
      }
      if (editing.id) await store.update(editing.id, input)
      else await store.create(input)
      if (isDefault && editing.modelChanged) {
        const saved = await controller.saveDefault(editing.model, editing.modelRevision, generation).catch(() => false)
        if (!saved) { setError('tplModelFailed'); return }
      }
      setEditing(null)
    } catch (e) {
      setError(e?.code === 'duplicate-name' ? 'tplDuplicate' : 'tplSaveFailed')
    } finally {
      submitting.current = false
      if (isDefault) setSavingDefault(false)
    }
  }

  const remove = async item => {
    if (item.id === DEFAULT_ID || store.getSnapshot().saving) return
    setError(null)
    returnId.current = item.id
    try {
      await store.remove(item.id)
      setDeleting(null)
    } catch {
      // Keep the confirmation open so the failure is visible in context.
      setError('tplDeleteFailed')
    }
  }
  const dismissDelete = () => {
    if (store.getSnapshot().saving) return
    setError(null)
    setDeleting(null)
  }

  let editor = null
  if (editing) {
    const invalidName = error === 'tplNameRequired' || error === 'tplDuplicate'
    editor = h('dialog', {
      ref: dialog, className: 'sbs-tpl-dialog', 'aria-modal': true, 'aria-labelledby': `${id}-title`, 'aria-busy': busy,
      // Nested menus handle Escape first. Only an uncancelled native close
      // request may dismiss the editor, and never while a write is pending.
      onCancel: event => { event.preventDefault(); dismiss() },
      onKeyDown: event => {
        if (event.key === 'Escape' && (event.repeat || event.nativeEvent.isComposing)) event.preventDefault()
      },
    },
    h('header', { className: 'sbs-tpl-form-head' },
      h('h2', { className: 'sbs-heading', id: `${id}-title` }, t(editing.id ? 'tplEditTitle' : 'tplCreateTitle')),
      h('button', { type: 'button', className: 'sbs-tpl-close', disabled: busy, onClick: dismiss, 'aria-label': t('tplClose') },
        h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true },
          h('path', { d: 'M4 4l8 8M4 12l8-8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })))),
    h('div', { className: 'sbs-tpl-form' },
      h('div', { className: 'sbs-avatar-chips', role: 'group', 'aria-label': t('tplAvatar') },
        AVATARS.map(a => h('button', {
          key: a.id, type: 'button', className: 'sbs-avatar-chip', disabled: busy,
          'data-on': editing.avatar === a.id ? '' : undefined,
          'aria-pressed': editing.avatar === a.id,
          'aria-label': t(`avatar_${a.id}`), title: t(`avatar_${a.id}`),
          onClick: () => patch({ avatar: a.id }),
        }, h('img', { src: a.src, width: 28, height: 28, alt: '' })))),
      h('label', { className: 'sbs-label', htmlFor: `${id}-name` }, t('tplName')),
      h('input', {
        id: `${id}-name`, className: 'sbs-input', value: editing.name, maxLength: 64, disabled: busy,
        ref: nameInput, required: true, 'aria-invalid': invalidName || undefined,
        'aria-describedby': invalidName ? `${id}-error` : undefined,
        onChange: e => patch({ name: e.target.value }),
      }),
      invalidName && h('p', { id: `${id}-error`, className: 'sbs-invalid', role: 'alert' }, t(error)),
      h('label', { className: 'sbs-label', htmlFor: `${id}-desc` }, t('tplDesc')),
      h('textarea', {
        id: `${id}-desc`, className: `sbs-input sbs-tpl-textarea${isDefault ? ' sbs-tpl-fixed' : ''}`,
        value: editing.description ?? '', maxLength: isDefault ? undefined : 2000, disabled: busy, readOnly: isDefault,
        'aria-describedby': isDefault ? `${id}-desc-fixed` : undefined,
        onChange: isDefault ? undefined : e => patch({ description: e.target.value }),
      }),
      isDefault && h('p', { id: `${id}-desc-fixed`, className: 'sbs-hint' }, t('tplDescFixed')),
      h('label', { className: 'sbs-label', htmlFor: `${id}-system` }, t('tplSystemPrompt')),
      h('textarea', {
        id: `${id}-system`, className: 'sbs-input sbs-tpl-textarea sbs-tpl-system', value: editing.systemPrompt ?? '', maxLength: 8000, disabled: busy,
        onChange: e => patch({ systemPrompt: e.target.value }),
      }),
      h('div', { className: 'sbs-toggle-row sbs-choice-row' },
        h('div', { className: 'sbs-toggle-label' },
          h('p', { className: 'sbs-label' }, t('tplModel')),
          h('p', { className: 'sbs-hint', id: `${id}-model` }, t(isDefault ? 'defaultHint' : 'tplModelHint')),
          invalidModel && h('p', { className: 'sbs-invalid', role: 'alert' }, t('tplUnauthorized'))),
        h(SubagentPicker, {
          ...hooks, useDocumentPortal: useDialogPortal, catalog: controller.catalog, t, allowed: isDefault ? null : allowed, value: editing.model,
          retained: [editing.model], onChange: model => patch({ model, modelChanged: true }), unsetLabel: t(isDefault ? 'defaultInherit' : 'tplModelInherit'),
          labelText: t('tplModel'), hintId: `${id}-model`, locked: busy || modelsPending || (isDefault && !defaultWritable),
        })),
      h('div', { className: 'sbs-toggle-row sbs-choice-row' },
        h('div', { className: 'sbs-toggle-label' },
          h('p', { className: 'sbs-label' }, t('tplPermission')),
          h('p', { className: 'sbs-hint', id: `${id}-permission` }, t('tplPermissionHint'))),
        h(ChoiceMenu, {
          label: t('tplPermission'), hintId: `${id}-permission`,
          options: ['', ...PERMISSIONS].map(key => ({ id: key, label: permissionLabel(t, key) })),
          value: editing.permission ?? '',
          onChange: value => patch({ permission: value || null }),
          disabled: busy,
        }))),
    h('footer', { className: 'sbs-actions' },
      error && !invalidName && h('p', { className: 'sbs-invalid', role: 'alert' }, t(error)),
      modelsPending && h('p', { className: 'sbs-notice', role: 'status' }, t('loadingSettings')),
      h('button', { type: 'button', className: 'sbs-reset', disabled: busy, onClick: dismiss }, t('tplCancel')),
      h('button', { type: 'button', className: 'sbs-save', disabled: busy || modelsPending || invalidModel, onClick: save },
        busy ? t('saving') : t('save'))))
  }

  let confirm = null
  if (deletingItem) {
    confirm = h('dialog', {
      ref: confirmDialog, className: 'sbs-tpl-dialog sbs-tpl-confirm', 'aria-modal': true,
      'aria-labelledby': `${id}-delete-title`, 'aria-describedby': `${id}-delete-warning`, 'aria-busy': busy,
      onCancel: event => { event.preventDefault(); dismissDelete() },
      onKeyDown: event => {
        if (event.key === 'Escape' && (event.repeat || event.nativeEvent.isComposing)) event.preventDefault()
      },
    },
    h('header', { className: 'sbs-tpl-form-head' },
      h('h2', { className: 'sbs-heading', id: `${id}-delete-title` }, t('tplDeleteTitle')),
      h('button', { type: 'button', className: 'sbs-tpl-close', disabled: busy, onClick: dismissDelete, 'aria-label': t('tplClose') },
        h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true },
          h('path', { d: 'M4 4l8 8M4 12l8-8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })))),
    h('div', { className: 'sbs-tpl-form' },
      h('p', { className: 'sbs-label' }, displayName(deletingItem)),
      h('p', { className: 'sbs-hint', id: `${id}-delete-warning` }, t('tplDeleteWarning'))),
    h('footer', { className: 'sbs-actions' },
      error && h('p', { className: 'sbs-invalid', role: 'alert' }, t(error)),
      h('button', { type: 'button', className: 'sbs-reset', ref: confirmCancel, disabled: busy, onClick: dismissDelete }, t('tplCancel')),
      h('button', { type: 'button', className: 'sbs-save sbs-delete', disabled: busy, onClick: () => remove(deletingItem) },
        busy ? t('saving') : t('tplConfirmDelete'))))
  }

  return h('div', { className: 'sbs-tpl', ref: list, 'aria-busy': busy },
    h('div', { className: 'sbs-tpl-head' },
      h('h2', { className: 'sbs-heading' }, t('tplTitle')),
      h(Button, { variant: 'primary', size: 'sm', 'data-template-action': '', 'aria-haspopup': 'dialog', disabled: busy, onClick: startCreate }, t('tplCreate'))),
    editor,
    confirm,
    !editing && error && h('p', { className: 'sbs-invalid', role: 'alert' }, t(error)),
    state.status === 'loading' && state.items.length === 0
      ? h('p', { className: 'sbs-notice', role: 'status' }, t('tplLoading')) : null,
    state.status === 'error'
      ? h('div', { className: 'sbs-catalog-error', role: 'alert' },
        h('span', null, t('tplLoadFailed')),
        h(Button, { variant: 'ghost', size: 'sm', disabled: busy, onClick: () => { void store.load() } }, t('retry'))) : null,
    state.items.length === 0 && state.status === 'ready'
      ? h('p', { className: 'sbs-notice' }, t('tplEmpty')) : null,
    h('div', { className: 'sbs-tpl-list' },
      state.items.map(item => h('div', { key: item.id, className: 'sbs-tpl-card' },
        h('img', { className: 'sbs-tpl-avatar', src: resolveAvatar(item.avatar), width: 32, height: 32, alt: '' }),
        h('div', { className: 'sbs-tpl-card-text' },
          h('div', { className: 'sbs-head-row' }, h('p', { className: 'sbs-label' }, displayName(item)),
            item.id === DEFAULT_ID && h('span', { className: 'sbs-badge' }, t('tplDefaultBadge'))),
          displayDescription(item) ? h('p', { className: 'sbs-hint' }, displayDescription(item)) : null,
          h('p', { className: 'sbs-tpl-meta' },
            `${modelLabel(item)} · ${permissionLabel(t, item.permission)}`),
          unauthorized(item.model) && h('p', { className: 'sbs-invalid' }, t('tplUnauthorized'))),
        h('div', { className: 'sbs-tpl-card-actions' },
          h(Button, { variant: 'ghost', size: 'sm', 'data-template-action': item.id, 'aria-haspopup': 'dialog', 'aria-label': `${t('tplEdit')} ${displayName(item)}`, disabled: busy || (item.id === DEFAULT_ID && modelsPending), onClick: () => startEdit(item) }, t('tplEdit')),
          item.id !== DEFAULT_ID && h(Button, { variant: 'ghost', size: 'sm', 'aria-haspopup': 'dialog', 'aria-label': `${t('tplDelete')} ${item.name}`, disabled: busy, onClick: () => { setError(null); returnId.current = item.id; setDeleting(item.id) } }, t('tplDelete')))))))
}
