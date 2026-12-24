import React from 'react'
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

/** Always-mounted sidebar icon and accent decoration for workspace rows. */
export function WorkspaceDecoratorOverlay({ metaStore, workspaces }) {
  const meta = React.useSyncExternalStore(metaStore.subscribe, metaStore.getSnapshot)
  const list = useWorkspaceList(workspaces)
  return React.createElement(WorkspaceRowDecorator, { meta, workspaces: list })
}
