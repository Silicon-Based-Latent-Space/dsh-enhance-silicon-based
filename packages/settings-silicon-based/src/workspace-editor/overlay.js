import React from 'react'
import { WorkspaceEditorDialog } from './dialog.js'
import { WorkspaceRowDecorator } from './decorator.js'

const EMPTY_LIST = Object.freeze({ phase: 'ready', items: Object.freeze([]) })

function useWorkspaceList(workspaces) {
  const subscribe = React.useCallback(listener => {
    if (!workspaces?.list?.subscribe) return () => {}
    return workspaces.list.subscribe(listener)
  }, [workspaces])
  const getSnapshot = React.useCallback(
    () => workspaces?.list?.getSnapshot?.() ?? EMPTY_LIST,
    [workspaces],
  )
  return React.useSyncExternalStore(subscribe, getSnapshot)
}

/** The single shell.overlay entry: sidebar decoration plus the active editor. */
export function WorkspaceEditorOverlay({
  t, requests, metaStore, workspaces, pickDirectory, checkDirectory,
}) {
  const request = React.useSyncExternalStore(requests.subscribe, requests.getSnapshot)
  const meta = React.useSyncExternalStore(metaStore.subscribe, metaStore.getSnapshot)
  const list = useWorkspaceList(workspaces)

  return React.createElement(React.Fragment, null,
    React.createElement(WorkspaceRowDecorator, { meta, workspaces: list }),
    request !== null && React.createElement(WorkspaceEditorDialog, {
      key: request.seq,
      request,
      t,
      workspaces,
      list,
      initialMeta: metaStore.get(request.workspaceId),
      metaStore,
      pickDirectory,
      checkDirectory,
      onClose: requests.close,
    }),
  )
}
