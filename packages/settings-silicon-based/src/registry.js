// Only text crosses the boundary into React children, including after a
// locale change. Never forward contributor props or elements to the DOM.
export function text(source, fallback = '', context) {
  const value = typeof source === 'function' ? source(context) : source
  return typeof value === 'string' ? value : fallback
}

function rejectExtra(extra) {
  const keys = Object.keys(extra)
  if (keys.length) throw new Error(`Unsupported settings options: ${keys.join(', ')}. Use rows or switches.`)
}

// An empty list is a valid loading or "no choices yet" state; the page renders a disabled menu until options arrive.
function normalizeOptions(field, options) {
  if (!Array.isArray(options)) throw new TypeError(`Invalid options: ${field}`)
  const ids = new Set()
  return Array.from(options, ({ id, label, ...extra }) => {
    rejectExtra(extra)
    if (typeof id !== 'string' || !id || ids.has(id)) throw new Error(`Invalid or duplicate option: ${field}`)
    ids.add(id)
    return { id, label }
  })
}

function fields(rows, local) {
  if (!Array.isArray(rows)) throw new TypeError('Expected settings rows')
  const seen = new Set()
  return Array.from(rows, ({ field, label, hint, options, onChange, control, min, max, step, when, ...extra }) => {
    rejectExtra(extra)
    if (typeof field !== 'string' || !field.trim() || seen.has(field)) throw new Error('Invalid or duplicate settings field')
    seen.add(field)
    const numeric = control === 'number'
    if (control !== undefined && (!local || (control !== 'model' && !numeric))) {
      throw new TypeError(`Invalid control: ${field}`)
    }
    if (!local) {
      if (when !== undefined) throw new TypeError(`Unsupported settings options: when`)
      if (options !== undefined) throw new TypeError(`Invalid options: ${field}`)
      if (min !== undefined || max !== undefined || step !== undefined) {
        throw new TypeError(`Numeric bounds require the number control: ${field}`)
      }
      return { field, label, hint }
    }
    if (when !== undefined && typeof when !== 'function') throw new TypeError(`Invalid visibility predicate: ${field}`)
    const visible = when === undefined ? {} : { when }
    if (typeof onChange !== 'function') throw new TypeError(`Missing settings writer: ${field}`)
    if ((control === 'model' || numeric) && options !== undefined) throw new TypeError(`Invalid options: ${field}`)
    if (options !== undefined && typeof options !== 'function' && !Array.isArray(options)) {
      throw new TypeError(`Invalid options: ${field}`)
    }
    // A function supplies menu options at render time, for values a plugin loads later (such as a model catalog).
    // Arrays stay validated at registration; function results are validated on every render with the same rules.
    // An empty result (either form) is the loading/no-choices state, not an error.
    const choices = options === undefined ? undefined
      : typeof options === 'function' ? () => normalizeOptions(field, options())
      : normalizeOptions(field, options)
    if (numeric) {
      for (const [name, bound] of [['min', min], ['max', max], ['step', step]]) {
        if (bound !== undefined && (typeof bound !== 'number' || !Number.isFinite(bound))) {
          throw new TypeError(`Invalid number ${name}: ${field}`)
        }
      }
      if (min !== undefined && max !== undefined && min > max) throw new TypeError(`Invalid number range: ${field}`)
      if (step !== undefined && step <= 0) throw new TypeError(`Invalid number step: ${field}`)
      return {
        field, label, hint, onChange, control: 'number', ...visible,
        ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }), ...(step === undefined ? {} : { step }),
      }
    }
    if (min !== undefined || max !== undefined || step !== undefined) {
      throw new TypeError(`Numeric bounds require the number control: ${field}`)
    }
    return { field, label, hint, options: choices, onChange, ...(control === 'model' ? { control } : {}), ...visible }
  })
}

// Each registration lives as long as the contributing plugin's injection.
export function createPanelRegistry() {
  let panels = []
  const listeners = new Set()

  function publish(next) {
    panels = next
    for (const notify of listeners) notify()
  }

  return {
    getSnapshot: () => panels,
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    register({ id, order, title, form, switches = [], store, rows = [], ...extra }) {
      if (typeof id !== 'string' || !id.trim()) throw new Error('Missing settings panel id')
      if (panels.some(item => item.id === id)) throw new Error(`Duplicate settings panel: ${id}`)
      rejectExtra(extra)
      if (rows.length && (typeof store?.subscribe !== 'function' || typeof store.getSnapshot !== 'function')) {
        throw new TypeError(`Missing settings store: ${id}`)
      }
      if (switches.length && !form) throw new TypeError(`Missing settings form: ${id}`)
      const panel = { id, order, title: () => text(title, id), form, store,
        switches: fields(switches, false), rows: fields(rows, true) }
      publish([...panels, panel].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)))
      return () => {
        if (panels.includes(panel)) publish(panels.filter(item => item !== panel))
      }
    },
  }
}
