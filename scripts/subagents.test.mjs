/**
 * subagents 插件测试:设置控制器、模板注册表与前端存储、按代理工具、真实 DSH 运行时集成。
 * 运行:node --test scripts/subagents.test.mjs;运行时用例另需
 * ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test scripts/subagents.test.mjs
 */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { buildSync } from 'esbuild'
import * as plugin from '../packages/subagents-silicon-based/index.js'
import { DEFAULT_DESCRIPTION } from '../packages/subagents-silicon-based/host/default.js'
import { registerToolsPerAgent } from '../packages/subagents-silicon-based/host/tools.js'
import { createTemplateRegistry, normalizeTemplate, PERMISSIONS as hostPermissions, route } from '../packages/subagents-silicon-based/host/templates.js'
import { dictionaries, PICKER_LABELS } from '../packages/subagents-silicon-based/src/locale.js'
import { createSettingsController, pickerGroups } from '../packages/subagents-silicon-based/src/settings.js'
import { createDraftStore, createTemplateStore, PERMISSIONS } from '../packages/subagents-silicon-based/src/templates.js'
import { withRuntime } from './runtime-fixture.mjs'
import { PRIMITIVES_ID, primitivesStub } from './primitives-stub.mjs'

// ---- 合并自 scripts/test-subagents-settings.mjs ----
{
const route = { provider: 'p', model: 'm' }
const other = { provider: 'other', model: 'm' }
const response = data => ({ ok: data.ok, json: async () => data })

function setup() {
  let snapshot = { status: 'ready', value: { enabled: false, allowedModels: [] } }
  const listeners = new Set()
  const models = {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    publish(delta) {
      snapshot = { ...snapshot, ...delta }
      for (const fn of listeners) fn()
    },
  }
  const catalog = { status: 'ready', value: { groups: [{ id: 'p', models: [{ id: 'm' }] }], failures: [] }, error: null }
  const controller = createSettingsController({
    configForms: { get(ns) { assert.equal(ns, 'subagent-model-selection-settings'); return models } },
    modelDirectories: {
      catalogState: { getSnapshot: () => catalog, subscribe: () => () => {} },
      readCatalog: async () => catalog, refreshCatalog: async () => catalog,
    },
  })
  return { controller, models, listeners }
}

test('模板只读订阅官方默认模型和授权清单，并复用官方模型目录', () => {
  const { controller, models, listeners } = setup()
  const { store, catalog } = controller
  assert.equal(store.getSnapshot(), store.getSnapshot())
  assert.equal(store.getSnapshot().allowed, null)
  assert.equal(catalog.getSnapshot().value.groups[0].id, 'p')
  models.publish({ value: { enabled: true, allowedModels: [other], defaultModel: route } })
  assert.deepEqual(store.getSnapshot().savedDefault, route)
  assert.deepEqual(store.getSnapshot().allowed, new Set(['other\0m']))
  models.publish({ status: 'loading' })
  assert.equal(store.getSnapshot().modelsPending, true)
  controller.resetConnection()
  assert.equal(store.getSnapshot().generation, 1)
  controller.dispose()
  assert.equal(listeners.size, 0)
  const patch = readFileSync(new URL('../packages/subagents-silicon-based/cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(patch, /ui-settings-subagent/)
})

test('模板保留已下架的模型，按供应商和模型的完整组合校验授权', () => {
  const groups = [{ id: 'p', models: [{ id: 'n' }] }]
  const keys = list => list.flatMap(group => group.models.map(model => `${group.id}/${model.id}`))
  assert.deepEqual(keys(pickerGroups(groups, route, 'unavailable', null)), ['p/n', 'p/m'])
  const allowed = new Set(['other\0m'])
  assert.equal(pickerGroups(groups, null, 'unavailable', null), groups)
  assert.deepEqual(keys(pickerGroups(groups, other, 'unavailable', allowed)), ['other/m'])
  assert.deepEqual(keys(pickerGroups(groups, route, 'unavailable', allowed)), [])
  assert.equal(groups[0].models.length, 1)
})

test('template list ignores stale reads, handles duplicate names and preserves null permissions', async () => {
  const first = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const item = { id: 'a', name: 'A', permission: null }
  const queue = [first.promise, response({ ok: true, items: [] }), pending.promise,
    response({ ok: false, code: 'duplicate-name' }), response({ ok: true, item }), response({ ok: true })]
  const calls = []
  const store = createTemplateStore(async (_url, options) => {
    if (options.body) calls.push(JSON.parse(options.body))
    return queue.shift()
  })
  const stale = store.load()
  await store.load()
  const write = store.create({ name: 'A', permission: null })
  assert.equal(store.getSnapshot().saving, true)
  await assert.rejects(store.remove('a'))
  pending.resolve(response({ ok: true, item }))
  await write
  first.resolve(response({ ok: true, items: [] }))
  await stale
  assert.deepEqual(store.getSnapshot().items, [item])
  await assert.rejects(store.create({ name: 'A' }), { code: 'duplicate-name' })
  assert.equal(store.getSnapshot().saving, false)
  await store.update('a', { permission: null })
  assert.deepEqual(calls[2], { action: 'update', id: 'a', input: { permission: null } })
  await store.remove('a')
  assert.deepEqual(store.getSnapshot().items, [])
  store.dispose()
})

test('template delete failure leaves the list intact and reset supersedes in-flight writes', async () => {
  const pending = Promise.withResolvers()
  const item = { id: 'a', name: 'A' }
  const queue = [response({ ok: true, items: [item] }), response({ ok: false, code: 'failed' }), pending.promise]
  const store = createTemplateStore(async () => queue.shift())
  await store.load()
  await assert.rejects(store.remove('a'), { code: 'failed' })
  assert.deepEqual(store.getSnapshot().items, [item])
  const write = store.update('a', { name: 'B' })
  store.reset()
  pending.resolve(response({ ok: true, item: { ...item, name: 'B' } }))
  await write
  assert.equal(store.getSnapshot().status, 'idle')
  assert.deepEqual(store.getSnapshot().items, [])
  store.dispose()
})

test('both locales cover the same fields, model picker and template permissions', () => {
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  for (const key of [...Object.values(PICKER_LABELS), ...PERMISSIONS.map(id => `perm_${id}`)]) {
    assert.ok(dictionaries.zh[key] && dictionaries.en[key], key)
  }
})

// Minimal React double: enough hook semantics to drive TemplatesManager.
function mountManager({ store, controller, draftStore = createDraftStore() }) {
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(new URL('../packages/subagents-silicon-based/src/TemplatesManager.js', import.meta.url))],
    bundle: true, write: false, format: 'cjs', external: ['react', PRIMITIVES_ID], loader: { '.svg': 'text', '.css': 'text' },
  })
  const hooks = [], effects = [], actions = []
  let index = 0
  const react = {
    Fragment: Symbol('fragment'), useId: () => 'editor', useEffect() {}, useCallback: fn => fn,
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useRef: value => hooks[index++] ??= { current: value },
    useSyncExternalStore: (_, read) => read(),
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = initial
      return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next }]
    },
    useLayoutEffect(run, deps) {
      const i = index++
      const old = hooks[i]
      if (!old || deps.some((v, j) => v !== old.deps[j])) effects.push(() => {
        old?.dispose?.()
        hooks[i] = { deps, dispose: run() }
      })
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(outputFiles[0].text, { module, require: id => (id === PRIMITIVES_ID ? primitivesStub : react) })
  const modal = { showModal: () => actions.push('show'), close: () => actions.push('close') }
  const nameInput = { focus: () => actions.push('focus') }
  const list = { querySelectorAll: () => ['', 'default', 'old'].map(id => ({ dataset: { templateAction: id }, focus: () => actions.push(`return-${id}`) })) }
  function render() {
    index = 0
    const root = module.exports.TemplatesManager({ store, controller, t: key => key, draftStore })
    const nodes = []
    ;(function visit(node) {
      if (!node?.props) return
      nodes.push(node)
      node.children.flat().forEach(visit)
    })(root)
    const dialog = nodes.find(n => n.type === 'dialog')
    const name = nodes.find(n => n.type === primitivesStub.Input)
    root.props.ref.current = list
    for (const n of nodes) {
      if (!n.props.ref) continue
      if (n.type === 'dialog') n.props.ref.current = modal
      else if (n.type === primitivesStub.Input) n.props.ref.current = nameInput
      else if (n.type === primitivesStub.Button) n.props.ref.current = { focus: () => actions.push('focus-confirm') }
    }
    for (const effect of effects.splice(0)) effect()
    return { dialog, name, nodes, actions, button: key => nodes.find(n => (n.type === 'button' || n.type === primitivesStub.Button) && n.children[0] === key).props }
  }
  return render
}

test('新建/编辑弹框：保留列表、校验、忙锁定、取消、焦点恢复、默认说明只读', async () => {
  const { controller, models } = setup()
  models.publish({ value: { defaultModel: route, enabled: true, allowedModels: [other] } })
  const pending = Promise.withResolvers()
  const writes = []
  let saving = false
  const store = {
    getSnapshot: () => ({ status: 'ready', saving, items: [
      { id: 'default', name: '默认子智能体', model: null, permission: null, avatar: 'silver' },
      { id: 'old', name: 'Original', permission: null },
    ] }),
    async create(input) { writes.push(input); saving = true; await pending.promise; saving = false },
    async update(id, input) { writes.push({ id, ...input }) },
  }
  const render = mountManager({ store, controller })
  const cancel = dialog => dialog.props.onCancel({ preventDefault() {} })

  assert.equal(render().dialog, undefined)
  render().button('tplCreate').onClick()
  const opened = render()
  assert.deepEqual(opened.actions, ['show', 'focus'])
  assert.equal(opened.dialog.props['aria-modal'], true)
  await opened.button('save').onClick()
  assert.ok(render().name.props['aria-invalid'])
  assert.equal(writes.length, 0)

  opened.name.props.onChange({ target: { value: 'New' } })
  const picker = opened.nodes.find(n => n.props.useDocumentPortal).props
  assert.equal(picker.allowed, controller.store.getSnapshot().allowed)
  picker.onChange(other)
  models.publish({ value: { enabled: true, allowedModels: [route], defaultModel: route } })
  assert.equal(render().button('save').disabled, true)
  models.publish({ value: { enabled: true, allowedModels: [other], defaultModel: route } })
  const desc = opened.nodes.find(n => n.props.id === 'editor-desc')
  assert.equal(desc.props.readOnly, false)
  desc.props.onChange({ target: { value: 'Custom description' } })
  const submitting = render().button('save').onClick()
  const busy = render()
  assert.ok(busy.button('tplCancel').disabled)
  cancel(busy.dialog)
  assert.ok(render().dialog, '忙时不可取消')
  pending.resolve()
  await submitting
  assert.equal(render().dialog, undefined)
  assert.equal(writes[0].name, 'New')
  assert.equal(writes[0].description, 'Custom description')
  assert.deepEqual(writes[0].model, other)
  assert.equal(writes[0].permission, null, '新建子智能体默认继承父会话权限')
  assert.deepEqual(opened.actions.slice(-2), ['close', 'return-'])

  // 默认项无删除按钮；编辑旧项后取消恢复焦点。
  const rows = render().nodes
  assert.deepEqual(rows.filter(n => n.children[0] === 'tplDelete').map(n => n.props['aria-label']), ['tplDelete Original'])
  rows.find(n => n.props['data-template-action'] === 'old').props.onClick()
  assert.equal(render().name.props.value, 'Original')
  cancel(render().dialog)
  assert.deepEqual(render().actions.slice(-2), ['close', 'return-old'])

  // The default template can override the model without changing DSH's global default.
  render().button('tplEdit').onClick()
  const editing = render()
  const fixed = editing.nodes.find(n => n.props.id === 'editor-desc')
  assert.equal(fixed.props.readOnly, true)
  assert.equal(fixed.props.value, 'tplDefaultDescription')
  assert.equal(fixed.props.onChange, undefined)
  const defaultPicker = editing.nodes.find(n => n.props.useDocumentPortal).props
  assert.equal(defaultPicker.value, null)
  assert.equal(defaultPicker.allowed, controller.store.getSnapshot().allowed)
  defaultPicker.onChange(other)
  models.publish({ status: 'loading' })
  assert.equal(render().button('save').disabled, true)
  models.publish({ status: 'ready', value: { enabled: true, allowedModels: [route], defaultModel: route } })
  assert.equal(render().button('save').disabled, true)
  await render().button('save').onClick()
  assert.equal(writes.length, 1)
  models.publish({ value: { enabled: true, allowedModels: [other], defaultModel: route } })
  editing.nodes.find(n => n.props.id === 'editor-system').props.onChange({ target: { value: 'General prompt' } })
  editing.nodes.find(n => n.props.title === 'avatar_gold').props.onClick()
  await render().button('save').onClick()
  assert.equal(writes[1].systemPrompt, 'General prompt')
  assert.equal(writes[1].avatar, 'gold')
  assert.equal(Object.hasOwn(writes[1], 'description'), false)
  assert.equal(writes[1].id, 'default')
  assert.deepEqual(writes[1].model, other)
  assert.equal(render().dialog, undefined)
  assert.deepEqual(models.getSnapshot().value.defaultModel, route)

  // 删除必须经弹框二次确认，忙时锁定，取消不删除。
  const removePending = Promise.withResolvers()
  const removed = []
  store.remove = async id => { removed.push(id); saving = true; await removePending.promise; saving = false }
  const deleteButton = () => render().nodes.find(n => n.props['aria-label'] === 'tplDelete Original').props
  deleteButton().onClick()
  const confirming = render()
  assert.equal(confirming.dialog.props['aria-modal'], true)
  assert.ok(confirming.nodes.some(n => n.props.id === 'editor-delete-warning'))
  assert.deepEqual(confirming.actions.slice(-2), ['show', 'focus-confirm'])
  cancel(confirming.dialog)
  assert.equal(render().dialog, undefined)
  assert.deepEqual(removed, [])
  deleteButton().onClick()
  const confirmingDelete = render().button('tplConfirmDelete').onClick()
  const busyDelete = render()
  assert.ok(busyDelete.button('tplCancel').disabled)
  cancel(busyDelete.dialog)
  assert.ok(render().dialog, '忙时不可取消删除')
  removePending.resolve()
  await confirmingDelete
  assert.equal(render().dialog, undefined)
  assert.deepEqual(removed, ['old'])
  controller.dispose()
})

test('默认模板列表优先展示已选模型，取消不写入，清除后重新跟随 DSH', async () => {
  const { controller, models } = setup()
  models.publish({ value: { defaultModel: route, enabled: true, allowedModels: [other] } })
  const item = { id: 'default', name: '默认子智能体', model: other, permission: null, avatar: 'silver' }
  const store = {
    getSnapshot: () => ({ status: 'ready', saving: false, items: [item] }),
    async update(id, input) { assert.equal(id, item.id); item.model = input.model },
  }
  const render = mountManager({ store, controller })
  const label = () => render().nodes.find(n => n.props.className === 'sbs-tpl-meta').children[0]
  const picker = () => render().nodes.find(n => n.props.useDocumentPortal).props
  assert.match(label(), /^other · m/)
  render().button('tplEdit').onClick()
  assert.deepEqual(picker().value, other)
  picker().onChange(null)
  render().button('tplCancel').onClick()
  assert.match(label(), /^other · m/)
  render().button('tplEdit').onClick()
  picker().onChange(null)
  await render().button('save').onClick()
  assert.equal(item.model, null)
  assert.match(label(), /^p · m/)
  controller.dispose()
})

test('面板卸载再回来保留模板草稿，手动取消才清空', () => {
  const { controller } = setup()
  // TemplatesManager local editing draft survives remount via shared draftStore.
  const tplStore = {
    subscribe: () => () => {},
    load: async () => {},
    getSnapshot: () => ({ status: 'ready', saving: false, items: [] }),
  }
  const draftStore = createDraftStore()
  const first = mountManager({ store: tplStore, controller, draftStore })
  first().button('tplCreate').onClick()
  first().name.props.onChange({ target: { value: 'Half typed' } })
  assert.equal(first().name.props.value, 'Half typed')
  // Simulate leaving the sidebar panel (first instance discarded) and returning.
  const second = mountManager({ store: tplStore, controller, draftStore })
  assert.equal(second().name.props.value, 'Half typed', 'template editor draft survives panel remount')
  second().button('tplCancel').onClick()
  assert.equal(draftStore.getSnapshot(), null, 'manual cancel clears shared draft')
  const third = mountManager({ store: tplStore, controller, draftStore })
  assert.equal(third().dialog, undefined)
  controller.dispose()
})
}

// ---- 合并自 scripts/test-subagents-templates.mjs ----
{
const PERMISSIONS = hostPermissions
const ID = 'subagents-silicon-based'
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'silicon-tpl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, `config-${ID}.json`)
  const legacy = join(dir, 'silicon_subagents.json')
  const registry = createTemplateRegistry({ get: () => undefined }, { path, legacy })
  const disk = () => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).data.templates : {})
  const write = templates => writeFileSync(path, JSON.stringify({ plugin: ID, version: 1, revision: 1, data: { templates } }))
  return { dir, path, legacy, registry, disk, write }
}
const req = (r, body, type = 'application/json; charset=utf-8') => r.fetch(new Request(`http://localhost${r.path}`,
  body === undefined ? {} : { method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) }))

test('normalizeTemplate 校验名称/头像/模型/权限', () => {
  for (const bad of [null, { name: '  ' }, { name: 'x', description: [] }, { name: 'x', avatar: 'data:text/plain,hi' },
    { name: 'x', model: { provider: '', model: 'm' } }, { name: 'x', permission: 'root' }]) {
    assert.throws(() => normalizeTemplate(bad), /invalid/)
  }
  const ok = normalizeTemplate({ name: ' Reviewer ', description: ' d ', model: { provider: 'p', model: 'm' }, permission: 'auto-review' })
  assert.equal(ok.name, 'Reviewer')
  assert.equal(ok.description, 'd')
  assert.equal(ok.avatar, 'silver')
  assert.equal(normalizeTemplate({ name: 'x' }, ok).permission, 'auto-review')
  assert.equal(normalizeTemplate({ name: 'x', permission: null }, ok).permission, null)
  const trimmed = normalizeTemplate({ name: 'R', model: { provider: '  deepseek  ', model: ' flash-pro ' } })
  assert.deepEqual(trimmed.model, { provider: 'deepseek', model: 'flash-pro' })
  assert.throws(() => normalizeTemplate({ name: 'x', model: { provider: '   ', model: 'm' } }), /invalid/)
})

test('持久化到独立文件，省略保留权限，null 清空，重开仍生效', async t => {
  const { registry, path, disk } = setup(t)
  await registry.load()
  assert.equal(existsSync(path), false)
  const { id, createdAt } = await registry.create({ name: 'A', permission: PERMISSIONS[2], model: { provider: 'p', model: 'm' } })
  assert.deepEqual(registry.list().map(i => i.id), ['default', id])
  const updated = await registry.update(id, { name: 'B', id: 'fake', createdAt: -1 })
  assert.equal(updated.permission, PERMISSIONS[2])
  assert.equal(updated.createdAt, createdAt)
  await registry.update(id, { permission: null, model: null })
  await registry.dispose()
  const reopened = createTemplateRegistry({ get: () => undefined }, { path })
  await reopened.load()
  assert.deepEqual(reopened.get(id), { ...updated, permission: null, model: null })
  await reopened.remove(id)
  assert.deepEqual(Object.keys(disk()), [])
  await reopened.dispose()
})

test('旧 kv 文件一次性迁移，原文件保留', async t => {
  const { registry, legacy, disk } = setup(t)
  writeFileSync(legacy, JSON.stringify({ tables: { templates: { old: { id: 'old', name: 'Legacy', avatar: 'gold' } } } }))
  await registry.load()
  assert.equal(disk().old.name, 'Legacy')
  assert.ok(existsSync(legacy))
  await registry.dispose()
})

test('同名可按 ID 修复，旧头像可读，原型键与损坏记录被跳过', async t => {
  const { registry, write } = setup(t)
  const gold = readFileSync(new URL('../packages/subagents-silicon-based/assets/avatars/gold.svg', import.meta.url), 'utf8')
  write({
    one: { id: 'one', name: 'A', avatar: `data:image/svg+xml,${encodeURIComponent(gold)}` },
    two: { id: 'two', name: 'A' }, broken: null, 'wrong-id': { id: 'one', name: 'B' },
    __proto__: { id: '__proto__', name: 'D' },
  })
  await registry.load()
  assert.deepEqual(registry.list().map(i => i.id), ['default', 'one', 'two'])
  assert.equal(registry.get('one').avatar, 'gold')
  for (const id of ['__proto__', 'constructor']) {
    assert.equal(registry.get(id), undefined)
    await assert.rejects(registry.remove(id), { code: 'not-found' })
  }
  await registry.update('two', { name: 'Other' })
  assert.equal(registry.get('two').name, 'Other')
  await registry.dispose()
})

test('并发创建/重命名/ID 冲突不产生歧义名字', async t => {
  const { registry, disk } = setup(t)
  const [first, second] = await Promise.allSettled([registry.create({ name: 'A' }), registry.create({ name: ' A ' })])
  assert.equal(first.status, 'fulfilled')
  assert.equal(second.reason.code, 'duplicate-name')
  const b = await registry.create({ name: 'B' })
  await assert.rejects(registry.update(b.id, { name: ' A ' }), { code: 'duplicate-name' })
  await assert.rejects(registry.create({ name: b.id }), { code: 'duplicate-name' })
  assert.deepEqual(Object.values(disk()).map(i => i.name).sort(), ['A', 'B'])
  await registry.dispose()
})

test('并发局部更新顺序合并，删除后更新不复活', async t => {
  const { registry, disk } = setup(t)
  const { id } = await registry.create({ name: 'A' })
  await Promise.all([registry.update(id, { description: 'first' }), registry.update(id, { name: 'second' })])
  assert.equal(registry.get(id).description, 'first')
  assert.equal(disk()[id].name, 'second')
  await Promise.all([registry.remove(id), assert.rejects(registry.update(id, { name: 'late' }), { code: 'not-found' })])
  assert.deepEqual(Object.keys(disk()), [])
  await registry.dispose()
})

test('损坏文件拒绝读取且不重置；dispose 等待入队写入并拒绝后续', async t => {
  const { registry, path } = setup(t)
  writeFileSync(path, '{ bad')
  await assert.rejects(registry.load(), /malformed/)
  rmSync(path)
  await registry.load()
  let notified = false
  registry.subscribe(() => { notified = true })
  const writes = Promise.all([registry.create({ name: 'A' }), registry.create({ name: 'B' })])
  const closing = registry.dispose()
  await assert.rejects(registry.load(), { code: 'closed' })
  await closing
  await writes
  assert.equal(notified, false)
  await assert.rejects(registry.create({ name: 'C' }), { code: 'closed' })
})

test('前端 store 经相对路径 GET/POST 读写', async t => {
  const { registry } = setup(t)
  const r = route(registry)
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, r.path.slice(1))
    return r.fetch(new Request(new URL(url, 'http://localhost/'), init))
  })
  const store = createTemplateStore()
  await store.load()
  const model = { provider: 'local', model: 'general' }
  await store.update('default', { model })
  await store.load()
  assert.deepEqual(store.getSnapshot().items[0].model, model)
  await store.update('default', { model: null })
  assert.equal(registry.get('default').model, null)
  await store.create({ name: 'C', permission: 'auto-review' })
  const [, item] = store.getSnapshot().items
  await store.update(item.id, { permission: null })
  assert.equal(store.getSnapshot().items[1].permission, null)
  assert.equal((await req(r, { action: 'create', input: { name: 'C' } })).status, 409)
  await store.remove(item.id)
  assert.deepEqual(store.getSnapshot().items.map(i => i.id), ['default'])
  await registry.dispose()
})

test('默认子智能体置顶、说明固定、不可删除，重开保留其他字段', async t => {
  const { registry, path, disk } = setup(t)
  await registry.load()
  assert.equal(existsSync(path), false)
  assert.equal(registry.list()[0].description, DEFAULT_DESCRIPTION)
  await assert.rejects(registry.create({ name: 'default' }), { code: 'duplicate-name' })
  const other = await registry.create({ name: 'Other' })
  const model = { provider: 'local', model: 'default-test' }
  await registry.update('default', { model })
  await registry.update('default', { name: 'General', avatar: 'gold', systemPrompt: 'Help', description: DEFAULT_DESCRIPTION })
  await assert.rejects(registry.update('default', { model: { provider: 'local', model: '' } }), { code: 'invalid' })
  await assert.rejects(registry.remove('default'), { code: 'protected' })
  assert.equal((await req(route(registry), { action: 'remove', id: 'default' })).status, 403)
  for (const description of ['改说明', '', null, 42]) {
    await assert.rejects(registry.update('default', { description }), /invalid|protected/)
  }
  assert.equal(disk().default.description, DEFAULT_DESCRIPTION)
  await registry.dispose()
  const reopened = createTemplateRegistry({ get: () => undefined }, { path })
  await reopened.load()
  assert.deepEqual(reopened.list().map(i => i.id), ['default', other.id])
  assert.equal(reopened.get('default').systemPrompt, 'Help')
  assert.equal(reopened.get('default').avatar, 'gold')
  assert.deepEqual(reopened.get('default').model, model)
  await reopened.update('default', { model: null })
  assert.equal(disk().default.model, null)
  await reopened.dispose()
})

test('路由拒绝畸形/原型键/非字符串 ID/过大请求，损坏返回 422', async t => {
  const { registry, disk, path } = setup(t)
  const r = route(registry)
  writeFileSync(path, '{ bad')
  assert.equal((await req(r)).status, 422)
  rmSync(path)
  const { item } = await (await req(r, { action: 'create', input: { name: 'C' } })).json()
  for (const body of [null, 'not JSON', [], { action: 'create', input: { name: '' } },
    { action: 'update', id: item.id, input: [] }, { action: 'remove', id: [item.id] }]) {
    assert.equal((await req(r, body)).status, 400)
  }
  assert.equal((await req(r, { action: 'remove', id: 'constructor' })).status, 404)
  assert.equal((await req(r, 'x'.repeat(256 * 1024))).status, 413)
  assert.deepEqual(Object.values(disk()).map(i => i.id), [item.id])
  await registry.dispose()
})
}

// ---- 合并自 scripts/test-subagents-tools.mjs ----
{
const parentRoute = { provider: 'one', model: 'parent' }
const route = { provider: 'two', model: 'review' }
const task = { prompt: 'Check the diff', description: 'Review changes' }
const reviewer = { id: 'tpl-1', name: 'Reviewer', description: 'review', systemPrompt: 'Literal {{model}}', model: route, permission: 'workspace-write' }
const other = { id: 'tpl-2', name: 'Writer', description: 'write', systemPrompt: 'Write', model: null, permission: null }
const customDefault = { ...other, id: 'default', name: 'General' }
const schema = (required, optional = []) => ({
  type: 'object', required,
  properties: Object.fromEntries([...required, ...optional].map(key => [key, { type: key === 'timeout_ms' ? 'integer' : 'string' }])),
})
const schemas = {
  subagent: schema(['description', 'prompt'], ['name', 'provider', 'model', 'reasoning_effort']),
  subagent_fork: schema(['description', 'prompt'], ['name']),
  list_subagent_models: schema([], ['provider', 'model']),
  send_message: schema(['agent', 'message']), interrupt_agent: schema(['agent']),
  wait_agent: schema([], ['timeout_ms']), list_agents: schema([]),
}
const inherited = Object.entries(schemas).map(([name, parameters]) => ({
  name, parameters, output: {}, host: 'independent',
  execute: (args, { agent }) => ({ original: name, args, agentId: agent.id }),
}))

const scopeSymbol = Symbol('dsh.scope')

function setup(t, { templates = [reviewer, other], allowed, defaultRoute, mode = 'danger-full-access', preset = mode, toolConfigs, globalMaxDepth = 2, withoutLayers = false } = {}) {
  const handlers = new Map()
  const live = new Map()
  const starts = [], loaded = []
  const scopedLayers = new Map()
  const rowConfigs = toolConfigs ?? [
    { name: 'subagent', config: { provider: 'spawn' } },
    { name: 'subagent_fork', config: { provider: 'fork' } },
  ]
  const emit = async (name, ...args) => {
    for (const handler of [...(handlers.get(name) ?? [])]) await handler(...args)
  }
  function agent(id, header = {}, visible = inherited) {
    const own = new Map(), sections = new Map(), effects = new Set(), events = []
    const scopeKey = Symbol(id)
    const services = {
      tools: { register(definition) {
        assert.equal(own.has(definition.name), false)
        own.set(definition.name, definition)
        return () => own.delete(definition.name)
      } },
      systemPrompt: { getSectionOrder: () => 100, section(section) {
        sections.set(section.name, section)
        return () => sections.delete(section.name)
      } },
    }
    const value = {
      id, own, visible, sections, events, model: { current: () => parentRoute },
      session: { id, header, surface: { systemNodes: [] }, append(type, data) { events.push([type, data]) } },
      ctx: {
        [scopeSymbol]: scopeKey,
        get: key => services[key],
        effect(factory) {
          const cleanups = [...factory()].reverse()
          function dispose() { if (effects.delete(dispose)) cleanups.forEach(remove => remove()) }
          effects.add(dispose)
          return dispose
        },
      },
      dispose() { for (const remove of effects) remove(); scopedLayers.delete(scopeKey); live.delete(id) },
    }
    scopedLayers.set(scopeKey, { tools: { get: name => value.visible.find(tool => tool.name === name) } })
    for (const row of rowConfigs) {
      allFibers.push({
        state: 2, uid: 1, ctx: { [scopeSymbol]: scopeKey },
        _effectiveConfig: { toolName: row.name, ...row.config },
      })
    }
    live.set(id, value)
    return value
  }
  const allFibers = []
  const parent = agent('parent')
  const services = {
    subagentModelSelection: { allowedRoutes: () => allowed, defaultRoute: () => defaultRoute },
    sandboxPolicy: { resolve: () => ({ mode }) },
    permissionPresets: {
      current: () => preset,
      resolve: name => ({ sandbox: name === 'auto' ? 'danger-full-access' : name, approval: name === 'danger-full-access' ? 'never' : 'ask' }),
      set: (session, name) => session.append('permission/preset', { preset: name }),
    },
  }
  const registry = {
    async load() { loaded.push(true) }, get: id => templates.find(item => item.id === id), list: () => templates,
  }
  const ctx = {
    get: key => services[key],
    agents: { get: id => live.get(id), list: () => [...live.values()] },
    registry: { values: () => [{ name: 'tool-subagent', fibers: allFibers }] },
    tools: {
      getAll: agent => agent.visible,
      ...(withoutLayers ? {} : { layers: { global: { tools: { get: () => undefined } }, scoped: scopedLayers } }),
    },
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, new Set())
      handlers.get(name).add(handler)
      return () => handlers.get(name).delete(handler)
    },
    subagents: {
      getProvider: name => ({ name, continuable: true }),
      resolveMaxDepth: configured => configured === 'provider-managed' ? undefined : configured ?? globalMaxDepth,
      async startActivation(spec) {
        starts.push(spec)
        await Promise.resolve()
        const child = agent(spec.childId ?? `child-${starts.length}`, { origin: 'subagent' })
        await emit('agent/created', { agent: child, source: 'startup' })
        return { name: spec.name ?? 'agent-1', childId: child.id }
      },
    },
  }
  const dispose = registerToolsPerAgent(ctx, registry)
  t.after(dispose)
  const call = (name, args = {}, more = {}) => parent.own.get(name).execute(args, {
    agent: parent, signal: new AbortController().signal, rootCallId: 'call', ...more,
  })
  return { parent, agent, services, handlers, live, emit, starts, loaded, call, dispose }
}

test('接管已有和新建会话，遵守预设、作用域和生命周期', async t => {
  const f = setup(t)
  assert.deepEqual([...f.parent.own.keys()].sort(), ['list_subagent_templates', 'subagent', 'subagent_fork'])
  assert.equal(f.parent.own.get('subagent').output, inherited[0].output)
  assert.equal(schemas.subagent.properties.template, undefined)
  const chat = f.agent('chat', {}, [])
  await f.emit('agent/created', { agent: chat })
  assert.equal(chat.own.size, 0)
  chat.visible = [inherited[0]]
  await f.emit('agent-preset/selected', chat.id, 'standard')
  assert.ok(chat.own.get('subagent').parameters.properties.template)
  assert.equal(chat.own.has('interrupt_agent'), false)
  chat.visible = []
  await f.emit('agent-preset/selected', chat.id, 'chat')
  assert.equal(chat.own.size, 0)
  chat.visible = inherited
  f.services.agentPresets = { composedPreset: () => 'custom-with-private-limits' }
  await f.emit('agent-preset/selected', chat.id, 'custom-with-private-limits')
  assert.equal(chat.own.size, 0)
  chat.dispose()
  f.dispose()
  assert.equal(f.parent.own.size, 0)
  assert.ok([...f.handlers.values()].every(set => !set.size))
})

test('没有模板覆盖值时原样交还官方委派，移除额外的 template 参数', async t => {
  const f = setup(t, { templates: [{ ...customDefault, systemPrompt: '' }] })
  for (const name of ['subagent', 'subagent_fork']) {
    for (const ref of [undefined, 'default', 'General']) {
      const args = ref === undefined ? task : { ...task, template: ref }
      assert.deepEqual(await f.call(name, args), { original: name, args: task, agentId: 'parent' })
    }
  }
  assert.equal(f.starts.length, 0)
})

test('接管沿用工具行 maxDepth、默认 agentOptions/agentPreset；无法确认行配置时不接管', async t => {
  // maxDepth: 0 disables recursion even when the global default is larger.
  const zero = setup(t, {
    templates: [customDefault],
    globalMaxDepth: 5,
    toolConfigs: [
      { name: 'subagent', config: { provider: 'spawn', maxDepth: 0, agentPreset: 'minimal' } },
      { name: 'subagent_fork', config: { provider: 'fork', maxDepth: 'provider-managed' } },
    ],
  })
  assert.equal(zero.starts.length, 0)
  await zero.call('subagent', task)
  assert.equal(zero.starts[0].maxDepth, 0)
  // Official resolveChildDepth treats maxDepth 0 as a hard cap below child depth 1.
  const resolveDepth = (parentDepth, maxDepth) => {
    if (maxDepth !== undefined && parentDepth + 1 > maxDepth) throw new Error(`exceeds maxDepth ${maxDepth}`)
  }
  assert.throws(() => resolveDepth(0, zero.starts[0].maxDepth), /exceeds maxDepth 0/)
  await zero.call('subagent_fork', task)
  assert.equal('maxDepth' in zero.starts[1], false, 'provider-managed omits numeric cap')

  // Tool-row agentOptions/agentPreset are fallback defaults; explicit args win.
  const defaults = setup(t, {
    templates: [customDefault], defaultRoute: route,
    globalMaxDepth: 3,
    toolConfigs: [
      { name: 'subagent', config: { provider: 'spawn', maxDepth: undefined, agentPreset: 'preset-a', agentOptions: { provider: 'cfg', model: 'cfg-model', reasoningEffort: 'low', maxTokens: 512 } } },
    ],
  })
  await defaults.call('subagent', task)
  assert.equal(defaults.starts[0].maxDepth, 3, 'unset tool maxDepth falls back to global setting')
  assert.equal(defaults.starts[0].agentPreset, 'preset-a')
  assert.equal(defaults.starts[0].agentOptions.model, 'cfg-model')
  assert.equal(defaults.starts[0].agentOptions.maxTokens, 512)
  assert.equal(defaults.starts[0].agentOptions.reasoningEffort, 'low')
  assert.equal(defaults.parent.own.has('subagent_fork'), false, 'missing fork row config leaves fork untouched')

  const selected = setup(t, {
    templates: [customDefault], defaultRoute: route,
    toolConfigs: [{ name: 'subagent', config: { provider: 'spawn', agentOptions: { reasoningEffort: 'low', maxTokens: 128 } } }],
  })
  await selected.call('subagent', task)
  assert.deepEqual(selected.starts[0].agentOptions, { ...route, maxTokens: 128, reasoningEffort: undefined })

  // Ambiguous rows or missing layer internals never guess global values.
  const ambiguous = setup(t, {
    toolConfigs: [
      { name: 'subagent', config: { provider: 'spawn' } },
      { name: 'subagent', config: { provider: 'spawn' } },
      { name: 'subagent_fork', config: { provider: 'spawn' } },
    ],
  })
  assert.equal(ambiguous.parent.own.has('subagent'), false)
  assert.equal(ambiguous.parent.own.has('subagent_fork'), false)
  const noLayers = setup(t, { withoutLayers: true })
  assert.equal(noLayers.parent.own.has('subagent'), false)
  assert.equal(noLayers.parent.own.has('subagent_fork'), false)
})

test('模板按需读取，发现结果只含公开字段，旧重名数据须按 id 选择', async t => {
  const f = setup(t, { templates: [reviewer, { ...other, name: reviewer.name }] })
  assert.deepEqual(f.loaded, [])
  const rows = await f.call('list_subagent_templates')
  assert.deepEqual(rows[0], { id: 'tpl-1', name: 'Reviewer', description: 'review' })
  for (const template of ['Reviewer', 'missing', '__proto__']) {
    await assert.rejects(f.call('subagent', { ...task, template }), /Unknown or ambiguous/)
  }
  assert.equal(f.starts.length, 0)
  await f.call('subagent', { ...task, template: reviewer.id })
})

test('省略模板和指定 default 都使用默认项，显式专用模板独立，拼错名称仍拒绝', async t => {
  const fallback = { ...other, id: 'default', name: 'General', systemPrompt: 'Fallback' }
  const f = setup(t, { templates: [fallback, reviewer], defaultRoute: route })
  for (const [name, template] of [['subagent', undefined], ['subagent_fork', 'default'], ['subagent', 'General'], ['subagent', reviewer.id]]) {
    await f.call(name, template === undefined ? task : { ...task, template })
    const spec = f.starts.at(-1)
    const prompt = [...f.live.get(spec.childId).sections.values()][0].text
    assert.equal(prompt, template === reviewer.id ? reviewer.systemPrompt : fallback.systemPrompt)
    assert.equal(spec.agentOptions?.model, name === 'subagent' ? route.model : undefined)
  }
  await assert.rejects(f.call('subagent', { ...task, template: 'typo' }), /Unknown/)
  assert.equal(f.starts.length, 4)
})

test('并发启动按子会话隔离，启动前写入字面提示词和非交互权限', async t => {
  const f = setup(t)
  const result = await Promise.all([
    f.call('subagent', { ...task, template: reviewer.name, name: 'reviewer' }),
    f.call('subagent_fork', { ...task, template: other.id }),
  ])
  assert.deepEqual(result, [{ kind: 'activation', name: 'reviewer' }, { kind: 'activation', name: 'agent-1' }])
  const [first, second] = f.starts
  assert.notEqual(first.childId, second.childId)
  assert.equal(first.provider, 'spawn')
  assert.equal(first.delivery, 'parent')
  assert.equal(first.parent, f.parent)
  assert.equal(first.maxDepth, 2)
  assert.deepEqual(first.prompt, [{ type: 'text', text: task.prompt }])
  assert.deepEqual(first.agentOptions, { ...route, reasoningEffort: undefined })
  assert.equal(second.provider, 'fork')
  assert.equal(second.agentOptions, undefined)
  const child = f.live.get(first.childId), fork = f.live.get(second.childId)
  assert.deepEqual(child.events, [
    ['permission/preset', { preset: 'workspace-write' }], ['approval/policy', { policy: 'never', source: 'delegation' }],
  ])
  assert.deepEqual(fork.events, [])
  const section = [...child.sections.values()][0]
  assert.equal(section.text, reviewer.systemPrompt)
  assert.equal(section.interpolate, false)
  assert.equal([...fork.sections.values()][0].text, other.systemPrompt)
  child.dispose()
  assert.equal(child.sections.size, 0)
  f.dispose()
  assert.equal(fork.sections.size, 0)
})

test('模板不得超出父会话权限，自动审查和完全权限即使沙箱相同也不可互换升级', async t => {
  for (const [mode, preset, permission] of [
    ['read-only', 'custom', 'workspace-write'], ['workspace-write', 'custom', 'auto-review'],
    ['danger-full-access', 'auto', 'danger-full-access'], ['workspace-write', 'custom', 'danger-full-access'],
  ]) {
    const f = setup(t, { mode, preset, templates: [{ ...reviewer, permission }] })
    await assert.rejects(f.call('subagent', { ...task, template: reviewer.id }), /exceeds/)
    assert.deepEqual(f.live.get(f.starts[0].childId).events, [])
  }
  const f = setup(t, { templates: [{ ...reviewer, permission: 'auto-review' }] })
  await f.call('subagent', { ...task, template: reviewer.id })
  assert.deepEqual(f.live.get(f.starts[0].childId).events.map(([, data]) => data.preset ?? data.policy), ['auto', 'never'])
})

test('冷恢复只取本会话已提交的提示词，忽略继承前缀与已退休内容', async t => {
  const f = setup(t)
  for (const state of ['active', 'retired', 'inherited']) {
    const agent = f.agent(state, { origin: 'subagent' })
    const section = { name: 'subagents-silicon-based:persona', state, contentIndex: 1 }
    agent.session.surface.systemNodes = [{ seq: 3 }, { seq: 8 }]
    agent.session.isOwnSeq = seq => state !== 'inherited' && seq >= 3
    agent.session.readEvents = async (seq, to) => {
      assert.equal(to, seq + 1)
      assert.notEqual(state, 'inherited')
      return [{ data: { message: { source: { kind: 'system-prompt', sections: seq === 8 ? [] : [section] }, content: [{}, { text: 'Saved' }] } } }]
    }
    await f.emit('agent/created', { agent, source: 'resume' })
    assert.equal(agent.sections.get(section.name)?.text, state === 'active' ? 'Saved' : undefined)
    assert.deepEqual(agent.events, [])
  }
})

test('保留参数校验与取消，不允许缺失、额外或不匹配的委派参数', async t => {
  const f = setup(t, { templates: [customDefault] })
  for (const args of [{}, { ...task, template: {} }, { ...task, childId: 'x' }, { ...task, provider: 'p' }, { ...task, reasoning_effort: 'high' }]) {
    await assert.rejects(f.call('subagent', args))
  }
  await assert.rejects(f.call('subagent', task, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  await assert.rejects(f.call('subagent_fork', { ...task, ...route }), /Unknown argument/)
  assert.equal(f.starts.length, 0)
})

test('模型选择关闭时只允许显式选择父路由，独立新建用默认，继承对话保留父模型', async t => {
  const f = setup(t, { defaultRoute: route, templates: [customDefault] })
  await assert.rejects(f.call('subagent', { ...task, ...route }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await f.call('subagent', task)
  await f.call('subagent_fork', task)
  await f.call('subagent', { ...task, ...parentRoute, reasoning_effort: 'low' })
  assert.deepEqual(f.starts.map(item => item.agentOptions), [{ ...route, reasoningEffort: undefined }, undefined, { ...parentRoute, reasoningEffort: 'low' }])
  assert.equal(f.loaded.length, 4)
})

test('默认模板与专用模板共用授权规则，显式指定的已授权模型优先', async t => {
  const f = setup(t, { allowed: [route], templates: [{ ...customDefault, model: parentRoute, systemPrompt: '' }] })
  await assert.rejects(f.call('subagent', task), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await assert.rejects(f.call('subagent_fork', { ...task, template: 'default' }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await f.call('subagent', { ...task, ...route })
  assert.deepEqual(f.starts.map(item => item.agentOptions.model), ['review'])
})

test('授权清单同时约束模板和显式路由，默认路由独立', async t => {
  const f = setup(t, { allowed: [route], defaultRoute: parentRoute, templates: [customDefault, { ...reviewer, model: parentRoute }] })
  for (const name of ['subagent', 'subagent_fork']) {
    await assert.rejects(f.call(name, { ...task, template: reviewer.id }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  }
  await assert.rejects(f.call('subagent', { ...task, ...parentRoute }), { code: 'MODEL_ROUTE_NOT_ALLOWED' })
  await f.call('subagent', task)
  await f.call('subagent', { ...task, ...route, template: reviewer.id })
  assert.deepEqual(f.starts.map(item => item.agentOptions.model), ['parent', 'review'])
})
}

// ---- 合并自 scripts/test-subagents-runtime.mjs ----
{
const require = createRequire(import.meta.url)
const load = name => require(require.resolve(`@deepseek-ai/${name}`, { paths: [process.env.DSH_INSTALL_DIR] }))
const skip = !process.versions.electron || !process.env.DSH_INSTALL_DIR

test('DSH 真实注册表和预设的加载、执行与卸载', { skip }, async t => {
  const { Context } = load('cordis')
  const { createScope, bindScopeParent } = load('dsh-scope')
  const root = new Context()
  const agents = new Map()
  let child
  const providers = ['spawn', 'fork'].map(name => ({
    name, continuable: true, inheritsParentContext: name === 'fork',
    capabilities: { depthLimit: true, agentOptions: true },
  }))
  const noop = () => () => {}
  root.provide('sessionProjections', {
    register: async () => ({ stateOf: () => ({ sections: [], complete: false, needsRebuild: false }) }),
  })
  const prompts = root.plugin(load('dsh-system-prompt').default, {})
  await setImmediate()
  t.after(() => prompts.dispose())
  root.provide('agents', { list: () => [...agents.values()], get: id => agents.get(id) })
  const template = { id: 'example', name: 'Test', systemPrompt: 'A literal {{prompt}}' }
  const home = await mkdtemp(join(tmpdir(), 'silicon-subagents-home-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(async () => { process.env.DSH_HOME = prevHome; await rm(home, { recursive: true, force: true }) })
  await mkdir(join(home, 'silicon-based'), { recursive: true })
  await writeFile(join(home, 'silicon-based', 'config-subagents-silicon-based.json'),
    JSON.stringify({ plugin: 'subagents-silicon-based', version: 1, revision: 1, data: { templates: { example: template } } }))
  root.provide('connection', { fetch: { register: noop } })
  const { resolveChildDepth } = load('dsh-subagent')
  root.provide('subagents', {
    getProvider: name => providers.find(item => item.name === name),
    resolveMaxDepth: configured => configured === 'provider-managed' ? undefined : configured ?? 1,
    rootOf: agent => agent, listDescendants: async () => [], capacityOf: () => ({ running: 0, limit: 8 }),
    resolveName: async () => 'child', sendMessage: async () => 'message',
    async startActivation(spec) {
      // Use the real DSH depth enforcer so maxDepth: 0 truly blocks recursion.
      if (spec.maxDepth !== undefined) resolveChildDepth(spec.parent, spec.maxDepth)
      assert.equal(spec.provider, 'spawn')
      assert.equal(spec.delivery, 'parent')
      assert.deepEqual(spec.prompt, [{ type: 'text', text: 'test' }])
      child = await createAgent(spec.childId, { origin: 'subagent' })
      const prompt = await root.systemPrompt.assemble({ scope: child, session: child.session })
      assert.ok(prompt.sections.some(item => item.name === 'harness:identity'))
      assert.ok(prompt.sections.some(item => item.text === template.systemPrompt && item.interpolate === false))
      const updates = prompt.systemUpdates(false)
      assert.ok(updates.some(({ message }) => message.content.some(block => block.text === template.systemPrompt)))
      return { name: 'agent-1' }
    },
  })
  const tools = root.plugin(load('dsh-tools').default)
  await setImmediate()
  t.after(() => tools.dispose())
  load('dsh-tool-registry-native').apply(root)
  const preset = {}
  const ps = createScope(root, preset)
  t.after(() => ps.dispose())
  ps.ctx.plugin(load('dsh-tool-subagent'), { provider: 'spawn', modelSelection: true, modelDiscovery: true })
  ps.ctx.plugin(load('dsh-tool-subagent'), { provider: 'fork', toolName: 'subagent_fork' })
  ps.ctx.plugin(load('dsh-tool-subagent-control'), { interrupt: false })
  await setImmediate()
  async function createAgent(id, header = {}, presetKey = preset, deny) {
    const agent = { id, options: {}, model: { current: () => undefined }, session: { header, surface: { nodes: [], systemNodes: [] } }, inbox: { nextStep: [{ id: 'pending' }] } }
    const scope = createScope(root, agent)
    t.after(() => scope.dispose())
    agent.ctx = scope.ctx
    bindScopeParent(agent, presetKey)
    if (deny) agent.ctx.get('tools').restrict({ deny })
    agents.set(id, agent)
    await root.serial('agent/created', { agent, source: 'startup' })
    return agent
  }
  const existing = await createAgent('existing')
  const get = (agent, name = 'subagent') => root.tools.get(name, agent)
  const original = get(existing)
  assert.ok(original)
  const native = ['list_subagent_models', 'list_agents', 'send_message', 'wait_agent'].map(name => get(existing, name))
  const fiber = root.plugin(plugin)
  await setImmediate()
  assert.ok(get(existing).parameters.properties.template)
  const parent = await createAgent('parent')
  for (const tool of native) {
    assert.equal(get(existing, tool.name), tool)
    assert.equal(get(parent, tool.name), tool)
  }
  assert.ok(get(parent).parameters.properties.template)
  assert.ok(get(parent, 'subagent_fork').parameters.properties.template)
  assert.equal(get(parent, 'interrupt_agent'), undefined)
  assert.equal(get(await createAgent('chat', {}, {})), undefined)
  const restricted = await createAgent('restricted', {}, preset, ['subagent', 'subagent_fork'])
  assert.equal(get(restricted), undefined)
  assert.equal(get(restricted, 'list_subagent_templates'), undefined)

  // Restrict AFTER takeover attach: our own-layer replacements must obey both
  // deny masks and allow whitelists, and recover when restrictions lift.
  const unref = parent.ctx.get('tools').restrict({ deny: ['subagent', 'subagent_fork'] })
  assert.equal(get(parent, 'subagent'), undefined, 'deny after attach hides subagent')
  assert.equal(get(parent, 'subagent_fork'), undefined, 'deny after attach hides subagent_fork')
  assert.equal(root.tools.getAll(parent).some(tool => tool.name === 'subagent'), false)
  assert.ok(get(parent, 'list_subagent_templates'), 'unrelated own addition not removed by subagent deny')
  unref()
  assert.ok(get(parent, 'subagent')?.parameters?.properties?.template, 'lifting deny restores replacement')
  assert.ok(get(parent, 'subagent_fork')?.parameters?.properties?.template)

  const unallow = parent.ctx.get('tools').restrict({ allow: ['subagent_fork'] })
  assert.equal(get(parent, 'subagent'), undefined, 'allow whitelist after attach excludes subagent')
  assert.equal(get(parent, 'list_subagent_templates'), undefined, 'allow whitelist also hides our extra discovery tool')
  assert.ok(get(parent, 'subagent_fork'), 'allow whitelist keeps subagent_fork')
  unallow()
  assert.ok(get(parent, 'subagent'), 'lifting allow whitelist restores subagent')

  // Deny while attached also blocks dispatch through the real registry pipeline.
  const unrefExec = parent.ctx.get('tools').restrict({ deny: ['subagent'] })
  const signal0 = new AbortController().signal
  const deniedRun = await root.tools.execute({
    agent: parent, signal: signal0,
    calls: [{ type: 'tool-call', id: 'blocked-1', name: 'subagent', arguments: JSON.stringify({ prompt: 'test', description: 'test' }) }],
  }).catch(error => ({ threw: error }))
  if (!deniedRun.threw) {
    const entry = deniedRun.results?.[0]
    assert.ok(entry?.result?.isError || entry?.isError || entry?.error, `denied execution must fail: ${JSON.stringify(deniedRun)}`)
  }
  unrefExec()
  // A preset row configured with maxDepth: 0 is taken over with spec.maxDepth 0,
  // and real resolveChildDepth rejects delegation at root depth 0.
  const zeroPreset = {}
  const zps = createScope(root, zeroPreset)
  t.after(() => zps.dispose())
  zps.ctx.plugin(load('dsh-tool-subagent'), { provider: 'spawn', maxDepth: 0 })
  await setImmediate()
  const zeroAgent = await createAgent('zero-agent', {}, zeroPreset)
  assert.ok(get(zeroAgent, 'subagent')?.parameters?.properties?.template)
  const zeroResult = await root.tools.execute({
    agent: zeroAgent, signal: new AbortController().signal,
    calls: [{ type: 'tool-call', id: 'zero-depth', name: 'subagent', arguments: JSON.stringify({ prompt: 'test', description: 'test' }) }],
  })
  assert.equal(zeroResult.results[0].result.isError, true)
  assert.match(zeroResult.results[0].result.content[0].text, /exceeds maxDepth 0/)
  const signal = new AbortController().signal
  async function execute(name, args = {}) {
    const result = await root.tools.execute({ agent: parent, signal, calls: [{
      type: 'tool-call', id: 'call', name, arguments: JSON.stringify(args),
    }] })
    const output = result.results[0].result
    assert.ok(!output.isError, JSON.stringify(output))
    return output.content[0].text
  }
  assert.equal(await execute('subagent', { prompt: 'test', description: 'test', template: 'Test' }), 'started subagent agent-1')
  assert.deepEqual(JSON.parse(await execute('list_subagent_templates')), [
    { id: 'default', name: '默认子智能体', description: DEFAULT_DESCRIPTION }, { id: 'example', name: 'Test', description: '' },
  ])
  assert.match(await execute('list_agents'), /running=0, limit=8/)
  assert.match(await execute('send_message', { agent: 'test', message: 'hi' }), /delivered/)
  assert.deepEqual(JSON.parse(await execute('wait_agent')), { timedOut: false })
  const ptc = new (load('dsh-tool-registry-ptc').PtcToolRegistry)(root, { name: 'run_code' })
  const ptcKey = {}
  const ptcScope = createScope(root, ptcKey)
  t.after(() => ptcScope.dispose())
  bindScopeParent(ptcKey, preset)
  ptcScope.ctx.get('tools').setRoot(ptc)
  const program = await createAgent('program', {}, ptcKey)
  assert.deepEqual(root.tools.getAll(program).map(tool => tool.name), ['run_code'])
  assert.ok(ptc.bindings(program).find(tool => tool.name === 'subagent').parameters.properties.template)
  assert.ok(ptc.bindings(program).some(tool => tool.name === 'list_subagent_templates'))
  const forkBinding = get(parent, 'subagent_fork')
  const spawn = providers.shift()
  root.emit('subagent/provider-removed', 'spawn')
  await setImmediate()
  assert.equal(get(parent), undefined)
  assert.equal(get(parent, 'subagent_fork'), forkBinding)
  providers.unshift(spawn)
  root.emit('subagent/provider-added', spawn)
  await setImmediate()
  assert.ok(get(parent).parameters.properties.template)
  const remounted = get(preset)
  await fiber.dispose()
  assert.equal(get(parent), remounted)
  assert.equal(get(existing), remounted)
  assert.equal(ptc.bindings(program).find(tool => tool.name === 'subagent'), remounted)
  assert.equal(get(parent, 'list_subagent_templates'), undefined)
  const restored = await root.systemPrompt.assemble({ scope: child })
  assert.equal(restored.sections.some(item => item.text === template.systemPrompt), false)
})

test('实际子会话启动、权限、模型、日志和续聊', { skip, timeout: 10000 }, t => withRuntime(async ({ ctx, mount, create, cwd }) => {
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = cwd
  try {
  ctx.provide('workingDirectory', { get: () => cwd, ensure: async () => cwd, set: async () => {} })
  ctx.provide('connection', { fetch: { register: () => () => {} } })
  ctx.provide('shell', { sandboxMode: 'workspace-write' })
  await mount('user-approval', { policy: 'ask' })
  await mount('sandbox-policy', { mode: 'workspace-write', workspaceRoot: cwd })
  await mount('permission-presets')
  await mount('tool-registry-native')
  await mount('subagent', { maxDepth: 1, maxActiveSubagents: 2 })
  await mount('subagent-spawn-in-process')
  await mount('subagent-fork-in-process')
  await mount('tool-subagent', { provider: 'spawn', modelSelection: true, modelDiscovery: true })
  await mount('tool-subagent', { provider: 'fork', toolName: 'subagent_fork' })
  await mount('tool-subagent-control', { interrupt: false })
  const requests = []
  class LocalAdapter extends load('dsh-llm').LlmAdapter {
    async resolveModel(provider, model, signal) {
      const info = await super.resolveModel(provider, model, signal)
      return model === 'parent' ? { ...info, reasoning: { efforts: [{ id: 'high', name: 'High' }] } } : info
    }
    async *stream(options) {
      requests.push(options)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'OK' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'OK' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx.llm.registerAdapter(['local'], new LocalAdapter())
  const fiber = await ctx.plugin(plugin)
  assert.equal(fiber.state, 2)
  const registry = ctx.get('siliconSubagentTemplates')
  const template = await registry.create({ name: 'Review', permission: 'workspace-write', systemPrompt: 'Review {{literal}}', model: { provider: 'local', model: 'review' } })
  const parent = await create('parent', { agentOptions: { provider: 'local', model: 'parent' } })
  const agent = parent.agent
  ctx.permissionPresets.set(agent.session, 'danger-full-access')
  const childStates = []
  ctx.on('agent/created', async ({ agent: child }) => {
    if (child.session.header.origin !== 'subagent') return
    const session = child.session
    const events = await session.readEvents()
    const prompt = await ctx.systemPrompt.assemble({ scope: child, session })
    childStates.push({
      id: child.id, mode: ctx.sandboxPolicy.resolve({ session }).mode,
      approval: events.findLast(event => event.type === 'approval/policy')?.data.policy,
      prompt: prompt.sections.find(section => section.name === 'subagents-silicon-based:persona')?.text,
    })
  })
  const signal = AbortSignal.timeout(5000)
  const call = (name, args) => ctx.tools.get(name, agent).execute(args, { agent, signal })
  const started = await call('subagent', { name: 'reviewer', description: 'Review', prompt: 'test', template: template.id })
  assert.deepEqual(started, { kind: 'activation', name: 'reviewer' })
  const childId = await ctx.subagents.resolveName(agent, 'reviewer', signal)
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(requests[0]?.model, 'review')
  assert.ok(JSON.stringify(requests[0].messages).includes(template.systemPrompt))
  assert.equal(ctx.agents.get(childId), undefined)
  await registry.remove(template.id)
  await call('send_message', { agent: 'reviewer', message: 'continue' })
  await ctx.subagents.waitForTreeWork(agent)
  const reviews = requests.filter(request => request.model === 'review')
  assert.equal(reviews.length, 2, JSON.stringify(requests.map(request => request.model)))
  assert.ok(JSON.stringify(reviews[1].messages).includes(template.systemPrompt))
  const expected = { id: childId, mode: 'workspace-write', approval: 'never', prompt: template.systemPrompt }
  assert.deepEqual(childStates, [expected, expected])
  assert.equal(ctx.permissionPresets.current(agent.session), 'danger-full-access')
  const fork = await registry.create({ name: 'Fork', systemPrompt: 'Check fork', permission: null })
  await call('subagent_fork', { name: 'forked', description: 'Fork', prompt: 'test fork', template: fork.name })
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(childStates.at(-1).prompt, fork.systemPrompt)
  assert.equal(childStates.at(-1).mode, 'danger-full-access')
  assert.ok(requests.some(request => request.model === 'parent' && JSON.stringify(request.messages).includes(fork.systemPrompt)))
  const parentRoute = { provider: 'local', model: 'parent', reasoningEffort: 'high' }
  agent.model.select(parentRoute)
  await t.test('分叉指定模板模型后真实请求与续聊均保留所选模型，父会话不随之切换', async () => {
    const model = { provider: 'local', model: 'fork-review' }
    const override = await registry.create({ name: 'Fork review', model })
    const before = requests.length
    await call('subagent_fork', { name: 'fork-reviewer', description: 'Review', prompt: 'fork-review-task', template: override.id })
    await ctx.subagents.waitForTreeWork(agent)
    await registry.update(override.id, { model: null })
    await call('send_message', { agent: 'fork-reviewer', message: 'fork-review-continue' })
    await ctx.subagents.waitForTreeWork(agent)
    const delegated = requests.slice(before).filter(request => JSON.stringify(request.messages).includes('fork-review-task'))
    assert.deepEqual(delegated.map(request => request.model), [model.model, model.model])
    assert.ok(delegated.every(request => request.reasoningEffort === undefined))
    assert.ok(JSON.stringify(delegated[1].messages).includes('fork-review-continue'))
    assert.deepEqual(agent.model.current(), parentRoute)
  })
  await t.test('首轮第一步分叉保留轮次起点和模板，不消费父会话队列或当前步骤', async () => {
    const early = await create('first-turn', { agentOptions: { provider: 'local', model: 'first' } })
    const session = early.agent.session
    const message = id => ({ role: 'user', id, source: { kind: 'user' }, content: [{ type: 'text', text: id }] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [message('parent-queued')] })
    session.append('turn/start', { turn: 1 })
    const cut = session.seq
    session.append('step/start', { turn: 1, step: 1 })
    session.append('user/message', message('parent-active'), { surfaceOp: 'append' })
    let inherited
    const off = ctx.on('agent/created', ({ agent: child }) => {
      if (child.session.header.parentSession === session.id) inherited = child.session.inheritedEventCount
    })
    try {
      await ctx.tools.get('subagent_fork', early.agent).execute({
        description: 'Early fork', prompt: 'child-task', template: fork.id,
      }, { agent: early.agent, signal })
      await ctx.subagents.waitForTreeWork(early.agent)
      assert.equal(inherited, cut)
      const request = requests.find(item => item.model === 'first' && JSON.stringify(item.messages).includes('child-task'))
      assert.ok(request)
      const messages = JSON.stringify(request.messages)
      assert.ok(messages.includes(fork.systemPrompt))
      assert.doesNotMatch(messages, /parent-queued|parent-active/)
    } finally {
      off()
      await early.dispose()
    }
  })
  ctx.permissionPresets.set(agent.session, 'workspace-write')
  const blocked = await registry.create({ name: 'Blocked', permission: 'danger-full-access' })
  await assert.rejects(call('subagent', { description: 'Blocked', prompt: 'blocked', template: blocked.id }), /exceeds/)
  assert.equal(ctx.subagents.capacityOf(agent).running, 0)
  const before = requests.length
  const plain = await call('subagent', { name: 'plain', description: 'Plain', prompt: 'plain delegation', template: 'default' })
  assert.deepEqual(plain, { kind: 'activation', name: 'plain' })
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(childStates.at(-1).prompt, undefined)
  const inherited = requests.slice(before).find(request => JSON.stringify(request.messages).includes('plain delegation'))
  assert.equal(inherited?.model, 'parent')
  assert.equal(inherited.reasoningEffort, 'high')
  await t.test('默认模板只设模型时新建和分叉均生效，清除后恢复继承', async () => {
    const model = { provider: 'local', model: 'general' }
    await registry.update('default', { model })
    for (const [tool, name, extra] of [['subagent', 'general-spawn', {}], ['subagent_fork', 'general-fork', { template: 'default' }]]) {
      const start = requests.length
      await call(tool, { name, description: 'Default model', prompt: name, ...extra })
      await ctx.subagents.waitForTreeWork(agent)
      const request = requests.slice(start).find(item => JSON.stringify(item.messages).includes(name))
      assert.equal(request?.model, model.model)
      assert.equal(request.reasoningEffort, undefined)
      assert.deepEqual(agent.model.current(), parentRoute)
    }
    await registry.update('default', { model: null })
    const start = requests.length
    await call('subagent', { name: 'general-reset', description: 'Reset', prompt: 'general-reset' })
    await ctx.subagents.waitForTreeWork(agent)
    const reset = requests.slice(start).find(item => JSON.stringify(item.messages).includes('general-reset'))
    assert.equal(reset?.model, 'parent')
    assert.equal(reset.reasoningEffort, 'high')
  })
  await registry.update('default', { name: 'General', systemPrompt: 'Default prompt', avatar: 'gold' })
  await call('subagent', { description: 'Fallback', prompt: 'general task' })
  await ctx.subagents.waitForTreeWork(agent)
  assert.equal(childStates.at(-1).prompt, 'Default prompt')
  assert.equal(childStates.at(-1).mode, 'workspace-write')
  await assert.rejects(registry.remove('default'), { code: 'protected' })
  await parent.dispose()
  await fiber.dispose()
  } finally { process.env.DSH_HOME = prevHome }
}))
}

const jsonResponse = data => ({ ok: data.ok, json: async () => data })

test('template store reconciles unconfirmed remove via GET without retrying POST', async () => {
  const item = { id: 'custom-1', name: 'A' }
  const methods = []
  const queue = [
    () => jsonResponse({ ok: true, items: [item] }),
    () => { throw new Error('response lost after host delete') },
    () => jsonResponse({ ok: true, items: [] }),
  ]
  const store = createTemplateStore(async (_url, options) => {
    methods.push(options?.method ?? 'GET')
    return queue.shift()()
  })
  await store.load()
  const result = await store.remove('custom-1')
  assert.deepEqual(result, { reconciled: 'removed' })
  assert.deepEqual(store.getSnapshot(), { status: 'ready', items: [], saving: false })
  assert.deepEqual(methods, ['GET', 'POST', 'GET'])
  store.dispose()
})

test('template store keeps item and rethrows when unconfirmed remove still exists on host', async () => {
  const item = { id: 'custom-1', name: 'A' }
  const queue = [
    () => jsonResponse({ ok: true, items: [item] }),
    () => { throw new Error('network error before host delete') },
    () => jsonResponse({ ok: true, items: [item] }),
  ]
  const store = createTemplateStore(async () => queue.shift()())
  await store.load()
  await assert.rejects(store.remove('custom-1'), /network error/)
  assert.deepEqual(store.getSnapshot(), { status: 'ready', items: [item], saving: false })
  store.dispose()
})

test('template store reports recheck-failed when both remove response and GET verification fail, then verifyRemoved recovers', async () => {
  const item = { id: 'custom-1', name: 'A' }
  const queue = [
    () => jsonResponse({ ok: true, items: [item] }),
    () => { throw new Error('remove response lost') },
    () => { throw new Error('recheck GET failed') },
    () => jsonResponse({ ok: true, items: [] }),
  ]
  const store = createTemplateStore(async () => queue.shift()())
  await store.load()
  await assert.rejects(store.remove('custom-1'), { code: 'recheck-failed' })
  assert.deepEqual(store.getSnapshot(), { status: 'ready', items: [item], saving: false })
  const verified = await store.verifyRemoved('custom-1')
  assert.deepEqual(verified, { removed: true })
  assert.deepEqual(store.getSnapshot(), { status: 'ready', items: [], saving: false })
  store.dispose()
})

test('template store preserves previous list and rejects when create response is lost', async () => {
  const existing = { id: 'custom-1', name: 'A' }
  const methods = []
  const queue = [
    () => jsonResponse({ ok: true, items: [existing] }),
    () => { throw new Error('create response lost') },
  ]
  const store = createTemplateStore(async (_url, options) => {
    methods.push(options?.method ?? 'GET')
    return queue.shift()()
  })
  await store.load()
  await assert.rejects(store.create({ name: 'A' }), /create response lost/)
  assert.deepEqual(store.getSnapshot(), { status: 'ready', items: [existing], saving: false })
  assert.deepEqual(methods, ['GET', 'POST'])
  store.dispose()
})
