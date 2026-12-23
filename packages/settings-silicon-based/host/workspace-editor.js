/**
 * Workspace source-folder support owned by the settings plugin.
 *
 * The durable list lives in the plugin's unified config store, not in a new
 * file. This host half does the two things that make the list real:
 *  1. exposes every secondary folder to the model as runtime context;
 *  2. grants each live Session's workspace-write sandbox those folders as
 *     additional writable roots.
 *
 * The primary folder is always the native Workspace's immutable `path`; the
 * stored `folders` array contains secondary folders only.
 */

const PROJECT_ID = 'workspace-editor'

function foldersOf(data) {
  const out = new Map()
  const workspaces = data && typeof data === 'object' && !Array.isArray(data)
    ? data.workspaces
    : undefined
  if (!workspaces || typeof workspaces !== 'object' || Array.isArray(workspaces)) return out
  for (const [workspaceId, entry] of Object.entries(workspaces)) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.folders)) continue
    const folders = entry.folders.filter(path => typeof path === 'string' && path.trim() !== '')
    if (folders.length > 0) out.set(workspaceId, folders)
  }
  return out
}

/**
 * Install the host-side source-folder behavior.
 * @param {object} ctx - settings host context.
 * @param {object} store - the settings plugin's unified config store.
 */
export function installWorkspaceEditorHost(ctx, store) {
  const handle = store.ensure(PROJECT_ID)
  let foldersByWorkspace = new Map()
  let workspaces = []
  const workspaceBySession = new Map()
  const workspaceByPath = new Map()
  let agents = null
  let workspaceService = null
  let sandboxPolicy = null
  const registrations = new Map()

  function updateWorkspaces() {
    if (!workspaceService?.list) return
    workspaces = workspaceService.list()
    workspaceBySession.clear()
    workspaceByPath.clear()
    for (const workspace of workspaces) {
      for (const sessionId of workspace.sessionIds) workspaceBySession.set(sessionId, workspace)
      workspaceByPath.set(workspace.path, workspace)
    }
  }

  function workspaceForSession(session) {
    const byMembership = workspaceBySession.get(session.id)
    if (byMembership) return byMembership
    const cwd = session.header?.cwd
    if (typeof cwd === 'string') return workspaceByPath.get(cwd)
    return undefined
  }

  function extrasForSession(session) {
    const workspace = workspaceForSession(session)
    if (!workspace) return []
    return foldersByWorkspace.get(workspace.id) ?? []
  }

  function disposeSession(sessionId) {
    const entry = registrations.get(sessionId)
    if (!entry) return
    for (const dispose of entry.disposers) {
      try { dispose() } catch { /* a stale registration cannot block cleanup */ }
    }
    registrations.delete(sessionId)
  }

  function reconcileAgent(agent) {
    const session = agent?.session
    if (!session) return
    const extras = extrasForSession(session)
    const signature = extras.join('\u0000')
    const current = registrations.get(session.id)
    if (current && current.signature === signature) return
    disposeSession(session.id)
    if (!sandboxPolicy || extras.length === 0) return
    const disposers = []
    for (const directory of extras) {
      try {
        disposers.push(sandboxPolicy.registerWritableRoot(session, directory))
      } catch {
        // Invalid persisted paths are ignored; the UI reports invalid entries.
      }
    }
    if (disposers.length > 0) registrations.set(session.id, { signature, disposers })
  }

  function reconcileAll() {
    updateWorkspaces()
    const live = agents?.list?.() ?? []
    const liveIds = new Set(live.map(agent => agent.session?.id))
    for (const sessionId of [...registrations.keys()]) {
      if (!liveIds.has(sessionId)) disposeSession(sessionId)
    }
    for (const agent of live) reconcileAgent(agent)
  }

  function readProjects() {
    return handle.read().then(({ data }) => {
      foldersByWorkspace = foldersOf(data)
      reconcileAll()
    }, () => {
      foldersByWorkspace = new Map()
      reconcileAll()
    })
  }

  ctx.effect(() => () => {
    for (const sessionId of [...registrations.keys()]) disposeSession(sessionId)
  }, 'workspace-editor: session roots')

  const unsubscribe = handle.subscribe(() => { void readProjects() })
  ctx.effect(() => () => {
    try { unsubscribe() } catch { /* already gone */ }
  }, 'workspace-editor: config subscription')

  void readProjects()

  ctx.inject(['agents', 'workspaceRegistry', 'sandboxPolicy'], child => {
    agents = child.agents
    workspaceService = child.workspaceRegistry
    sandboxPolicy = child.sandboxPolicy
    child.effect(() => () => {
      for (const sessionId of [...registrations.keys()]) disposeSession(sessionId)
      agents = null
      workspaceService = null
      sandboxPolicy = null
    }, 'workspace-editor: root services')
    child.effect(() => child.on('agent/created', ({ agent }) => {
      updateWorkspaces()
      reconcileAgent(agent)
    }, { global: true }))
    child.effect(() => child.on('agent/disposed', ({ agent }) => {
      disposeSession(agent.session.id)
    }, { global: true }))
    reconcileAll()
  })

  ctx.inject(['workspaceRegistry', 'systemPrompt'], child => {
    const workspaceApi = child.workspaceRegistry
    child.systemPrompt.context({
      name: 'workspace-editor:source-folders',
      order: 105,
      required: true,
      interpolate: false,
      text: (assembly) => {
        const session = assembly.agent?.session
        if (!session) return ''
        const list = workspaceApi.list()
        const workspace = list.find(item => item.sessionIds.includes(session.id))
          ?? list.find(item => item.path === session.header?.cwd)
        if (!workspace) return ''
        const extras = foldersByWorkspace.get(workspace.id) ?? []
        if (extras.length === 0) return ''
        return [
          'Workspace source folders (primary first):',
          `- ${JSON.stringify(workspace.path)} (primary, current working directory)`,
          ...extras.map(path => `- ${JSON.stringify(path)}`),
        ].join('\n')
      },
    })
  })
}
