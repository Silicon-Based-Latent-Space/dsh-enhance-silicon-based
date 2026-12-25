/**
 * workspace-relink-silicon-based tests: candidate search, link safety, real
 * Workspace-style attach/detach behavior, access-guard reporting, routes and
 * localized notices.
 *
 * Run: node --test scripts/workspace-relink.test.mjs
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ACK_PATH, REPORTS_PATH, apply } from '../packages/workspace-relink-silicon-based/index.js'
import { createAccessHandler, scanMovedWorkspaces } from '../packages/workspace-relink-silicon-based/host/handler.js'
import { RelinkError, relinkFolder } from '../packages/workspace-relink-silicon-based/host/relink.js'
import { createReports } from '../packages/workspace-relink-silicon-based/host/reports.js'
import { findMovedDirectories, samePath } from '../packages/workspace-relink-silicon-based/host/search.js'
import { DICTIONARIES, noticeHold, noticeText } from '../packages/workspace-relink-silicon-based/src/locale.js'

async function withTemp(run) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-workspace-relink-'))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function translations(dictionary) {
  return (key, params = {}) => (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : match)
}

function workspacePath(workspace) {
  return workspace.world.environments.get(workspace.defaultEnvironmentId)?.resources?.[0]?.path
}

/** A small Workspace whose accounting follows the DSH 0.4 ownership rule. */
class FakeWorkspace {
  constructor(world, id, path, sessionIds = []) {
    this.id = id
    this.defaultEnvironmentId = `env-${id}`
    this.title = ''
    this.sessionIds = [...sessionIds]
    this.world = world
    world.environments.set(this.defaultEnvironmentId, {
      id: this.defaultEnvironmentId,
      resources: [{ kind: 'dir', path }],
    })
  }

  async attachSession(sessionId) {
    if (this.sessionIds.includes(sessionId)) return
    const owner = this.world.workspaces.find(workspace => workspace.sessionIds.includes(sessionId))
    if (owner) throw new Error(`session ${sessionId} is already owned by ${owner.id}`)
    if (!this.world.headers.has(sessionId)) throw new Error(`unknown session ${sessionId}`)
    this.sessionIds.unshift(sessionId)
  }

  async detachSession(sessionId) {
    this.sessionIds = this.sessionIds.filter(id => id !== sessionId)
  }

  async setTitle(title) {
    this.title = title
  }
}

async function createWorld({ oldPath, targetPath, oldIds, newIds }) {
  const headers = new Map()
  for (const [id, cwd] of [...oldIds.map(id => [id, oldPath]), ...newIds.map(id => [id, targetPath])]) {
    headers.set(id, { id, cwd })
  }
  const workspaces = []
  const environments = new Map()
  const registry = {
    environments: {
      get(id) { return environments.get(id) },
      mainDirectory(id) {
        const environment = environments.get(id)
        if (!environment) throw new Error(`unknown environment ${id}`)
        return environment.resources[0].path
      },
    },
    list: () => [...workspaces],
    async create(path) {
      const existing = workspaces.find(workspace => samePath(workspacePath(workspace), path))
      if (existing) return existing
      const workspace = new FakeWorkspace(runtime, `ws-${workspaces.length + 1}`, path)
      workspaces.unshift(workspace)
      return workspace
    },
    async delete(id) {
      const index = workspaces.findIndex(workspace => workspace.id === id)
      if (index < 0) return false
      const [removed] = workspaces.splice(index, 1)
      environments.delete(removed.defaultEnvironmentId)
      return true
    },
  }
  const runtime = {
    headers,
    workspaces,
    environments,
    registry,
  }
  if (oldIds.length > 0) workspaces.unshift(new FakeWorkspace(runtime, 'ws-old', oldPath, [...oldIds].reverse()))
  if (newIds.length > 0) workspaces.unshift(new FakeWorkspace(runtime, 'ws-new', await realpath(targetPath), [...newIds]))
  return runtime
}

function createContext(runtime, workingDirectory) {
  const routes = []
  const listeners = new Map()
  const services = {
    connection: {
      fetch: {
        register(route) {
          routes.push(route)
          return () => {}
        },
      },
    },
    workspaceRegistry: runtime.registry,
    sessionPersistence: {
      async list() {
        return [...runtime.headers.values()].map(header => ({ header }))
      },
    },
    workingDirectory,
  }
  const ctx = {
    get(name) { return services[name] },
    get workingDirectory() { return workingDirectory },
    effect(fn) {
      const dispose = fn()
      return () => { if (typeof dispose === 'function') dispose() }
    },
    on(name, listener) {
      const list = listeners.get(name) ?? []
      list.push(listener)
      listeners.set(name, list)
      return () => {
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
      }
    },
    logger: { warn() {} },
  }
  return { ctx, routes, listeners, services }
}

class FakeSession {
  constructor(id, cwd) {
    this.id = id
    this.header = { id, cwd }
    this.current = cwd
    this.events = []
  }

  append(type, data) {
    this.events.push({ type, data })
    if (type === 'workspace-root/change') this.current = data.cwd
    return { type, seq: this.events.length, data }
  }
}

function unavailable() {
  const error = new Error('the working directory is unavailable')
  error.name = 'WorkingDirectoryError'
  error.code = 'WORKING_DIRECTORY_UNAVAILABLE'
  return error
}

/** Mimic the inner workingDirectory.ensure handler that the guard wraps. */
function makeFallback(session, service) {
  return async () => {
    try {
      if ((await stat(service.get(session))).isDirectory()) return service.get(session)
    } catch { /* fall through to the original-project check */ }
    try {
      if ((await stat(session.header.cwd)).isDirectory()) return session.header.cwd
    } catch { /* both are missing */ }
    throw unavailable()
  }
}

test('search matches the same folder name on another root and reports all matches', () => withTemp(async root => {
  const oldPath = join(root, 'C', 'Users', 'me', 'Desktop', '面包哥项目')
  const target = join(root, 'D', '面包哥项目')
  const nested = join(root, 'E', 'work', '面包哥项目')
  await mkdir(target, { recursive: true })
  await mkdir(nested, { recursive: true })
  await writeFile(join(target, 'keep.txt'), 'keep')

  const one = await findMovedDirectories(oldPath, { roots: [join(root, 'D')], timeoutMs: 5000 })
  assert.deepEqual(one.candidates, [await realpath(target)])

  const two = await findMovedDirectories(oldPath, {
    roots: [join(root, 'D'), join(root, 'E')], timeoutMs: 5000, quickRootMatch: false,
  })
  assert.deepEqual(new Set(two.candidates), new Set([await realpath(target), await realpath(nested)]))

  // With the default fast path, the drive-root match returns without walking subtrees.
  const quick = await findMovedDirectories(oldPath, { roots: [join(root, 'D'), join(root, 'E')], timeoutMs: 5000 })
  assert.deepEqual(quick.candidates, [await realpath(target)])

  const unrelated = await findMovedDirectories(join(root, 'C', 'Users', 'me', 'Desktop', 'other'), { roots: [join(root, 'D')], timeoutMs: 5000 })
  assert.deepEqual(unrelated.candidates, [])

  // A file with the right name is never a directory candidate.
  const fileOnlyRoot = join(root, 'F')
  await mkdir(fileOnlyRoot)
  await writeFile(join(fileOnlyRoot, 'other'), 'not a folder')
  const files = await findMovedDirectories(join(root, 'C', 'other'), { roots: [fileOnlyRoot], timeoutMs: 5000 })
  assert.deepEqual(files.candidates, [])

  // A startup-safe search can be limited to the high-confidence root candidates.
  const rootsOnly = await findMovedDirectories(oldPath, { roots: [root], rootOnly: true, timeoutMs: 5000 })
  assert.deepEqual(rootsOnly.candidates, [])
  await mkdir(join(root, '面包哥项目'))
  const rootMatch = await findMovedDirectories(oldPath, { roots: [root], rootOnly: true, timeoutMs: 5000 })
  assert.equal(rootMatch.candidates.length, 1)
}))

test('relink restores the old path without rewriting the session and moves workspace membership', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目A')
  const target = join(root, 'DDrive', '项目A')
  await mkdir(join(root, 'Desktop'), { recursive: true })
  await mkdir(target, { recursive: true })
  await writeFile(join(target, 'marker.txt'), 'original-content')

  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-old-1', 's-old-2'], newIds: ['s-new'] })
  const session = new FakeSession('s-old-1', oldPath)
  const service = { get: s => s.current }
  const { ctx } = createContext(runtime, service)
  const reports = createReports()

  const result = await relinkFolder(ctx, oldPath, target)
  assert.equal(result.created, true)
  assert.equal(result.movedSessions, 2)
  assert.equal(result.removedWorkspaces, 1)
  assert.equal(result.workspaceError, null)
  assert.equal((await lstat(oldPath)).isSymbolicLink(), true)
  assert.equal(samePath(await realpath(oldPath), await realpath(target)), true)
  assert.equal(await readFile(join(oldPath, 'marker.txt'), 'utf8'), 'original-content')
  assert.equal(session.events.length, 0) // relinking itself never writes session events

  const remaining = runtime.workspaces
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].id, 'ws-new')
  assert.deepEqual(remaining[0].sessionIds, ['s-old-2', 's-old-1', 's-new'])
  assert.equal(reports.list().length, 0)
}))

test('relink creates the destination workspace when the folder was not opened there yet', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目B')
  const target = join(root, 'D', '项目B')
  await mkdir(join(root, 'Desktop'), { recursive: true })
  await mkdir(target, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-only'], newIds: [] })
  const { ctx } = createContext(runtime, { get: s => s.current })

  const result = await relinkFolder(ctx, oldPath, target)
  assert.equal(result.movedSessions, 1)
  assert.equal(runtime.workspaces.length, 1)
  assert.equal(samePath(workspacePath(runtime.workspaces[0]), await realpath(target)), true)
  assert.deepEqual(runtime.workspaces[0].sessionIds, ['s-only'])
  assert.equal(result.removedWorkspaces, 1)
}))

test('relink leaves workspaces with extra environment folders untouched', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目B2')
  const target = join(root, 'D', '项目B2')
  const extra = join(root, 'Desktop', '其他资料')
  await mkdir(join(root, 'Desktop'), { recursive: true })
  await mkdir(target, { recursive: true })
  await mkdir(extra, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-old'], newIds: [] })
  const old = runtime.workspaces.find(workspace => workspace.id === 'ws-old')
  runtime.environments.get(old.defaultEnvironmentId).resources.push({ kind: 'dir', path: extra })
  const { ctx } = createContext(runtime, { get: session => session.current })

  const result = await relinkFolder(ctx, oldPath, target)
  assert.equal(result.movedSessions, 0)
  assert.equal(result.removedWorkspaces, 0)
  assert.equal(existsSync(oldPath), true)
  assert.equal(runtime.workspaces.some(workspace => workspace.id === 'ws-old'), true)
  assert.deepEqual(old.sessionIds, ['s-old'])
}))

test('relink refuses to replace an occupied path or guess an invalid target', () => withTemp(async root => {
  const target = join(root, 'D', '项目C')
  await mkdir(target, { recursive: true })
  const occupied = join(root, 'Desktop', '项目C')
  await mkdir(occupied, { recursive: true })
  await writeFile(join(occupied, 'mine.txt'), 'keep me')
  const runtime = await createWorld({ oldPath: occupied, targetPath: target, oldIds: ['s'], newIds: [] })
  const { ctx } = createContext(runtime, { get: s => s.current })

  await assert.rejects(relinkFolder(ctx, occupied, target), error => {
    assert.equal(error instanceof RelinkError, true)
    assert.equal(error.code, 'path-exists')
    return true
  })
  assert.equal(await readFile(join(occupied, 'mine.txt'), 'utf8'), 'keep me')
  assert.equal(runtime.workspaces.length, 1)
  assert.equal(runtime.workspaces[0].id, 'ws-old')

  await assert.rejects(relinkFolder(ctx, join(root, 'NoSuchParent', 'new-name'), target), error => {
    assert.equal(error.code, 'parent-missing')
    return true
  })
  await assert.rejects(relinkFolder(ctx, occupied, join(root, 'D', 'missing')), error => {
    assert.equal(error.code, 'invalid-target')
    return true
  })
}))

test('a restored link pointing at the same folder is accepted, not recreated', () => withTemp(async root => {
  const target = join(root, 'D', '项目D')
  const oldPath = join(root, 'Desktop', '项目D')
  await mkdir(target, { recursive: true })
  await mkdir(join(root, 'Desktop'), { recursive: true })
  await symlink(target, oldPath, process.platform === 'win32' ? 'junction' : 'dir')
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s'], newIds: ['s-new'] })
  const { ctx } = createContext(runtime, { get: s => s.current })

  const result = await relinkFolder(ctx, oldPath, target)
  assert.equal(result.created, false)
  assert.equal(result.movedSessions, 1)
  assert.equal(runtime.workspaces[0].id, 'ws-new')
}))

test('access guard rescues a missing original directory, records the new cwd and reports once', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目E')
  const target = join(root, 'D', '项目E')
  await mkdir(join(root, 'Desktop'), { recursive: true })
  await mkdir(target, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-old'], newIds: ['s-new'] })
  const session = new FakeSession('s-old', oldPath)
  const agent = { session }
  const service = { get: current => current.current }
  const { ctx } = createContext(runtime, service)
  const reports = createReports()
  let calls = 0
  const handler = createAccessHandler(ctx, {
    reports,
    findCandidates: async () => {
      calls += 1
      return { candidates: [target], complete: true }
    },
  })
  const request = { agent, path: null, signal: new AbortController().signal }

  const returned = await handler(request, makeFallback(session, service))
  assert.equal(samePath(returned, await realpath(target)), true)
  assert.equal(calls, 1)
  assert.equal(session.current, await realpath(target))
  assert.deepEqual(session.events.map(event => event.type), ['workspace-root/change'])
  assert.equal(existsSync(oldPath), true)
  assert.equal(samePath(await realpath(oldPath), await realpath(target)), true)
  assert.equal(runtime.workspaces.length, 1)
  assert.deepEqual(runtime.workspaces[0].sessionIds, ['s-old', 's-new'])

  const notices = reports.list()
  assert.equal(notices.length, 1)
  assert.equal(notices[0].outcome, 'migrated')
  assert.equal(notices[0].from, oldPath)
  assert.equal(samePath(notices[0].to, await realpath(target)), true)

  // The next access is ordinary: current exists and no search is repeated.
  const nextResult = await handler(request, makeFallback(session, service))
  assert.equal(nextResult, await realpath(target))
  assert.equal(calls, 1)
  assert.equal(reports.list().length, 1)
}))

test('ambiguous, missing and failed rescues leave the path untouched and emit localized notices', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目F')
  const candidateA = join(root, 'D', '项目F')
  const candidateB = join(root, 'E', '项目F')
  await mkdir(candidateA, { recursive: true })
  await mkdir(candidateB, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: candidateA, oldIds: ['s-old'], newIds: [] })
  const session = new FakeSession('s-old', oldPath)
  const agent = { session }
  const service = { get: current => current.current }
  const { ctx } = createContext(runtime, service)
  const reports = createReports()
  const request = { agent, path: null, signal: new AbortController().signal }

  let found = [candidateA, candidateB]
  let calls = 0
  const handler = createAccessHandler(ctx, {
    reports,
    cooldownMs: 0,
    findCandidates: async () => {
      calls += 1
      return { candidates: found, complete: true }
    },
  })

  await assert.rejects(handler(request, makeFallback(session, service)), error => error.code === 'WORKING_DIRECTORY_UNAVAILABLE')
  assert.equal(existsSync(oldPath), false)
  assert.equal(runtime.workspaces.length, 1)
  assert.equal(reports.list()[0].outcome, 'ambiguous')
  assert.deepEqual(reports.list()[0].candidates, [candidateA, candidateB])

  // Repeating the same outcome while the user has not reacted does not queue a second Toast.
  await assert.rejects(handler(request, makeFallback(session, service)), error => error.code === 'WORKING_DIRECTORY_UNAVAILABLE')
  assert.equal(calls, 2)
  assert.equal(reports.list().length, 1)

  found = []
  await assert.rejects(handler(request, makeFallback(session, service)), error => error.code === 'WORKING_DIRECTORY_UNAVAILABLE')
  assert.equal(reports.list().at(-1).outcome, 'not-found')

  // A bogus candidate fails validation without touching the missing path.
  const notADirectory = join(candidateA, 'note.txt')
  await writeFile(notADirectory, 'not a directory')
  found = [notADirectory]
  await assert.rejects(handler(request, makeFallback(session, service)), error => error.code === 'WORKING_DIRECTORY_UNAVAILABLE')
  assert.equal(reports.list().at(-1).outcome, 'failed')
  assert.equal(reports.list().at(-1).code, 'invalid-target')
  assert.equal(existsSync(oldPath), false)
  assert.equal(runtime.workspaces.length, 1)
}))

test('access guard only handles original-project checks; explicit moves and other outcomes pass through', () => withTemp(async root => {
  const oldPath = join(root, 'Desktop', '项目G')
  const target = join(root, 'D', '项目G')
  await mkdir(target, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-old'], newIds: [] })
  const session = new FakeSession('s-old', oldPath)
  const agent = { session }
  const service = { get: current => current.current }
  const { ctx } = createContext(runtime, service)
  let called = 0
  const handler = createAccessHandler(ctx, {
    reports: createReports(),
    findCandidates: async () => { called += 1; return { candidates: [target] } },
  })
  let passed = 0
  const next = async () => { passed += 1; return 'next-result' }

  assert.equal(await handler({ agent, path: target, signal: new AbortController().signal }, next), 'next-result')
  // Once the session has selected another directory, this guard leaves it alone.
  session.current = target
  assert.equal(await handler({ agent, path: null, signal: new AbortController().signal }, next), 'next-result')
  assert.equal(passed, 2)
  assert.equal(called, 0)
}))

test('startup scan relinks missing workspaces with one candidate and leaves ambiguous or missing ones alone', () => withTemp(async root => {
  const desktop = join(root, 'Desktop')
  const oldPath = join(desktop, '项目H')
  const target = join(root, 'D', '项目H')
  const ambiguous = join(desktop, '项目I')
  const missing = join(desktop, '项目J')
  await mkdir(desktop, { recursive: true })
  await mkdir(target, { recursive: true })
  const runtime = await createWorld({ oldPath, targetPath: target, oldIds: ['s-old-1', 's-old-2'], newIds: ['s-new'] })
  for (const [id, path] of [['s-amb', ambiguous], ['s-missing', missing]]) {
    runtime.headers.set(id, { id, cwd: path })
    runtime.workspaces.unshift(new FakeWorkspace(runtime, `ws-${id}`, path, [id]))
  }
  const { ctx } = createContext(runtime, { get: session => session.current })
  const reports = createReports()

  const results = await scanMovedWorkspaces(ctx, {
    reports,
    findCandidates: async from => {
      if (from === oldPath) return { candidates: [target], complete: true }
      if (from === ambiguous) return { candidates: [join(root, 'E', '项目I'), join(root, 'F', '项目I')], complete: true }
      return { candidates: [], complete: true }
    },
  })

  assert.equal(results.length, 1)
  assert.equal(results[0].movedSessions, 2)
  assert.equal(samePath(await realpath(oldPath), await realpath(target)), true)
  assert.equal(existsSync(ambiguous), false)
  assert.equal(existsSync(missing), false)
  assert.equal(runtime.workspaces.length, 3)
  assert.deepEqual(runtime.workspaces.find(workspace => workspace.id === 'ws-new').sessionIds, ['s-old-2', 's-old-1', 's-new'])
  const notices = reports.list()
  assert.equal(notices.length, 1)
  assert.equal(notices[0].outcome, 'migrated')
  assert.equal(notices[0].from, oldPath)
  assert.equal(samePath(notices[0].to, await realpath(target)), true)
}))

test('notices deduplicate, acknowledge only their ids and localize every outcome', () => {
  const reports = createReports()
  const first = reports.add({ outcome: 'not-found', from: '/missing' })
  assert.equal(first.id.startsWith('relink-'), true)
  assert.equal(reports.add({ outcome: 'not-found', from: '/missing' }), null)
  const second = reports.add({ outcome: 'migrated', from: '/missing', to: '/moved', sessions: 2 })
  assert.notEqual(second, null)
  const third = reports.add({ outcome: 'ambiguous', from: '/ambiguous', candidates: ['/one', '/two'] })
  assert.notEqual(third, null)
  assert.equal(reports.list().length, 3)
  const snapshot = reports.list()
  snapshot[0].from = '/changed-copy'
  snapshot[2].candidates.push('/mutated-copy')
  assert.equal(reports.list()[0].from, '/missing')
  assert.deepEqual(reports.list()[2].candidates, ['/one', '/two'])

  assert.equal(reports.ack([first.id]), 1)
  assert.equal(reports.ack([first.id]), 0)
  assert.equal(reports.list().length, 2)
  assert.equal(reports.list()[0].outcome, 'migrated')

  for (const language of ['en', 'zh']) {
    const t = translations(DICTIONARIES[language])
    const samples = [
      { outcome: 'migrated', from: '/old', to: '/new' },
      { outcome: 'ambiguous', from: '/old', candidates: ['/one', '/two'] },
      { outcome: 'not-found', from: '/old' },
      { outcome: 'failed', from: '/old', to: '/new', code: 'link-failed' },
      { outcome: 'failed', from: '/old', code: 'search-failed' },
    ]
    for (const sample of samples) {
      const text = noticeText(t, sample)
      assert.equal(typeof text, 'string')
      assert.notEqual(text, '')
      assert.equal(text.includes('{'), false, `${language} ${sample.outcome}: ${text}`)
    }
    assert.match(noticeText(t, samples[0]), /\/new/)
    assert.ok(noticeText(t, samples[1]).includes('/one'))
  }
  assert.equal(noticeHold({ outcome: 'migrated' }), 9000)
  assert.equal(noticeHold({ outcome: 'ambiguous' }), 16000)
  assert.equal(Object.keys(DICTIONARIES.en).sort().join(','), Object.keys(DICTIONARIES.zh).sort().join(','))
})

test('host routes expose reports and validate acknowledgement headers and bodies', async () => {
  const runtime = { workspaceRegistry: undefined, headers: new Map() }
  const service = { get: () => '' }
  const { ctx, routes, listeners } = createContext(runtime, service)
  apply(ctx)

  assert.deepEqual(routes.map(route => route.path).sort(), [REPORTS_PATH, ACK_PATH].sort())
  assert.equal(listeners.get('working-directory/access')?.length, 1)

  const getRoute = routes.find(route => route.path === REPORTS_PATH)
  const getResponse = await getRoute.fetch(new Request('http://127.0.0.1' + REPORTS_PATH, { method: 'GET' }))
  assert.equal(getResponse.status, 200)
  assert.deepEqual(await getResponse.json(), { ok: true, items: [] })

  const ackRoute = routes.find(route => route.path === ACK_PATH)
  const ack = (body, headers) => ackRoute.fetch(new Request('http://127.0.0.1' + ACK_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }))
  const badHeader = await ack({ ids: [] }, {})
  assert.equal(badHeader.status, 400)
  const badBody = await ack({ ids: [42] }, { 'x-dsh-workspace-relink': '1' })
  assert.equal(badBody.status, 400)
  const good = await ack({ ids: ['relink-one'] }, { 'x-dsh-workspace-relink': '1' })
  assert.equal(good.status, 200)
  assert.deepEqual(await good.json(), { ok: true })
})
