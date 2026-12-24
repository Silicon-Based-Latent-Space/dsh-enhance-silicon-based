import React from 'react'
import { IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createHostConfig } from '../../../../shared/host-config.js'
import { META_VERSION, createMetaStore } from './meta.js'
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
 * Mount workspace appearance into the settings plugin's client context.
 *
 * DSH's own Edit workspace dialog owns the name and folders; this feature only
 * paints and edits the icon and accent color. The appearance lives in the
 * plugin's unified Host persistence (`config-workspace-editor.json`).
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

  ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
    name: 'contextMenu.icon', key: `${name}.workspace-editor.edit`,
  }, IconEditOutlineRegular))

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: `${name}-workspace-editor`, order: 80,
  }, () => h(WorkspaceEditorOverlay, {
    t: wt,
    requests,
    metaStore,
    workspaces,
  })))

  // Sits after the official Edit workspace action (order 100) and before
  // Delete (300): DSH owns the name and folders, this action adds the
  // plugin-provided appearance controls.
  ctx.effect(() => ctx.contextMenus.register({
    id: `${name}.workspace-editor`,
    target: 'workspace',
    order: 110,
    observe: () => [ctx.locale],
    resolve: (target) => {
      if (!target?.workspaceId) return []
      return [{
        id: 'edit-workspace-appearance',
        label: wt('action'),
        icon: { key: `${name}.workspace-editor.edit` },
        run: () => requests.open({ workspaceId: target.workspaceId }),
      }]
    },
  }), `${name}: workspace appearance menu`)
}
