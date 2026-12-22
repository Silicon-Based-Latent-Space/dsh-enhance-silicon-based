/**
 * gen-ui 插件测试:真实浏览器 bundle 的离线渲染、预览/内嵌交互与导出、独立设置行。
 * 运行:node --test scripts/mermaid.test.mjs
  *
 * 用例索引（35，供快速定位）：
 *   1. 离线渲染多种图表和中文，顺序切换主题且每张图有独立 ID
 *   2. 两种主题的画布、细描边和分组配色生效，同时保留手写样式
 *   3. 图表中文兼容仅补齐出错的标签，保留原生名称、标题和关系
 *   4. 桑基图按中文节点合并流量，支持混排和 CSV 引号，映射仅在当前图生效
 *   5. 中文兼容保留原始错误位置、循环检查、资源限制和安全输出
 *   6. 语法错误与超限只影响当前图表，图中指令无法解除资源限制
 *   7. 队列串行绘制，取消、卸载和超时时清理线程，下一次可重新绘制
 *   8. 首次绘制按图表默认尺寸预留画布，内容高度估算有界
 *   9. 长图从顶部或左侧开始阅读，可一键适应宽度或查看全图
 *  10. 同一回复的 22 张图提前绘制，结果整批可见，重复图和重新进入直接复用
 *  11. 慢图不会挡住已完成的图，取消最后一个订阅时丢弃迟到结果，错误可重试
 *  12. 限制历史缓存数量和 SVG 体积，正在展示的图不被回收
 *  13. 适应窗口和实际大小会重新居中，超宽图可缩放至 10% 以下
 *  14. 滚轮保留光标锚点，拖动受图像边界限制
 *  15. 适应窗口后无需先放大即可双向平移，重新适应时复位
 *  16. ⌘ + 滚轮缩放只作用于图框，保留指针位置、普通滚动及原始布局
 *  17. 放大已横移的原图，支持行滚轮、键盘和复位，非 Mac 可用 Ctrl
 *  18. 320px 图框里连续微量缩放时，原图横向滚动取整不会让指针锚点漂移
 *  19. 分栏从 320px 展宽后仍遵守 800% 上限，再放大不会突然缩小
 *  20. 内嵌图在浏览器解码之前保留宽高比，允许原图宽度和适应宽度
 *  21. 内嵌图聚焦后上下键仍滚动对话，左右键平移，0 复位
 *  22. 内嵌图拖动松手不打开预览，轻微抖动、键盘点击仍可打开，支持复位
 *  23. 关闭预览仍可平移超宽图，边界可拉回，取消后忽略其他指针和残余移动
 *  24. 触摸横拖不抢占上下滚动，原生滚动回原点时消除边缘位移
 *  25. 原生模态打开后支持键盘缩放、平移、退出，卸载时恢复焦点并清理监听
 *  26. PNG 默认双倍分辨率并限制最大边长和面积
 *  27. SVG 复用原图，PNG 以 data URL 传递中文和 foreignObject，失败释放画布
 *  28. Mermaid 独立运行时提供稳定默认值，对损坏和部分无效的偏好逐项回退
 *  29. 独立标签页六项设置支持双语，更新可持久化并同步给图表，卸载清理注册
 *  30. 多图共用单个 storage 监听器，其他窗口更改或清空后刷新快照
 *  31. 存储拒绝读写时保留内存偏好，恢复后下一次更新保存完整状态
 *  32. 本地偏好迁移：仅新 key 缺失时读取旧 key，逐项归一化，写入只更新新 key
 *  33. 本地偏好迁移：新旧 storage 事件遵守新 key 优先，快照身份保持稳定
 *  34. Host 偏好迁移：新文件优先，旧文件只在新文件缺失时只读迁移并写入新文件
 *  35. Host 偏好迁移：离线保留本地偏好，旧文件、旧 key 均不删除
 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { Worker } from 'node:worker_threads'
import { buildSync } from 'esbuild'
import { createDiagramStore, estimateSize } from '../packages/gen-ui-silicon-based/src/diagram-store.js'
import { download, pngSize } from '../packages/gen-ui-silicon-based/src/export.js'
import { createPanelRegistry } from '../packages/settings-silicon-based/src/registry.js'

// ---- 合并自 scripts/test-mermaid.mjs ----
{
// Exercise the real browser-targeted Mermaid bundle on a worker thread, with
// just the message transport adapted to Node. No browser, network or font files.
const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../packages/gen-ui-silicon-based/src/diagram.worker.js', import.meta.url))],
  bundle: true, minify: true, write: false, platform: 'browser',
}).outputFiles[0].text

function engine(t) {
  const worker = new Worker(`
    const { parentPort } = require('node:worker_threads')
    globalThis.self = { postMessage: data => parentPort.postMessage(data) }
    ;${bundle}
    parentPort.on('message', data => self.onmessage({data}))
  `, { eval: true })
  t.after(() => worker.terminate())
  let n = 0
  return async (code, dark = false) => {
    worker.postMessage({ id: `smm-${++n}`, code, dark })
    const [result] = await once(worker, 'message')
    return result
  }
}

test('离线渲染多种图表和中文，顺序切换主题且每张图有独立 ID', { timeout: 15000 }, async t => {
  const render = engine(t)
  const flow = 'flowchart LR\n A[请求] --> B{校验通过？}\n B -->|是| C[执行]\n B -->|否| D[返回错误]'
  const light = await render(flow)
  const dark = await render(flow, true)
  assert.match(light.svg, /id="smm-1"/)
  assert.match(dark.svg, /id="smm-2"/)
  assert.match(dark.svg, /校验通过？/)
  assert.notEqual(light.svg.replaceAll('smm-1', 'smm-2'), dark.svg)
  assert.equal((await render(flow)).svg.replaceAll('smm-3', 'smm-1'), light.svg)
  const directive = await render(`%%{init: {"theme":"default"}}%%\n${flow}`, true)
  assert.equal(directive.svg.replaceAll('smm-4', 'smm-2'), dark.svg)
  for (const code of [
    'sequenceDiagram\n Alice->>Bob: 你好', 'pie\n "中文": 20', 'classDiagram\n Animal <|-- Dog',
    'stateDiagram-v2\n [*] --> Start', 'erDiagram\n CUSTOMER ||--o{ ORDER : places',
    'mindmap\n  root\n    A\n    B', 'gantt\n title Project\n section Work\n Task :2026-01-01, 5d',
    'gitGraph\n commit\n commit', 'timeline\n 2026 : Start', 'journey\n section Home\n Run: 5: Me',
    'sankey-beta\n\nA,B,10', 'xychart-beta\n bar [1,2,3]', 'architecture-beta\n service api(server)[API]',
  ]) {
    const result = await render(code)
    assert.ok(result.width > 0 && result.height > 0, `${code} ${result.detail}`)
    assert.match(result.svg, /^<svg .*viewBox=/)
    assert.doesNotMatch(result.svg, /<(script|foreignObject|iframe|image)\b/i)
  }
})

test('两种主题的画布、细描边和分组配色生效，同时保留手写样式', { timeout: 15000 }, async t => {
  const render = engine(t)
  for (const dark of [false, true]) {
    const flow = await render('flowchart LR\nA(输入) --> B[异常]\nstyle B fill:#fff900,stroke:#ba0505', dark)
    assert.equal(flow.background, dark ? '#1b1b1c' : '#f9fafb')
    assert.match(flow.svg, /stroke-width="1\.25"/)
    assert.match(flow.svg, /rx="8"/)
    assert.doesNotMatch(flow.svg, /drop-shadow/)
    assert.match(flow.svg, /fill="#fff900" stroke="#ba0505"/)
    const sequence = await render('sequenceDiagram\n Alice->>Bob: 信号', dark)
    for (const accent of dark ? ['#7aaaff', '#5ac8b0'] : ['#537fcf', '#348e80']) {
      assert.ok(sequence.svg.includes(accent))
    }
  }
})

test('图表中文兼容仅补齐出错的标签，保留原生名称、标题和关系', { timeout: 15000 }, async t => {
  const render = engine(t)
  const xy = 'xychart-beta\n title "各地销量"\n x-axis [华北, "A, B", 东南, West]\n bar [2, 4, 6, 8]'
  const chart = await render(xy)
  assert.match(chart.svg, />华北</)
  assert.match(chart.svg, />东南</)
  assert.match(chart.svg, />A, B</)
  // The repaired chart must lay out exactly like its native quoted equivalent.
  const quoted = await render(xy.replace('华北', '"华北"').replace('东南', '"东南"'))
  assert.equal(chart.svg.replaceAll('smm-1', 'smm-2'), quoted.svg)

  const requirement = await render(`requirementDiagram
    functionalRequirement 容量限制 {
      id: 5
      text: 每组最多 8 人
      risk: low
      verifymethod: inspection
    }
    element "档案" {
      type: ui
    }
    "档案" - satisfies -> 容量限制`)
  assert.match(requirement.svg, />容量限制</)
  assert.match(requirement.svg, /每组最多 8 人/)
  assert.match(requirement.svg, />档案</)
  assert.match(requirement.svg, /satisfies/)

  const radar = await render(`radar-beta
    title 区域指标
    axis 速度, 成本, smm0["质量"]
    curve 本期{2,3,1}
    curve prior["上期"]{3,1,2}
    max 5`, true)
  for (const name of ['区域指标', '速度', '成本', '质量', '本期', '上期']) {
    assert.ok(radar.svg?.includes(`>${name}<`), `${name} ${radar.detail ?? ''}`)
  }
  assert.match(radar.svg, /data-id="axis:smm0"/)
})

test('桑基图按中文节点合并流量，支持混排和 CSV 引号，映射仅在当前图生效', { timeout: 15000 }, async t => {
  const render = engine(t)
  const chart = await render(`---
title: 流向
---
sankey-beta
"部门,甲",仓库,30
分部B,仓库,15
仓库,[smm0]出口,45`)
  assert.match(chart.svg, />流向</)
  assert.match(chart.svg, />部门,甲 30</)
  assert.match(chart.svg, />分部B 15</)
  assert.match(chart.svg, />仓库 45</)
  assert.match(chart.svg, />\[smm0\]出口 45</)
  assert.match(chart.svg, /data-id="link:仓库-&gt;\[smm0\]出口"/)
  assert.equal(chart.svg.match(/class="node"/g).length, 4)
  const plain = await render('sankey\n[smm1],B,1')
  assert.match(plain.svg, />\[smm1\] 1</)
  assert.doesNotMatch(plain.svg, /部门|仓库/)
  const fresh = await render('sankey\n原料,成品,5', true)
  assert.match(fresh.svg, />原料 5</)
  assert.match(fresh.svg, />成品 5</)
})

test('中文兼容保留原始错误位置、循环检查、资源限制和安全输出', { timeout: 15000 }, async t => {
  const render = engine(t)
  const syntax = await render('xychart-beta\n x-axis [红, 蓝]\n bar [1,')
  assert.equal(syntax.error, 'invalid')
  assert.match(syntax.detail, /line 2.*红/)
  assert.match(syntax.detail, /x-axis \[红, 蓝\]/)
  const cycle = await render('sankey\n北,南,1\n南,北,1')
  assert.equal(cycle.error, 'invalid')
  assert.match(cycle.detail, /北,南,1/)
  assert.equal((await render('sankey\n甲,乙,1,2')).error, 'invalid')
  const many = Array.from({ length: 501 }, (_, i) => `物料${i},仓库,2`).join('\n')
  assert.equal((await render('sankey\n' + many)).error, 'limit')
  const safe = await render('sankey\n"标签<script>文字</script>",终点,3')
  assert.match(safe.svg, />终点 3</)
  assert.doesNotMatch(safe.svg, /<(?:script|image|foreignObject)\b|(?:href|onclick)=/i)
})

test('语法错误与超限只影响当前图表，图中指令无法解除资源限制', { timeout: 15000 }, async t => {
  const render = engine(t)
  const error = await render('graph LR\n A --> B[')
  assert.equal(error.error, 'invalid')
  assert.match(error.detail, /line 2/)
  assert.equal((await render('graph LR\n' + 'A'.repeat(50001))).error, 'limit')
  const nodes = Array.from({ length: 510 }, (_, i) => `A${i}`).join(' --> ')
  assert.equal((await render(`%%{init: {"limits":{"maxNodes":800}}}%%\ngraph LR\n${nodes}`)).error, 'limit')
  const next = await render('flowchart TD\nA --> B\nclick A "https://example.com"')
  assert.match(next.svg, /^<svg /)
  assert.doesNotMatch(next.svg, /(?:href=|onclick=|<script\b)/i)
})

test('队列串行绘制，取消、卸载和超时时清理线程，下一次可重新绘制', async () => {
  const source = buildSync({
    entryPoints: [fileURLToPath(new URL('../packages/gen-ui-silicon-based/src/renderer.js', import.meta.url))],
    bundle: true, external: ['./diagram.worker.js'], write: false, format: 'iife', globalName: 'renderer',
  }).outputFiles[0].text
  const posts = [], timers = new Map()
  let active, terminated = 0
  const { draw, disposeRenderer } = vm.runInNewContext(`${source}\nrenderer`, {
    require: () => 'unused worker source', Blob, URL,
    Worker: class {
      postMessage({ code }) { posts.push(code); active = this }
      terminate() { terminated++ }
    },
    setTimeout(fn, ms) { timers.set(ms, fn); return ms },
    clearTimeout(ms) { timers.delete(ms) },
  })
  const c = new AbortController()
  const enqueue = code => draw(code, false, new AbortController().signal)
  const first = draw('first', false, c.signal)
  const next = enqueue('next')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(posts, ['first'])
  c.abort()
  assert.equal(await first, null)
  await new Promise(resolve => setImmediate(resolve))
  timers.get(10000)()
  assert.equal((await next).error, 'timeout')
  const running = enqueue('running'), stale = enqueue('stale')
  await new Promise(resolve => setImmediate(resolve))
  disposeRenderer()
  assert.equal(await running, null)
  assert.equal(await stale, undefined)
  const last = enqueue('last')
  await new Promise(resolve => setImmediate(resolve))
  active.onmessage({ data: { svg: 'ok' } })
  assert.equal((await last).svg, 'ok')
  disposeRenderer()
  assert.equal(timers.size, 0)
  assert.equal(terminated, 4)
  assert.deepEqual(posts, ['first', 'next', 'running', 'last'])
})
}

// ---- 合并自 scripts/test-mermaid-preview.mjs ----
{
// Load only the preview module in memory, with the same CSS loader as the client.
const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL('../packages/gen-ui-silicon-based/src/preview.js', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'preview', external: ['react'], loader: { '.css': 'text' },
})
const { moveView } = vm.runInNewContext(outputFiles[0].text + '\npreview', { require: () => ({}) })
const image = { width: 800, height: 400 }
const box = { width: 400, height: 300 }
const initial = { scale: 1, x: 0, y: 0 }

test('首次绘制按图表默认尺寸预留画布，内容高度估算有界', () => {
  assert.deepEqual(estimateSize('%% comment\r\n  radar-beta\r\n axis a,b,c'), { width: 700, height: 700 })
  assert.deepEqual(estimateSize('xychart-beta\n bar [1]'), { width: 700, height: 500 })
  assert.deepEqual(estimateSize('quadrantChart'), { width: 500, height: 500 })
  assert.deepEqual(estimateSize('sankey\nA,B,3'), { width: 600, height: 400 })
  assert.ok(estimateSize('sequenceDiagram' + '\na->>b:hi'.repeat(24)).height > 760)
  assert.equal(estimateSize('flowchart TD' + '\n'.repeat(50000)).height, 960)
})

test('长图从顶部或左侧开始阅读，可一键适应宽度或查看全图', () => {
  const tall = { width: 500, height: 3000 }
  const opened = moveView(initial, tall, box, { scale: 'open' })
  assert.deepEqual({ ...opened }, { scale: 0.8, x: 0, y: 1050 })
  const wide = { width: 3200, height: 200 }
  assert.deepEqual({ ...moveView(initial, wide, box, { scale: 'open' }) }, { scale: 0.75, x: 1000, y: 0 })
  assert.deepEqual({ ...moveView(initial, wide, box, { scale: 'width' }) }, { scale: 0.125, x: 0, y: 0 })
  assert.deepEqual({ ...moveView(opened, tall, box, { scale: 'fit' }) }, { scale: 0.1, x: 0, y: 0 })
  assert.deepEqual(moveView(initial, image, box, { scale: 'open' }), moveView(initial, image, box, { scale: 'fit' }))
})

test('同一回复的 22 张图提前绘制，结果整批可见，重复图和重新进入直接复用', async t => {
  const requests = [], published = [], revoked = []
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  const store = createDiagramStore((code, dark, signal) => new Promise(resolve => requests.push({ code, dark, signal, resolve })))
  const codes = Array.from({ length: 22 }, (_, index) => `pie\n "组" : ${index + 1}`)
  const count = () => codes.filter(code => store.getSnapshot(code, false)).length
  const dispose = codes.map(code => store.subscribe(code, false, () => published.push(count())))
  const repeat = store.subscribe(codes[0], false, () => {})
  assert.equal(requests.length, 22)
  repeat()
  assert.equal(requests[0].signal.aborted, false)
  for (const [i, request] of requests.entries()) {
    assert.equal(count(), 0)
    request.resolve({ image: { src: `blob:${i}`, svg: '<svg/>', width: 800, height: 400 + i } })
    await Promise.resolve()
  }
  assert.deepEqual(published, Array(22).fill(22))
  const previous = store.getSnapshot(codes[0], false)
  dispose.forEach(stop => stop())
  assert.equal(store.getSnapshot(codes[0], false), previous)
  assert.equal(store.getSnapshot(codes[0], true), null)
  const stop = store.subscribe(codes[0], false, () => {})
  assert.equal(requests.length, 22)
  assert.deepEqual(revoked, [])
  store.dispose()
  stop()
  assert.equal(store.getSnapshot(codes[0], false), null)
  assert.equal(new Set(revoked).size, 22)
  assert.equal(revoked.length, 22)
})

test('慢图不会挡住已完成的图，取消最后一个订阅时丢弃迟到结果，错误可重试', async t => {
  const requests = [], published = [], revoked = []
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = createDiagramStore((code, dark, signal) => new Promise(resolve => requests.push({ signal, resolve })))
  const stopFirst = store.subscribe('first', false, () => published.push('first'))
  const stopSlow = store.subscribe('slow', false, () => published.push('slow'))
  requests[0].resolve({ error: 'timeout' })
  await Promise.resolve()
  assert.deepEqual(published, [])
  t.mock.timers.tick(200)
  assert.deepEqual(published, ['first'])
  stopSlow()
  assert.ok(requests[1].signal.aborted)
  requests[1].resolve({ image: { src: 'blob:late', svg: '<svg/>' } })
  await Promise.resolve()
  assert.deepEqual(revoked, ['blob:late'])
  assert.equal(store.getSnapshot('slow', false), null)
  assert.equal(store.getSnapshot('first', false).error, 'timeout')
  stopFirst()
  store.subscribe('first', false, () => {})
  assert.equal(requests.length, 3)
  store.dispose()
  assert.ok(requests[2].signal.aborted)
})

test('限制历史缓存数量和 SVG 体积，正在展示的图不被回收', async t => {
  const revoked = []
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  const store = createDiagramStore(code => ({ image: { src: code, svg: code.startsWith('large') ? 'x'.repeat(1_500_000) : '<svg/>' } }))
  store.subscribe('pinned', true, () => {})
  for (let i = 0; i < 65; i++) {
    const stop = store.subscribe(`item${i}`, false, () => {})
    await Promise.resolve()
    stop()
  }
  assert.deepEqual(revoked, ['item0'])
  for (let i = 0; i < 3; i++) {
    const stop = store.subscribe(`large${i}`, false, () => {})
    await Promise.resolve()
    stop()
  }
  assert.equal(revoked.at(-1), 'large0')
  assert.ok(store.getSnapshot('pinned', true))
  assert.ok(!revoked.includes('pinned'))
  store.dispose()
  assert.equal(revoked.length, 69)
})

test('适应窗口和实际大小会重新居中，超宽图可缩放至 10% 以下', () => {
  const view = moveView({ scale: 2, x: 20, y: 30 }, image, box, { scale: 'fit' })
  assert.deepEqual({ ...view }, { scale: 0.5, x: 0, y: 0 })
  assert.deepEqual({ ...moveView(view, image, box, { scale: 1 }) }, initial)
  assert.equal(moveView(initial, { width: 8000, height: 500 }, box, { scale: 'fit' }).scale, 0.05)
})

test('滚轮保留光标锚点，拖动受图像边界限制', () => {
  const zoomed = moveView(initial, image, box, { factor: 2, x: 100, y: -40 })
  assert.deepEqual({ ...zoomed }, { scale: 2, x: -100, y: 40 })
  assert.deepEqual({ ...moveView(zoomed, image, box, { dx: 5000, dy: -5000 }) }, { scale: 2, x: 800, y: -400 })
  assert.equal(moveView(initial, image, box, { factor: 100 }).scale, 8)
  assert.deepEqual({ ...moveView(initial, image, box, { factor: 0.01, dx: -100 }) }, { scale: 0.1, x: -100, y: 0 })
})

test('适应窗口后无需先放大即可双向平移，重新适应时复位', () => {
  const fit = moveView(initial, image, box, { scale: 'fit' })
  const moved = moveView(fit, image, box, { dx: 70, dy: -40 })
  assert.deepEqual({ ...moved }, { scale: 0.5, x: 70, y: -40 })
  assert.deepEqual(moveView(moved, image, box, { scale: 'fit' }), fit)
})

const inlineSource = buildSync({
  entryPoints: [fileURLToPath(new URL('../packages/gen-ui-silicon-based/src/inline.js', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'inline', external: ['react'],
}).outputFiles[0].text

function inlineFixture({ width = 400, preview = true, pointerType = 'mouse', platform = 'MacIntel' } = {}) {
  const refs = [], captured = []
  let index, moved, opened = 0, mount, listener, observeResize
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef(value) { return refs[index++] ??= { current: value } },
    useState(value) { return [moved ?? value, next => { moved = next }] },
    useLayoutEffect(fn) { mount = fn },
  }
  const { InlineDiagram } = vm.runInNewContext(inlineSource + '\ninline', {
    require: () => react, navigator: { platform },
    ResizeObserver: class { constructor(fn) { observeResize = fn } observe() {} disconnect() {} },
  })
  function render() {
    index = 0
    return InlineDiagram({ image, fit: width === 400, t: key => key, open: preview ? () => opened++ : null, onWide() {} })
  }
  const surface = render()
  const [container] = surface.children
  const [canvas] = container.children
  const frame = container.props.ref.current = {
    clientWidth: 400, clientHeight: 200, scrollWidth: width, scrollHeight: 200,
    scrollLeft: 0, scrollTop: 0, scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 200 }),
  }
  surface.props.ref.current = {
    addEventListener(name, fn, options) { assert.equal(name, 'wheel'); assert.equal(options.passive, false); listener = fn },
    removeEventListener(name, fn) { assert.equal(name, 'wheel'); assert.equal(listener, fn); listener = null },
  }
  const img = canvas.children[0].props.ref.current = {
    offsetWidth: width, offsetHeight: 200, style: {}, parentElement: { focus() {} },
    getBoundingClientRect: () => ({ left: 10 - frame.scrollLeft, top: 20, width, height: 200 }),
  }
  const cleanup = mount()
  function wheel(options) {
    const handled = []
    listener?.({ deltaY: -100, deltaMode: 0, clientX: 310, clientY: 70, ...options,
      preventDefault() { handled.push('default') }, stopPropagation() { handled.push('bubble') } })
    return handled
  }
  function fire(type, x = 0, y = 0, id = 1, detail = 1) {
    let prevented = false
    canvas.props[type]({
      button: 0, clientX: x, clientY: y, pointerId: id, detail, pointerType,
      currentTarget: { setPointerCapture: pointer => captured.push(pointer) },
      preventDefault() { prevented = true }, stopPropagation() {},
    })
    return prevented
  }
  return { render, fire, frame, img, captured, wheel, cleanup, opens: () => opened,
    resize: () => observeResize([{ contentRect: { width: frame.clientWidth } }]) }
}

test('⌘ + 滚轮缩放只作用于图框，保留指针位置、普通滚动及原始布局', () => {
  const { wheel, img, render, cleanup, opens, frame } = inlineFixture({ preview: false })
  assert.match(render().children[0].children[0].props.title, /zoomWheelMac/)
  for (const input of [{}, { ctrlKey: true }, { metaKey: true, deltaY: 0 }, { metaKey: true, defaultPrevented: true }]) {
    assert.deepEqual(wheel(input), [])
  }
  assert.equal(img.style.transform, undefined)
  assert.deepEqual(wheel({ metaKey: true }), ['default', 'bubble'])
  const scale = Math.exp(0.25), dx = 100 * (1 - scale), dy = -50 * (1 - scale)
  assert.equal(img.style.transform, `translate(${dx}px, ${dy}px) scale(${scale})`)
  assert.equal(frame.scrollTop, 0)
  assert.equal(render().children[0].children[0].children[0].props.style.width, 800)
  assert.equal(render().children[1].children[0].children[0], '64%')
  assert.equal(render().children[1].props['aria-label'], '64% · reset')
  img.getBoundingClientRect = () => ({ left: 210 + dx - 200 * scale, top: 120 + dy - 100 * scale,
    width: 400 * scale, height: 200 * scale })
  assert.deepEqual(wheel({ metaKey: true, deltaY: 100, target: render().children[1] }), ['default', 'bubble'])
  assert.doesNotMatch(img.style.transform, /scale/)
  render().children[0].children[0].props.onKeyDown({ key: '0', preventDefault() {}, stopPropagation() {} })
  assert.equal(render().children[1], false)
  assert.equal(opens(), 0)
  cleanup()
  assert.deepEqual(wheel({ metaKey: true }), [])
})

test('放大已横移的原图，支持行滚轮、键盘和复位，非 Mac 可用 Ctrl', () => {
  const { wheel, img, render, frame, cleanup } = inlineFixture({ width: 800, platform: 'Win32' })
  frame.scrollLeft = 200
  assert.deepEqual(wheel({ ctrlKey: true, deltaMode: 1, deltaY: -5 }), ['default', 'bubble'])
  assert.ok(Math.abs(frame.scrollLeft - (200 + 100 * (Math.exp(0.2) - 1))) < 1e-8)
  render().children[1].props.onClick()
  assert.equal(frame.scrollLeft, 0)
  assert.equal(img.style.transform, 'translate(0px, 0px)')
  const key = key => render().children[0].children[0].props.onKeyDown({ key, preventDefault() {}, stopPropagation() {} })
  key('+')
  assert.match(img.style.transform, /scale\(1\.25\)/)
  render().children[0].children[0].props.onKeyDown({ key: 'ArrowDown', shiftKey: true, preventDefault() {}, stopPropagation() {} })
  assert.match(img.style.transform, /-48px\) scale\(1\.25\)/)
  key('-')
  assert.doesNotMatch(img.style.transform, /scale/)
  for (let i = 0; i < 30; i++) wheel({ ctrlKey: true, deltaMode: 2, deltaY: 1 })
  assert.match(img.style.transform, /scale\(0\.25\)/)
  for (let i = 0; i < 30; i++) wheel({ ctrlKey: true, deltaMode: 2, deltaY: -1 })
  assert.match(img.style.transform, /scale\(8\)/)
  cleanup()
})

test('320px 图框里连续微量缩放时，原图横向滚动取整不会让指针锚点漂移', () => {
  const { wheel, img, frame, render, cleanup } = inlineFixture({ width: 800 })
  frame.clientWidth = 320
  frame.scrollLeft = 200
  frame.scrollTo = x => { frame.scrollLeft = Math.round(x) }
  frame.getBoundingClientRect = () => ({ left: 10, top: 20, width: 320, height: 200 })
  img.getBoundingClientRect = () => {
    const [x = 0, y = 0, scale = 1] = (img.style.transform?.match(/[-+\d.e]+(?=px|\))/g) ?? []).map(Number)
    return { left: 410 - frame.scrollLeft + x - 400 * scale, top: 120 + y - 100 * scale,
      width: 800 * scale, height: 200 * scale }
  }
  const scroll = render().children[0].props.onScroll
  let drift = 0
  for (const deltaY of [-1, 1]) {
    for (let i = 0; i < 120; i++) {
      const previous = frame.scrollLeft
      wheel({ metaKey: true, clientX: 110, clientY: 70, deltaY })
      if (frame.scrollLeft !== previous) scroll()
      const rect = img.getBoundingClientRect()
      drift = Math.max(drift, Math.abs(rect.left + 0.375 * rect.width - 110), Math.abs(rect.top + 0.25 * rect.height - 70))
    }
  }
  cleanup()
  assert.ok(drift < 0.01, `最大偏移 ${drift.toFixed(2)}px`)
  assert.equal(frame.scrollLeft, 200)
})

test('分栏从 320px 展宽后仍遵守 800% 上限，再放大不会突然缩小', () => {
  const { wheel, img, frame, render, resize, cleanup } = inlineFixture()
  function setWidth(width) {
    frame.scrollWidth = frame.clientWidth = img.offsetWidth = width
    frame.scrollHeight = frame.clientHeight = img.offsetHeight = width / 2
    frame.getBoundingClientRect = img.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: width / 2 })
    resize()
  }
  setWidth(320)
  for (let i = 0; i < 12; i++) wheel({ metaKey: true, deltaY: -120, clientX: 160, clientY: 80 })
  assert.match(img.style.transform, /scale\(20\)/)
  setWidth(800)
  assert.equal(render().children[1].props['aria-label'], '800% · reset')
  assert.equal(img.style.transform, 'translate(0px, 0px) scale(8)')
  wheel({ metaKey: true, deltaY: -1 })
  assert.equal(img.style.transform, 'translate(0px, 0px) scale(8)')
  cleanup()
})

test('内嵌图在浏览器解码之前保留宽高比，允许原图宽度和适应宽度', () => {
  for (const width of [400, 800]) {
    const canvas = inlineFixture({ width }).render().children[0].children[0]
    const img = canvas.children[0].props
    assert.equal(img.style.aspectRatio, '800 / 400')
    assert.equal(img.loading, 'lazy')
    assert.equal(img.decoding, 'async')
    assert.equal(canvas.props.style.minWidth, width === 400 ? 0 : 800)
  }
})

test('内嵌图聚焦后上下键仍滚动对话，左右键平移，0 复位', () => {
  const { render, frame } = inlineFixture({ width: 800 })
  const canvas = render().children[0].children[0]
  const handled = []
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowRight', '0']) {
    canvas.props.onKeyDown({ key, preventDefault() { handled.push(key) }, stopPropagation() {} })
    assert.equal(frame.scrollLeft, key === 'ArrowRight' ? 48 : 0)
  }
  assert.deepEqual(handled, ['ArrowRight', '0'])
})

test('内嵌图拖动松手不打开预览，轻微抖动、键盘点击仍可打开，支持复位', () => {
  const { render, fire, img, captured, opens } = inlineFixture()
  fire('onPointerDown', 40, 50)
  fire('onPointerMove', 42, 51)
  assert.equal(render().children[1], false)
  fire('onPointerMove', 80, 70)
  fire('onPointerMove', 90, 64)
  assert.equal(img.style.transform, 'translate(50px, 14px)')
  fire('onPointerUp')
  fire('onLostPointerCapture')
  assert.equal(fire('onClick'), true)
  assert.equal(opens(), 0)
  assert.deepEqual(captured, [1])
  fire('onClick', 0, 0, 1, 0)
  fire('onPointerDown')
  fire('onPointerMove', 1, 1)
  fire('onPointerUp')
  fire('onClick')
  assert.equal(opens(), 2)
  render().children[1].props.onClick()
  assert.equal(img.style.transform, 'translate(0px, 0px)')
  assert.equal(render().children[1], false)
})

test('关闭预览仍可平移超宽图，边界可拉回，取消后忽略其他指针和残余移动', () => {
  const { fire, img, frame, opens } = inlineFixture({ width: 800, preview: false })
  fire('onPointerDown')
  fire('onPointerMove', -150, 20)
  assert.equal(frame.scrollLeft, 150)
  assert.equal(img.style.transform, 'translate(0px, 20px)')
  fire('onPointerMove', -800, 20)
  assert.equal(frame.scrollLeft, 400)
  assert.equal(img.style.transform, 'translate(-200px, 20px)')
  fire('onPointerMove', -500, 20)
  assert.equal(frame.scrollLeft, 300)
  fire('onPointerMove', 0, 0, 2)
  fire('onPointerCancel')
  fire('onPointerMove', 0, 0)
  assert.equal(frame.scrollLeft, 300)
  assert.equal(opens(), 0)
})

test('触摸横拖不抢占上下滚动，原生滚动回原点时消除边缘位移', () => {
  const { fire, img, frame, render } = inlineFixture({ width: 800, pointerType: 'touch' })
  fire('onPointerDown')
  fire('onPointerMove', -520, 24)
  fire('onPointerUp')
  assert.equal(img.style.transform, 'translate(-120px, 0px)')
  frame.scrollLeft = 0
  render().children[0].props.onScroll()
  assert.equal(img.style.transform, 'translate(0px, 0px)')
  assert.equal(render().children[1], false)
})

test('原生模态打开后支持键盘缩放、平移、退出，卸载时恢复焦点并清理监听', () => {
  const effects = [], calls = []
  let view, resize, viewport = box
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef: current => ({ current }), useLayoutEffect: fn => effects.push(fn), useEffect() {},
    useState(initial) { return [initial, update => { view = update(view ?? initial) }] },
  }
  const { Preview } = vm.runInNewContext(outputFiles[0].text + '\npreview', {
    require: () => react,
    ResizeObserver: class { constructor(fn) { resize = fn } observe() {} disconnect() { calls.push('disconnect') } },
  })
  const modal = Preview({ image, t: key => key, onClose: () => calls.push('dismiss') })
  const ownerDocument = { body: {}, activeElement: { isConnected: true, focus: () => calls.push('focus') } }
  modal.props.ref.current = {
    ownerDocument, showModal() { calls.push('show') },
    close() { calls.push('close'); ownerDocument.activeElement = ownerDocument.body },
  }
  let wheel
  modal.children.find(child => child.props?.className === 'smm-preview-stage').props.ref.current = {
    getBoundingClientRect: () => viewport,
    addEventListener(name, fn, options) { assert.equal(options.passive, false); wheel = fn },
    removeEventListener(name, fn) { assert.equal(name, 'wheel'); assert.equal(fn, wheel); calls.push('remove') },
  }
  const cleanup = effects.map(setup => setup())
  const keyDown = key => modal.props.onKeyDown({ key, nativeEvent: {}, stopPropagation() {}, preventDefault() {} })
  assert.equal(view.scale, 0.5)
  keyDown('1')
  keyDown('+')
  keyDown('ArrowDown')
  viewport = { ...box, height: 220 }
  resize()
  assert.equal(view.scale, 1.25)
  assert.equal(view.y, -48)
  keyDown('w')
  assert.equal(view.scale, 0.5)
  assert.equal(view.y, 0)
  viewport = { width: 320, height: 400 }
  resize()
  assert.equal(view.scale, 0.4)
  viewport = box
  keyDown('0')
  assert.equal(view.scale, 0.5)
  keyDown('Escape')
  cleanup.forEach(dispose => dispose())
  assert.deepEqual(calls, ['show', 'dismiss', 'close', 'focus', 'disconnect', 'remove'])
})

test('PNG 默认双倍分辨率并限制最大边长和面积', () => {
  assert.deepEqual(pngSize(image), [1600, 800])
  assert.deepEqual(pngSize({ width: 10000, height: 10000 }), [4096, 4096])
  assert.deepEqual(pngSize({ width: 2, height: 100000 }), [1, 8192])
  for (const width of [Infinity, NaN, 0, -1]) assert.throws(() => pngSize({ width, height: 200 }), RangeError)
})

test('SVG 复用原图，PNG 以 data URL 传递中文和 foreignObject，失败释放画布', async t => {
  const source = { ...image, src: 'blob:source', svg: '<svg><foreignObject>中文 #1</foreignObject></svg>' }
  const links = [], revoked = []
  const canvas = {
    getContext: () => ({ drawImage(img, x, y, w, h) {
      assert.equal(img.src, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source.svg)}`)
      assert.deepEqual([x, y, w, h], [0, 0, 1600, 800])
    } }),
    toBlob: (done, type) => done(new Blob([], { type })),
  }
  t.after(() => { delete globalThis.document; delete globalThis.Image })
  globalThis.document = { createElement: tag => tag === 'canvas' ? canvas : { click() { links.push([this.href, this.download]) } } }
  globalThis.Image = class { async decode() {} }
  t.mock.method(URL, 'createObjectURL', blob => { assert.equal(blob.type, 'image/png'); return 'blob:png' })
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url))
  t.mock.method(globalThis, 'setTimeout', run => run())
  await download(source, 'svg')
  await download(source, 'png')
  assert.deepEqual(links, [['blob:source', 'mermaid.svg'], ['blob:png', 'mermaid.png']])
  assert.deepEqual(revoked, ['blob:png'])
  canvas.toBlob = done => done(null)
  await assert.rejects(download(source, 'png'), /PNG encoding failed/)
  assert.equal(canvas.width, 0)
  assert.equal(canvas.height, 0)
  assert.equal(links.length, 2)
})
}

// ---- 合并自 scripts/test-mermaid-settings.mjs ----
{
const source = buildSync({
  entryPoints: [fileURLToPath(new URL('../packages/gen-ui-silicon-based/src/settings.js', import.meta.url))],
  bundle: true, write: false, format: 'iife', globalName: 'settings',
  external: ['react'], loader: { '.css': 'text' },
}).outputFiles[0].text
const name = 'gen-ui-silicon-based'
const key = 'dsh.silicon-based.gen-ui.settings'
const defaults = { view: 'diagram', theme: 'auto', fit: true, toolbar: true, preview: true, model: null }

function fixture(raw, { boot = false, fetch } = {}) {
  const handlers = new Set()
  let current = raw
  const writes = []
  const reads = []
  const storage = {
    get raw() { return current },
    set raw(value) { current = value },
    getItem(id) {
      assert.equal(id, key)
      reads.push(id)
      return current ?? null
    },
    setItem(id, value) {
      assert.equal(id, key)
      writes.push(value)
      current = value
    },
    removeItem() { assert.fail('preferences are never deleted') },
  }
  const window = {
    localStorage: storage,
    addEventListener(type, fn) { assert.equal(type, 'storage'); handlers.add(fn) },
    removeEventListener(type, fn) { assert.equal(type, 'storage'); handlers.delete(fn) },
  }
  if (boot) window.__DSH_BOOT__ = true
  let subscribe
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore(connect, read) { subscribe = connect; return read() },
  }
  const sandbox = { window, require: () => react }
  if (fetch) sandbox.fetch = fetch
  const api = vm.runInNewContext(`${source}\nsettings`, sandbox)
  const sections = createPanelRegistry()
  let language = 'zh'
  function mount() {
    let remove
    api.registerSettings({
      configForms: { get(id) { assert.equal(id, name); return {} } },
      locale: { bind(id) { assert.equal(id, name); return k => api.settingsLocales[language][k] } },
      inject([service], apply) {
        assert.equal(service, 'siliconSettings')
        apply({
          siliconSettings: {
            registerTab: sections.register,
            registerGeneralSection() { assert.fail('生成式 UI 应注册独立标签页') },
          },
          effect(run) { remove = run() },
        })
      },
    }, name)
    return remove
  }
  function controls(locale = 'zh') {
    language = locale
    const { rows, store } = sections.getSnapshot()[0]
    return rows.map(row => ({ label: row.label(), value: store.getSnapshot()[row.field], onChange: row.onChange }))
  }
  return {
    ...api, controls, mount, sections, handlers, storage, writes, reads,
    subscribe: fn => subscribe(fn),
    change(id, value) {
      if (id === null) current = undefined
      else if (id === key) current = value
      for (const handler of handlers) handler({ key: id, storageArea: storage })
    },
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 5))

function hostFiles(initial = {}) {
  const files = new Map(Object.entries(initial))
  const revisions = new Map([...files.keys()].map(id => [id, 1]))
  const requests = []
  return {
    files, revisions, requests,
    fetch: async (url, init) => {
      if (!init) {
        const id = new URL(url, 'http://localhost').searchParams.get('id')
        requests.push(['GET', id])
        const data = files.get(id)
        return { ok: true, json: async () => ({ ok: true, id, data: data ?? {}, revision: revisions.get(id) ?? 0, absent: data === undefined }) }
      }
      const body = JSON.parse(init.body)
      requests.push(['POST', body.id])
      const revision = revisions.get(body.id) ?? 0
      if (body.revision !== revision) return { ok: false, json: async () => ({ ok: false, code: 'conflict' }) }
      files.set(body.id, body.data)
      revisions.set(body.id, revision + 1)
      return { ok: true, json: async () => ({ ok: true, revision: revision + 1 }) }
    },
  }
}

test('Mermaid 独立运行时提供稳定默认值，对损坏和部分无效的偏好逐项回退', () => {
  for (const raw of [undefined, '{', 'null', 'false', '[]']) {
    const { useSettings } = fixture(raw)
    assert.deepEqual({ ...useSettings() }, defaults)
    assert.equal(useSettings(), useSettings())
  }
  const { useSettings } = fixture(JSON.stringify({
    view: 'other', theme: 'dark', fit: 0, toolbar: 'false', preview: false, unknown: 'ignore',
    model: 'provider-a/model-b',
  }))
  assert.deepEqual({ ...useSettings() }, { ...defaults, theme: 'dark', preview: false })
  const routed = fixture(JSON.stringify({ model: { provider: 'provider-a', model: 'model-b' } }))
  assert.deepEqual(JSON.parse(JSON.stringify(routed.useSettings())), { ...defaults, model: { provider: 'provider-a', model: 'model-b' } })
  for (const model of [{ provider: 'provider-a' }, { model: 'model-b' }, { provider: '', model: 'x' }, [], 7]) {
    const broken = fixture(JSON.stringify({ model }))
    assert.deepEqual({ ...broken.useSettings() }, defaults)
  }
})

test('独立标签页六项设置支持双语，更新可持久化并同步给图表，卸载清理注册', () => {
  const f = fixture()
  const remove = f.mount()
  const [section] = f.sections.getSnapshot()
  assert.equal(section.id, name)
  assert.equal(section.title(), '生成式 UI')
  assert.deepEqual(section.switches.map(switchRow => switchRow.field), ['enabled'])
  assert.equal(section.switches[0].label(), 'OpenUI 自动排版')
  f.controls('en')
  assert.equal(section.switches[0].label(), 'OpenUI automatic layout')
  f.controls('zh')
  assert.deepEqual(Object.keys(f.settingsLocales.zh).sort(), Object.keys(f.settingsLocales.en).sort())
  for (const locale of ['zh', 'en']) {
    assert.deepEqual(f.controls(locale).map(row => row.label),
      Object.keys(defaults).map(field => f.settingsLocales[locale][`settings.${field}`]))
  }
  f.controls('zh')
  const modelRow = section.rows.find(row => row.field === 'model')
  assert.equal(modelRow.control, 'model')
  assert.equal(modelRow.options, undefined)
  assert.equal(modelRow.hint(), f.settingsLocales.zh['settings.modelHint'])
  assert.equal(section.rows.find(row => row.field === 'theme').hint, undefined)
  const changes = []
  const stop = section.store.subscribe(() => changes.push(f.useSettings()))
  const [view, theme, fit, toolbar, preview, model] = f.controls()
  view.onChange('source')
  theme.onChange('light')
  for (const toggle of [fit, toolbar, preview]) toggle.onChange(!toggle.value)
  model.onChange({ provider: 'provider-a', model: 'model-b' })
  assert.equal(changes.length, 6)
  model.onChange('invalid')
  assert.equal(changes.length, 6)
  const expected = {
    view: 'source', theme: 'light', fit: false, toolbar: false, preview: false, model: { provider: 'provider-a', model: 'model-b' },
  }
  assert.deepEqual(JSON.parse(f.storage.raw), expected)
  assert.deepEqual(JSON.parse(JSON.stringify(fixture(f.storage.raw).useSettings())), expected)
  assert.deepEqual(JSON.parse(JSON.stringify(f.controls().map(row => row.value))), Object.values(expected))
  model.onChange(null)
  assert.deepEqual(JSON.parse(f.storage.raw), { ...expected, model: null })
  stop()
  remove()
  assert.deepEqual(f.sections.getSnapshot(), [])
})

test('多图共用单个 storage 监听器，其他窗口更改或清空后刷新快照', () => {
  const f = fixture()
  const initial = f.useSettings()
  let count = 0
  const first = f.subscribe(() => count++)
  const second = f.subscribe(() => count++)
  assert.equal(f.handlers.size, 1)
  f.change('other', '{"fit":false}')
  assert.equal(f.useSettings(), initial)
  f.change(key, '{"fit":false}')
  assert.equal(f.useSettings().fit, false)
  f.change(key, '{"fit":false}')
  assert.equal(count, 2)
  first()
  f.change(null, null)
  assert.equal(count, 3)
  assert.deepEqual({ ...f.useSettings() }, defaults)
  second()
  assert.equal(f.handlers.size, 0)
  f.storage.raw = '{"view":"source"}'
  assert.equal(f.useSettings().view, 'source')
})

test('存储拒绝读写时保留内存偏好，恢复后下一次更新保存完整状态', () => {
  const f = fixture()
  const { getItem, setItem } = f.storage
  f.storage.getItem = f.storage.setItem = () => { throw new Error('blocked') }
  f.mount()
  f.controls()[2].onChange(false)
  Object.assign(f.storage, { getItem, setItem })
  assert.equal(f.useSettings().fit, false)
  f.controls()[4].onChange(false)
  assert.deepEqual(JSON.parse(f.storage.raw), { ...defaults, fit: false, preview: false })
})

test('Host 偏好：启动时读取 Host 文件并覆盖本地缓存，默认不种子，更改写穿透', async () => {
  const host = hostFiles({
    [name]: { view: 'source', theme: 'light', fit: false, toolbar: false, preview: false },
  })
  const f = fixture(JSON.stringify({ view: 'diagram', theme: 'dark' }), { boot: true, fetch: host.fetch })
  await flush()
  assert.deepEqual({ ...f.useSettings() }, { ...defaults, view: 'source', theme: 'light', fit: false, toolbar: false, preview: false })
  assert.deepEqual(host.requests, [['GET', name]])
  assert.deepEqual(JSON.parse(f.storage.raw), { ...defaults, view: 'source', theme: 'light', fit: false, toolbar: false, preview: false })
  f.mount()
  f.controls()[2].onChange(true)
  await flush()
  assert.deepEqual(host.requests, [['GET', name], ['POST', name]])
  assert.deepEqual(host.files.get(name), { ...defaults, view: 'source', theme: 'light', toolbar: false, preview: false })

  const empty = hostFiles()
  const g = fixture(undefined, { boot: true, fetch: empty.fetch })
  await flush()
  assert.deepEqual({ ...g.useSettings() }, defaults)
  assert.deepEqual(empty.requests, [['GET', name]])
  assert.equal(empty.files.has(name), false)
  assert.equal(g.storage.raw, undefined)
})
}
