import React from 'react'
import { OPENUI_LIMITS } from './limits.js'
import { useOpenUiColorScheme } from './chart.js'
import {
  escapeMarkupAttr,
  escapeMarkupText,
  isValidSvgTransform,
  parseSvgViewBox,
  sanitizeStaticHtml,
  sanitizeSvgMarkup,
} from './sanitize.js'
import { HTML_IFRAME_SANDBOX, buildHtmlSandboxDocument } from './html-sandbox.js'

const h = React.createElement

const COLOR_VARS = Object.freeze({
  ink: 'var(--dsw-alias-label-primary)',
  muted: 'var(--dsw-alias-label-secondary)',
  faint: 'var(--dsw-alias-label-tertiary)',
  surface: 'var(--dsw-alias-label-secondary)',
  info: 'var(--dsw-alias-state-business-primary)',
  success: 'var(--dsw-alias-state-success-primary)',
  warning: 'var(--dsw-alias-state-warn-primary)',
  danger: 'var(--dsw-alias-state-error-primary)',
  purple: 'var(--dsw-alias-brand-primary)',
  pink: 'var(--dsw-alias-state-error-secondary)',
  chart1: 'var(--dsw-alias-state-business-primary)',
  chart2: 'var(--dsw-alias-state-success-primary)',
  chart3: 'var(--dsw-alias-brand-primary)',
  chart4: 'var(--dsw-alias-state-warn-primary)',
  chart5: 'var(--dsw-alias-state-error-secondary)',
  chart6: 'var(--dsw-alias-label-secondary)',
})

const SHAPE_NAMES = new Set(['Circle', 'Ellipse', 'Rect', 'Line', 'Path', 'Polyline', 'Polygon', 'SvgText'])
const SVG_PATH_PATTERN = /^[\d\s,.eE+-MmLlHhVvCcSsQqTtAaZz]*$/
const SVG_POINTS_PATTERN = /^[\d\s,.eE+-]*$/
const PERCENT_PATTERN = /^(?:100(?:\.0+)?|[0-9]{1,2}(?:\.[0-9]+)?)%$/
const DRAWING_MAX_DEPTH = 16

function drawingFail(reason) {
  const error = new Error(reason)
  error.openuiDrawing = reason
  return error
}

function drawingReason(error) {
  return error && typeof error === 'object' && typeof error.openuiDrawing === 'string'
    ? error.openuiDrawing
    : 'drawing'
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function formatNumber(value) {
  const rounded = Object.is(value, -0) ? 0 : value
  return String(rounded)
}

function colorVar(name) {
  return Object.prototype.hasOwnProperty.call(COLOR_VARS, name) ? COLOR_VARS[name] : undefined
}

function isElementNode(value) {
  return value != null && typeof value === 'object' && value.type === 'element' && typeof value.typeName === 'string'
}

function lengthValue(value) {
  const number = finiteNumber(value)
  if (number !== null && number > 0) return `${formatNumber(number)}px`
  if (typeof value === 'string' && PERCENT_PATTERN.test(value)) return value
  return null
}

function numericAttr(name, value, { min = -1e6, max = 1e6 } = {}) {
  const number = finiteNumber(value)
  if (number === null) return null
  return `${name}="${formatNumber(clamp(number, min, max))}"`
}

function paintMarkup(props, filled, { includeFill = true } = {}) {
  const parts = []
  if (includeFill) {
    let fill
    if (props.fill !== undefined) fill = colorVar(props.fill) ?? 'none'
    else fill = filled && props.stroke === undefined ? COLOR_VARS.ink : 'none'
    parts.push(`fill="${fill}"`)
  }
  if (props.stroke !== undefined) {
    const stroke = colorVar(props.stroke)
    if (stroke) parts.push(`stroke="${stroke}"`)
  } else if (!filled) {
    parts.push(`stroke="${COLOR_VARS.ink}"`)
  }
  const width = finiteNumber(props.strokeWidth)
  if (width !== null) parts.push(`stroke-width="${formatNumber(clamp(width, 0, 100))}"`)
  else if (!filled) parts.push('stroke-width="2"')
  const opacity = finiteNumber(props.opacity)
  if (opacity !== null) parts.push(`opacity="${formatNumber(clamp(opacity, 0, 1))}"`)
  parts.push('stroke-linecap="round"', 'stroke-linejoin="round"')
  return parts.join(' ')
}

function shapeMarkup(typeName, props, limits) {
  switch (typeName) {
    case 'Circle': {
      const cx = numericAttr('cx', props.cx)
      const cy = numericAttr('cy', props.cy)
      const r = numericAttr('r', props.r, { min: 0, max: 1e6 })
      if (!cx || !cy || !r) return ''
      return `<circle ${cx} ${cy} ${r} ${paintMarkup(props, true)}/>`
    }
    case 'Ellipse': {
      const cx = numericAttr('cx', props.cx)
      const cy = numericAttr('cy', props.cy)
      const rx = numericAttr('rx', props.rx, { min: 0, max: 1e6 })
      const ry = numericAttr('ry', props.ry, { min: 0, max: 1e6 })
      if (!cx || !cy || !rx || !ry) return ''
      return `<ellipse ${cx} ${cy} ${rx} ${ry} ${paintMarkup(props, true)}/>`
    }
    case 'Rect': {
      const x = numericAttr('x', props.x)
      const y = numericAttr('y', props.y)
      const width = numericAttr('width', props.width, { min: 0, max: 1e6 })
      const height = numericAttr('height', props.height, { min: 0, max: 1e6 })
      if (!x || !y || !width || !height) return ''
      const rx = numericAttr('rx', props.rx, { min: 0, max: 1e6 })
      return `<rect ${x} ${y} ${width} ${height}${rx ? ` ${rx}` : ''} ${paintMarkup(props, true)}/>`
    }
    case 'Line': {
      const x1 = numericAttr('x1', props.x1)
      const y1 = numericAttr('y1', props.y1)
      const x2 = numericAttr('x2', props.x2)
      const y2 = numericAttr('y2', props.y2)
      if (!x1 || !y1 || !x2 || !y2) return ''
      return `<line ${x1} ${y1} ${x2} ${y2} ${paintMarkup(props, false, { includeFill: false })}/>`
    }
    case 'Path': {
      const d = typeof props.d === 'string' ? props.d : ''
      if (d.length > limits.svgPathChars) throw drawingFail('svgPathChars')
      if (!SVG_PATH_PATTERN.test(d)) throw drawingFail('path')
      return `<path d="${escapeMarkupAttr(d)}" ${paintMarkup(props, props.fill !== undefined)}/>`
    }
    case 'Polyline':
    case 'Polygon': {
      const points = typeof props.points === 'string' ? props.points : ''
      if (points.length > limits.svgPathChars) throw drawingFail('svgPathChars')
      if (!SVG_POINTS_PATTERN.test(points)) throw drawingFail('points')
      const tag = typeName === 'Polyline' ? 'polyline' : 'polygon'
      return `<${tag} points="${escapeMarkupAttr(points)}" ${paintMarkup(props, typeName === 'Polygon')}/>`
    }
    case 'SvgText': {
      const x = numericAttr('x', props.x)
      const y = numericAttr('y', props.y)
      if (!x || !y) return ''
      const text = typeof props.text === 'string' ? props.text.slice(0, limits.textChars) : ''
      const size = finiteNumber(props.size) ?? 12
      const anchor = ['start', 'middle', 'end'].includes(props.anchor) ? props.anchor : 'start'
      const weight = props.weight === 'semibold' ? 600 : props.weight === 'medium' ? 500 : 400
      const fill = colorVar(props.fill) ?? COLOR_VARS.ink
      return `<text ${x} ${y} font-size="${formatNumber(clamp(size, 1, 512))}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}">${escapeMarkupText(text)}</text>`
    }
    default:
      return ''
  }
}

function buildChildrenMarkup(children, limits, counter, depth) {
  if (!Array.isArray(children)) return ''
  let out = ''
  for (const child of children) {
    if (!isElementNode(child)) continue
    const props = child.props && typeof child.props === 'object' ? child.props : {}
    if (child.typeName === 'G') {
      if (depth >= DRAWING_MAX_DEPTH) throw drawingFail('svgDepth')
      counter.count += 1
      if (counter.count > limits.svgNodes) throw drawingFail('svgNodes')
      out += buildGroupMarkup(props, limits, counter, depth + 1)
      continue
    }
    if (!SHAPE_NAMES.has(child.typeName)) continue
    counter.count += 1
    if (counter.count > limits.svgNodes) throw drawingFail('svgNodes')
    out += shapeMarkup(child.typeName, props, limits)
  }
  return out
}

function buildGroupMarkup(props, limits, counter, depth) {
  let attrs = ''
  if (typeof props.transform === 'string' && isValidSvgTransform(props.transform, limits.transformChars)) {
    attrs += ` transform="${escapeMarkupAttr(props.transform.trim())}"`
  }
  const opacity = finiteNumber(props.opacity)
  if (opacity !== null) attrs += ` opacity="${formatNumber(clamp(opacity, 0, 1))}"`
  const inner = buildChildrenMarkup(props.children, limits, counter, depth)
  return `<g${attrs}>${inner}</g>`
}

function buildSvgDrawing(props, limits) {
  const box = parseSvgViewBox(props.viewBox, limits.svgViewBoxMax)
  if (!box) throw drawingFail('viewBox')
  const label = typeof props.label === 'string' ? props.label.trim().slice(0, 200) : ''
  const width = lengthValue(props.width)
  const height = lengthValue(props.height)
  let attrs = `viewBox="${box.map(formatNumber).join(' ')}" preserveAspectRatio="xMidYMid meet"`
  if (width) attrs += ` width="${width}"`
  if (height) attrs += ` height="${height}"`
  if (label) attrs += ` role="img" aria-label="${escapeMarkupAttr(label)}"`
  else attrs += ' aria-hidden="true" focusable="false"'
  const counter = { count: 0 }
  const body = buildChildrenMarkup(props.children, limits, counter, 0)
  return {
    markup: `<svg ${attrs}>${body}</svg>`,
    naturalWidth: box[2],
    widthStyle: width ?? '100%',
    heightStyle: height ?? undefined,
    hasExplicitWidth: width !== null,
  }
}

function buildStandaloneDrawing(typeName, props, limits) {
  const counter = { count: 1 }
  if (counter.count > limits.svgNodes) throw drawingFail('svgNodes')
  const inner = typeName === 'G'
    ? buildGroupMarkup(props, limits, counter, 1)
    : shapeMarkup(typeName, props, limits)
  if (!inner) throw drawingFail('shape')
  return {
    markup: `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" width="160" aria-hidden="true" focusable="false">${inner}</svg>`,
  }
}

function renderTreeChildren(nodes) {
  return nodes.map((node, index) => {
    if (node.type === 'text') return h(React.Fragment, { key: index }, node.value)
    const props = { key: index, ...node.attrs }
    return h(node.tag, props, node.children.length > 0 ? renderTreeChildren(node.children) : undefined)
  })
}

function fallbackDrawing(reason) {
  return h('div', { className: 'sbo-drawing-fallback', role: 'status' }, `Drawing unavailable: ${reason}`)
}

function renderDrawing(markup, options) {
  const sanitized = sanitizeSvgMarkup(markup, { limits: OPENUI_LIMITS })
  if (!sanitized.ok) return fallbackDrawing(sanitized.reason)
  const root = sanitized.tree.children.find((node) => node.type === 'element' && node.tag === 'svg')
  if (!root) return fallbackDrawing('empty')
  const props = { ...root.attrs, className: options.className, style: options.style }
  return h('svg', props, root.children.length > 0 ? renderTreeChildren(root.children) : undefined)
}

function Svg({ props = {} }) {
  const limits = OPENUI_LIMITS
  let built
  try {
    built = buildSvgDrawing(props, limits)
  } catch (error) {
    return fallbackDrawing(drawingReason(error))
  }
  const style = {
    width: built.widthStyle,
    height: built.heightStyle,
    maxWidth: built.hasExplicitWidth ? undefined : `${Math.max(280, Math.round(built.naturalWidth * 1.5))}px`,
  }
  return renderDrawing(built.markup, { className: 'sbo-svg', style })
}

function standalone(typeName) {
  function OpenUiShape({ props = {} }) {
    const limits = OPENUI_LIMITS
    let built
    try {
      built = buildStandaloneDrawing(typeName, props, limits)
    } catch (error) {
      return fallbackDrawing(drawingReason(error))
    }
    return renderDrawing(built.markup, {
      className: 'sbo-svg sbo-svg-standalone',
      style: { width: '160px', maxWidth: '100%', height: 'auto' },
    })
  }
  OpenUiShape.displayName = `OpenUi${typeName}`
  return OpenUiShape
}

const Circle = standalone('Circle')
const Ellipse = standalone('Ellipse')
const Rect = standalone('Rect')
const Line = standalone('Line')
const Path = standalone('Path')
const Polyline = standalone('Polyline')
const Polygon = standalone('Polygon')
const SvgText = standalone('SvgText')
const G = standalone('G')

export const OPENUI_HTML_DEFAULT_HEIGHT = 200

function htmlFallback(source, reason, limits) {
  return h('div', { className: 'sbo-html-fallback', role: 'status' },
    h('p', { className: 'sbo-html-fallback-title' }, `HTML view unavailable: ${reason}`),
    h('pre', { className: 'sbo-html-source' }, h('code', null, source.slice(0, limits.htmlChars))))
}

function HtmlView({ props = {} }) {
  const limits = OPENUI_LIMITS
  const source = typeof props.html === 'string' ? props.html : ''
  const scheme = useOpenUiColorScheme()
  const rawTitle = typeof props.title === 'string' ? props.title.trim() : ''
  const title = (rawTitle || 'HTML view').slice(0, limits.youtubeTitleChars)
  let height = OPENUI_HTML_DEFAULT_HEIGHT
  if (props.height !== undefined && props.height !== null) {
    const value = finiteNumber(props.height)
    if (value === null || value < limits.htmlHeight.min || value > limits.htmlHeight.max) {
      return htmlFallback(source, 'height', limits)
    }
    height = value
  }
  const sanitized = sanitizeStaticHtml(source, { limits })
  if (!sanitized.ok) return htmlFallback(source, sanitized.reason, limits)
  const srcDoc = buildHtmlSandboxDocument(sanitized.html, { title, colorScheme: scheme })
  return h('figure', { className: 'sbo-htmlview' },
    h('iframe', {
      className: 'sbo-html-frame',
      title,
      srcDoc,
      sandbox: HTML_IFRAME_SANDBOX,
      referrerPolicy: 'no-referrer',
      loading: 'lazy',
      style: { height: `${height}px` },
    }),
    sanitized.removed > 0
      ? h('figcaption', { className: 'sbo-html-note' }, 'Unsupported content was removed.')
      : null)
}

export const openUiDrawingRenderers = Object.freeze({
  Svg,
  G,
  Circle,
  Ellipse,
  Rect,
  Line,
  Path,
  Polyline,
  Polygon,
  SvgText,
  HtmlView,
})

export { Svg, G, Circle, Ellipse, Rect, Line, Path, Polyline, Polygon, SvgText, HtmlView }
