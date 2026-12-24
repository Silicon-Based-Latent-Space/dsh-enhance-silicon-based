import React from 'react'
import { createHostConfig } from '../../../../shared/host-config.js'
import { META_VERSION, createMetaStore } from './meta.js'
import { WorkspaceEditorDialog } from './dialog.js'
import { WorkspaceDecoratorOverlay } from './overlay.js'
import { EDIT_PROJECT_SLOT_ID, followEditProjectDialog } from './takeover.js'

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
 * Take over the shipped "Edit workspace…" dialog (and keep sidebar appearance
 * decorations). The combined dialog edits name, folders, icon and color.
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
  const workspaces = ctx.get('workspaces')

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: `${name}-workspace-decorator`, order: 80,
  }, () => h(WorkspaceDecoratorOverlay, { metaStore, workspaces })))

  // Shadow the shipped `workspace.edit-project` entry (priority 0) with our
  // combined editor at priority -10. Official menu and `uiWorkspace.editProject`
  // callers keep raising the official request store, which our `inject` reuses.
  ctx.slots.inject('shell.overlay', () => followEditProjectDialog(ctx.slots, official => ({
    name: 'shell.overlay',
    id: EDIT_PROJECT_SLOT_ID,
    priority: -10,
    locale: official.locale,
    inject: () => ({
      ...official.inject(),
      metaStore,
      appearanceT: wt,
    }),
  }), props => h(WorkspaceEditorDialog, props)))
}
