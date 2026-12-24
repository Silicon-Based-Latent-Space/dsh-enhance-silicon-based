// Test double for the official shared control library
// (@deepseek-ai/dsh-client-ui-primitives/client). At runtime the DSH shell
// answers this require with the real ui-primitives row; in Node tests we supply
// stable marker components so structure assertions can recognize each control.
// Unknown names resolve to a generic marker through the proxy fallback.
export const PRIMITIVES_ID = '@deepseek-ai/dsh-client-ui-primitives/client'

function marker(name) {
  const fn = () => null
  fn.displayName = name
  return fn
}

// The settings page uses the real Input for numeric rows. The settings test
// harness renders host elements structurally, so expose the native input it
// wraps instead of the marker's null.
function input(props) {
  return { type: 'input', props, children: [] }
}
input.displayName = 'Input'

// Structural doubles for the official controls used by the settings page.
// They mirror the DOM attributes the page and its tests rely on, without
// reimplementing the primitives' visuals or keyboard model.
function switchControl(props) {
  return {
    type: 'button',
    props: {
      type: 'button', role: 'switch', 'aria-checked': props.checked,
      'aria-label': props.label, 'aria-describedby': props.describedBy,
      disabled: props.disabled, onClick: () => props.onChange(!props.checked),
    },
    children: [],
  }
}
switchControl.displayName = 'Switch'

function segmentedTabs(props) {
  const { items, value, onChange, label, className } = props
  function onKeyDown(index) {
    return event => {
      let next
      switch (event.key) {
        case 'ArrowLeft': next = (index + items.length - 1) % items.length; break
        case 'ArrowRight': next = (index + 1) % items.length; break
        case 'Home': next = 0; break
        case 'End': next = items.length - 1; break
        default: return
      }
      event.preventDefault()
      event.stopPropagation()
      const nextItem = items[next]
      if (nextItem !== undefined) onChange(nextItem.value)
    }
  }
  return {
    type: 'div',
    props: { role: 'tablist', 'aria-label': label, className, 'data-size': props.size ?? 'md' },
    children: items.map((item, index) => ({
      type: 'button',
      props: {
        key: item.value, id: item.id, role: 'tab', 'aria-selected': item.value === value,
        'aria-controls': item.panelId, tabIndex: item.value === value ? 0 : -1,
        onClick: () => onChange(item.value), onKeyDown: onKeyDown(index),
      },
      children: [item.label],
    })),
  }
}
segmentedTabs.displayName = 'SegmentedTabs'

function menu(props) {
  const { open, anchor, items = [], selectedId, onSelect, onClose } = props
  const list = open ? {
    type: 'div',
    props: { role: 'menu', onClose },
    children: items.map(item => ({
      type: 'button',
      props: {
        key: item.id, type: 'button', role: 'menuitem',
        'data-selected': item.id === selectedId,
        onClick: () => onSelect?.(item.id),
      },
      children: [item.label],
    })),
  } : null
  return { type: 'span', props: {}, children: [anchor, list] }
}
menu.displayName = 'Menu'

const known = {
  Button: marker('Button'),
  Switch: switchControl,
  SegmentedTabs: segmentedTabs,
  SegmentedControl: marker('SegmentedControl'),
  Input: input,
  Checkbox: marker('Checkbox'),
  Menu: menu,
  MenuItemButton: marker('MenuItemButton'),
  Modal: marker('Modal'),
  Tooltip: ({ children }) => children,
  Toast: marker('Toast'),
  Tag: marker('Tag'),
  Pill: marker('Pill'),
  // Official modal and preset icons: marker components keep props assertable.
  RiskConfirmation: marker('RiskConfirmation'),
  PermissionIconReadOnlyRegular: marker('PermissionIconReadOnlyRegular'),
  PermissionIconWorkspaceWriteRegular: marker('PermissionIconWorkspaceWriteRegular'),
  PermissionIconFullAccessRegular: marker('PermissionIconFullAccessRegular'),
  PermissionIconAutoReviewRegular: marker('PermissionIconAutoReviewRegular'),
  IconChevronDownOutlineRegular: marker('IconChevronDownOutlineRegular'),
  IconCheckOutlineRegular: marker('IconCheckOutlineRegular'),
  // Markdown doubles for the manual layout panel: the provider passes its
  // children through and MarkdownText renders its text so content is assertable.
  useMarkdownDelegate: () => ({}),
  MarkdownDelegateProvider: ({ children }) => children,
  MarkdownText: ({ text }) => text ?? null,
  FenceCodeBlock: marker('FenceCodeBlock'),
  FenceMathBlock: marker('FenceMathBlock'),
}

export const primitivesStub = new Proxy(known, {
  get: (target, key) => (key in target ? target[key] : marker(String(key))),
})

// Resolve a factory require() id to the React double, its automatic JSX runtime
// or the primitives double.
export function clientRequire(react, id) {
  if (id === 'react') return react
  if (id === 'react/jsx-runtime') {
    const jsx = (type, props) => react.createElement(type, props)
    return { jsx, jsxs: jsx, Fragment: react.Fragment ?? Symbol('Fragment') }
  }
  if (id === PRIMITIVES_ID) return primitivesStub
  throw new Error(`Unexpected runtime dependency ${id}`)
}
