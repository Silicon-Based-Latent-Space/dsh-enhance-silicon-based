import { createParser } from '@openuidev/react-lang'
import { rulesSchema } from './catalog.js'
import { getOpenUiRenderers } from './components.js'
import { isSafeHttpsUrl } from './data-renderers.js'
import { openUiLibrary } from './library.js'
import { OPENUI_LIMITS } from './limits.js'

let parser = null

function getParser() {
  parser ??= createParser(openUiLibrary.toJSONSchema(), openUiLibrary.root)
  return parser
}

function isElement(value) {
  return value != null && typeof value === 'object' && value.type === 'element' && typeof value.typeName === 'string'
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function hasContent(node, seen = new Set()) {
  if (typeof node === 'string') return node.trim().length > 0
  if (typeof node === 'number' || typeof node === 'boolean') return true
  if (node == null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some((item) => hasContent(item, seen))
  // Component props can carry content without a text prop of their own:
  // Table columns/rows, option lists, chart rows, and so on.
  if (!isElement(node)) return Object.values(node).some((item) => hasContent(item, seen))
  if (seen.has(node)) return false
  seen.add(node)
  const props = node.props ?? {}
  let result = false
  switch (node.typeName) {
    case 'Divider':
      result = true
      break
    case 'Col':
    case 'Row':
    case 'Grid':
    case 'Card':
      result = hasContent(props.children, seen)
      break
    case 'List':
      result = hasContent(props.items, seen)
      break
    case 'ListItem':
      result = nonEmpty(props.title) || nonEmpty(props.description) || hasContent(props.children, seen)
      break
    case 'Title':
    case 'Caption':
    case 'Label':
    case 'Badge':
      result = nonEmpty(props.text)
      break
    case 'Text':
      result = hasContent(props.text, seen)
      break
    case 'Slider':
      result = typeof props.value === 'number'
        || typeof props.min === 'number' || typeof props.max === 'number' || nonEmpty(props.label)
      break
    default:
      result = hasContent(props.children, seen) || hasContent(props.items, seen)
      if (!result) {
        for (const value of Object.values(props)) {
          if (hasContent(value, seen)) { result = true; break }
        }
      }
  }
  seen.delete(node)
  return result
}

export function inspectOpenUi(code, options = {}) {
  const streaming = Boolean(options.streaming)
  const limits = options.limits ?? OPENUI_LIMITS
  if (typeof code !== 'string' || !code.trim()) return { status: 'empty', reason: 'empty' }
  if (code.length > limits.sourceChars) return { status: 'limit', reason: 'sourceChars' }
  let result
  try {
    result = (options.parser ?? getParser()).parse(code)
  } catch {
    return { status: 'invalid', reason: 'parse-exception' }
  }
  const meta = result.meta ?? {}
  if (!result.root) {
    if (streaming) return { status: 'pending', reason: 'no-root' }
    if (Array.isArray(meta.errors) && meta.errors.length > 0) {
      return { status: 'invalid', reason: meta.errors[0]?.code ?? 'parse-error', message: meta.errors[0]?.message }
    }
    if (!meta.statementCount) return { status: 'invalid', reason: 'parse-failed' }
    return { status: 'invalid', reason: 'no-root' }
  }
  const registry = getOpenUiRenderers()
  const state = { components: 0, depth: 0, limit: null, invalid: null, unimplemented: null, cycle: false }
  const ancestors = new Set()
  // parser.parse only checks positional signature types: nested array bounds and
  // Zod refinements (such as rules.pattern safety) must be enforced here so an
  // oversized or unsafe program falls back instead of being silently sliced.
  const checkElement = (typeName, props) => {
    if (props.rules !== undefined && props.rules !== null) {
      const rules = props.rules
      if (typeof rules !== 'object' || Array.isArray(rules) || typeof rules.k === 'string'
        || !rulesSchema.safeParse(rules).success) {
        state.invalid = typeof rules?.pattern === 'string' ? 'invalid-pattern' : 'invalid-rules'
      }
    }
    if (typeName === 'Table') {
      if (Array.isArray(props.columns) && props.columns.length > limits.tableColumns) {
        state.limit = 'tableColumns'
        return
      }
      if (Array.isArray(props.rows)) {
        if (props.rows.length > limits.tableRows) { state.limit = 'tableRows'; return }
        if (props.rows.some((row) => Array.isArray(row) && row.length > limits.tableColumns)) {
          state.limit = 'tableColumns'
          return
        }
      }
    } else if (typeName === 'Chart') {
      if (Array.isArray(props.data) && props.data.length > limits.chartPoints) { state.limit = 'chartPoints'; return }
      if (Array.isArray(props.series) && props.series.length > limits.chartSeries) { state.limit = 'chartSeries'; return }
    } else if (typeName === 'HtmlView') {
      if (typeof props.html === 'string' && props.html.length > limits.htmlChars) { state.limit = 'htmlChars'; return }
    } else if (typeName === 'Image' && props.src !== undefined && !isSafeHttpsUrl(props.src)) {
      state.invalid = 'image-url'
    }
  }
  const visit = (value, depth) => {
    if (state.limit || state.invalid || state.unimplemented || state.cycle) return
    if (typeof value === 'string') {
      if (value.length > limits.textChars) state.limit = 'textChars'
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (state.limit || state.invalid || state.unimplemented || state.cycle) return
        visit(item, depth)
      }
      return
    }
    if (!value || typeof value !== 'object') return
    if (isElement(value)) {
      if (ancestors.has(value)) { state.cycle = true; return }
      state.components += 1
      if (state.components > limits.components) { state.limit = 'components'; return }
      const next = depth + 1
      if (next > state.depth) state.depth = next
      if (next > limits.depth) { state.limit = 'depth'; return }
      if (registry && !Object.hasOwn(registry, value.typeName)) {
        state.unimplemented = value.typeName
        return
      }
      checkElement(value.typeName, value.props ?? {})
      if (state.limit || state.invalid || state.unimplemented) return
      ancestors.add(value)
      for (const [key, propValue] of Object.entries(value.props ?? {})) {
        // HtmlView.html is bounded by htmlChars above, not the generic textChars.
        if (value.typeName === 'HtmlView' && key === 'html') continue
        visit(propValue, next)
        if (state.limit || state.invalid || state.unimplemented || state.cycle) break
      }
      ancestors.delete(value)
      return
    }
    for (const propValue of Object.values(value)) visit(propValue, depth)
  }
  visit(result.root, 0)
  if (state.cycle) return { status: 'invalid', reason: 'cycle' }
  if (state.limit) return { status: 'limit', reason: state.limit }
  if (state.invalid) return { status: 'invalid', reason: state.invalid }
  if (state.unimplemented) {
    return { status: 'unimplemented', reason: `component:${state.unimplemented}`, component: state.unimplemented }
  }
  if (!streaming) {
    const errors = Array.isArray(meta.errors) ? meta.errors : []
    const fatal = errors.find((error) => error?.severity !== 'warning')
    if (fatal) return { status: 'invalid', reason: fatal.code ?? 'parse-error', message: fatal.message }
    if (Array.isArray(meta.unresolved) && meta.unresolved.length > 0) return { status: 'invalid', reason: 'unresolved' }
    if (meta.incomplete) return { status: 'invalid', reason: 'incomplete' }
  }
  if (!hasContent(result.root)) {
    return streaming ? { status: 'pending', reason: 'empty' } : { status: 'empty', reason: 'empty' }
  }
  return { status: 'ok', components: state.components, depth: state.depth }
}
