import React from 'react'
import { IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createHostConfig } from '../../../../shared/host-config.js'
import { MAX_FOLDER_LENGTH, META_VERSION, createMetaStore } from './meta.js'
import { createRequestStore } from './request-store.js'
import { WorkspaceEditorOverlay } from './overlay.js'

const h = React.createElement

// Async wrapper over the local meta cache: set/remove return the Host sync
// Promise so callers can await durability (or must .catch it explicitly).
function withHostSync(local, hostConfig) {
  function set(workspaceId, value) {
    local.set(workspaceId, value)
    return hostConfig.sync()
  }
  function remove(workspaceId) {
    local.remove(workspaceId)
    return hostConfig.sync()
  }
  return {
    ...local,
    set,
    remove,
    setPersisted: set,
    persist: () => hostConfig.sync(),
  }
}

/**
 * Mount the workspace editor into the settings plugin's client context.
 *
 * The editing UI lives in settings-silicon-based so it can reuse the plugin's
 * own unified Host persistence (`config-workspace-editor.json`) instead of
 * owning a second storage implementation.
 */
export function installWorkspaceEditor(ctx, { t, name }) {
  const local = createMetaStore()
  const hostConfig = createHostConfig({
    id: 'workspace-editor',
    defaults: { version: META_VERSION, workspaces: {} },
    onError: (error, phase) => {
      console.warn(`[settings-silicon-based] workspace-editor config ${phase} failed (${error?.code ?? 'unknown'})`)
    },
    collect: () => local.toDocument(),
    apply: data => local.replace(data),
  })
  const metaStore = withHostSync(local, hostConfig)
  ctx.effect(() => () => {
    hostConfig.dispose()
    local.dispose()
  }, `${name}: workspace-editor metadata store`)

  const wt = (key, values) => t(`workspaceEditor.${key}`, values)
  const requests = createRequestStore()
  const workspaces = ctx.get('workspaces')
  const remote = ctx.get('remote')
  const uiWorkspace = ctx.get('uiWorkspace')
  const remoteAccess = ctx.get('remoteAccess')

  async function pickDirectory() {
    // Desktop preload exposes the local OS chooser; the web surface asks the
    // workspace UI service, which routes through the host picker.
    const desktopPicker = globalThis.__DSH_DIRECTORY_PICKER__
    if (typeof desktopPicker?.pick === 'function') return desktopPicker.pick()
    if (typeof uiWorkspace?.pickDirectory === 'function') return uiWorkspace.pickDirectory()
    const result = await remote?.directoryPicker?.pick?.()
    if (!result?.ok) throw new Error(result?.error?.message ?? wt('pickFailed'))
    return result.value ?? null
  }

  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
    name: 'contextMenu.icon', key: `${name}.workspace-editor.edit`,
  }, IconEditOutlineRegular))

  // Best-effort existence probe via the host directory browser; returns
  // true/false when answered, or null when the host cannot report availability.
  async function checkDirectory(path) {
    if (typeof path !== 'string' || !path.trim() || path.length > MAX_FOLDER_LENGTH) return false
    try {
      if (typeof uiWorkspace?.listDirectory === 'function') {
        await uiWorkspace.listDirectory(path)
        return true
      }
      if (typeof remote?.directoryPicker?.list !== 'function') return null
      const result = await remote.directoryPicker.list(path)
      if (result && typeof result === 'object' && 'ok' in result) return result.ok === true
      return result !== null && typeof result === 'object'
    } catch {
      return false
    }
  }

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: `${name}-workspace-editor`, order: 80,
  }, () => h(WorkspaceEditorOverlay, {
    t: wt,
    requests,
    metaStore,
    workspaces,
    pickDirectory,
    checkDirectory,
  })))

  ctx.effect(() => ctx.contextMenus.register({
    id: `${name}.workspace-editor`,
    target: 'workspace',
    // The built-in Rename action uses order 100; Edit sits before it.
    order: 80,
    observe: () => [ctx.locale],
    resolve: (target) => {
      if (!target?.workspaceId) return []
      try {
        const access = remoteAccess?.source?.('workspace', target.workspaceId, 'workspace/rename')
        if (access && access.getSnapshot?.() === false) return []
      } catch {
        // An access probe that cannot answer keeps the action available.
      }
      return [{
        id: 'edit-workspace',
        label: wt('action'),
        icon: { key: `${name}.workspace-editor.edit` },
        run: () => requests.open({
          workspaceId: target.workspaceId,
          path: target.path ?? '',
          displayTitle: target.displayTitle ?? '',
        }),
      }]
    },
  }), `${name}: edit workspace menu`)
}
