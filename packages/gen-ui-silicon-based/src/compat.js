import { detectType, registerPlugins, render } from 'mermaid'
import { sankey } from '@mermaid-js/diagram-sankey'

// Only revisit lines where Mermaid itself rejected a non-ASCII character.
// Keep directives, comments, quoted strings and valid statements untouched.
function repairLines(code, diagnostics, repair) {
  const starts = new Set()
  for (const { severity, code: kind, range } of diagnostics) {
    if (severity !== 'error' || !['UNEXPECTED_CHARACTER', 'UNEXPECTED'].includes(kind)) continue
    if (code.charCodeAt(range.start) > 127) starts.add(code.lastIndexOf('\n', range.start) + 1)
  }
  return code.replace(/^[^\r\n]+/gm, (line, start) => starts.has(start) ? repair(line) : line)
}

// Each parse has its own namespace, disjoint from names already in the diagram.
function aliases(code) {
  const used = new Set(code.match(/\w+/g))
  const ids = new Map(), names = new Map()
  let next = 0
  function id(name) {
    if (ids.has(name)) return ids.get(name)
    let key
    do { key = `smm${next++}` } while (used.has(key))
    ids.set(name, key)
    names.set(key, name)
    return key
  }
  return { id, names }
}

// Sankey's CSV lexer rejects non-ASCII even inside quotes. Only substitute
// words in the two node fields. Mermaid still parses CSV quoting, numbers,
// duplicate nodes, cycles and resource limits. Restore names BEFORE layout
// so the native renderer measures and escapes the real labels.
function parseSankey(code, ctx) {
  const original = sankey.parse(code, ctx)
  if (!original.diagnostics.some(d => d.severity === 'error')) return original
  const { id, names } = aliases(code)
  const csv = repairLines(code, original.diagnostics, line =>
    line.replace(/^(?:"(?:[^"]|"")*"|[^",]+),(?:"(?:[^"]|"")*"|[^",]+),/,
      fields => fields.replace(/[^\p{ASCII}\p{C}]+/gu, word => `[${id(word)}]`)))
  if (csv === code || csv.length > ctx.limits.maxSourceLength) return original
  // The offsets in the original preamble no longer apply to the new text.
  const retry = sankey.parse(csv, { ...ctx, preprocessed: undefined })
  if (retry.diagnostics.some(d => d.code.endsWith('_LIMIT'))) return retry
  if (retry.diagnostics.some(d => d.severity === 'error')) return original
  const restore = value => value.replace(/\[(smm\d+)\]/g, (token, key) => names.get(key) ?? token)
  const { model } = retry
  return { ...retry, model: {
    ...model,
    nodes: model.nodes.map(node => ({ ...node, id: restore(node.id), ast: restore(node.ast) })),
    links: model.links.map(link => ({
      ...link, source: restore(link.source), target: restore(link.target), ast: restore(link.ast),
    })),
  } }
}

const registered = registerPlugins([{ ...sankey, parse: parseSankey }], { replace: true })

const bare = value => /[^\x00-\x7f]/.test(value) && /^[\p{L}\p{M}\p{N}_ .-]+$/u.test(value)
const quote = value => bare(value) ? `"${value.trim()}"` : value

function list(items, rename) {
  return items.replace(/"[^"]*"|[^",]+/g, item => rename(item.trim()))
}

function requirement(line) {
  const header = /^((?:(?:functional|interface|performance|physical)?requirement|designConstraint|element)\s+)([^\s{}"][^{}"]*)\{$/i
  const field = /^((?:id|text|type|docRef)\s*:)(.+)$/i
  const relation = /^([^:<>-]+)(<?-\s*(?:contains|copies|derives|satisfies|verifies|refines|traces)\s*->?)([^:<>-]+)$/i
  return line.trim()
    .replace(header, (_, keyword, name) => `${keyword}${quote(name)} {`)
    .replace(field, (_, key, text) => `${key} ${quote(text)}`)
    .replace(relation, (_, from, arrow, to) => `${quote(from)} ${arrow} ${quote(to)}`)
}

function repairSyntax(code, diagnostics) {
  switch (detectType(code)) {
    case 'xychart':
      return repairLines(code, diagnostics, line =>
        line.replace(/^(\s*x-axis\s*(?:"[^"]*"\s*)?\[)([^\]]+)\]/i,
          (_, head, labels) => `${head}${list(labels, quote)}]`))
    case 'requirement':
      return repairLines(code, diagnostics, requirement)
    case 'radar': {
      const { id } = aliases(code)
      const label = name => bare(name) ? `${id(name)}["${name}"]` : name
      return repairLines(code, diagnostics, line => line
        .replace(/^(\s*axis\s+)(.+)$/, (_, head, labels) => head + list(labels, label))
        .replace(/^(\s*curve\s+)([^\s{}][^{}]*)\{/, (_, head, name) => head + label(name.trim()) + '{'))
    }
    default: return code
  }
}

export async function renderDiagram(id, code, options) {
  await registered
  try {
    return await render(id, code, options)
  } catch (original) {
    if (original.code !== 'SYNTAX') throw original
    try {
      const fixed = repairSyntax(code, original.diagnostics)
      if (fixed !== code) return await render(id, fixed, options)
    } catch (error) {
      if (error.code === 'LIMIT') throw error
    }
    // Always report syntax errors against the user's unmodified input.
    throw original
  }
}
