import React from 'react'
import { IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { createHostConfig } from '../host-config.js'
import { META_VERSION, createMetaStore } from './meta.js'
import { createRequestStore } from './request-store.js'
import { WorkspaceEditorOverlay } from './overlay.js'

const h = React.createElement

function withHostSync(local, sync) {
  return {
    ...local,
    set(workspaceId, value) {
      const result = local.set(workspaceId, value)
      sync()
      return result
    },
    remove(workspaceId) {
      const result = local.remove(workspaceId)
      sync()
      return result
    },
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
    collect: () => local.toDocument(),
    apply: data => local.replace(data),
  })
  const metaStore = withHostSync(local, () => hostConfig.sync())
  ctx.effect(() => () => local.dispose(), `${name}: workspace-editor metadata store`)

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

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: `${name}-workspace-editor`, order: 80,
  }, () => h(WorkspaceEditorOverlay, {
    t: wt,
    requests,
    metaStore,
    workspaces,
    pickDirectory,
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
