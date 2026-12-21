/**
 * Loads each package's Client half in an isolated VM and verifies that it
 * registers only its own slots and menu actions, using the runtime's React.
 * Run: node scripts/test-clients.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { clientRequire } from '../primitives-stub.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const failures = []
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail === undefined ? '' : ` — ${detail}`}`)
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${condition ? '' : `  (${detail})`}`)
}

const cases = [
  {
    dir: 'subagents-silicon-based', name: 'subagents-silicon-based',
    slots: ['main', 'sidebar.panellist'], menus: 0,
  },
  {
    dir: 'prompt-optimizer-silicon-based', name: 'prompt-optimizer-silicon-based',
    slots: ['conversation.input.activity'], menus: 0,
  },
  {
    dir: 'composer-predict-silicon-based', name: 'composer-predict-silicon-based',
    slots: ['conversation.input.dock'], menus: 0,
  },
  {
    dir: 'rewind-silicon-based', name: 'rewind-silicon-based',
    slots: ['conversation.chat.user-actions', 'conversation.chat.assistant-actions', 'shell.overlay'],
    menus: 0,
  },
  {
    dir: 'mermaid-silicon-based',
    name: 'mermaid-silicon-based',
    slots: ['conversation.chat.markdown.fence'],
    menus: 0,
  },
  {
    dir: 'settings-silicon-based',
    name: 'settings-silicon-based',
    slots: ['main', 'settings.section', 'settings.section.icon', 'sidebar.panellist'],
    menus: 0,
  },
  {
    dir: 'delete-session-silicon-based',
    name: 'delete-session-silicon-based',
    slots: ['contextMenu.icon', 'shell.overlay'],
    menus: 1,
  },
  {
    dir: 'model-picker-silicon-based',
    name: 'model-picker-silicon-based',
    slots: ['conversation.input.model'],
    menus: 0,
  },
  {
    dir: 'composer-effects-silicon-based',
    name: 'composer-effects-silicon-based',
    slots: ['conversation.input.overlay', 'conversation.input.dock'],
    menus: 0,
  },
]

for (const expected of cases) {
  const source = fs.readFileSync(path.join(ROOT, 'packages', expected.dir, 'client.js'), 'utf8')
  let definition
  const context = vm.createContext({ window: { __ModuleLoader__: { load(value) { definition = value } } } })
  try {
    new vm.Script(source, { filename: `${expected.dir}/client.js` }).runInContext(context)
  } catch (error) {
    check(`${expected.dir}: Client 可加载`, false, error.message)
    continue
  }

  check(`${expected.dir}: 模块 id 是包名`, definition?.id === expected.name, definition?.id)
  let mod
  const react = { createElement: (type, props, ...children) => ({ type, props, children }) }
  try {
    mod = definition.factory(id => clientRequire(react, id))
  } catch (error) {
    check(`${expected.dir}: factory 可执行`, false, error.message)
    continue
  }

  check(`${expected.dir}: Client 导出插件`, typeof mod?.apply === 'function')
  const slots = []
  const menuIds = []
  const locales = []
  const ctx = {
    locale: {
      register(namespace, dictionaries) {
        locales.push(namespace)
        if (namespace === 'subagents-silicon-based') {
          check('子智能体入口中英文名称正确', dictionaries.zh.title === '子智能体' && dictionaries.en.title === 'Subagents')
        }
        return () => {}
      },
      bind: () => (key) => key,
    },
    effect(fn) { return fn() },
    on() { return () => {} },
    inject() {}, // No optional services in the standalone case.
    provide(key, service) {
      check('配置页提供插件注册服务',
        key === 'siliconSettings'
        && typeof service.registerTab === 'function'
        && typeof service.registerGeneralSection === 'function')
    },
    slots: {
      inject(_slot, fn) { return fn() },
      register(options, component) {
        slots.push(options.name)
        if (expected.name === 'subagents-silicon-based') {
          if (options.name === 'sidebar.panellist') {
            check('子智能体排在插件和自动化任务之间', options.id === expected.name
              && options.order > 0 && options.order < 10 && options.label() === 'title')
            const icon = component({ size: 16 })
            check('侧栏使用内嵌 SVG 并遵循宿主尺寸', icon.type === 'img' && icon.props.src.startsWith('data:image/svg+xml')
              && icon.props.width === 16 && icon.props.height === 16 && icon.props.alt === '')
          } else if (options.name === 'main') {
            check('子智能体入口对应独立的本地化面板', options.key === expected.name && options.locale === expected.name)
            const page = component({ t: ctx.locale.bind(expected.name), useMobile: () => true })
            check('子智能体面板渲染移植的设置页', typeof page.type === 'function')
          }
        }
        if (expected.name === 'settings-silicon-based') {
          if (options.name === 'sidebar.panellist') {
            check('DSH 硅基配置入口位于子智能体之后', options.id === expected.name
              && options.order === 6 && options.label() === 'title')
            const icon = component({ size: 16, active: false })
            check('配置侧栏使用插件图标', icon.type === 'img' && icon.props.src.startsWith('data:image/svg+xml')
              && icon.props.width === 16 && icon.props.height === 16 && icon.props.alt === '')
          } else if (options.name === 'main') {
            check('DSH 硅基配置有主面板入口', options.key === expected.name && options.locale === expected.name)
            const page = component({
              t: ctx.locale.bind(expected.name), useMediaQuery: () => false,
              useDocumentPortal: () => 'portal', useDocumentViewport: () => ({ width: 1024, height: 768 }),
              useMobile: () => false,
            })
            const view = page.type(page.props)
            check('配置主面板复用同一设置页', view.type === 'div' && view.props.className === 'sbc-main')
          }
        }
        if (expected.name === 'mermaid-silicon-based') {
          check('Mermaid 仅处理 mermaid 语言', options.key === 'mermaid' && options.id === expected.name)
          const children = {}
          const props = { code: 'graph LR\nA-->B', children }
          check('流式输出和空图保留原生代码块', component({ ...props, streaming: true }) === children
            && component({ ...props, code: '  ' }) === children)
          const settled = component(props)
          check('完整图表传递原始代码和回退组件', typeof settled.type === 'function'
            && settled.props.code === props.code && settled.props.children === children)
        }
        return () => {}
      },
    },
    contextMenus: { register(config) { menuIds.push(config.id); return () => {} } },
    get: () => undefined,
    modelDirectories: { directoryFor() { throw new Error('not called during registration') } },
    configForms: {
      get(id) {
        const namespaces = expected.name === 'subagents-silicon-based'
          ? ['subagent', 'subagent-model-selection-settings'] : [expected.name]
        check('配置页面使用预期的设置命名空间', namespaces.includes(id), id)
        return {
          getSnapshot: () => ({ status: 'ready', writable: true, revision: 1, value: {} }),
          subscribe: () => () => {},
          mutate: async () => true,
        }
      },
    },
    remote: {
      $on: () => () => {},
      models: { catalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) },
    },
  }
  try {
    mod.apply(ctx)
  } catch (error) {
    check(`${expected.dir}: Client apply 可执行`, false, error.message)
    continue
  }

  check(`${expected.dir}: 只注册自己的槽位`,
    JSON.stringify([...slots].sort()) === JSON.stringify([...expected.slots].sort()), JSON.stringify(slots))
  check(`${expected.dir}: 菜单注册数量正确`, menuIds.length === expected.menus, String(menuIds.length))
  check(`${expected.dir}: locale 命名空间用包名`, locales.includes(expected.name), JSON.stringify(locales))
}

console.log('')
if (failures.length === 0) {
  console.log('全部通过')
  process.exit(0)
}
console.log(`${failures.length} 项失败:`)
for (const failure of failures) console.log('  - ' + failure)
process.exit(1)
