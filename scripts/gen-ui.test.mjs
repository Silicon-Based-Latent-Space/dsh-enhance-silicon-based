import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { build, buildSync } from 'esbuild'
import { createParser } from '@openuidev/react-lang'
import { componentGroups as officialGroups, library as officialLibrary } from '@openuidev/intelligent-ui-library'
import { createBundleOptions } from '../build-clients.mjs'
import {
  GEN_UI_ARTIFACT_FILES,
  GEN_UI_PACKAGE_DIR,
  checkOpenUiArtifacts,
  writeOpenUiArtifacts,
} from './gen-ui-build.mjs'
import { OPENUI_ADAPTATION_BY_NAME, OPENUI_ADAPTATIONS } from '../packages/gen-ui-silicon-based/src/openui/adaptation.js'
import {
  OPENUI_BASELINE,
  OPENUI_COMPONENT_GROUPS,
  OPENUI_COMPONENT_NAMES,
  openUiComponents,
} from '../packages/gen-ui-silicon-based/src/openui/catalog.js'
import { configureOpenUiRenderers, getOpenUiRenderers } from '../packages/gen-ui-silicon-based/src/openui/components.js'
import { openUiLibrary } from '../packages/gen-ui-silicon-based/src/openui/library.js'
import { PRIMITIVES_ID, primitivesStub } from './primitives-stub.mjs'
import { OPENUI_LIMITS, OPENUI_SECURITY_POLICY } from '../packages/gen-ui-silicon-based/src/openui/limits.js'
import {
  OPENUI_DSH_INLINE_SECTION,
  OPENUI_EXAMPLE_PROGRAMS,
  OPENUI_PREAMBLE,
  generateOpenUiPrompt,
} from '../packages/gen-ui-silicon-based/src/openui/prompt.js'

const packageUrl = new URL('../packages/gen-ui-silicon-based/', import.meta.url)
const generatedSpecPath = new URL(GEN_UI_ARTIFACT_FILES.spec, packageUrl)
const generatedPromptPath = new URL(GEN_UI_ARTIFACT_FILES.prompt, packageUrl)
const generatorPath = fileURLToPath(new URL('./gen-ui-build.mjs', import.meta.url))

const officialSpec = officialLibrary.toSpec()
const ourSpec = openUiLibrary.toSpec()
const officialNames = Object.keys(officialSpec.components)
const officialGroupByName = new Map(officialGroups.flatMap((group) => group.components.map((name) => [name, group.name])))

// The renderer registry imports the official controls and CSS, so like the
// Client bundle it is loaded through esbuild with the primitives test double.
const requireFromTest = createRequire(import.meta.url)
const renderersModule = { exports: {} }
vm.runInNewContext(buildSync({
  absWorkingDir: GEN_UI_PACKAGE_DIR,
  stdin: {
    contents: `export * from './src/openui/renderers.js'\nexport { configureOpenUiRenderers } from './src/openui/components.js'`,
    resolveDir: GEN_UI_PACKAGE_DIR,
    loader: 'js',
  },
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  external: [
    'react', 'react/jsx-runtime', '@openuidev/react-lang', 'zod/v4', '@deepseek-ai/dsh-client-ui-primitives/client',
    'marked', 'dompurify', 'katex', '@antv/g2', '@antv/g-svg',
  ],
  loader: { '.css': 'text' },
  logLevel: 'silent',
}).outputFiles[0].text, {
  module: renderersModule,
  exports: renderersModule.exports,
  require: id => (id === PRIMITIVES_ID ? primitivesStub : requireFromTest(id)),
  console,
  setTimeout,
  clearTimeout,
  window: undefined,
})
const { OPENUI_IMPLEMENTED_COMPONENTS, openUiRenderers } = renderersModule.exports
configureOpenUiRenderers(openUiRenderers)

const generatedPrompt = readFileSync(generatedPromptPath, 'utf8')
const generatedSpecText = readFileSync(generatedSpecPath, 'utf8')

const COMPONENT_TEST_INDEX = new Map(OPENUI_COMPONENT_NAMES.map((name) => [name, `component contract: ${name}`]))
const IMPLEMENTED_SET = new Set(OPENUI_IMPLEMENTED_COMPONENTS)

function derefSchema(schema, defs, seen = new Set()) {
  if (Array.isArray(schema)) return schema.map((item) => derefSchema(item, defs, seen))
  if (!schema || typeof schema !== 'object') return schema
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/$defs/')) {
    const name = schema.$ref.slice('#/$defs/'.length)
    if (seen.has(name)) return { $ref: schema.$ref }
    const next = new Set(seen)
    next.add(name)
    return derefSchema(defs[name], defs, next)
  }
  const out = {}
  for (const [key, value] of Object.entries(schema)) out[key] = derefSchema(value, defs, seen)
  return out
}

test('测试索引与官方 52 组件清单一一对应', () => {
  assert.equal(OPENUI_BASELINE.package, '@openuidev/intelligent-ui-library')
  assert.equal(OPENUI_BASELINE.version, '0.0.6')
  assert.equal(OPENUI_BASELINE.componentCount, 52)
  assert.equal(OPENUI_BASELINE.root, 'Col')
  assert.equal(COMPONENT_TEST_INDEX.size, 52)
  assert.deepEqual([...COMPONENT_TEST_INDEX.keys()], officialNames)
  assert.deepEqual([...COMPONENT_TEST_INDEX.keys()], [...OPENUI_COMPONENT_NAMES])
})

test('官方 52 组件、分组、签名与 props 契约一致', () => {
  assert.equal(openUiLibrary.root, 'Col')
  assert.deepEqual(Object.keys(ourSpec.components), officialNames)
  assert.equal(Object.keys(ourSpec.components).length, 52)
  assert.equal(new Set(Object.keys(ourSpec.components)).size, 52)
  assert.deepEqual(openUiComponents.map((entry) => entry.name), officialNames)
  assert.deepEqual(
    OPENUI_COMPONENT_GROUPS.map((group) => ({ name: group.name, components: [...group.components] })),
    officialGroups.map((group) => ({ name: group.name, components: [...group.components] })),
  )
  assert.equal(OPENUI_COMPONENT_GROUPS.reduce((sum, group) => sum + group.components.length, 0), 52)
  assert.deepEqual(OPENUI_COMPONENT_GROUPS.map((group) => group.components.length), [9, 12, 13, 5, 2, 11])

  const ourDefs = ourSpec.schema.$defs
  const officialDefs = officialSpec.schema.$defs
  for (const name of officialNames) {
    const ours = ourSpec.components[name]
    const official = officialSpec.components[name]
    assert.equal(ours.signature, official.signature, `${name} signature`)
    assert.deepEqual(Object.keys(ourDefs[name].properties), Object.keys(officialDefs[name].properties), `${name} props order`)
    assert.deepEqual(ourDefs[name].required, officialDefs[name].required, `${name} required props`)
    if (ours.description !== official.description) {
      assert.ok(OPENUI_ADAPTATION_BY_NAME[name]?.descriptionChange, `${name} description difference must be documented`)
    }
  }
})

test('安全收紧的 props 差异全部在适配表中声明', () => {
  const ourDefs = ourSpec.schema.$defs
  const officialDefs = officialSpec.schema.$defs
  for (const name of officialNames) {
    const adaptation = OPENUI_ADAPTATION_BY_NAME[name]
    const declared = new Set((adaptation?.propChanges ?? []).map((change) => change.prop))
    for (const prop of Object.keys(officialDefs[name].properties ?? {})) {
      const ours = derefSchema(ourDefs[name].properties?.[prop], ourDefs)
      const official = derefSchema(officialDefs[name].properties?.[prop], officialDefs)
      if (JSON.stringify(ours) === JSON.stringify(official)) continue
      assert.ok(declared.has(prop), `${name}.${prop} tightened without adaptation table entry`)
      const change = adaptation.propChanges.find((entry) => entry.prop === prop)
      assert.ok(change.change.length > 0 && change.reason.length > 0, `${name}.${prop} change needs reason`)
    }
  }
})

test('安全限制在实际 Zod 契约中生效', () => {
  const parse = (componentName, value) => openUiLibrary.components[componentName].props.safeParse(value)

  assert.equal(parse('Col', { children: [] }).success, true)
  assert.equal(parse('Col', { children: [], extra: true }).success, false)
  assert.equal(parse('Col', { children: [], background: '#fff' }).success, false)
  assert.equal(parse('Box', { background: 'ink', width: '50%' }).success, true)
  assert.equal(parse('Box', { background: '#fff' }).success, false)
  assert.equal(parse('Box', { width: 'calc(100% - 10px)' }).success, false)
  assert.equal(parse('Box', { radius: 65 }).success, false)
  assert.equal(parse('Grid', { children: [], columns: 13 }).success, false)
  assert.equal(parse('Link', { text: 'ok', url: 'https://example.com' }).success, true)
  assert.equal(parse('Link', { text: 'bad', url: 'javascript:alert(1)' }).success, false)
  assert.equal(parse('Image', { src: 'https://example.com/a.png', alt: 'a', aspectRatio: 1.5 }).success, true)
  assert.equal(parse('Image', { src: 'https://example.com/a.png', alt: 'a', aspectRatio: 6 }).success, false)
  assert.equal(parse('Image', { src: 'http://example.com/a.png', alt: 'a' }).success, false)
  assert.equal(parse('YouTube', { video: 'dQw4w9WgXcQ' }).success, true)
  assert.equal(parse('YouTube', { video: 'https://youtu.be/dQw4w9WgXcQ' }).success, true)
  assert.equal(parse('YouTube', { video: 'javascript:alert(1)' }).success, false)
  assert.equal(parse('Table', { columns: ['a'], rows: [['x']] }).success, true)
  assert.equal(parse('Table', { columns: Array.from({ length: 13 }, (_, i) => `c${i}`), rows: [] }).success, false)
  assert.equal(parse('Table', { columns: ['a'], rows: Array.from({ length: 101 }, () => ['x']) }).success, false)
  assert.equal(parse('Chart', { type: 'bar', data: [{ x: 'a', y: 1 }] }).success, true)
  assert.equal(parse('Chart', { type: 'radar', data: [{ x: 'a', y: 1 }] }).success, false)
  assert.equal(parse('Chart', { type: 'bar', data: Array.from({ length: 1001 }, () => ({ x: 'a', y: 1 })) }).success, false)
  assert.equal(parse('HtmlView', { html: '<div>ok</div>', height: 200 }).success, true)
  assert.equal(parse('HtmlView', { html: '<div>ok</div>', height: 20 }).success, false)
  assert.equal(parse('Svg', { children: [], viewBox: '0 0 240 160' }).success, true)
  assert.equal(parse('Svg', { children: [], viewBox: '0 0 0 160' }).success, false)
  assert.equal(parse('Path', { d: 'M0 0 L10 10' }).success, true)
  assert.equal(parse('Path', { d: '<script>alert(1)</script>' }).success, false)
  assert.equal(parse('Polyline', { points: '0,0 10,5 20,0' }).success, true)
  assert.equal(parse('Polyline', { points: '"><script>' }).success, false)
  assert.equal(parse('G', { children: [], transform: 'rotate(30 50 50)' }).success, true)
  assert.equal(parse('G', { children: [], transform: 'rotate(30 50 50) url(javascript:alert(1))' }).success, false)
  assert.equal(parse('Timer', { seconds: 10 }).success, true)
  assert.equal(parse('Timer', { seconds: -1 }).success, false)
  assert.equal(parse('Input', { value: 'x', rules: { pattern: '^(a+)+$' } }).success, false)
  assert.equal(parse('Input', { value: 'x', rules: { pattern: '^a+$' } }).success, true)
  assert.equal(parse('DatePicker', { value: '2026-12-21', min: '2026-12-31' }).success, true)
  assert.equal(parse('DatePicker', { value: '2026-12-21', min: 'tomorrow' }).success, false)
})

test('适配表与安全限制表完整且机器可读', () => {
  assert.equal(OPENUI_ADAPTATIONS.length, 52)
  assert.equal(new Set(OPENUI_ADAPTATIONS.map((entry) => entry.name)).size, 52)
  assert.deepEqual(OPENUI_ADAPTATIONS.map((entry) => entry.name).sort(), [...officialNames].sort())
  assert.equal(OPENUI_IMPLEMENTED_COMPONENTS.length, 52)
  assert.deepEqual([...OPENUI_IMPLEMENTED_COMPONENTS].sort(), [...officialNames].sort())
  assert.equal(IMPLEMENTED_SET.size, 52)
  for (const entry of OPENUI_ADAPTATIONS) {
    assert.equal(entry.group, officialGroupByName.get(entry.name), `${entry.name} group`)
    assert.equal(entry.status, IMPLEMENTED_SET.has(entry.name) ? 'implemented' : 'stub', `${entry.name} status`)
    assert.equal(typeof entry.target, 'string')
    assert.ok(entry.target.length > 0, `${entry.name} target`)
    assert.equal(typeof entry.behavior, 'string')
    assert.ok(entry.behavior.length > 0, `${entry.name} behavior`)
    assert.ok(Array.isArray(entry.security) && entry.security.length > 0, `${entry.name} security`)
    assert.ok(entry.security.every((item) => typeof item === 'string' && item.length > 0), `${entry.name} security strings`)
    assert.ok(Array.isArray(entry.propChanges), `${entry.name} propChanges`)
    for (const change of entry.propChanges) {
      assert.ok(change.prop && change.change && change.reason, `${entry.name} prop change fields`)
    }
  }
  assert.equal(OPENUI_ADAPTATION_BY_NAME.HtmlView.status, 'implemented')
  assert.equal(OPENUI_ADAPTATION_BY_NAME.Link.status, 'implemented')
  assert.equal(OPENUI_ADAPTATION_BY_NAME.Badge.status, 'implemented')
  assert.equal(OPENUI_ADAPTATION_BY_NAME.Col.status, 'implemented')
  assert.equal(OPENUI_ADAPTATION_BY_NAME.Quote.status, 'implemented')
  assert.match(OPENUI_ADAPTATION_BY_NAME.HtmlView.behavior, /sandboxed iframe/i)
  assert.match(OPENUI_ADAPTATION_BY_NAME.Image.behavior, /explicit user click/i)
  assert.match(OPENUI_ADAPTATION_BY_NAME.YouTube.behavior, /explicit user click/i)
  assert.match(OPENUI_ADAPTATION_BY_NAME.Button.target, /ui-primitives Button/)

  const policyIds = OPENUI_SECURITY_POLICY.map((policy) => policy.id)
  assert.equal(new Set(policyIds).size, policyIds.length)
  for (const id of [
    'untrusted-model-output', 'local-state-only', 'action-whitelist',
    'external-media-click-to-load', 'svg-static-sanitize', 'htmlview-sandbox',
    'chart-controlled-data', 'resource-limits',
  ]) assert.ok(policyIds.includes(id), `missing policy ${id}`)
  assert.ok(OPENUI_SECURITY_POLICY.every((policy) => policy.requirement.length > 0))

  assert.equal(OPENUI_LIMITS.sourceChars, 128 * 1024)
  assert.equal(OPENUI_LIMITS.components, 200)
  assert.equal(OPENUI_LIMITS.depth, 8)
  assert.equal(OPENUI_LIMITS.tableRows, 100)
  assert.equal(OPENUI_LIMITS.tableColumns, 12)
  assert.equal(OPENUI_LIMITS.chartPoints, 1000)
  assert.deepEqual([...OPENUI_LIMITS.allowedActionSteps], ['@Set', '@Reset', '@ToAssistant', '@OpenUrl'])
  assert.deepEqual([...OPENUI_LIMITS.forbiddenActionSteps], ['@Run'])
  assert.deepEqual([...OPENUI_LIMITS.allowedUrlSchemes], ['https:', 'http:'])
})

test('模块级 Client library 单实例稳定', async () => {
  const loadedAgain = await import(new URL('../packages/gen-ui-silicon-based/src/openui/library.js', import.meta.url).href)
  assert.equal(loadedAgain.openUiLibrary, openUiLibrary)
  assert.equal(openUiLibrary.components.Col, loadedAgain.openUiLibrary.components.Col)
  assert.equal(Object.keys(openUiLibrary.components).length, 52)
  assert.deepEqual(openUiLibrary.toSpec(), openUiLibrary.toSpec())
  assert.equal(Object.keys(openUiLibrary.components).length, 52)
})

test('生成物与同源 spec/prompt 一致且可复现', () => {
  const rendered = {
    spec: readFileSync(generatedSpecPath, 'utf8'),
    prompt: readFileSync(generatedPromptPath, 'utf8'),
  }
  const artifacts = { spec: generatedSpecText, prompt: generatedPrompt }
  assert.equal(rendered.spec, artifacts.spec)
  assert.equal(rendered.prompt, artifacts.prompt)
  assert.ok(!artifacts.spec.includes('\r'))
  assert.ok(!artifacts.prompt.includes('\r'))
  assert.ok(artifacts.spec.endsWith('\n'))
  assert.ok(artifacts.prompt.endsWith('\n'))
  assert.equal(checkOpenUiArtifacts().ok, true)

  const spec = JSON.parse(artifacts.spec)
  assert.equal(spec.root, 'Col')
  assert.equal(Object.keys(spec.components).length, 52)
  assert.deepEqual(spec.componentGroups.map((group) => ({ name: group.name, components: [...group.components] })),
    officialGroups.map((group) => ({ name: group.name, components: [...group.components] })))
  let networkCalls = 0
  const originalFetch = globalThis.fetch
  const previousDisabled = process.env.OPENUI_TELEMETRY_DISABLED
  process.env.OPENUI_TELEMETRY_DISABLED = '1'
  globalThis.fetch = () => { networkCalls += 1; throw new Error('generation must not use the network') }
  try {
    assert.equal(artifacts.prompt, generateOpenUiPrompt(openUiLibrary))
  } finally {
    globalThis.fetch = originalFetch
    if (previousDisabled === undefined) delete process.env.OPENUI_TELEMETRY_DISABLED
    else process.env.OPENUI_TELEMETRY_DISABLED = previousDisabled
  }
  assert.equal(networkCalls, 0)
  assert.ok(artifacts.prompt.startsWith(OPENUI_PREAMBLE))
  assert.ok(artifacts.prompt.includes(OPENUI_DSH_INLINE_SECTION.trimEnd()))
})

test('prompt 混排、围栏与禁用能力符合 DSH 规则', () => {
  const prompt = generatedPrompt
  for (const banned of [
    '```openui-lang', '## Inline Mode', '## Edit Mode', '## Query', '## Mutation',
    'Query(', 'Mutation(', '@Run', 'Your ENTIRE response must be valid openui-lang code',
  ]) {
    assert.ok(!prompt.includes(banned), `prompt must not include ${JSON.stringify(banned)}`)
  }
  assert.equal(/\b(?:Query|Mutation)\b/.test(prompt), false)
  for (const required of [
    '```openui', '```mermaid', 'DSH Inline Output', '## Built-in Functions', '## Action',
    'Markdown', 'Mermaid', 'Never fabricate', 'user requested a specific output format',
    '$binding', '@Set', '@Reset', '@ToAssistant', '@OpenUrl', 'static HTML/CSS',
    'explicit user-clicked http(s) URL', 'fills the input draft',
  ]) {
    assert.ok(prompt.includes(required), `prompt missing ${JSON.stringify(required)}`)
  }
  for (const group of officialGroups) {
    assert.ok(prompt.includes(`### ${group.name}`), `prompt missing group ${group.name}`)
    for (const name of group.components) {
      assert.ok(prompt.includes(ourSpec.components[name].signature), `prompt missing signature ${name}`)
    }
  }

  const parser = createParser(openUiLibrary.toJSONSchema())
  for (const example of OPENUI_EXAMPLE_PROGRAMS) {
    const result = parser.parse(example.code)
    assert.equal(result.root?.typeName, 'Col', `${example.title} root`)
    assert.deepEqual(result.meta.errors ?? [], [], `${example.title} errors`)
  }
})

test('Host 入口不依赖 React 或 OpenUI Client', async () => {
  const hostPath = fileURLToPath(new URL('../packages/gen-ui-silicon-based/index.js', import.meta.url))
  const hostSources = ['index.js', 'host/config.js', 'host/prompt.js']
    .map((file) => readFileSync(new URL(file, packageUrl), 'utf8')).join('\n')
  assert.ok(!/react|@openuidev|src\/openui|openUiLibrary/.test(hostSources), 'Host must not reference React or OpenUI Client code')
  const host = await import(pathToFileURL(hostPath).href)
  assert.equal(typeof host.apply, 'function')

  const clientFiles = [
    'src/openui/catalog.js', 'src/openui/library.js', 'src/openui/prompt.js', 'src/openui/adaptation.js', 'src/openui/limits.js',
  ]
  const clientSources = clientFiles.map((file) => readFileSync(new URL(file, packageUrl), 'utf8')).join('\n')
  const imports = [...clientSources.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
  assert.ok(imports.includes('@openuidev/react-lang'))
  for (const forbiddenImport of [
    '@openuidev/intelligent-ui-library', '@openuidev/react-components', '@openuidev/devtools',
    'lucide-react', 'katex', 'react-dom',
  ]) {
    assert.ok(!imports.includes(forbiddenImport), `Client catalog must not import ${forbiddenImport}`)
  }
  assert.ok(imports.every((specifier) => !specifier.endsWith('.css')), 'Client catalog must not import CSS')
  assert.ok(imports.every((specifier) => specifier.startsWith('./') || ['@openuidev/react-lang', 'zod/v4'].includes(specifier)),
    `unexpected Client import: ${imports.join(', ')}`)

  const manifest = JSON.parse(readFileSync(new URL('package.json', packageUrl), 'utf8'))
  assert.ok(manifest.files.includes('generated/*'))
  assert.equal(manifest.exports['./generated/*'], './generated/*')
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), ['@deepseek-ai/schemastery'])
})

test('gen-ui 生产构建不挂载 DevTools、不注册调试 library、不发起网络', async () => {
  const baseOptions = createBundleOptions(GEN_UI_PACKAGE_DIR, 'gen-ui-silicon-based')
  assert.deepEqual(baseOptions.define, { 'process.env.NODE_ENV': '"production"' })
  assert.equal(baseOptions.minify, true)
  assert.ok(baseOptions.external.includes('react'))
  assert.ok(baseOptions.external.includes('react/jsx-runtime'))
  assert.ok(baseOptions.external.includes('@deepseek-ai/dsh-client-ui-primitives/client'))
  const otherOptions = createBundleOptions(GEN_UI_PACKAGE_DIR, 'subagents-silicon-based')
  assert.equal(otherOptions.minify, undefined)
  assert.equal(otherOptions.define, undefined)

  const result = await build({
    ...baseOptions,
    entryPoints: undefined,
    stdin: {
      contents: `import { openUiLibrary } from './src/openui/library.js'
export default {
  name: 'gen-ui-probe',
  apply() { globalThis.__openUiProbeLibrary = openUiLibrary },
}`,
      resolveDir: GEN_UI_PACKAGE_DIR,
      loader: 'js',
    },
    outfile: undefined,
    write: false,
    metafile: true,
    logLevel: 'silent',
  })
  const code = result.outputFiles[0].text
  const inputs = Object.keys(result.metafile.inputs)
  assert.ok(inputs.some((input) => input.includes('@openuidev/react-lang')))
  for (const forbiddenInput of [
    '@openuidev/intelligent-ui-library', '@openuidev/react-components', '@openuidev/devtools',
    'lucide-react', 'katex', 'node_modules/react/',
  ]) {
    assert.ok(!inputs.some((input) => input.includes(forbiddenInput)), `bundle must not include ${forbiddenInput}`)
  }

  for (const banned of [
    'data-openui-devtools', 'openui.devtools.libraries', 'openui.devtools.autoMount',
    '@openuidev/devtools', 'posthog', 'XMLHttpRequest', 'sendBeacon', 'process.env',
  ]) {
    assert.ok(!code.includes(banned), `production bundle must not contain ${banned}`)
  }
  assert.equal(/fetch\s*\(/.test(code), false)

  let definition
  const networkCalls = []
  const documentCalls = []
  const context = vm.createContext({
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    document: {
      body: { appendChild() { documentCalls.push('appendChild') } },
      createElement() { documentCalls.push('createElement'); return { setAttribute() {} } },
      addEventListener() { documentCalls.push('addEventListener') },
    },
    navigator: { sendBeacon() { networkCalls.push('sendBeacon'); return true } },
    fetch() { networkCalls.push('fetch'); throw new Error('network forbidden') },
    XMLHttpRequest: function XMLHttpRequest() { networkCalls.push('XMLHttpRequest'); throw new Error('network forbidden') },
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
  })
  new vm.Script(code, { filename: 'gen-ui-openui-probe.js' }).runInContext(context)
  assert.ok(definition)

  const required = []
  const requireForProbe = createRequire(import.meta.url)
  const modules = {
    react: requireForProbe('react'),
    'react/jsx-runtime': requireForProbe('react/jsx-runtime'),
  }
  const mod = definition.factory((id) => {
    required.push(id)
    if (!(id in modules)) throw new Error(`Unexpected runtime dependency ${id}`)
    return modules[id]
  })
  mod.apply({})

  assert.equal(mod.name, 'gen-ui-probe')
  assert.ok(required.includes('react'), 'react must stay external')
  assert.ok(required.includes('react/jsx-runtime'), 'react/jsx-runtime must stay external')
  const probeLibrary = context.__openUiProbeLibrary
  assert.ok(probeLibrary)
  assert.equal(Object.keys(probeLibrary.components).length, 52)
  assert.equal(context[Symbol.for('openui.devtools.autoMount')], undefined)
  assert.equal(context[Symbol.for('openui.devtools.libraries')], undefined)
  assert.deepEqual(networkCalls, [])
  assert.deepEqual(documentCalls, [])
})

test('生成物缺失或过期时 --check 非零退出', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'gen-ui-check-'))
  try {
    const write = spawnSync(process.execPath, [generatorPath, '--write', '--dir', tempDir], { encoding: 'utf8' })
    assert.equal(write.status, 0, write.stderr)
    const ok = spawnSync(process.execPath, [generatorPath, '--check', '--dir', tempDir], { encoding: 'utf8' })
    assert.equal(ok.status, 0, ok.stderr)

    const specFile = join(tempDir, GEN_UI_ARTIFACT_FILES.spec)
    const original = readFileSync(specFile, 'utf8')
    writeFileSync(specFile, original.replace('"root": "Col"', '"root": "Row"'))
    const stale = spawnSync(process.execPath, [generatorPath, '--check', '--dir', tempDir], { encoding: 'utf8' })
    assert.notEqual(stale.status, 0)
    assert.match(stale.stderr, /missing or out of date/)

    writeOpenUiArtifacts({ targetDir: tempDir })
    rmSync(join(tempDir, GEN_UI_ARTIFACT_FILES.prompt))
    const missing = spawnSync(process.execPath, [generatorPath, '--check', '--dir', tempDir], { encoding: 'utf8' })
    assert.notEqual(missing.status, 0)
    assert.match(missing.stderr, /missing or out of date/)
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

for (const name of officialNames) {
  test(COMPONENT_TEST_INDEX.get(name), () => {
    const component = openUiLibrary.components[name]
    const adaptation = OPENUI_ADAPTATION_BY_NAME[name]
    const spec = ourSpec.components[name]
    assert.ok(component, `${name} missing from Client library`)
    assert.equal(component.name, name)
    assert.equal(typeof component.component, 'function')
    assert.equal(component.component.displayName, `OpenUi(${name})`)
    const registered = getOpenUiRenderers()
    configureOpenUiRenderers(null)
    assert.throws(() => component.component({}), /has no renderer/, `${name} fails loudly before renderers register`)
    configureOpenUiRenderers({ [name]: () => `${name} rendered` })
    assert.equal(component.component({}), `${name} rendered`, `${name} dispatches to its registered renderer`)
    configureOpenUiRenderers(registered)
    assert.equal(typeof openUiRenderers[name], 'function', `${name} real renderer registered`)
    assert.equal(component.props?._zod?.def?.type, 'object')
    assert.ok(component.description.length > 0)
    assert.ok(adaptation, `${name} missing adaptation`)
    assert.equal(adaptation.group, officialGroupByName.get(name))
    assert.equal(adaptation.status, 'implemented')
    assert.equal(adaptation.propChanges.length >= 0, true)
    assert.equal(spec.signature, officialSpec.components[name].signature)
    assert.ok(generatedPrompt.includes(spec.signature))
    assert.ok(generatedSpecText.includes(`"${name}"`))
    assert.equal(COMPONENT_TEST_INDEX.has(name), true)
  })
}
