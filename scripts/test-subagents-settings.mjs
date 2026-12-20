/**
 * Controller-level checks for the ported Subagent settings editor: staging,
 * validation, revision-fenced save across both Host namespaces, and discard.
 * Run: node --test scripts/test-subagents-settings.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { createSettingsController, LIMITS_NS, MODELS_NS, pickerGroups } from '../packages/subagents-silicon-based/src/settings.js'
import { createTemplateStore, PERMISSIONS } from '../packages/subagents-silicon-based/src/templates.js'
import { dictionaries, PICKER_LABELS } from '../packages/subagents-silicon-based/src/locale.js'

function fakeScope(value) {
  let snapshot = { status: 'ready', writable: true, revision: 1, value, base: value, user: undefined }
  const listeners = new Set()
  const writes = []
  const revisions = []
  function publish(delta) {
    snapshot = { ...snapshot, ...delta }
    for (const fn of listeners) fn()
  }
  return {
    writes, revisions, publish,
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async mutate(ops, revision) {
      writes.push(ops)
      revisions.push(revision)
      if (revision !== snapshot.revision || !snapshot.writable || snapshot.status !== 'ready') return false
      const user = { ...snapshot.user }
      for (const op of ops) {
        const [field] = op.path
        if (op.op === 'set') user[field] = op.value
        else delete user[field]
      }
      publish({ user, value: { ...snapshot.base, ...user }, revision: snapshot.revision + 1 })
      return true
    },
  }
}

function setup() {
  const limits = fakeScope({ maxDepth: 1, maxActiveSubagents: 8 })
  const models = fakeScope({ enabled: false, allowedModels: [], defaultModel: undefined })
  const scopes = { [LIMITS_NS]: limits, [MODELS_NS]: models }
  const remote = { models: { catalog: async () => ({ ok: true, value: { groups: [{ id: 'p', name: 'P', models: [{ id: 'm', name: 'M' }] }], failures: [] } }) } }
  const ctx = {
    configForms: { get: ns => scopes[ns] },
    remote,
    get: name => (name === 'remote.models' ? remote.models : undefined),
  }
  return { controller: createSettingsController(ctx), limits, models, remote }
}

const route = { provider: 'p', model: 'm' }
const other = { provider: 'other', model: 'm' }
const catalog = groups => ({ ok: true, value: { groups, failures: [] } })
const response = data => ({ ok: data.ok, json: async () => data })

test('initial snapshot mirrors accepted values and is not dirty', () => {
  const { controller } = setup()
  const s = controller.store.getSnapshot()
  assert.equal(controller.store.getSnapshot(), s)
  assert.equal(s.depthText, '1')
  assert.equal(s.activeText, '8')
  assert.equal(s.enabled, false)
  assert.equal(s.dirty, false)
  assert.equal(s.invalid, false)
  controller.dispose()
})

test('invalid depth blocks save and is reported', async () => {
  const { controller, limits, models } = setup()
  controller.stageDepth('abc')
  let s = controller.store.getSnapshot()
  assert.equal(s.depthInvalid, true)
  assert.equal(s.invalid, true)
  await controller.save()
  assert.equal(limits.writes.length, 0)
  assert.equal(models.writes.length, 0)
  controller.dispose()
})

test('save writes both namespaces and clears the draft', async () => {
  const { controller, limits, models } = setup()
  controller.stageDepth('0')
  controller.stageActive('4')
  controller.toggleEnabled()
  controller.toggleRoute({ provider: 'p', model: 'm' })
  let s = controller.store.getSnapshot()
  assert.equal(s.dirty, true)
  assert.equal(s.invalid, false)
  await controller.save()
  assert.equal(limits.getSnapshot().value.maxDepth, 0)
  assert.equal(limits.getSnapshot().value.maxActiveSubagents, 4)
  assert.equal(models.getSnapshot().value.enabled, true)
  assert.deepEqual(models.getSnapshot().value.allowedModels, [{ provider: 'p', model: 'm' }])
  assert.equal(models.getSnapshot().value.defaultModel, undefined)
  s = controller.store.getSnapshot()
  assert.equal(s.dirty, false)
  assert.equal(s.failed, false)
  controller.dispose()
})

test('enabled with no allowed model is invalid and blocks save', async () => {
  const { controller, models } = setup()
  controller.toggleEnabled()
  const s = controller.store.getSnapshot()
  assert.equal(s.enabled, true)
  assert.equal(s.invalid, true)
  await controller.save()
  assert.equal(models.writes.length, 0)
  controller.dispose()
})

test('the default editor reads existing settings, rejects stale edits and clears only its Host field', async () => {
  const { controller, models } = setup()
  models.publish({ user: { defaultModel: route }, value: { defaultModel: route }, revision: 3 })
  assert.deepEqual(controller.store.getSnapshot().savedDefault, route)
  assert.equal(await controller.saveDefault(other, 2, 0), false)
  assert.equal(await controller.saveDefault(other, 3, 1), false)
  assert.equal(await controller.saveDefault(null, 3, 0), true)
  assert.deepEqual(models.writes, [[{ op: 'unset', path: ['defaultModel'] }]])
  assert.equal(models.getSnapshot().value.defaultModel, undefined)
  controller.dispose()
})

test('discard drops the draft without writing', async () => {
  const { controller, limits } = setup()
  controller.stageDepth('5')
  assert.equal(controller.store.getSnapshot().dirty, true)
  controller.discard()
  assert.equal(controller.store.getSnapshot().dirty, false)
  assert.equal(limits.writes.length, 0)
  controller.dispose()
})

test('catalog load republishes groups for the allowlist', async () => {
  const { controller } = setup()
  await controller.refreshCatalog()
  const s = controller.store.getSnapshot()
  assert.equal(s.catalogStatus, 'ready')
  assert.equal(s.groups.length, 1)
  assert.equal(s.groups[0].models[0].id, 'm')
  controller.dispose()
})

test('limits reset to base, preserve unrelated fields and unset on empty text', async () => {
  const { controller, limits, models } = setup()
  limits.publish({ user: { maxDepth: 1, maxActiveSubagents: 10 }, value: { maxDepth: 1, maxActiveSubagents: 10 } })
  assert.equal(controller.store.getSnapshot().depthOverridden, true)
  controller.resetLimit('maxDepth')
  assert.equal(controller.store.getSnapshot().depthOverridden, false)
  assert.equal(controller.store.getSnapshot().dirty, true)
  controller.resetLimit('maxActiveSubagents')
  assert.equal(controller.store.getSnapshot().activeText, '8')
  controller.stageActive('')
  assert.equal(controller.store.getSnapshot().invalid, false)
  await controller.save()
  assert.deepEqual(limits.writes[0], [
    { op: 'unset', path: ['maxDepth'] }, { op: 'unset', path: ['maxActiveSubagents'] },
  ])
  assert.equal(controller.store.getSnapshot().activeText, '8')
  controller.stageDepth('2')
  await controller.save()
  assert.deepEqual(limits.writes[1], [{ op: 'set', path: ['maxDepth'], value: 2 }])
  assert.deepEqual(limits.revisions, [1, 2])
  assert.deepEqual(models.writes, [])
  controller.dispose()
})

test('numeric limits use the native safe integer floors, including negative zero', () => {
  const { controller } = setup()
  for (const text of ['-0', '-1', '1.5', '9007199254740992', 'Infinity']) {
    controller.stageDepth(text)
    assert.equal(controller.store.getSnapshot().depthInvalid, true, text)
  }
  controller.stageDepth('0')
  controller.stageActive('0')
  assert.equal(controller.store.getSnapshot().depthInvalid, false)
  assert.equal(controller.store.getSnapshot().activeInvalid, true)
  controller.stageActive('1')
  assert.equal(controller.store.getSnapshot().invalid, false)
  controller.dispose()
})

test('unavailable namespaces and read-only forms cannot be staged or mutated', async () => {
  const { controller, limits, models } = setup()
  models.publish({ status: 'unavailable', writable: false })
  assert.equal(await controller.saveDefault(route, 1, 0), false)
  controller.toggleEnabled()
  controller.stageActive('12')
  await controller.save()
  assert.equal(limits.getSnapshot().value.maxActiveSubagents, 12)
  assert.equal(models.writes.length, 0)
  limits.publish({ status: 'unavailable', writable: true })
  models.publish({ status: 'ready', writable: false })
  assert.equal(await controller.saveDefault(route, 1, 0), false)
  controller.stageActive('99')
  assert.equal(controller.store.getSnapshot().dirty, false)
  models.publish({ writable: true })
  assert.equal(await controller.saveDefault(other, 1, 0), true)
  assert.equal(limits.writes.length, 1)
  assert.deepEqual(models.getSnapshot().value.defaultModel, other)
  controller.dispose()
})

test('saved authorization is distinct from the default and unsaved selections', async () => {
  const { controller, models } = setup()
  controller.toggleRoute(route)
  assert.deepEqual(controller.store.getSnapshot().routes, [])
  controller.toggleEnabled()
  controller.toggleRoute(route)
  assert.equal(await controller.saveDefault(other, 1, 0), true)
  assert.deepEqual(models.writes[0], [{ op: 'set', path: ['defaultModel'], value: other }])
  assert.equal(controller.store.getSnapshot().conflicted, false)
  assert.equal(controller.store.getSnapshot().dirty, true)
  assert.equal(controller.store.getSnapshot().allowed, null)
  await controller.save()
  assert.deepEqual(controller.store.getSnapshot().allowed, [route])
  assert.deepEqual(controller.store.getSnapshot().savedDefault, other)
  controller.toggleEnabled()
  assert.deepEqual(controller.store.getSnapshot().allowed, [route])
  await controller.save()
  assert.equal(controller.store.getSnapshot().allowed, null)
  assert.deepEqual(models.getSnapshot().value.allowedModels, [route])
  assert.equal(models.writes.slice(1).flat().some(op => op.path[0] === 'defaultModel'), false)
  controller.dispose()
})

test('a clean section follows Host updates, only a dirty section with a new revision conflicts', async () => {
  const { controller, limits, models } = setup()
  controller.toggleEnabled()
  controller.toggleRoute(route)
  limits.publish({ value: { maxDepth: 3, maxActiveSubagents: 8 }, revision: 2 })
  models.publish({ writable: true })
  assert.equal(controller.store.getSnapshot().depthText, '3')
  assert.equal(controller.store.getSnapshot().conflicted, false)
  models.publish({ revision: 2, value: { enabled: false, allowedModels: [], defaultModel: other } })
  assert.equal(controller.store.getSnapshot().conflicted, true)
  assert.equal(controller.store.getSnapshot().invalid, true)
  await controller.save()
  assert.deepEqual(models.writes, [])
  controller.discard()
  assert.deepEqual(controller.store.getSnapshot().savedDefault, other)
  controller.stageActive('3')
  limits.publish({ revision: 3, value: { maxDepth: 4, maxActiveSubagents: 8 } })
  assert.equal(controller.store.getSnapshot().conflicted, true)
  limits.publish({ revision: 4, value: { maxDepth: 4, maxActiveSubagents: 3 } })
  assert.equal(controller.store.getSnapshot().dirty, false)
  controller.dispose()
})

test('a partial save waits for all writes, keeps only the failed draft and can retry', async () => {
  const { controller, limits, models } = setup()
  const pending = Promise.withResolvers()
  const mutate = models.mutate
  models.mutate = () => pending.promise
  controller.stageActive('4')
  controller.toggleEnabled()
  controller.toggleRoute(route)
  const save = controller.save()
  await controller.save()
  controller.discard()
  controller.toggleRoute(other)
  controller.stageDepth('12')
  assert.equal(controller.store.getSnapshot().saving, true)
  assert.equal(controller.store.getSnapshot().modelsPending, true)
  assert.equal(controller.store.getSnapshot().conflicted, false)
  pending.reject(new Error('lost connection'))
  await save
  const s = controller.store.getSnapshot()
  assert.equal(s.saving, false)
  assert.equal(s.modelsPending, false)
  assert.equal(s.failed, true)
  assert.equal(s.dirty, true)
  assert.equal(s.depthText, '1')
  assert.deepEqual(s.routes, [route])
  assert.equal(limits.getSnapshot().value.maxActiveSubagents, 4)
  models.mutate = mutate
  await controller.save()
  assert.deepEqual(limits.revisions, [1])
  assert.deepEqual(models.revisions, [1])
  assert.equal(controller.store.getSnapshot().dirty, false)
  controller.dispose()
})

test('overlapping catalog requests coalesce opens but ignore old invalidated responses and failures', async () => {
  const { controller, remote } = setup()
  const pending = Promise.withResolvers()
  remote.models.catalog = () => pending.promise
  const first = controller.catalog.load()
  assert.equal(first, controller.catalog.load())
  await Promise.resolve()
  const groups = [{ id: 'new', name: 'New', models: [] }]
  remote.models.catalog = async () => catalog(groups)
  await controller.refreshCatalog()
  pending.resolve(catalog([]))
  await first
  assert.deepEqual(controller.store.getSnapshot().groups, groups)
  remote.models.catalog = async () => { throw new Error('offline') }
  await controller.refreshCatalog()
  assert.equal(controller.store.getSnapshot().catalogStatus, 'error')
  assert.deepEqual(controller.store.getSnapshot().groups, groups)
  controller.dispose()
})

test('connection reset drops drafts and ignores late catalog and save settlements', async () => {
  const { controller, models, remote } = setup()
  const write = Promise.withResolvers()
  const read = Promise.withResolvers()
  models.mutate = () => write.promise
  remote.models.catalog = () => read.promise
  controller.toggleEnabled()
  controller.toggleRoute(route)
  const pending = Promise.all([controller.save(), controller.refreshCatalog()])
  await Promise.resolve()
  controller.resetConnection()
  controller.toggleEnabled()
  controller.toggleRoute(other)
  read.resolve(catalog([{ id: 'old', name: 'Old', models: [] }]))
  write.resolve(false)
  await pending
  assert.equal(controller.store.getSnapshot().saving, false)
  assert.equal(controller.store.getSnapshot().failed, false)
  assert.deepEqual(controller.store.getSnapshot().routes, [other])
  assert.deepEqual(controller.store.getSnapshot().groups, [])
  controller.dispose()
})

test('removed models retain exact provider IDs, including names shared by two providers', async () => {
  const { controller, models } = setup()
  const value = { enabled: true, allowedModels: [route, other], defaultModel: route }
  models.publish({ value, user: value })
  const groups = [{ id: 'p', name: 'P', models: [{ id: 'n', name: 'N' }] }]
  controller.toggleRoute(route)
  const s = controller.store.getSnapshot()
  const keys = list => list.flatMap(group => group.models.map(model => `${group.id}/${model.id}`))
  assert.deepEqual(keys(pickerGroups(groups, s.retainedRoutes, 'unavailable')), ['p/n', 'p/m', 'other/m'])
  assert.deepEqual(keys(pickerGroups([], [s.savedDefault], 'unavailable')), ['p/m'])
  assert.deepEqual(keys(pickerGroups(groups, s.retainedRoutes, 'unavailable', [other])), ['other/m'])
  assert.equal(groups[0].models.length, 1)
  await controller.save()
  assert.deepEqual(models.getSnapshot().value.allowedModels, [other])
  assert.deepEqual(models.getSnapshot().value.defaultModel, route)
  controller.dispose()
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

test('新建和编辑保留列表，弹框校验、取消、保存锁定和焦点恢复', async () => {
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(new URL('../packages/subagents-silicon-based/src/TemplatesManager.js', import.meta.url))],
    bundle: true, write: false, format: 'cjs', external: ['react'], loader: { '.svg': 'text', '.css': 'text' },
  })
  const hooks = [], effects = [], actions = [], writes = []
  let index, saving = false
  const react = {
    Fragment: Symbol('fragment'), useId: () => 'editor', useEffect() {},
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useRef(value) { return hooks[index++] ??= { current: value } },
    useSyncExternalStore: (_, read) => read(),
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = initial
      return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next }]
    },
    useLayoutEffect(run, deps) {
      const i = index++
      const old = hooks[i]
      if (!old || deps.some((value, j) => value !== old.deps[j])) effects.push(() => {
        old?.dispose?.()
        hooks[i] = { deps, dispose: run() }
      })
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(outputFiles[0].text, { module, require: () => react })
  const { controller, models } = setup()
  models.publish({ value: { defaultModel: route, enabled: true, allowedModels: [other] } })
  const pending = Promise.withResolvers()
  const fallback = { id: 'default', name: '默认子智能体', model: null, permission: null, avatar: 'silver' }
  const existing = { id: 'old', name: 'Original', permission: null }
  const store = {
    getSnapshot: () => ({ status: 'ready', items: [fallback, existing], saving }),
    async create(input) { writes.push(input); saving = true; await pending.promise; saving = false },
    async update(id, input) { writes.push({ id, ...input }) },
  }
  const modal = { showModal: () => actions.push('show'), close: () => actions.push('close') }
  const nameInput = { focus: () => actions.push('focus') }
  const list = { querySelectorAll: () => ['', 'default', 'old'].map(id => ({ dataset: { templateAction: id }, focus: () => actions.push(`return-${id}`) })) }
  function render() {
    index = 0
    const root = module.exports.TemplatesManager({ active: true, store, controller, t: key => key })
    const nodes = []
    function visit(node) {
      if (!node?.props) return
      nodes.push(node)
      node.children.flat().forEach(visit)
    }
    visit(root)
    const dialog = nodes.find(node => node.type === 'dialog')
    const name = nodes.find(node => node.type === 'input')
    root.props.ref.current = list
    if (dialog) dialog.props.ref.current = modal
    if (name) name.props.ref.current = nameInput
    for (const effect of effects.splice(0)) effect()
    assert.ok(nodes.some(node => node.props.className === 'sbs-tpl-card'))
    return { dialog, name, nodes, button: key => nodes.find(node => node.type === 'button' && node.children[0] === key).props }
  }
  assert.equal(render().dialog, undefined)
  render().button('tplCreate').onClick()
  const opened = render()
  assert.deepEqual(actions, ['show', 'focus'])
  assert.equal(opened.dialog.props['aria-modal'], true)
  assert.equal(opened.nodes.find(node => node.props.id === opened.dialog.props['aria-labelledby']).children[0], 'tplCreateTitle')
  assert.equal(opened.nodes.find(node => node.props.useDocumentPortal).props.useDocumentPortal(), react.Fragment)
  await opened.button('save').onClick()
  assert.ok(render().name.props['aria-invalid'])
  assert.equal(writes.length, 0)
  opened.name.props.onChange({ target: { value: 'New' } })
  const customDesc = opened.nodes.find(node => node.props.id === 'editor-desc')
  assert.equal(customDesc.props.readOnly, false)
  customDesc.props.onChange({ target: { value: 'Custom description' } })
  const submitting = render().button('save').onClick()
  const busy = render()
  assert.ok(busy.button('tplCancel').disabled)
  busy.dialog.props.onCancel({ preventDefault() {} })
  assert.ok(render().dialog)
  pending.resolve()
  await submitting
  assert.equal(render().dialog, undefined)
  assert.equal(writes[0].name, 'New')
  assert.equal(writes[0].description, 'Custom description')
  assert.deepEqual(actions.slice(-2), ['close', 'return-'])
  const rows = render().nodes
  assert.deepEqual(rows.filter(node => node.children[0] === 'tplDelete').map(node => node.props['aria-label']), ['tplDelete Original'])
  rows.find(node => node.props['data-template-action'] === 'old').props.onClick()
  assert.equal(render().name.props.value, 'Original')
  render().dialog.props.onCancel({ preventDefault() {} })
  assert.equal(render().dialog, undefined)
  assert.deepEqual(actions.slice(-2), ['close', 'return-old'])
  assert.equal(writes.length, 1)
  render().button('tplEdit').onClick()
  const editing = render()
  assert.equal(editing.name.props.value, 'tplDefaultName')
  const fixedDesc = editing.nodes.find(node => node.props.id === 'editor-desc')
  assert.equal(fixedDesc.props.readOnly, true)
  assert.equal(fixedDesc.props.value, 'tplDefaultDescription')
  assert.equal(fixedDesc.props.onChange, undefined)
  assert.ok(editing.nodes.some(node => node.props.id === 'editor-desc-fixed' && node.children[0] === 'tplDescFixed'))
  const picker = editing.nodes.find(node => node.props.useDocumentPortal).props
  assert.deepEqual(picker.value, route)
  assert.equal(picker.allowed, null)
  picker.onChange(other)
  editing.nodes.find(node => node.props.id === 'editor-system').props.onChange({ target: { value: 'General prompt' } })
  editing.nodes.find(node => node.props.title === 'avatar_gold').props.onClick()
  const mutate = models.mutate
  models.mutate = async () => false
  await render().button('save').onClick()
  assert.ok(render().nodes.some(node => node.children[0] === 'tplModelFailed'))
  assert.equal(writes[1].id, 'default')
  assert.equal(writes[1].name, fallback.name)
  assert.equal(writes[1].systemPrompt, 'General prompt')
  assert.equal(writes[1].avatar, 'gold')
  assert.equal(Object.hasOwn(writes[1], 'model'), false)
  assert.equal(Object.hasOwn(writes[1], 'description'), false)
  models.mutate = mutate
  await render().button('save').onClick()
  assert.equal(render().dialog, undefined)
  assert.deepEqual(actions.slice(-2), ['close', 'return-default'])
  assert.deepEqual(models.getSnapshot().value.defaultModel, other)
  controller.dispose()
})
