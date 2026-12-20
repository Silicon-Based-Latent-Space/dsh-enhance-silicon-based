import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fixture, groups, route } from './model-picker-fixture.mjs'

test('多选模式：行勾选就地切换、面板保持打开，listbox 标记可多选', () => {
  const toggled = []
  const f = fixture({ current: null }, {
    pickerProps: {
      multiple: true, selectedRoutes: [], multipleLabel: '0 models',
      onToggleRoute: r => toggled.push(r),
    },
  })
  assert.equal(f.all('list')[0].props['aria-multiselectable'], true)
  assert.equal(f.one('trigger')['aria-expanded'], true)
  const rows = f.all('row')
  rows.find(r => r.props['aria-label'] === 'Proxy · MiniMax').props.onClick()
  f.refresh()
  assert.equal(toggled.length, 1)
  assert.equal(toggled[0].provider, 'all')
  assert.equal(toggled[0].model, 'mini')
  assert.equal(f.calls.length, 0, 'multi-select must not submit a single-model write')
  assert.equal(f.one('trigger')['aria-expanded'], true, 'panel stays open for more picks')
  f.dispose()
})

test('多选模式：已选路由显示勾选，触发器显示计数文案', () => {
  const f = fixture({ current: null }, {
    pickerProps: {
      multiple: true, selectedRoutes: [{ provider: 'all', model: 'mini' }],
      multipleLabel: '1 models', onToggleRoute: () => {},
    },
  })
  const rows = f.all('row')
  assert.equal(rows.find(r => r.props['aria-label'] === 'Proxy · MiniMax').props['aria-selected'], true)
  assert.equal(rows.find(r => r.props['aria-label'] === 'Proxy · DeepSeek Flash').props['aria-selected'], false)
  assert.equal(f.all('check').length, 1)
  const label = f.all('trigger')[0].children.find(c => c.props?.style?.overflow === 'hidden')
  assert.equal(label.children[0], '1 models')
  f.dispose()
})

test('StepFun 按型号、路由和供应商匹配随主题变色的圆标，保留原图五处镂空', () => {
  const source = readFileSync(new URL('../packages/model-picker-silicon-based/assets/stepfun-model-icon.svg', import.meta.url), 'utf8')
  const [path] = [...source.matchAll(/<path d="([^"]+)"/g)].map(match => match[1])
  const f = fixture({ current: null, groups: [
    { id: 'proxy', name: 'Proxy', models: [
      { id: 'step-3.5-flash', name: 'Flash' },
      { id: 'openai/step3', name: 'Step 3' },
      { id: 'stepfun-ai/alternate', name: 'Alternate' },
      { id: 'audio', name: 'Step-Audio 2' },
      { id: 'alias', name: '阶跃星辰' },
      { id: 'bare', name: 'Step' },
      { id: 'multi-step-by-step', name: 'Step-by-step' },
      { id: 'quickstep-3', name: 'QuickStep' },
    ] },
    { id: 'stepfun', name: 'StepFun', models: [{ id: 'default', name: 'Default' }, { id: 'qwen3', name: 'Qwen' }] },
  ] }, { withSettings: true })
  const logos = f.all('logo')
  assert.equal(logos.length, 10)
  for (const i of [0, 1, 2, 3, 4, 5, 8]) {
    const logo = logos[i], svg = logo.children[0]
    assert.equal(svg.props.viewBox, '0 0 36 36', `row ${i}`)
    assert.equal(svg.props.fill, 'currentColor')
    assert.equal(logo.props.style, undefined)
    assert.deepEqual(svg.children.flat().map(child => child.props.d), [path])
  }
  assert.equal(path.match(/Z/g).length, 6)
  for (const i of [6, 7]) assert.ok('data-generic' in logos[i].props)
  assert.equal(logos[9].props.style.color, '#615CED')
  f.settingsTab.rows[0].onChange(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
})

test('模型名称前默认匹配图标，关闭时品牌图标和通用图标一起消失，不改变选择或搜索', () => {
  const saved = new Map()
  const localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const data = { groups: [...groups, { id: 'custom', name: 'Local', models: [{ id: 'other', name: 'Other' }] }] }
  const f = fixture(data, { withSettings: true, localStorage })
  const { store, rows: [icons] } = f.settingsTab
  assert.equal(icons.field, 'showModelIcons')
  assert.equal(store.getSnapshot().showModelIcons, true)
  assert.equal(store.getSnapshot(), store.getSnapshot())
  assert.equal(saved.size, 0)
  assert.equal(f.all('logo').length, 4)
  assert.equal(f.all('logo').filter(n => 'data-generic' in n.props).length, 1)
  const before = f.all('row').map(n => n.props['aria-label'])
  icons.onChange(false)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  assert.deepEqual(f.all('row').map(n => n.props['aria-label']), before)
  assert.equal(f.all('check').length, 1)
  assert.equal(f.one('trigger')['aria-expanded'], true)
  f.query('ds flash')
  assert.equal(f.all('row').length, 2)
  assert.equal(f.all('logo').length, 0)
  assert.equal(fixture(data, { localStorage }).all('logo').length, 0)
  icons.onChange(true)
  f.refresh()
  assert.equal(f.all('logo').length, 2)
  assert.equal(f.search().value, 'ds flash')
  assert.equal(fixture(data, { localStorage }).all('logo').length, 4)
  assert.deepEqual(f.calls, [])
})

test('Step 型号不跨字段拼接，明确品牌优先于路由，普通短语不误匹配', () => {
  const f = fixture({ current: null, groups: [{ id: 'proxy', name: 'Proxy', models: [
    { id: '3', name: 'Next Step' },
    { id: 'multi-step-3', name: 'Multi-step-3' },
    { id: 'stepfun/qwen3', name: 'Qwen multi-step-3' },
    { id: 'openai/alias', name: 'StepFun' },
    { id: 'openai/step-3.5-flash', name: 'Flash' },
    { id: 'superapi/step-canvas-internal', name: 'step-canvas-internal · SuperAPI' },
    { id: 'other', name: 'o3' },
  ] }] })
  const logos = f.all('logo')
  for (const i of [0, 1]) assert.ok('data-generic' in logos[i].props)
  assert.equal(logos[2].props.style.color, '#615CED')
  for (const i of [3, 4, 5]) assert.equal(logos[i].children[0].props.viewBox, '0 0 36 36')
  assert.equal(logos[6].children[0].props.viewBox, '0 0 256 260')
})

test('图标偏好随其他窗口更新，清空后默认开启，存储不可用时仍能切换', () => {
  const key = 'dsh.silicon-based.model-picker.show-icons'
  const storage = { raw: 'invalid', getItem(id) { return id === key ? this.raw : null }, setItem() { throw new Error('blocked') } }
  const f = fixture({}, { withSettings: true, localStorage: storage })
  const { store, rows: [icons] } = f.settingsTab
  const seen = []
  const stop = store.subscribe(() => seen.push(store.getSnapshot().showModelIcons))
  const changed = f.listeners.get('storage')
  assert.equal(f.all('logo').length, 3)
  storage.raw = 'false'
  changed({ key: 'unrelated' })
  assert.deepEqual(seen, [])
  changed({ key })
  f.refresh()
  assert.equal(f.all('logo').length, 0)
  storage.raw = null
  changed({ key: null })
  icons.onChange(false)
  assert.deepEqual(seen, [false, true, false])
  stop()
  assert.notEqual(f.listeners.get('storage'), changed)
  f.refresh()
  assert.equal(f.all('logo').length, 0)
})

test('供应商筛选约束同名模型搜索，保留关键词，空结果和输入法确认不提交', () => {
  const f = fixture()
  assert.deepEqual(f.all('pnav').map(n => n.props.title), ['all', 'providerAccount', 'Proxy'])
  f.query(' ｄｓ FLASH ')
  assert.equal(f.all('row').length, 2)
  f.rail('Proxy') // A real provider can have the ID "all".
  assert.equal(f.all('row').length, 1)
  assert.equal(f.one('effort-input'), undefined)
  assert.match(f.one('row')['aria-label'], /Proxy/)
  f.query('absent')
  assert.equal(f.all('row').length, 0)
  f.key('Enter')
  f.query('shared')
  f.key('Enter', f.search(), { nativeEvent: { isComposing: true } })
  f.key('Enter', f.search(), { keyCode: 229 })
  assert.equal(f.calls.length, 0)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ ...route, provider: 'all', reasoningEffort: 'high' }])
})

test('键盘跨组循环选择，待写入时禁用切换，写入失败后可以重试', async () => {
  const f = fixture({ current: null })
  f.key('ArrowUp')
  assert.equal(f.search()['aria-activedescendant'], f.all('row').at(-1).props.id)
  f.key('Enter')
  assert.deepEqual(f.calls, [{ provider: 'all', model: 'mini' }])
  assert.ok(f.all('row').every(node => node.props.disabled))
  f.key('ArrowDown')
  f.key('Enter')
  assert.equal(f.calls.length, 1)
  await f.settle({ code: 'session/writer-held', message: 'writer-held' })
  assert.equal(f.all('error')[0].children[0], 'inUse')
  f.key('ArrowDown')
  f.key('Enter')
  assert.deepEqual(f.calls.at(-1), route)
})

test('快速双击只写一次，切换供应商后使用新模型的档位，再点当前模型不重置强度', async () => {
  const f = fixture()
  const proxy = f.all('row')[1].props
  proxy.onClick()
  proxy.onClick()
  f.refresh()
  assert.equal(f.calls.length, 1)
  assert.ok(f.one('effort-input').disabled)
  await f.settle()
  assert.equal(f.one('effort-input').value, 1)
  assert.match(f.one('trigger').title, /Proxy.*High/)
  f.step('End')
  assert.deepEqual(f.calls.at(-1), { ...route, provider: 'all', reasoningEffort: 'max' })
  await f.settle()
  f.key('Enter')
  assert.equal(f.calls.length, 2)
  assert.equal(f.one('trigger')['aria-expanded'], false)
})

test('目录异常和部分失败可见，不将缺失的模型标为已选', () => {
  const f = fixture({ groups: [], status: 'error', error: 'offline', retainedEffort: 'High' })
  assert.equal(f.one('trigger').title, 'select')
  assert.equal(f.all('error')[0].children[0], 'offline')
  f.all('error')[0].children[1].props.onClick()
  assert.equal(f.loads(), 2)
  f.refresh({ status: 'ready', groups, error: null, failures: [{ id: 'x', name: 'X', message: 'timeout' }] })
  assert.equal(f.all('error')[0].children[0], 'providerFailure')
  assert.match(f.all('error')[0].children[1][0].children[0], /X.*timeout/)
  assert.ok(!f.one('row').disabled)
})

test('键盘调整分栏，窄屏限制和恢复宽度，ARIA 与可调范围一致', () => {
  const f = fixture()
  const bar = () => f.one('resizer')
  assert.equal(bar().tabIndex, 0)
  assert.equal(bar()['aria-controls'], f.one('rail').id)
  f.key('Home', bar())
  assert.equal(bar()['aria-valuenow'], bar()['aria-valuemin'])
  f.key('ArrowRight', bar())
  assert.equal(bar()['aria-valuenow'], 120)
  f.key('End', bar())
  assert.equal(bar()['aria-valuenow'], 360)
  f.props.useDocumentViewport = () => ({ width: 320, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuemax'], 136)
  assert.equal(bar()['aria-valuenow'], 136)
  f.props.useDocumentViewport = () => ({ width: 800, height: 600 })
  f.refresh()
  assert.equal(bar()['aria-valuenow'], 360)
  f.key('ArrowLeft', bar())
  assert.equal(bar()['aria-valuenow'], 350)
})

test('只读子代理隐藏选择器，Esc 关闭后重开复位，卸载清理监听器和计时器', () => {
  const f = fixture()
  assert.equal(f.slot('one-shot'), null)
  assert.ok(f.slot('continuable'))
  f.rail('Proxy')
  f.query('mini')
  const escape = () => f.listeners.get('keydown')({ key: 'Escape', preventDefault() {} })
  escape()
  f.refresh()
  assert.equal(f.one('trigger')['aria-expanded'], false)
  f.one('trigger').onClick()
  f.refresh()
  assert.equal(f.search().value, '')
  assert.equal(f.all('row').length, 3)
  assert.equal(f.timers.size, 0)
  escape()
  f.dispose()
  assert.equal(f.timers.size, 0)
  assert.equal(f.listeners.size, 0)
})
