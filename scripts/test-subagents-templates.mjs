/**
 * Host template registry: validation, storage-backed CRUD, and the local route.
 * Run: node --test scripts/test-subagents-templates.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createTemplateRegistry, route, normalizeTemplate, PERMISSIONS } from '../packages/subagents-silicon-based/host/templates.js'
import { createTemplateStore } from '../packages/subagents-silicon-based/src/templates.js'
import { DEFAULT_DESCRIPTION } from '../packages/subagents-silicon-based/host/default.js'

function fakeCtx() {
  const records = new Map()
  const calls = { opens: 0, closes: 0 }
  const unit = {
    async loadAll() { return { tables: { templates: Object.fromEntries(records) }, global: null } },
    async putRecord(table, key, value) {
      assert.equal(table, 'templates')
      assert.equal(key, value.id)
      records.set(key, value)
    },
    async deleteRecord(table, key) {
      assert.equal(table, 'templates')
      records.delete(key)
    },
    async close() { calls.closes++ },
  }
  const kv = {
    async open(descriptor) {
      assert.deepEqual(descriptor, { name: 'silicon_subagents', version: 1, tables: ['templates'], hasGlobal: false })
      assert.equal(calls.opens, calls.closes, 'DSH only allows one live handle')
      calls.opens++
      return unit
    },
  }
  const storage = { backend: new Map([['json', { kv }]]) }
  return { ctx: { get: name => (name === 'storage' ? storage : undefined) }, records, calls, unit }
}

function request(r, body, type = 'application/json; charset=utf-8') {
  return r.fetch(new Request(`http://localhost${r.path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body),
  }))
}

test('normalizeTemplate 校验名称/头像/模型/权限', () => {
  assert.throws(() => normalizeTemplate(null), /invalid/)
  assert.throws(() => normalizeTemplate({ name: '  ' }), /invalid/)
  assert.throws(() => normalizeTemplate({ name: 'x', description: [] }), /invalid/)
  assert.throws(() => normalizeTemplate({ name: 'x', avatar: 'data:text/plain,hi' }), /invalid/)
  assert.throws(() => normalizeTemplate({ name: 'x', model: { provider: '', model: 'm' } }), /invalid/)
  assert.throws(() => normalizeTemplate({ name: 'x', model: { provider: 'p', model: '  ' } }), /invalid/)
  assert.throws(() => normalizeTemplate({ name: 'x', permission: 'root' }), /invalid/)
  const ok = normalizeTemplate({ name: ' Reviewer ', description: ' d ', model: { provider: 'p', model: 'm' }, permission: 'auto-review' })
  assert.equal(ok.name, 'Reviewer')
  assert.equal(ok.avatar, 'silver', 'default avatar must not be empty')
  assert.equal(normalizeTemplate({ name: 'x', avatar: 'gold' }).avatar, 'gold')
  assert.equal(ok.description, 'd')
  assert.deepEqual(ok.model, { provider: 'p', model: 'm' })
  assert.equal(ok.permission, 'auto-review')
  assert.equal(normalizeTemplate({ name: 'x' }, ok).permission, 'auto-review')
  assert.equal(normalizeTemplate({ name: 'x', permission: null }, ok).permission, null)
  assert.ok(ok.id)
})

test('registry 共享一个存储单元，保留省略的权限，显式 null 清空且重开仍生效', async () => {
  const { ctx, records, calls } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  let notified = 0
  registry.subscribe(() => { throw new Error('subscriber failed') })
  const unsubscribe = registry.subscribe(() => notified++)
  await Promise.all([registry.load(), registry.load()])
  assert.equal(calls.opens, 1)
  const { id, createdAt } = await registry.create({ name: 'A', permission: PERMISSIONS[2], model: { provider: 'p', model: 'm' } })
  assert.deepEqual(registry.list().map(item => item.id), ['default', id])
  assert.throws(() => { registry.get(id).model.model = 'other' }, TypeError)
  assert.equal(records.get(id).model.model, 'm')
  const updated = await registry.update(id, { name: 'B', id: 'fake', createdAt: -1 })
  assert.equal(updated.permission, PERMISSIONS[2])
  assert.equal(updated.id, id)
  assert.equal(updated.createdAt, createdAt)
  unsubscribe()
  await registry.update(id, { permission: null, model: null })
  assert.equal(notified, 3)
  await registry.dispose()
  const reopened = createTemplateRegistry(ctx)
  await reopened.load()
  assert.deepEqual(reopened.get(id), { ...updated, permission: null, model: null })
  await reopened.remove(id)
  assert.equal(records.size, 0)
  await reopened.dispose()
})

test('历史同名模板可按 ID 修复，旧头像可读取，原型键和损坏记录不会成为模板', async () => {
  const { ctx, records } = fakeCtx()
  const gold = readFileSync(new URL('../packages/subagents-silicon-based/assets/avatars/gold.svg', import.meta.url), 'utf8')
  records.set('one', { id: 'one', name: 'A', avatar: `data:image/svg+xml,${encodeURIComponent(gold)}` })
  records.set('two', { id: 'two', name: 'A', permission: 'danger-full-access' })
  records.set('broken', null)
  records.set('wrong-id', { id: 'one', name: 'B' })
  records.set('bad-permission', { id: 'bad-permission', name: 'C', permission: 'root' })
  records.set('__proto__', { id: '__proto__', name: 'D' })
  const registry = createTemplateRegistry(ctx)
  await registry.load()
  assert.deepEqual(registry.list().map(item => item.id), ['default', 'one', 'two'])
  assert.equal(registry.get('one').avatar, 'gold')
  for (const id of ['__proto__', 'constructor', 'toString']) {
    assert.equal(registry.get(id), undefined)
    await assert.rejects(registry.update(id, { name: 'X' }), { code: 'not-found' })
    await assert.rejects(registry.remove(id), { code: 'not-found' })
  }
  assert.equal(records.get('__proto__').name, 'D')
  await registry.update('two', { permission: null })
  assert.equal(records.get('two').permission, null)
  await registry.update('two', { name: 'Other' })
  assert.equal(registry.get('two').name, 'Other')
  await registry.dispose()
})

test('并发创建、重命名和 ID 冲突都不产生有歧义的名字', async () => {
  const { ctx, records } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  const [first, second] = await Promise.allSettled([registry.create({ name: 'A' }), registry.create({ name: ' A ' })])
  assert.equal(first.status, 'fulfilled')
  assert.equal(second.reason.code, 'duplicate-name')
  const b = await registry.create({ name: 'B' })
  await assert.rejects(registry.update(b.id, { name: ' A ' }), { code: 'duplicate-name' })
  await assert.rejects(registry.create({ name: b.id }), { code: 'duplicate-name' })
  await registry.update(b.id, { name: 'B' })
  assert.deepEqual([...records.values()].map(item => item.name), ['A', 'B'])
  await registry.dispose()
})

test('同一模板并发局部更新按顺序合并，删除后更新不会复活记录', async () => {
  const { ctx, records } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  const { id } = await registry.create({ name: 'A' })
  await Promise.all([registry.update(id, { description: 'first' }), registry.update(id, { name: 'second' })])
  assert.equal(registry.get(id).description, 'first')
  assert.equal(records.get(id).name, 'second')
  await Promise.all([registry.remove(id), assert.rejects(registry.update(id, { name: 'late' }), { code: 'not-found' })])
  assert.equal(records.size, 0)
  assert.equal(registry.get(id), undefined)
  await registry.dispose()
})

test('读取失败释放句柄，写入结果不确定时重新读盘，后续操作仍可执行', async t => {
  const { ctx, calls, unit, records } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  t.mock.method(unit, 'loadAll', async () => { throw new Error('read failed') }, { times: 1 })
  await assert.rejects(registry.load(), /read failed/)
  assert.equal(calls.closes, 1)
  const { id } = await registry.create({ name: 'A' })
  t.mock.method(unit, 'putRecord', async (table, key, value) => {
    records.set(key, value) // directory fsync failed after replacement
    throw new Error('fsync failed')
  }, { times: 1 })
  await assert.rejects(registry.update(id, { name: 'B' }), /fsync failed/)
  assert.equal(registry.get(id).name, 'A')
  assert.equal(calls.closes, 2)
  await registry.update(id, { description: 'after reopening' })
  assert.equal(registry.get(id).name, 'B')
  assert.equal(records.get(id).description, 'after reopening')
  await registry.dispose()
  assert.deepEqual(calls, { opens: 3, closes: 3 })
})

for (const method of ['loadAll', 'putRecord']) {
  test(`dispose 等待 ${method} 和已入队写入，停止通知且只关闭一次`, async t => {
    const { ctx, calls, unit, records } = fakeCtx()
    const registry = createTemplateRegistry(ctx)
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const original = unit[method]
    t.mock.method(unit, method, async (...args) => {
      started.resolve()
      await release.promise
      return original(...args)
    })
    const first = registry.create({ name: 'A' })
    await started.promise
    let notified = false
    registry.subscribe(() => { notified = true })
    const next = registry.create({ name: 'B' })
    const closing = registry.dispose()
    assert.equal(registry.dispose(), closing)
    await assert.rejects(registry.load(), { code: 'unavailable' })
    assert.equal(calls.closes, 0)
    release.resolve()
    await closing
    assert.deepEqual([...records.values()].map(item => item.name), ['A', 'B'])
    await Promise.all([first, next])
    assert.equal(notified, false)
    assert.deepEqual(registry.list(), [])
    await assert.rejects(registry.create({ name: 'C' }), { code: 'unavailable' })
    assert.deepEqual(calls, { opens: 1, closes: 1 })
  })
}

test('前端 store 经现有相对路径和 GET/POST 协议读写模板', async t => {
  const { ctx } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  const r = route(registry)
  assert.equal(r.path, '/api/subagents-silicon-based/templates')
  assert.deepEqual(r.methods, ['GET', 'POST'])
  assert.equal(r.requestBody, 'buffered')
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, r.path.slice(1))
    const response = await r.fetch(new Request(new URL(url, 'http://localhost/'), init))
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response
  })
  const store = createTemplateStore()
  await store.load()
  await store.create({ name: 'C', permission: 'auto-review' })
  const [, item] = store.getSnapshot().items
  assert.equal(item.permission, 'auto-review')
  await store.update(item.id, { permission: null })
  assert.equal(store.getSnapshot().items[1].permission, null)
  const duplicate = await request(r, { action: 'create', input: { name: 'C' } })
  assert.equal(duplicate.status, 409)
  assert.equal((await duplicate.json()).code, 'duplicate-name')
  await store.remove(item.id)
  assert.deepEqual(store.getSnapshot().items.map(row => row.id), ['default'])
  await registry.dispose()
})

test('默认子智能体始终置顶，固定说明不可改，修改并重开后保留其他字段', async () => {
  const { ctx, records } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  await registry.load()
  assert.equal(records.size, 0)
  assert.equal(registry.list()[0].name, '默认子智能体')
  assert.equal(registry.list()[0].description, DEFAULT_DESCRIPTION)
  await assert.rejects(registry.create({ name: 'default' }), { code: 'duplicate-name' })
  const other = await registry.create({ name: 'Other' })
  const edited = await registry.update('default', {
    id: 'fake', name: 'General', avatar: 'gold', systemPrompt: 'Help', permission: null, description: DEFAULT_DESCRIPTION,
  })
  assert.equal(edited.id, 'default')
  assert.equal(edited.description, DEFAULT_DESCRIPTION)
  await assert.rejects(registry.remove('default'), { code: 'protected' })
  assert.equal((await request(route(registry), { action: 'remove', id: 'default' })).status, 403)
  for (const description of ['用户修改的说明', '', ' ', null, 42]) {
    await assert.rejects(registry.update('default', { description }), /invalid|protected/, String(description))
    assert.equal(registry.get('default').description, DEFAULT_DESCRIPTION)
  }
  const denied = await request(route(registry), { action: 'update', id: 'default', input: { description: '用户修改的说明' } })
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).code, 'protected')
  assert.equal(records.get('default').description, DEFAULT_DESCRIPTION)
  await registry.dispose()
  records.set('default', { ...edited, description: '旧记录中的自定义说明' })
  const reopened = createTemplateRegistry(ctx)
  await reopened.load()
  assert.deepEqual(reopened.list(), [edited, other])
  assert.equal(reopened.get('default').description, DEFAULT_DESCRIPTION)
  assert.equal(reopened.get('default').systemPrompt, 'Help')
  assert.equal(reopened.get('default').avatar, 'gold')
  await reopened.dispose()
})

test('路由拒绝畸形请求、原型键、非字符串 ID 和过大请求，不更改现有模板', async () => {
  const { ctx, records } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  const r = route(registry)
  const created = await request(r, { action: 'create', input: { name: 'C' } })
  const { item } = await created.json()
  for (const body of [null, 'not JSON', [], { action: 'create', input: { name: '' } },
    { action: 'update', id: item.id, input: [] }, { action: 'update', id: item.id },
    { action: 'remove', id: [item.id] }, { action: 'remove', id: {} }]) {
    assert.equal((await request(r, body)).status, 400)
  }
  assert.equal((await request(r, { action: 'remove', id: item.id }, 'text/plain')).status, 400)
  assert.equal((await request(r, { action: 'remove', id: 'constructor' })).status, 404)
  assert.equal((await request(r, 'x'.repeat(256 * 1024))).status, 413)
  assert.deepEqual([...records.values()], [item])
  await registry.dispose()
})

test('缺失 JSON 后端返回 503，意外错误不泄露内部文件信息', async () => {
  const { ctx, unit } = fakeCtx()
  const registry = createTemplateRegistry(ctx)
  const r = route(registry)
  const storage = ctx.get('storage')
  const backend = storage.backend
  storage.backend = { get() { throw Object.assign(new Error('not registered'), { code: 'backend-not-found' }) } }
  assert.equal((await request(r)).status, 503)
  storage.backend = backend
  unit.loadAll = async () => { throw new Error('internal file path') }
  const response = await request(r)
  assert.equal(response.status, 500)
  assert.deepEqual(await response.json(), { ok: false, code: 'failed' })
  await registry.dispose()
})
