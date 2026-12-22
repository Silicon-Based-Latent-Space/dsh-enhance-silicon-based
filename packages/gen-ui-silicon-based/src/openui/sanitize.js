import DOMPurify from 'dompurify'
import { OPENUI_LIMITS } from './limits.js'

export const OPENUI_HTML_MAX_NODES = 4000
export const OPENUI_SVG_DEPTH_MAX = 32
export const OPENUI_HTML_DEPTH_MAX = 64
export const OPENUI_SANITIZE_MARKUP_MAX = 256 * 1024

const FAIL = Symbol('openui-sanitize-fail')

function fail(reason) {
  const error = new Error(reason)
  error[FAIL] = reason
  throw error
}

function failReason(error) {
  return error && typeof error === 'object' && error[FAIL] ? error[FAIL] : 'sanitize'
}

const NAMED_ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
})

export function decodeEntities(value) {
  if (typeof value !== 'string' || value.indexOf('&') === -1) return value ?? ''
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X'
      const code = hex ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code)
        } catch {
          return match
        }
      }
      return match
    }
    const key = body.toLowerCase()
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : match
  })
}

export function escapeMarkupText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function escapeMarkupAttr(value) {
  return escapeMarkupText(value).replace(/"/g, '&quot;')
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasForbiddenValueChars(value) {
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f<>`\\]/.test(value)
}

function hasDangerousText(value) {
  if (hasForbiddenValueChars(value)) return true
  return /(?:javascript|vbscript|data)\s*:/i.test(value)
    || /url\s*\(/i.test(value)
    || /expression\s*\(/i.test(value)
    || /@import/i.test(value)
    || /@charset/i.test(value)
    || /<\s*\/?\s*(?:script|style|iframe|object|embed|foreignobject)/i.test(value)
}

const RAW_TEXT_TAGS = new Set([
  'script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext',
])

function findClosingTag(markup, start, tag) {
  const pattern = new RegExp(`<\\s*/\\s*${escapeRegExp(tag)}\\s*>`, 'i')
  const match = pattern.exec(markup.slice(start))
  return match ? start + match.index + match[0].length : markup.length
}

function skipElement(markup, start, tag, raw) {
  if (raw) return findClosingTag(markup, start, tag)
  let depth = 1
  const pattern = new RegExp(`<\\s*(/?)\\s*${escapeRegExp(tag)}(?=[\\s/>])[^>]*>`, 'gi')
  pattern.lastIndex = start
  let match
  while ((match = pattern.exec(markup))) {
    const closing = match[1] === '/'
    const selfClosing = /\/\s*>$/.test(match[0])
    if (closing) depth -= 1
    else if (!selfClosing) depth += 1
    if (depth <= 0) return pattern.lastIndex
  }
  return markup.length
}

function readStartTag(markup, start) {
  const nameMatch = /^<\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(markup.slice(start))
  if (!nameMatch) return null
  const name = nameMatch[1]
  let p = start + nameMatch[0].length
  const attrs = []
  let selfClosing = false
  while (p < markup.length) {
    while (p < markup.length && /\s/.test(markup[p])) p += 1
    if (p >= markup.length) return { name, attrs, selfClosing, end: p, malformed: true }
    const ch = markup[p]
    if (ch === '>') return { name, attrs, selfClosing, end: p + 1 }
    if (ch === '/' && markup[p + 1] === '>') return { name, attrs, selfClosing: true, end: p + 2 }
    const namePart = /^[^\s=/>"'`]+/.exec(markup.slice(p))
    if (!namePart) {
      const close = markup.indexOf('>', p)
      return { name, attrs, selfClosing, end: close === -1 ? markup.length : close + 1, malformed: true }
    }
    const attrName = namePart[0]
    p += attrName.length
    while (p < markup.length && /\s/.test(markup[p])) p += 1
    let value = ''
    if (markup[p] === '=') {
      p += 1
      while (p < markup.length && /\s/.test(markup[p])) p += 1
      const quote = markup[p]
      if (quote === '"' || quote === "'") {
        p += 1
        const close = markup.indexOf(quote, p)
        if (close === -1) {
          return { name, attrs, selfClosing, end: markup.length, malformed: true }
        }
        value = markup.slice(p, close)
        p = close + 1
      } else {
        const valuePart = /^[^\s>]+/.exec(markup.slice(p))
        if (!valuePart) return { name, attrs, selfClosing, end: p, malformed: true }
        value = valuePart[0]
        p += valuePart.length
      }
    }
    attrs.push([attrName, decodeEntities(value)])
  }
  return { name, attrs, selfClosing, end: p, malformed: true }
}

function resolvePurifier(options) {
  if (options && options.purifier) return options.purifier
  if (DOMPurify && typeof DOMPurify.sanitize === 'function') return DOMPurify
  if (typeof window !== 'undefined' && typeof DOMPurify === 'function') {
    try {
      const instance = DOMPurify(window)
      if (instance && typeof instance.sanitize === 'function') return instance
    } catch {
      return null
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// SVG sanitization

export const SVG_ALLOWED_TAGS = Object.freeze([
  'svg', 'g', 'circle', 'ellipse', 'rect', 'line', 'path', 'polyline', 'polygon', 'text', 'tspan',
])
const SVG_ALLOWED_TAG_SET = new Set(SVG_ALLOWED_TAGS)

const SVG_PAINT_ATTRS = ['fill', 'stroke', 'strokeWidth', 'opacity', 'strokeLinecap', 'strokeLinejoin']

const SVG_TAG_ATTRS = Object.freeze({
  svg: new Set(['viewBox', 'preserveAspectRatio', 'width', 'height', 'role', 'aria-label', 'aria-hidden', 'focusable']),
  g: new Set(['transform', 'opacity']),
  circle: new Set(['cx', 'cy', 'r', ...SVG_PAINT_ATTRS]),
  ellipse: new Set(['cx', 'cy', 'rx', 'ry', ...SVG_PAINT_ATTRS]),
  rect: new Set(['x', 'y', 'width', 'height', 'rx', ...SVG_PAINT_ATTRS]),
  line: new Set(['x1', 'y1', 'x2', 'y2', 'stroke', 'strokeWidth', 'opacity', 'strokeLinecap', 'strokeLinejoin']),
  path: new Set(['d', ...SVG_PAINT_ATTRS]),
  polyline: new Set(['points', ...SVG_PAINT_ATTRS]),
  polygon: new Set(['points', ...SVG_PAINT_ATTRS]),
  text: new Set(['x', 'y', 'fontSize', 'fill', 'textAnchor', 'fontWeight', 'opacity']),
  tspan: new Set(['x', 'y', 'dx', 'dy', 'fontSize', 'fill', 'textAnchor', 'fontWeight']),
})

const SVG_ATTR_CANONICAL = Object.freeze({
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  width: 'width',
  height: 'height',
  role: 'role',
  'aria-label': 'aria-label',
  'aria-hidden': 'aria-hidden',
  focusable: 'focusable',
  fill: 'fill',
  stroke: 'stroke',
  'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  opacity: 'opacity',
  transform: 'transform',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  rx: 'rx',
  ry: 'ry',
  x: 'x',
  y: 'y',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  dx: 'dx',
  dy: 'dy',
  d: 'd',
  points: 'points',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'text-anchor': 'textAnchor',
})

const SVG_ATTR_MARKUP = Object.freeze({
  viewBox: 'viewBox',
  preserveAspectRatio: 'preserveAspectRatio',
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  textAnchor: 'text-anchor',
})

const SVG_DOMPURIFY_ATTRS = Object.freeze(
  Object.keys(SVG_ATTR_CANONICAL).map((name) => SVG_ATTR_MARKUP[name] ?? name),
)

const SVG_PATH_PATTERN = /^[\d\s,.eE+-MmLlHhVvCcSsQqTtAaZz]*$/
const SVG_POINTS_PATTERN = /^[\d\s,.eE+-]*$/
const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const DIMENSION_PATTERN = /^(?:\d+(?:\.\d+)?)(?:px|%)?$/
const PAINT_PATTERN = /^(?:none|var\(--dsw-alias-[a-z0-9-]+\))$/

const TRANSFORM_ARGS = Object.freeze({
  translate: [1, 2],
  rotate: [1, 3],
  scale: [1, 2],
  skewX: [1],
  skewY: [1],
  matrix: [6],
})

export function isValidSvgTransform(value, maxChars = OPENUI_LIMITS.transformChars) {
  if (typeof value !== 'string' || value.length > maxChars) return false
  const parts = [...value.matchAll(/\s*([a-zA-Z]+)\(([^()]*)\)\s*/g)]
  if (!parts.length || parts.map((part) => part[0]).join('') !== value) return false
  return parts.every(([, name, args]) => {
    const numbers = args.trim().split(/\s*,\s*|\s+/).filter(Boolean)
    return (TRANSFORM_ARGS[name]?.includes(numbers.length) ?? false)
      && numbers.every((number) => number.length <= 32 && NUMBER_PATTERN.test(number) && Number.isFinite(Number(number)))
  })
}

export function parseSvgViewBox(value, maxSize = OPENUI_LIMITS.svgViewBoxMax) {
  if (typeof value !== 'string' || value.length > OPENUI_LIMITS.viewBoxChars) return null
  const parts = value.trim().split(/[\s,]+/)
  if (parts.length !== 4) return null
  const numbers = parts.map((part) => Number(part))
  if (!numbers.every(Number.isFinite)) return null
  const [x, y, width, height] = numbers
  if (!(width > 0) || !(height > 0) || width > maxSize || height > maxSize) return null
  if (Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return null
  return numbers
}

function formatNumber(value) {
  const rounded = Object.is(value, -0) ? 0 : value
  return String(rounded)
}

function parseNumericAttr(value, { min = -1e6, max = 1e6 } = {}) {
  const text = value.trim()
  if (!text || text.length > 32 || !NUMBER_PATTERN.test(text)) return null
  const number = Number(text)
  if (!Number.isFinite(number)) return null
  const clamped = Math.min(max, Math.max(min, number))
  return formatNumber(clamped)
}

function parseDimensionAttr(value) {
  const text = value.trim()
  if (!text || text.length > 32 || !DIMENSION_PATTERN.test(text)) return null
  return text
}

function sanitizeSvgAttrValue(tag, key, rawValue, state) {
  const value = String(rawValue ?? '').trim()
  switch (key) {
    case 'viewBox': {
      const box = parseSvgViewBox(value, state.limits.svgViewBoxMax)
      if (!box) fail('viewBox')
      return box.map(formatNumber).join(' ')
    }
    case 'd': {
      if (value.length > state.limits.svgPathChars) fail('svgPathChars')
      if (!SVG_PATH_PATTERN.test(value)) fail('path')
      return value
    }
    case 'points': {
      if (value.length > state.limits.svgPathChars) fail('svgPathChars')
      if (!SVG_POINTS_PATTERN.test(value)) fail('points')
      return value
    }
    case 'transform':
      if (hasForbiddenValueChars(value)) return null
      return isValidSvgTransform(value, state.limits.transformChars) ? value.trim() : null
    case 'fill':
    case 'stroke':
      return PAINT_PATTERN.test(value) ? value : null
    case 'width':
    case 'height':
      if (hasForbiddenValueChars(value)) return null
      return tag === 'svg' ? parseDimensionAttr(value) : parseNumericAttr(value, { min: 0, max: 1e6 })
    case 'opacity':
      return parseNumericAttr(value, { min: 0, max: 1 })
    case 'strokeWidth':
      return parseNumericAttr(value, { min: 0, max: 100 })
    case 'fontSize':
      return parseNumericAttr(value, { min: 1, max: 512 })
    case 'r':
    case 'rx':
    case 'ry':
      return parseNumericAttr(value, { min: 0, max: 1e6 })
    case 'cx':
    case 'cy':
    case 'x':
    case 'y':
    case 'x1':
    case 'y1':
    case 'x2':
    case 'y2':
    case 'dx':
    case 'dy':
      return parseNumericAttr(value)
    case 'role':
      return value === 'img' ? 'img' : null
    case 'aria-label':
      if (!value || hasDangerousText(value)) return null
      return value.slice(0, 300)
    case 'aria-hidden':
    case 'focusable':
      return value === 'true' || value === 'false' ? value : null
    case 'preserveAspectRatio':
      return /^(?:x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?:\s+(?:meet|slice))?$/.test(value) ? value : null
    case 'strokeLinecap':
      return ['butt', 'round', 'square'].includes(value) ? value : null
    case 'strokeLinejoin':
      return ['miter', 'round', 'bevel'].includes(value) ? value : null
    case 'textAnchor':
      return ['start', 'middle', 'end'].includes(value) ? value : null
    case 'fontWeight':
      return /^(?:normal|bold|medium|semibold|[1-9]00)$/.test(value) ? value : null
    default:
      return null
  }
}

function sanitizeSvgAttrs(tag, rawAttrs, state) {
  const allowed = SVG_TAG_ATTRS[tag]
  const attrs = {}
  for (const [rawName, rawValue] of rawAttrs) {
    const key = SVG_ATTR_CANONICAL[rawName.toLowerCase()]
    if (!key || !allowed || !allowed.has(key)) {
      state.removed += 1
      continue
    }
    const clean = sanitizeSvgAttrValue(tag, key, rawValue, state)
    if (clean === null || clean === undefined) {
      state.removed += 1
      continue
    }
    attrs[key] = clean
  }
  return attrs
}

function parseSvgTree(markup, state) {
  const root = { type: 'root', children: [] }
  const stack = [{ node: root, tag: '' }]
  const pushText = (text) => {
    if (!text) return
    const parent = stack[stack.length - 1].node
    if (parent.tag !== 'text' && parent.tag !== 'tspan') return
    const value = decodeEntities(text)
    if (value) parent.children.push({ type: 'text', value })
  }
  let i = 0
  while (i < markup.length) {
    const lt = markup.indexOf('<', i)
    if (lt === -1) {
      pushText(markup.slice(i))
      break
    }
    if (lt > i) pushText(markup.slice(i, lt))
    i = lt
    if (markup.startsWith('<!--', i)) {
      const end = markup.indexOf('-->', i + 4)
      state.removed += 1
      if (end === -1) break
      i = end + 3
      continue
    }
    if (markup.startsWith('<![CDATA[', i)) {
      const end = markup.indexOf(']]>', i + 9)
      state.removed += 1
      if (end === -1) break
      i = end + 3
      continue
    }
    if (markup[i + 1] === '!' || markup[i + 1] === '?') {
      const end = markup.indexOf('>', i + 2)
      state.removed += 1
      if (end === -1) break
      i = end + 1
      continue
    }
    if (markup[i + 1] === '/') {
      const closing = /^<\s*\/\s*([a-zA-Z][a-zA-Z0-9:-]*)\s*>/.exec(markup.slice(i))
      if (!closing) {
        const end = markup.indexOf('>', i + 2)
        state.removed += 1
        i = end === -1 ? markup.length : end + 1
        continue
      }
      const name = closing[1].toLowerCase()
      i += closing[0].length
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tag === name) {
          stack.length = index
          break
        }
      }
      continue
    }
    if (!/^<\s*[a-zA-Z]/.test(markup.slice(i))) {
      if (stack[stack.length - 1].node.tag === 'text' || stack[stack.length - 1].node.tag === 'tspan') {
        pushText('<')
      }
      i += 1
      continue
    }
    const tag = readStartTag(markup, i)
    if (!tag) {
      i += 1
      continue
    }
    const name = tag.name.toLowerCase()
    if (tag.malformed) {
      state.removed += 1
      i = tag.end
      continue
    }
    if (!SVG_ALLOWED_TAG_SET.has(name)) {
      state.removed += 1
      i = tag.end
      if (!tag.selfClosing) {
        i = skipElement(markup, i, name, RAW_TEXT_TAGS.has(name))
      }
      continue
    }
    if (stack.length > OPENUI_SVG_DEPTH_MAX) fail('svgDepth')
    state.nodes += 1
    if (state.nodes > state.limits.svgNodes) fail('svgNodes')
    const attrs = sanitizeSvgAttrs(name, tag.attrs, state)
    const node = { type: 'element', tag: name, attrs, children: [] }
    stack[stack.length - 1].node.children.push(node)
    i = tag.end
    if (!tag.selfClosing) stack.push({ node, tag: name })
  }
  return root
}

function serializeSvgNodes(nodes) {
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') {
      out += escapeMarkupText(node.value)
      continue
    }
    const attrs = Object.entries(node.attrs)
      .map(([key, value]) => ` ${SVG_ATTR_MARKUP[key] ?? key}="${escapeMarkupAttr(value)}"`)
      .join('')
    if (node.children.length === 0) out += `<${node.tag}${attrs}/>`
    else out += `<${node.tag}${attrs}>${serializeSvgNodes(node.children)}</${node.tag}>`
  }
  return out
}

function purifySvg(markup, options) {
  const purifier = resolvePurifier(options)
  if (!purifier) return { used: false, markup }
  try {
    const clean = purifier.sanitize(markup, {
      USE_PROFILES: { svg: true, svgFilters: false, html: false, mathMl: false },
      ALLOWED_TAGS: [...SVG_ALLOWED_TAGS],
      ALLOWED_ATTR: [...SVG_DOMPURIFY_ATTRS],
      ALLOW_ARIA_ATTR: true,
      ALLOW_DATA_ATTR: false,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      KEEP_CONTENT: false,
      RETURN_TRUSTED_TYPE: false,
    })
    if (typeof clean !== 'string') return { used: true, markup: '', failed: true }
    return { used: true, markup: clean }
  } catch {
    return { used: true, markup: '', failed: true }
  }
}

export function sanitizeSvgMarkup(markup, options = {}) {
  const limits = options.limits ?? OPENUI_LIMITS
  if (typeof markup !== 'string') return { ok: false, reason: 'markup' }
  if (markup.length > OPENUI_SANITIZE_MARKUP_MAX) return { ok: false, reason: 'svgChars' }
  const purified = purifySvg(markup, options)
  if (purified.failed) return { ok: false, reason: 'sanitize' }
  const state = { limits, nodes: 0, removed: 0 }
  try {
    const tree = parseSvgTree(purified.markup, state)
    return {
      ok: true,
      tree: { type: 'root', children: tree.children },
      markup: serializeSvgNodes(tree.children),
      nodes: state.nodes,
      removed: state.removed,
      purified: purified.used,
    }
  } catch (error) {
    return { ok: false, reason: failReason(error) }
  }
}

// ---------------------------------------------------------------------------
// CSS and HTML sanitization

const CSS_FORBIDDEN = /(?:@import|@charset|@namespace|@font-face|url\s*\(|expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:|vbscript\s*:|data\s*:|image-set\s*\(|element\s*\(|cross-fade\s*\(|<\s*\/?\s*(?:script|style))/i

export function isSafeCss(css, maxChars = OPENUI_LIMITS.htmlChars) {
  if (typeof css !== 'string') return false
  if (css.length > maxChars) return false
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f<\\]/.test(css)) return false
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  if (CSS_FORBIDDEN.test(withoutComments) || CSS_FORBIDDEN.test(css)) return false
  return true
}

export const HTML_ALLOWED_TAGS = Object.freeze([
  'div', 'span', 'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's', 'small', 'sub', 'sup', 'mark',
  'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'figcaption',
  'details', 'summary', 'style', 'a', 'img',
])
const HTML_ALLOWED_TAG_SET = new Set(HTML_ALLOWED_TAGS)
const HTML_VOID_TAGS = new Set(['br', 'hr', 'col', 'img'])

const HTML_GLOBAL_ATTRS = new Set([
  'class', 'id', 'title', 'dir', 'lang', 'style', 'aria-label', 'aria-hidden', 'role',
])
const HTML_TAG_ATTRS = Object.freeze({
  img: new Set(['src', 'alt', 'width', 'height']),
  th: new Set(['colspan', 'rowspan', 'scope', 'align']),
  td: new Set(['colspan', 'rowspan', 'align']),
  ol: new Set(['start', 'reversed', 'type']),
  li: new Set(['value']),
  details: new Set(['open']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
})
const HTML_BOOLEAN_ATTRS = new Set(['open', 'reversed'])
const HTML_SAFE_ROLES = new Set([
  'note', 'presentation', 'region', 'group', 'img', 'list', 'listitem',
  'table', 'figure', 'heading', 'paragraph', 'none',
])
const DATA_IMAGE_PATTERN = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/

function sanitizeHtmlAttrValue(tag, key, rawValue, state) {
  const value = String(rawValue ?? '')
  if (hasForbiddenValueChars(value)) return null
  switch (key) {
    case 'class':
      if (value.length > 256) return null
      return /^[A-Za-z_][\w-]*(?:\s+[A-Za-z_][\w-]*)*$/.test(value.trim()) ? value.trim() : null
    case 'id':
      return /^[A-Za-z][\w-]{0,63}$/.test(value.trim()) ? value.trim() : null
    case 'title':
    case 'alt':
    case 'aria-label':
      if (value.length > 500) return null
      return value
    case 'dir':
      return ['ltr', 'rtl', 'auto'].includes(value.trim()) ? value.trim() : null
    case 'lang':
      return /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(value.trim()) ? value.trim() : null
    case 'style': {
      if (!isSafeCss(value)) fail('css')
      return value.trim()
    }
    case 'aria-hidden':
      return value === 'true' || value === 'false' ? value : null
    case 'role':
      return HTML_SAFE_ROLES.has(value.trim()) ? value.trim() : null
    case 'src':
      if (tag !== 'img' || !DATA_IMAGE_PATTERN.test(value)) return null
      return value
    case 'width':
    case 'height':
      return parseNumericAttr(value, { min: 0, max: 4096 })
    case 'colspan':
    case 'rowspan':
    case 'span':
      return parseNumericAttr(value, { min: 1, max: 100 })
    case 'scope':
      return ['row', 'col', 'rowgroup', 'colgroup'].includes(value.trim()) ? value.trim() : null
    case 'align':
      return ['left', 'center', 'right', 'justify'].includes(value.trim()) ? value.trim() : null
    case 'start':
    case 'value':
      return parseNumericAttr(value, { min: -1e6, max: 1e6 })
    case 'type':
      return ['1', 'a', 'A', 'i', 'I'].includes(value.trim()) ? value.trim() : null
    case 'open':
    case 'reversed':
      return value === '' || value === 'true' || value === key ? '' : null
    default:
      return null
  }
}

function sanitizeHtmlAttrs(tag, rawAttrs, state) {
  const attrs = {}
  const tagAttrs = HTML_TAG_ATTRS[tag]
  for (const [rawName, rawValue] of rawAttrs) {
    const key = rawName.toLowerCase()
    const allowed = HTML_GLOBAL_ATTRS.has(key) || (tagAttrs ? tagAttrs.has(key) : false)
    if (!allowed) {
      state.removed += 1
      continue
    }
    const clean = sanitizeHtmlAttrValue(tag, key, rawValue, state)
    if (clean === null || clean === undefined) {
      state.removed += 1
      continue
    }
    attrs[key] = clean
  }
  return attrs
}

function parseHtmlTree(markup, state) {
  const root = { type: 'root', children: [] }
  const stack = [{ node: root, tag: '' }]
  const pushText = (text) => {
    if (!text) return
    const parent = stack[stack.length - 1].node
    parent.children.push({ type: 'text', value: decodeEntities(text) })
  }
  let i = 0
  while (i < markup.length) {
    const lt = markup.indexOf('<', i)
    if (lt === -1) {
      pushText(markup.slice(i))
      break
    }
    if (lt > i) pushText(markup.slice(i, lt))
    i = lt
    if (markup.startsWith('<!--', i)) {
      const end = markup.indexOf('-->', i + 4)
      state.removed += 1
      if (end === -1) break
      i = end + 3
      continue
    }
    if (markup.startsWith('<![CDATA[', i)) {
      const end = markup.indexOf(']]>', i + 9)
      state.removed += 1
      if (end === -1) break
      i = end + 3
      continue
    }
    if (markup[i + 1] === '!' || markup[i + 1] === '?') {
      const end = markup.indexOf('>', i + 2)
      state.removed += 1
      if (end === -1) break
      i = end + 1
      continue
    }
    if (markup[i + 1] === '/') {
      const closing = /^<\s*\/\s*([a-zA-Z][a-zA-Z0-9:-]*)\s*>/.exec(markup.slice(i))
      if (!closing) {
        const end = markup.indexOf('>', i + 2)
        state.removed += 1
        i = end === -1 ? markup.length : end + 1
        continue
      }
      const name = closing[1].toLowerCase()
      i += closing[0].length
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tag === name) {
          stack.length = index
          break
        }
      }
      continue
    }
    if (!/^<\s*[a-zA-Z]/.test(markup.slice(i))) {
      pushText('<')
      i += 1
      continue
    }
    const tag = readStartTag(markup, i)
    if (!tag) {
      i += 1
      continue
    }
    const name = tag.name.toLowerCase()
    if (tag.malformed) {
      state.removed += 1
      i = tag.end
      continue
    }
    if (!HTML_ALLOWED_TAG_SET.has(name)) {
      state.removed += 1
      i = tag.end
      if (!tag.selfClosing && !HTML_VOID_TAGS.has(name)) {
        i = skipElement(markup, i, name, RAW_TEXT_TAGS.has(name))
      }
      continue
    }
    if (stack.length > OPENUI_HTML_DEPTH_MAX) fail('htmlDepth')
    if (name === 'style') {
      const closing = /<\s*\/\s*style\s*>/i.exec(markup.slice(tag.end))
      const contentEnd = closing ? tag.end + closing.index : markup.length
      const css = markup.slice(tag.end, contentEnd)
      if (!isSafeCss(css)) fail('css')
      state.nodes += 1
      if (state.nodes > OPENUI_HTML_MAX_NODES) fail('htmlNodes')
      const node = { type: 'element', tag: 'style', attrs: {}, rawStyle: css }
      stack[stack.length - 1].node.children.push(node)
      i = closing ? tag.end + closing.index + closing[0].length : markup.length
      continue
    }
    state.nodes += 1
    if (state.nodes > OPENUI_HTML_MAX_NODES) fail('htmlNodes')
    const attrs = sanitizeHtmlAttrs(name, tag.attrs, state)
    if (name === 'img' && !attrs.src) {
      state.removed += 1
      i = tag.end
      continue
    }
    const node = { type: 'element', tag: name, attrs, children: [] }
    stack[stack.length - 1].node.children.push(node)
    i = tag.end
    if (!tag.selfClosing && !HTML_VOID_TAGS.has(name)) stack.push({ node, tag: name })
  }
  return root
}

function serializeHtmlNodes(nodes) {
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') {
      out += escapeMarkupText(node.value)
      continue
    }
    if (node.tag === 'style') {
      out += `<style>${node.rawStyle}</style>`
      continue
    }
    const attrs = Object.entries(node.attrs)
      .map(([key, value]) => {
        if (HTML_BOOLEAN_ATTRS.has(key) && value === '') return ` ${key}`
        return ` ${key}="${escapeMarkupAttr(value)}"`
      })
      .join('')
    if (HTML_VOID_TAGS.has(node.tag)) out += `<${node.tag}${attrs}>`
    else if (node.children.length === 0) out += `<${node.tag}${attrs}></${node.tag}>`
    else out += `<${node.tag}${attrs}>${serializeHtmlNodes(node.children)}</${node.tag}>`
  }
  return out
}

const HTML_DOMPURIFY_ATTRS = Object.freeze([
  ...HTML_GLOBAL_ATTRS,
  'src', 'alt', 'width', 'height', 'colspan', 'rowspan', 'scope', 'align',
  'start', 'reversed', 'type', 'value', 'open', 'span',
])

function purifyHtml(markup, options) {
  const purifier = resolvePurifier(options)
  if (!purifier) return { used: false, markup }
  try {
    const clean = purifier.sanitize(markup, {
      // A custom allow-list must name text nodes, or DOMPurify drops every text node.
      ALLOWED_TAGS: [...HTML_ALLOWED_TAGS, '#text'],
      ALLOWED_ATTR: [...HTML_DOMPURIFY_ATTRS],
      ALLOW_ARIA_ATTR: true,
      ALLOW_DATA_ATTR: false,
      ALLOW_UNKNOWN_PROTOCOLS: false,
      ALLOWED_URI_REGEXP: DATA_IMAGE_PATTERN,
      KEEP_CONTENT: false,
      RETURN_TRUSTED_TYPE: false,
    })
    if (typeof clean !== 'string') return { used: true, markup: '', failed: true }
    return { used: true, markup: clean }
  } catch {
    return { used: true, markup: '', failed: true }
  }
}

export function sanitizeStaticHtml(html, options = {}) {
  const limits = options.limits ?? OPENUI_LIMITS
  if (typeof html !== 'string') return { ok: false, reason: 'html' }
  if (html.length > limits.htmlChars) return { ok: false, reason: 'htmlChars' }
  const purified = purifyHtml(html, options)
  if (purified.failed) return { ok: false, reason: 'sanitize' }
  const state = { limits, nodes: 0, removed: 0 }
  try {
    const tree = parseHtmlTree(purified.markup, state)
    return {
      ok: true,
      html: serializeHtmlNodes(tree.children),
      nodes: state.nodes,
      removed: state.removed,
      purified: purified.used,
    }
  } catch (error) {
    return { ok: false, reason: failReason(error) }
  }
}
