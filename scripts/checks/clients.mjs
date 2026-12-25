/**
 * Loads each package's Client half in an isolated VM and verifies that it
 * registers only its own slots and menu actions, using the runtime's React.
 * Run: node scripts/checks/clients.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { clientRequire } from '../primitives-stub.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const failures = []
const pendingChecks = []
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
    slots: ['conversation.input.right', 'plugins.bundle.settings'], menus: 0,
  },
  {
    dir: 'wake-lock-silicon-based', name: 'wake-lock-silicon-based',
    slots: ['conversation.input.right'], menus: 0,
  },
  {
    dir: 'composer-predict-silicon-based', name: 'composer-predict-silicon-based',
    slots: ['conversation.input.dock', 'plugins.bundle.settings'], menus: 0,
  },
  {
    dir: 'rewind-silicon-based', name: 'rewind-silicon-based',
    slots: ['conversation.chat.user-actions', 'conversation.chat.assistant-actions', 'shell.overlay', 'plugins.bundle.settings'],
    menus: 0,
  },
  {
    dir: 'gen-ui-silicon-based',
    name: 'gen-ui-silicon-based',
    slots: ['conversation.chat.markdown.fence', 'conversation.chat.assistant-actions', 'conversation.chat.turnTail', 'plugins.bundle.settings'],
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
    slots: ['conversation.input.model', 'plugins.bundle.settings'],
    menus: 0,
  },
  {
    dir: 'composer-effects-silicon-based',
    name: 'composer-effects-silicon-based',
    slots: ['conversation.input.overlay', 'conversation.input.dock', 'plugins.bundle.config'],
    menus: 0,
  },
  {
    dir: 'notifications-silicon-based',
    name: 'notifications-silicon-based',
    slots: ['plugins.bundle.settings'],
    menus: 0,
  },
  {
    dir: 'workspace-relink-silicon-based',
    name: 'workspace-relink-silicon-based',
    slots: ['shell.overlay'],
    menus: 0,
  },
]

for (const expected of cases) {
  const source = fs.readFileSync(path.join(ROOT, 'packages', expected.dir, 'client.js'), 'utf8')
  let definition
  const context = vm.createContext({
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    setTimeout, clearTimeout, AbortController,
  })
  try {
    new vm.Script(source, { filename: `${expected.dir}/client.js` }).runInContext(context)
  } catch (error) {
    check(`${expected.dir}: Client 可加载`, false, error.message)
    continue
  }

  check(`${expected.dir}: 模块 id 是包名`, definition?.id === expected.name, definition?.id)
  let mod
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    Component: class {
      constructor(props) { this.props = props; this.state = {} }
      setState() {}
    },
    createContext: (value) => ({
      Provider: ({ children }) => children,
      Consumer: ({ children }) => (typeof children === 'function' ? children(value) : children),
      _value: value,
    }),
    useContext: (context) => context?._value ?? null,
    useCallback: (fn) => fn,
    useEffect() {},
    useId: () => 'test',
    useInsertionEffect() {},
    useMemo: (fn) => fn(),
    memo: (component) => component,
    forwardRef: (render) => render,
    useRef: (value) => ({ current: value }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useSyncExternalStore: (subscribe, getSnapshot) => { subscribe(() => {}); return getSnapshot() },
  }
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
  const genUiKeys = []
  const inputCalls = []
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
        if (options.name === 'plugins.bundle.settings') {
          // Ordinary plugin-page settings registration, not a fence key.
        } else if (expected.name === 'gen-ui-silicon-based') {
          if (options.name === 'conversation.chat.assistant-actions') {
            genUiKeys.push(options.name)
            check('生成式 UI 的手动排版入口注册在助手操作行',
              options.id === expected.name && options.locale === expected.name && typeof options.inject === 'function')
            const injected = options.inject('session-1')
            check('手动排版入口注入 DSH 输入框与模型目录', typeof injected.startLayout === 'function'
              && typeof injected.useEnabled === 'function' && typeof injected.notify === 'function')
            let enabled
            try { enabled = injected.useEnabled() } catch (error) { enabled = error.message }
            check('手动排版入口按绑定方式订阅配置表单', enabled === false, String(enabled))
            pendingChecks.push(injected.startLayout({ message: { id: 'm1', turn: 1, text: 'hello' } }).then(
              () => check('手动排版入口按真实模型目录形状读取快照', false, 'resolved'),
              (error) => check('手动排版入口按真实模型目录形状读取快照', error?.code === 'no-model', String(error)),
            ))
          } else if (options.name === 'conversation.chat.turnTail') {
            genUiKeys.push(options.name)
            check('生成式 UI 的排版视图不声明已被宿主占用的 fence 子槽位',
              options.id === expected.name && options.locale === expected.name && options.children === undefined)
            const injected = options.inject('session-1')
            check('排版视图注入 OpenUI 动作所需的输入框回调', typeof injected.fillDraft === 'function'
              && typeof injected.openUrl === 'function' && typeof injected.notify === 'function')
            const filled = injected.fillDraft('请继续')
            check('填入草稿只写草稿，不触发宿主常驻提示条', filled === true
              && inputCalls.some(([name, text]) => name === 'setDraft' && text === '请继续')
              && inputCalls.every(([name]) => name !== 'notify'), JSON.stringify(inputCalls))
          } else if (options.key === 'mermaid') {
            genUiKeys.push(options.key)
            check('生成式 UI 的 mermaid 语言注册正确', options.key === 'mermaid' && options.id === expected.name)
            const children = {}
            const props = { code: 'graph LR\nA-->B', children }
            check('流式输出和空图保留原生代码块', component({ ...props, streaming: true }) === children
              && component({ ...props, code: '  ' }) === children)
            const settled = component(props)
            check('完整图表传递原始代码和回退组件', typeof settled.type === 'function'
              && settled.props.code === props.code && settled.props.children === children)
          } else if (options.key === 'openui') {
            genUiKeys.push(options.key)
            check('生成式 UI 的 openui 语言注册正确',
              options.key === 'openui' && options.id === expected.name && options.locale === expected.name)
            const children = {}
            const props = { code: 'root = Col([Title("Hi")])', children }
            check('空 openui 保留原生代码块', component({ ...props, code: '  ' }) === children)
            const streaming = component({ ...props, code: 'root = Col([Ti', streaming: true })
            check('openui 流式片段把原生 children 作为回退',
              typeof streaming.type === 'function'
              && streaming.props.fallback === children
              && streaming.props.code === 'root = Col([Ti'
              && streaming.props.streaming === true
              && typeof streaming.children[0]?.type === 'function'
              && streaming.children[0]?.props?.children === children)
            const settled = component(props)
            check('openui 完整程序传递原始代码和回退组件',
              typeof settled.type === 'function'
              && settled.props.code === props.code
              && settled.props.fallback === children
              && typeof settled.children[0]?.type === 'function'
              && settled.children[0]?.props?.children === children)
          } else {
            check('生成式 UI 不注册其他 fence key', false, options.key)
          }
        }
        if (expected.name === 'model-picker-silicon-based') {
          if (options.name === 'conversation.input.model') {
            // DSH 0.4 allows exactly one entry to declare a slot's child keys,
            // and the shipped model selector already declares these; a
            // shadowing seat must not redeclare them.
            check('模型选择器不重复声明官方扩展子槽位（0.4 单一声明约束）',
              options.children === undefined,
              JSON.stringify(options.children))
          }
        }
        return () => {}
      },
    },
    contextMenus: { register(config) { menuIds.push(config.id); return () => {} } },
    get: () => undefined,
    sessions: { binding: () => null, scope: (id) => id },
    conversation: {
      input: {
        for: () => ({
          state: { getSnapshot: () => ({ draft: '' }) },
          setDraft(text) { inputCalls.push(['setDraft', text]) },
          notify(level, text) { inputCalls.push(['notify', level, text]) },
        }),
      },
    },
    modelDirectories: {
      directoryFor: () => ({ store: { getSnapshot: () => ({ pending: false, status: 'ready', routable: true, current: null }) }, load: async () => {} }),
    },
    configForms: {
      get(id) {
        const namespaces = expected.name === 'subagents-silicon-based'
          ? ['subagent', 'subagent-model-selection-settings'] : [expected.name]
        check('配置页面使用预期的设置命名空间', namespaces.includes(id), id)
        return {
          store: {},
          getSnapshot: () => ({ status: 'ready', writable: true, revision: 1, value: {} }),
          subscribe(listener) { check('配置表单以绑定对象被订阅', this?.store !== undefined); return () => {} },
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
    JSON.stringify([...new Set(slots)].sort()) === JSON.stringify([...expected.slots].sort())
    && (expected.name !== 'gen-ui-silicon-based' || slots.length === 5), JSON.stringify(slots))
  if (expected.name === 'gen-ui-silicon-based') {
    check('生成式 UI 注册 mermaid 与 openui 两个独立 key 及手动排版入口',
      JSON.stringify([...genUiKeys].sort()) === JSON.stringify([
        'conversation.chat.assistant-actions', 'conversation.chat.turnTail', 'mermaid', 'openui',
      ]), JSON.stringify(genUiKeys))
  }
  check(`${expected.dir}: 菜单注册数量正确`, menuIds.length === expected.menus, String(menuIds.length))
  check(`${expected.dir}: locale 命名空间用包名`, locales.includes(expected.name), JSON.stringify(locales))
}

await Promise.all(pendingChecks)
console.log('')
if (failures.length === 0) {
  console.log('全部通过')
  process.exit(0)
}
console.log(`${failures.length} 项失败:`)
for (const failure of failures) console.log('  - ' + failure)
process.exit(1)
