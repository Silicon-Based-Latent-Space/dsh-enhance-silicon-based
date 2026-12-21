/**
 * delete-session 插件测试:Host 删除契约(真实临时会话存储)与客户端删除菜单/弹窗回调。
 * 运行:node --test scripts/delete-session.test.mjs
  *
 * 用例索引（9，供快速定位）：
 *   1. 确认目标、不可恢复提示、默认取消、Tab 循环和 Escape
 *   2. 重复点击、再次打开菜单和忙时取消均不改变请求
 *   3. 优先切换到同工作区最近的普通会话，跳过归档、侧聊、子代理和空白草稿
 *   4. 同工作区没有其他会话时等待切换完成，空白目标不能被复用
 *   5. 切换报错、未生效、会话开始运行时均不发送删除请求
 *   6. 明确拒绝时保留确认，已知错误本地化，未知错误不泄露细节
 *   7. 断连、非法响应或 HTTP 与返回值矛盾时只能关闭并核对，不重发
 *   8. 删除后列表未同步或部分文件未清理只显示结果，旧回调和菜单无法重发
 *   9. 刷新失败独立提示，不影响已确认的删除
 */
import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { apply, DELETE_SESSION_PATH } from '../packages/delete-session-silicon-based/index.js'

// ---- 合并自 scripts/test-delete-session.mjs ----
{
const failures = []
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail === undefined ? '' : ` — ${detail}`}`)
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${condition ? '' : `  (${detail})`}`)
}

const LOG = 'session.v4.jsonl.zstd'

/** One temp store shaped like `~/.dsh/sessions/<project>/<session-id>/`. */
function createStore() {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'delete-session-silicon-based-store-'))
  const project = join(root, '--Users-me-project--')
  fs.mkdirSync(project, { recursive: true })
  const directories = new Map()
  const live = new Map()
  const writers = new Set()
  const create = (sessionId, { open = false } = {}) => {
    const directory = join(project, sessionId)
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(join(directory, 'session.lock'), '')
    fs.writeFileSync(join(directory, LOG), 'header\n')
    directories.set(sessionId, directory)
    if (open) live.set(sessionId, { id: sessionId, seq: 1 })
    return directory
  }
  const persistence = {
    config: { root },
    async open(sessionId, mode) {
      if (mode !== 'write' || live.has(sessionId) || writers.has(sessionId)) {
        throw Object.assign(new Error('held'), { name: 'SessionAlreadyOwnedError' })
      }
      writers.add(sessionId)
      return { close: async () => writers.delete(sessionId) }
    },
    // Mirrors the jsonl backend: the location exists only while the log lives at
    // `<root>/<project>/<session-id>/<current generation>`.
    async stat(sessionId) {
      const directory = directories.get(sessionId)
      if (directory === undefined || !fs.existsSync(join(directory, LOG))) return undefined
      return { header: { id: sessionId, cwd: '/Users/me/project' }, location: { kind: 'jsonl', path: join(directory, LOG) } }
    },
  }
  return { root, project, directories, live, writers, persistence, create }
}

/** One Host Context: services by name, agent registry, and a registered route. */
function createContext(store, agents = new Map(), activity = []) {
  const archived = []
  const services = {
    sessionPersistence: store.persistence,
    sessions: { get: id => store.live.get(id), flush: async () => true },
    agents: { get: (sessionId) => agents.get(sessionId) },
    workspaceRegistry: { archiveSession: async (sessionId) => { archived.push(sessionId) } },
  }
  const routes = []
  return {
    ctx: {
      get: (name) => services[name],
      effect: (fn) => { fn(); return () => {} },
      // The archive dialog's own activity waterfall, answered per test case.
      waterfall: async (event, _payload, fallback) => {
        if (event !== 'workspace/session-activity') return fallback()
        return typeof activity === 'function' ? activity() : activity
      },
    },
    routes,
    archived,
    connection: {
      fetch: {
        register: (route) => { routes.push(route); return () => {} },
      },
    },
  }
}

async function call(route, body, headers = { 'content-type': 'application/json', 'x-dsh-delete-session': '1' }) {
  const request = new Request('http://127.0.0.1' + DELETE_SESSION_PATH, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

/** Mount the bundle once per case; returns the registered route. */
function mount(store, agents, activity) {
  const host = createContext(store, agents, activity)
  const ctx = { ...host.ctx }
  // `apply` reads `ctx.get('connection')` for the carrier.
  ctx.get = (name) => (name === 'connection' ? host.connection : host.ctx.get(name))
  apply(ctx)
  check('注册了删除路由', host.routes.length === 1 && host.routes[0].path === DELETE_SESSION_PATH, String(host.routes.length))
  return { route: host.routes[0], archived: host.archived, get: ctx.get }
}

// ---- 1. an idle Session that this process never opened ----
{
  const store = createStore()
  const directory = store.create('session-a')
  fs.writeFileSync(join(directory, 'session.v2.jsonl.zstd'), 'old generation')
  const { route, archived } = mount(store)
  const result = await call(route, { sessionId: 'session-a' })
  check('未打开的会话删除成功', result.status === 200 && result.body.ok === true, JSON.stringify(result))
  check('释放独占写入句柄，响应不含本地路径', store.writers.size === 0 && !JSON.stringify(result).includes(store.root))
  check('未打开的会话不需要归档', result.body.archived === false && archived.length === 0, JSON.stringify(archived))
  check('目录已删除', !fs.existsSync(directory))
  check('没有留下备份目录', !fs.existsSync(`${directory}.deleted`))
  check('stat 之后找不到该会话', (await store.persistence.stat('session-a')) === undefined)
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 2. a live Session with a running turn is refused ----
{
  const store = createStore()
  const directory = store.create('session-b', { open: true })
  const agents = new Map([['session-b', { status: 'running', inbox: { nextTurn: [], nextStep: [] } }]])
  const { route } = mount(store, agents)
  const result = await call(route, { sessionId: 'session-b' })
  check('运行中的会话被拒绝', result.status === 409 && result.body.code === 'session-running', JSON.stringify(result))
  check('拒绝时不动文件', fs.existsSync(join(directory, LOG)))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 3. queued input keeps a Session busy too ----
{
  const store = createStore()
  store.create('session-c', { open: true })
  const agents = new Map([['session-c', { status: 'idle', inbox: { nextTurn: [{}], nextStep: [] } }]])
  const { route } = mount(store, agents)
  const result = await call(route, { sessionId: 'session-c' })
  check('有排队输入的会话被拒绝', result.status === 409 && result.body.code === 'session-running', JSON.stringify(result))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 4. a live but idle Session is removable (DSH keeps it live forever) ----
{
  const store = createStore()
  const directory = store.create('session-d', { open: true })
  const agent = {
    status: 'idle', inbox: { nextTurn: [], nextStep: [] }, session: store.live.get('session-d'),
    runMaintenance() { throw Error('under maintenance') },
  }
  const agents = new Map([['session-d', agent]])
  const { route, archived } = mount(store, agents)
  const refused = await call(route, { sessionId: 'session-d' })
  check('维护任务占用的空闲会话不会被删除', refused.body.code === 'session-running' && fs.existsSync(directory))
  agent.runMaintenance = job => job(new AbortController().signal)
  const result = await call(route, { sessionId: 'session-d' })
  check('空闲的已打开会话可以删除', result.status === 200 && result.body.open === true, JSON.stringify(result))
  check('已打开的会话被归档以离开列表', result.body.archived === true && archived[0] === 'session-d', JSON.stringify(archived))
  check('空闲会话的文件也已删除', !fs.existsSync(directory) && !fs.existsSync(`${directory}.deleted`))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 4b. background work the Agent registry cannot see still blocks removal ----
{
  const store = createStore()
  store.create('session-g', { open: true })
  const agents = new Map([['session-g', { status: 'idle', inbox: { nextTurn: [], nextStep: [] } }]])
  const { route } = mount(store, agents, [{ kind: 'job', items: [{ id: 'job-1' }] }])
  const result = await call(route, { sessionId: 'session-g' })
  check('后台任务中的会话被拒绝', result.status === 409 && result.body.code === 'session-running', JSON.stringify(result))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 5. an unknown Session is a 404, not a crash ----
{
  const store = createStore()
  const { route } = mount(store)
  const result = await call(route, { sessionId: 'session-missing' })
  check('未知会话返回 404', result.status === 404 && result.body.code === 'not-found', JSON.stringify(result))
  const bad = await call(route, {})
  check('缺少 sessionId 返回 400', bad.status === 400 && bad.body.code === 'bad-request', JSON.stringify(bad))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// ---- 6. a recreated Session is deleted again without a backup ----
{
  const store = createStore()
  const directory = store.create('session-f')
  const { route } = mount(store)
  await call(route, { sessionId: 'session-f' })
  store.create('session-f')
  fs.writeFileSync(join(directory, LOG), 'second\n')
  const result = await call(route, { sessionId: 'session-f' })
  check('重复删除同样直接删除', result.status === 200 && !fs.existsSync(directory) && !fs.existsSync(`${directory}.deleted`), JSON.stringify(result))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// Unknown layouts and links are refused before opening a write handle.
{
  const store = createStore()
  const sessionId = 'guarded'
  const dir = store.create(sessionId)
  const log = join(dir, LOG)
  const { route } = mount(store)
  const request = () => call(route, { sessionId })
  const original = store.persistence.stat
  const snapshot = await original(sessionId)
  const other = store.create('neighbour')
  const reject = async (label, code) => {
    const result = await request()
    check(label, result.body.code === code && fs.existsSync(log) && fs.existsSync(join(other, LOG)) &&
      store.writers.size === 0, JSON.stringify(result))
  }
  for (const [label, path] of [
    ['拒绝其他会话的目录', join(other, LOG)],
    ['拒绝项目根目录', join(store.project, LOG)],
    ['拒绝非日志文件', join(dir, 'session.lock')],
    ['拒绝相对路径', join('relative', sessionId, LOG)],
    ['拒绝配置根目录外的路径', join(store.root, 'elsewhere', '--project--', sessionId, LOG)],
  ]) {
    store.persistence.stat = async () => ({ ...snapshot, location: { kind: 'jsonl', path } })
    await reject(label, 'unsafe-path')
  }
  store.persistence.stat = async () => ({ ...snapshot, header: { id: 'neighbour' } })
  await reject('拒绝日志头与会话不匹配', 'unsafe-path')
  store.persistence.stat = async () => ({ ...snapshot, header: { id: sessionId, cwd: '/another/project' } })
  await reject('拒绝项目路径与日志头不匹配', 'unsafe-path')
  store.persistence.stat = async () => ({ ...snapshot, location: { kind: 'sqlite', path: log } })
  await reject('拒绝共享存储后端', 'no-storage')
  store.persistence.stat = original
  const plain = await call(route, { sessionId }, { 'content-type': 'application/json' })
  check('拒绝缺少删除请求头的调用', plain.status === 400 && fs.existsSync(log))
  const text = await call(route, { sessionId }, { 'content-type': 'text/plain', 'x-dsh-delete-session': '1' })
  check('拒绝非 JSON 请求', text.status === 400 && fs.existsSync(log))
  store.persistence.stat = async () => { throw new Error(`Cannot read ${log}`) }
  const failure = await request()
  check('内部异常不向客户端暴露路径', failure.status === 500 && !JSON.stringify(failure).includes(store.root))
  store.persistence.stat = original
  const linkedLog = store.create('hardlinked')
  fs.linkSync(join(other, LOG), join(linkedLog, 'session.v1.jsonl.zstd'))
  const hardlinked = await call(route, { sessionId: 'hardlinked' })
  check('拒绝多重链接的历史日志', hardlinked.body.code === 'unsafe-path' && fs.existsSync(join(linkedLog, LOG)))
  fs.writeFileSync(join(dir, 'notes.txt'), 'untouched')
  await reject('出现非会话文件时不递归删除', 'unsafe-path')
  if (process.platform !== 'win32') {
    fs.symlinkSync(other, join(store.project, 'linked'))
    store.directories.set('linked', join(store.project, 'linked'))
    const linked = await call(route, { sessionId: 'linked' })
    check('拒绝会话目录符号链接', linked.body.code === 'unsafe-path' && fs.existsSync(join(other, LOG)))
    const symlinked = store.create('symlinked')
    fs.symlinkSync(join(other, LOG), join(symlinked, 'session.jsonl.zstd'))
    const symbolic = await call(route, { sessionId: 'symlinked' })
    check('拒绝日志符号链接', symbolic.body.code === 'unsafe-path' && fs.existsSync(join(symlinked, LOG)))
  }
  fs.rmSync(store.root, { recursive: true, force: true })
}

// Activity applies to cold sessions too and may change while a writer opens.
{
  const store = createStore()
  const sessionId = 'cold'
  const dir = store.create(sessionId)
  let activity = () => { throw new Error('provider unavailable') }
  const { route } = mount(store, new Map(), () => activity())
  const request = () => call(route, { sessionId })
  check('活动查询出错时不删除', (await request()).body.code === 'activity-unavailable')
  activity = () => [{ kind: 'schedule' }]
  check('未打开的会话有后台任务时不删除', (await request()).body.code === 'session-running')
  activity = () => store.writers.has(sessionId) ? [{ kind: 'job' }] : []
  check('删除前再次检查活动并释放写入句柄', (await request()).body.code === 'session-running' && store.writers.size === 0)
  activity = () => []
  store.writers.add(sessionId)
  check('其他实例持有写锁时不删除', (await request()).body.code === 'session-locked' && fs.existsSync(join(dir, LOG)))
  store.writers.clear()
  let release
  const gate = new Promise(resolve => { release = resolve })
  let started
  const entering = new Promise(resolve => { started = resolve })
  activity = () => { started(); return gate }
  const first = request()
  await entering
  const second = await request()
  release([])
  check('并发删除只执行一次', second.body.code === 'delete-in-progress' && (await first).body.ok && !fs.existsSync(dir))
  fs.rmSync(store.root, { recursive: true, force: true })
}

{
  const store = createStore()
  const sessionId = 'live'
  const dir = store.create(sessionId, { open: true })
  const { route, get } = mount(store)
  const request = () => call(route, { sessionId })
  get('sessions').flush = async session => { session.seq++; return true }
  check('检查期间新增消息时不删除', (await request()).body.code === 'activity-unavailable' && fs.existsSync(join(dir, LOG)))
  const stat = store.persistence.stat
  store.persistence.stat = async () => ({ header: { id: sessionId } })
  get('sessions').flush = async () => { store.persistence.stat = stat; return true }
  get('workspaceRegistry').archiveSession = async () => { throw new Error('offline') }
  const { body } = await request()
  check('空白会话写入后可删除，归档失败时返回未归档状态', body.ok && body.open && !body.archived && !fs.existsSync(dir))
  fs.rmSync(store.root, { recursive: true, force: true })
}

// 原独立脚本用退出码报告失败;并入 node --test 后改为抛错,使整个测试文件失败。
if (failures.length > 0) {
  throw new Error(`${failures.length} 项失败:\n${failures.map(failure => '  - ' + failure).join('\n')}`)
}
}

// ---- 合并自 scripts/test-delete-dialog.mjs ----
{
const source = readFileSync(new URL('../packages/delete-session-silicon-based/client.js', import.meta.url), 'utf8')

function fixture({ current = false, other = {}, payload = { ok: true }, ok = true, offline = false, locale = 'zh' } = {}) {
  const target = { id: 'a', retainedBy: { mainView: Number(current) } }
  const byId = { a: target, ...other, external: { updatedAt: 999 } }
  for (const [id, row] of Object.entries(byId)) row.id = id
  const home = { workspaceId: 'home', sessionIds: ['a', ...Object.keys(other)] }
  const calls = [], opened = [], effects = []
  let client, menu, overlay, dictionary, refreshes = 0
  const ctx = {
    get: key => ctx[key],
    effect: run => run(),
    slots: {
      inject: (_, run) => run(),
      register({ name }, component) { if (name === 'shell.overlay') overlay = component },
    },
    contextMenus: { register(value) { menu = value }, notify(text) { ctx.notice = text } },
    locale: {
      register(_, dictionaries) { dictionary = dictionaries[locale] },
      bind: () => key => dictionary[key],
    },
    sessions: {
      list: { getSnapshot: () => ({ ids: Object.keys(byId), byId, phase: 'ready' }) },
      refresh() { refreshes++ },
    },
    workspaces: { list: { getSnapshot: () => ({
      items: [home, { workspaceId: 'away', sessionIds: ['external'] }], archivedSessionIds: ['archived'], phase: 'ready',
    }) } },
    uiWorkspace: { openSession(id) { opened.push(id); target.retainedBy = {} } },
  }
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { client = value } } },
    fetch: async (route, options) => {
      calls.push({ route, ...options })
      if (offline) throw Error('connection lost /private')
      return { ok, json: async () => typeof payload === 'function' ? payload() : payload }
    },
  })
  client.factory(() => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_, get) => get(),
    useState: initial => [initial, () => {}],
    useRef: current => ({ current }),
    useLayoutEffect: fn => effects.push(fn),
  })).apply(ctx)
  const action = (sessionId = 'a') => menu.resolve({ sessionId, displayTitle: `Session ${sessionId}` })[0]
  const read = () => {
    const node = overlay()
    if (!node) return null
    effects.length = 0
    const [mask, card] = node.type(node.props).children
    const [content, footer] = card.children
    const [header, body] = content.children
    const [cancel, confirm] = footer.children
    return { card, mask, cancel, confirm, title: header.children[0].children[0],
      subject: body.children[0].children[0], text: body.children[1].children[0], error: body.children[2]?.children[0] }
  }
  action().run()
  return { ctx, target, calls, opened, effects, action, read, submit: () => read().confirm.props.onClick(), refreshes: () => refreshes }
}

test('确认目标、不可恢复提示、默认取消、Tab 循环和 Escape', async () => {
  const f = fixture()
  const { card, cancel, confirm, subject, text } = f.read()
  assert.equal(subject, 'Session a')
  assert.match(text, /不留备份.*无法恢复/)
  const focused = []
  const button = id => ({ focus: () => focused.push(id) })
  const opener = { ...button('opener'), isConnected: true }
  const controls = [button('close'), button('cancel'), button('delete')]
  card.props.ref.current = { ownerDocument: { activeElement: opener }, contains: () => true }
  cancel.props.ref.current = controls[1]
  const [restore] = f.effects.map(run => run())
  const key = (key, target, shiftKey = false, isComposing = false) => card.props.onKeyDown({
    key, shiftKey, target, currentTarget: { querySelectorAll: () => controls }, nativeEvent: { isComposing },
    preventDefault() {}, stopPropagation() {},
  })
  key('Tab', controls[2])
  key('Tab', controls[0], true)
  key('Escape', controls[2], false, true)
  assert.ok(f.read())
  key('Escape', controls[2])
  restore()
  assert.deepEqual(focused, ['cancel', 'close', 'delete', 'opener'])
  assert.equal(f.read(), null)
  await confirm.props.onClick()
  assert.equal(f.calls.length, 0)
})

test('重复点击、再次打开菜单和忙时取消均不改变请求', async () => {
  const f = fixture()
  const { confirm, mask } = f.read()
  f.action('external').run()
  const first = confirm.props.onClick()
  const busy = f.read()
  assert.ok(busy.cancel.props.disabled && busy.confirm.props.disabled)
  mask.props.onClick()
  busy.cancel.props.onClick()
  f.action('external').run()
  assert.equal(f.read().subject, 'Session a')
  await Promise.all([first, confirm.props.onClick(), busy.confirm.props.onClick()])
  assert.equal(f.calls.length, 1)
  const [request] = f.calls
  assert.equal(request.route, 'api/delete-session-silicon-based')
  assert.equal(request.method, 'POST')
  assert.equal(request.headers['content-type'], 'application/json')
  assert.equal(request.headers['x-dsh-delete-session'], '1')
  assert.deepEqual(JSON.parse(request.body), { sessionId: 'a' })
  assert.deepEqual(f.opened, [])
  assert.equal(f.refreshes(), 1)
  assert.equal(f.read(), null)
})

test('优先切换到同工作区最近的普通会话，跳过归档、侧聊、子代理和空白草稿', async () => {
  const f = fixture({ current: true, other: {
    old: { updatedAt: 1 }, recent: { updatedAt: 2 }, blank: { blank: true, updatedAt: 10 },
    archived: { updatedAt: 20 }, side: { origin: 'side', updatedAt: 30 }, child: { origin: 'subagent', updatedAt: 40 },
  } })
  await f.submit()
  assert.deepEqual(f.opened, ['recent'])
  assert.equal(f.calls.length, 1)
})

test('同工作区没有其他会话时等待切换完成，空白目标不能被复用', async () => {
  const f = fixture({ current: true })
  let resolve
  const promise = new Promise(done => { resolve = done })
  f.ctx.uiWorkspace.openWorkspace = async id => {
    assert.equal(id, 'home')
    await promise
    f.target.retainedBy = {}
  }
  const done = f.submit()
  assert.equal(f.calls.length, 0)
  resolve()
  await done
  assert.equal(f.calls.length, 1)
  const blank = fixture({ current: true })
  blank.target.blank = true
  blank.ctx.sessions.create = async options => options.workspaceId === 'home' ? 'new' : 'a'
  await blank.submit()
  assert.deepEqual(blank.opened, ['new'])
  assert.equal(blank.calls.length, 1)
})

test('切换报错、未生效、会话开始运行时均不发送删除请求', async () => {
  for (const open of [() => { throw Error('private') }, async () => { throw Error('private') }, () => {}]) {
    const f = fixture({ current: true, other: { b: {} } })
    f.ctx.uiWorkspace.openSession = open
    await f.submit()
    assert.match(f.read().error, /切换失败/)
    assert.equal(f.calls.length, 0)
  }
  const f = fixture({ current: true })
  f.target.running = true
  await f.submit()
  assert.match(f.read().error, /运行/)
  f.target.running = false
  f.ctx.uiWorkspace.openWorkspace = async () => { f.target.retainedBy = {}; f.target.running = true }
  await f.submit()
  assert.match(f.read().error, /运行/)
  assert.equal(f.calls.length, 0)
})

test('明确拒绝时保留确认，已知错误本地化，未知错误不泄露细节', async () => {
  const refusals = {
    'session-running': /运行/, 'session-locked': /占用/, 'activity-unavailable': /活动/, 'unsafe-path': /安全/,
    'not-found': /未找到/, 'no-storage': /存储/, 'delete-in-progress': /正在删除/, internal: /无法删除/,
  }
  for (const [code, expected] of Object.entries(refusals)) {
    const f = fixture({ ok: false, payload: { ok: false, code, error: '/private/path' } })
    await f.submit()
    assert.match(f.read().error, expected)
    assert.doesNotMatch(f.read().error, /private/)
    assert.ok(f.read().confirm)
  }
})

test('断连、非法响应或 HTTP 与返回值矛盾时只能关闭并核对，不重发', async () => {
  for (const options of [{ offline: true }, { ok: false }, { payload: { ok: false } }, { payload: { ok: 1 } }, { payload: null },
    { payload: () => { throw Error('/private') } }]) {
    const f = fixture({ ...options, locale: 'en' })
    const original = f.read().confirm
    await original.props.onClick()
    const result = f.read()
    assert.equal(result.title, 'Deletion not confirmed')
    assert.match(result.text, /Refresh the session list/)
    assert.doesNotMatch(result.text, /private/)
    assert.equal(result.confirm, null)
    await original.props.onClick()
    result.cancel.props.onClick()
    assert.equal(f.read(), null)
    assert.equal(f.calls.length, 1)
    assert.equal(f.refreshes(), 0)
  }
})

test('删除后列表未同步或部分文件未清理只显示结果，旧回调和菜单无法重发', async () => {
  for (const flags of [{ open: true, archived: false }, { cleanupPending: true }]) {
    const f = fixture({ payload: { ok: true, ...flags } })
    f.ctx.sessions.refresh = () => new Promise(() => {})
    const original = f.read().confirm
    await original.props.onClick()
    const result = f.read()
    assert.equal(result.title, '消息已删除')
    assert.match(result.text, flags.cleanupPending ? /清理/ : /未同步/)
    assert.equal(result.confirm, null)
    result.cancel.props.onClick()
    assert.equal(f.action(), undefined)
    await original.props.onClick()
    assert.equal(f.calls.length, 1)
  }
})

test('刷新失败独立提示，不影响已确认的删除', async () => {
  const f = fixture()
  f.ctx.sessions.refresh = () => { throw Error('/private') }
  await f.submit()
  assert.equal(f.read(), null)
  assert.match(f.ctx.notice, /已删除.*刷新失败/)
  assert.equal(f.calls.length, 1)
})
}
