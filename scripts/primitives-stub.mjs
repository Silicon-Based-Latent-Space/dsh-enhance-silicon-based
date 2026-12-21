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

const known = {
  Button: marker('Button'),
  Switch: marker('Switch'),
  SegmentedTabs: marker('SegmentedTabs'),
  SegmentedControl: marker('SegmentedControl'),
  Input: marker('Input'),
  Checkbox: marker('Checkbox'),
  Menu: marker('Menu'),
  MenuItemButton: marker('MenuItemButton'),
  Modal: marker('Modal'),
  Tooltip: marker('Tooltip'),
  Toast: marker('Toast'),
  Tag: marker('Tag'),
  Pill: marker('Pill'),
}

export const primitivesStub = new Proxy(known, {
  get: (target, key) => (key in target ? target[key] : marker(String(key))),
})

// Resolve a factory require() id to the React double or the primitives double.
export function clientRequire(react, id) {
  if (id === 'react') return react
  if (id === PRIMITIVES_ID) return primitivesStub
  throw new Error(`Unexpected runtime dependency ${id}`)
}