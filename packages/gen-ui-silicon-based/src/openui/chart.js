import React from 'react'
import { OPENUI_LIMITS } from './limits.js'

const h = React.createElement

export const OPENUI_CHART_TYPES = Object.freeze(['bar', 'line', 'area', 'pie', 'donut', 'scatter'])

const CHART_TYPE_LABELS = Object.freeze({
  bar: 'Bar chart',
  line: 'Line chart',
  area: 'Area chart',
  pie: 'Pie chart',
  donut: 'Donut chart',
  scatter: 'Scatter plot',
})

const ALLOWED_PROPS = new Set(['type', 'data', 'x', 'series', 'format', 'stacked', 'height'])
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const DEFAULT_HEIGHT = 280

export const OPENUI_CHART_COLOR_TOKENS = Object.freeze([
  '--dsw-alias-state-business-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-brand-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-alias-state-error-secondary',
  '--dsw-alias-label-secondary',
])

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readField(row, key) {
  const value = row[key]
  return value === undefined ? undefined : value
}

function sanitizeRow(row, limits) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const out = Object.create(null)
  const keys = Object.keys(row)
  if (keys.length > 256) return null
  for (const key of keys) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 128) return null
    if (FORBIDDEN_KEYS.has(key)) return null
    const value = row[key]
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null
      out[key] = value
    } else if (typeof value === 'string') {
      if (value.length > 512) return null
      out[key] = value
    } else {
      return null
    }
  }
  return out
}

function numericValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  }
  return null
}

function rowColumns(rows) {
  const columns = []
  const seen = new Set()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue
      seen.add(key)
      columns.push(key)
    }
  }
  return columns
}

export function validateChartProps(props, limits = OPENUI_LIMITS) {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return { ok: false, reason: 'props' }
  for (const key of Object.keys(props)) {
    if (props[key] !== undefined && !ALLOWED_PROPS.has(key)) return { ok: false, reason: 'unexpected-prop' }
  }
  const type = props.type
  if (typeof type !== 'string' || !OPENUI_CHART_TYPES.includes(type)) return { ok: false, reason: 'type' }

  let height = DEFAULT_HEIGHT
  if (props.height !== undefined && props.height !== null) {
    const value = finiteNumber(props.height)
    if (value === null || value < limits.chartHeight.min || value > limits.chartHeight.max) {
      return { ok: false, reason: 'height' }
    }
    height = value
  }
  if (type === 'pie' || type === 'donut') height = 280

  let format = 'number'
  if (props.format !== undefined && props.format !== null) {
    if (props.format !== 'number' && props.format !== 'percent') return { ok: false, reason: 'format' }
    format = props.format
  }
  if (props.stacked !== undefined && props.stacked !== null && typeof props.stacked !== 'boolean') {
    return { ok: false, reason: 'stacked' }
  }
  const stacked = props.stacked === true

  if (props.x !== undefined && props.x !== null) {
    if (typeof props.x !== 'string' || props.x.length === 0 || props.x.length > 128) {
      return { ok: false, reason: 'x' }
    }
  }
  if (props.series !== undefined && props.series !== null) {
    if (!Array.isArray(props.series) || props.series.length > limits.chartSeries) {
      return { ok: false, reason: 'chartSeries' }
    }
    for (const key of props.series) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 128) {
        return { ok: false, reason: 'series' }
      }
    }
  }
  if (!Array.isArray(props.data)) return { ok: false, reason: 'data' }
  if (props.data.length > limits.chartPoints) return { ok: false, reason: 'chartPoints' }

  const rows = []
  for (const raw of props.data) {
    const row = sanitizeRow(raw, limits)
    if (!row) return { ok: false, reason: 'data' }
    rows.push(row)
  }

  const columns = rowColumns(rows)
  if (rows.length === 0) {
    return {
      ok: true,
      model: Object.freeze({
        type,
        rows: Object.freeze([]),
        x: typeof props.x === 'string' ? props.x : '',
        series: Object.freeze([]),
        format,
        stacked,
        height,
        empty: true,
      }),
    }
  }

  let x = props.x
  if (x === undefined || x === null) {
    if (type === 'scatter') {
      x = columns.find((key) => rows.some((row) => typeof readField(row, key) === 'number')) ?? columns[0]
    } else {
      x = columns.find((key) => rows.some((row) => typeof readField(row, key) === 'string')) ?? columns[0]
    }
  }
  if (typeof x !== 'string' || !columns.includes(x)) return { ok: false, reason: 'x' }

  if (type === 'scatter') {
    for (const row of rows) {
      if (numericValue(readField(row, x)) === null) return { ok: false, reason: 'x' }
    }
  }

  let series
  if (Array.isArray(props.series) && props.series.length > 0) {
    series = [...new Set(props.series)]
    if (series.length > limits.chartSeries) return { ok: false, reason: 'chartSeries' }
    for (const key of series) {
      if (key === x || !columns.includes(key)) return { ok: false, reason: 'series' }
    }
  } else {
    series = columns.filter((key) => key !== x && rows.some((row) => typeof readField(row, key) === 'number'))
    if (series.length > limits.chartSeries) return { ok: false, reason: 'chartSeries' }
  }
  if (type === 'pie' || type === 'donut') series = series.slice(0, 1)
  if (series.length === 0) return { ok: false, reason: 'series' }

  const model = Object.freeze({
    type,
    rows: Object.freeze(rows),
    x,
    series: Object.freeze(series),
    format,
    stacked,
    height,
    empty: false,
  })
  return { ok: true, model }
}

export function chartModelKey(model) {
  if (!model) return ''
  try {
    return JSON.stringify([model.type, model.x, model.series, model.format, model.stacked, model.height, model.rows])
  } catch {
    return `${model.type}:${Date.now()}`
  }
}

export function chartAccessibleName(model) {
  const base = CHART_TYPE_LABELS[model.type] ?? 'Chart'
  const fields = model.series.length > 0
    ? `${model.series.join(', ')} by ${model.x}`
    : model.x
  return fields ? `${base}: ${fields}` : base
}

export function formatChartNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function buildChartTable(model) {
  const columns = [model.x, ...model.series]
  const align = [
    model.type === 'scatter' || model.rows.some((row) => typeof readField(row, model.x) === 'number') ? 'right' : 'left',
    ...model.series.map(() => 'right'),
  ]
  let total = 0
  const percent = (model.type === 'pie' || model.type === 'donut') && model.format === 'percent'
  if (percent) {
    const key = model.series[0]
    for (const row of model.rows) total += numericValue(readField(row, key)) ?? 0
  }
  const cell = (key, raw, isX) => {
    if (raw === undefined || raw === null) return ''
    if (isX) {
      if (typeof raw === 'number') return formatChartNumber(raw)
      return typeof raw === 'string' ? raw : ''
    }
    const numeric = numericValue(raw)
    if (numeric === null) return typeof raw === 'string' ? raw : ''
    if (percent) {
      if (!(total > 0)) return '0%'
      return `${((numeric / total) * 100).toFixed(1)}%`
    }
    return formatChartNumber(numeric)
  }
  const rows = model.rows.map((row) => [
    cell(model.x, readField(row, model.x), true),
    ...model.series.map((key) => cell(key, readField(row, key), false)),
  ])
  return { columns, align, rows }
}

function normalizePalette(palette) {
  if (!Array.isArray(palette)) return []
  const out = []
  for (const item of palette) {
    if (typeof item !== 'string') continue
    const value = item.trim()
    if (!value || value.length > 64) continue
    if (/[;{}<>\\]/.test(value) || /url\s*\(/i.test(value) || /expression\s*\(/i.test(value)) continue
    out.push(value)
    if (out.length >= OPENUI_LIMITS.chartSeries) break
  }
  return out
}

function animationOff() {
  return { enter: { type: null }, update: { type: null }, exit: { type: null } }
}

export function buildG2Spec(model, options = {}) {
  const palette = normalizePalette(options.palette)
  const type = model.type
  const safeValue = (raw) => {
    const numeric = numericValue(raw)
    return numeric === null ? 0 : numeric
  }

  if (type === 'pie' || type === 'donut') {
    const valueKey = model.series[0]
    const data = model.rows.map((row) => ({
      category: readField(row, model.x) ?? '',
      value: safeValue(readField(row, valueKey)),
    }))
    const spec = {
      type: 'view',
      animate: animationOff(),
      interaction: { tooltip: { wait: 16 } },
      coordinate: { type: 'theta', outerRadius: 0.8, innerRadius: type === 'donut' ? 0.55 : 0 },
      legend: { color: { position: 'bottom' } },
      children: [{
        type: 'interval',
        data,
        animate: animationOff(),
        transform: [{ type: 'stackY' }],
        encode: { y: 'value', color: 'category' },
      }],
    }
    if (palette.length > 0) spec.scale = { color: { range: palette } }
    return spec
  }

  const long = []
  for (const row of model.rows) {
    const category = type === 'scatter'
      ? (numericValue(readField(row, model.x)) ?? 0)
      : (readField(row, model.x) ?? '')
    for (const key of model.series) {
      long.push({ category, series: key, value: safeValue(readField(row, key)) })
    }
  }
  const encode = { x: 'category', y: 'value', color: 'series' }
  let mark
  if (type === 'bar') {
    mark = {
      type: 'interval',
      data: long,
      animate: animationOff(),
      transform: [{ type: model.stacked ? 'stackY' : 'dodgeX' }],
      encode,
    }
  } else if (type === 'line') {
    mark = { type: 'line', data: long, animate: animationOff(), encode }
  } else if (type === 'area') {
    mark = { type: 'area', data: long, animate: animationOff(), encode }
    if (model.stacked) mark.transform = [{ type: 'stackY' }]
  } else {
    mark = { type: 'point', data: long, animate: animationOff(), encode }
  }
  const spec = {
    type: 'view',
    animate: animationOff(),
    interaction: { tooltip: { wait: 16 } },
    children: [mark],
  }
  if (palette.length > 0) spec.scale = { color: { range: palette } }
  if (model.series.length > 1) spec.legend = { color: { position: 'bottom' } }
  return spec
}

export function readChartPalette(container) {
  if (!container || typeof getComputedStyle !== 'function') return []
  try {
    const style = getComputedStyle(container)
    if (!style || typeof style.getPropertyValue !== 'function') return []
    return normalizePalette(OPENUI_CHART_COLOR_TOKENS.map((name) => style.getPropertyValue(name)))
  } catch {
    return []
  }
}

let chartRuntimePromise = null

export function loadOpenUiChartRuntime() {
  if (!chartRuntimePromise) {
    chartRuntimePromise = Promise.all([import('@antv/g2'), import('@antv/g-svg')])
      .then(([g2, gsvg]) => ({ Chart: g2.Chart, Renderer: gsvg.Renderer }))
      .catch((error) => {
        chartRuntimePromise = null
        throw error
      })
  }
  return chartRuntimePromise
}

export function mountOpenUiChart(container, model, options = {}) {
  if (!model || model.empty) throw new Error('No chart data')
  const runtime = options.runtime
  if (!runtime || typeof runtime.Chart !== 'function') throw new Error('Chart runtime unavailable')
  const RendererClass = options.Renderer ?? runtime.Renderer
  const renderer = options.renderer ?? (typeof RendererClass === 'function' ? new RendererClass() : undefined)
  const dark = (options.scheme ?? 'light') === 'dark'
  const chartOptions = {
    container,
    autoFit: true,
    theme: dark ? 'classicDark' : 'classic',
  }
  if (renderer !== undefined) chartOptions.renderer = renderer
  const chart = new runtime.Chart(chartOptions)
  const spec = buildG2Spec(model, { dark, palette: options.palette })
  let target = chart
  if (typeof chart.options === 'function') {
    const next = chart.options(spec)
    if (next && typeof next.render === 'function') target = next
  }
  const renderResult = typeof target.render === 'function' ? target.render() : undefined
  // G2 的 Tooltip 组件还有一个 60ms 的 showDelay 节流（默认值只存在于
  // @antv/component 内部，G2 没有把它暴露成交互选项）。不关掉它，
  // 即使把 pointermove 的 wait 调小，位置仍只能每秒更新约 16 次。
  // 另外它每次更新都会反复读 offsetWidth/offsetHeight（一次 pointermove
  // 实测 3 次、约 25ms）来决定 tooltip 的尺寸和位置；在这么长的消息 DOM
  // 里，每次读取都会强制同步布局。这里直接把位置写成原来的 right-bottom
  // 公式，去掉这些只为自动翻转而做的尺寸读取。
  const tuneTooltip = () => {
    const tooltip = container.tooltipElement
    if (!tooltip || tooltip.__openuiFastTooltip) return
    tooltip.__openuiFastTooltip = true
    if (tooltip.attributes && tooltip.attributes.showDelay !== 0) tooltip.attributes.showDelay = 0
    const originalUpdatePosition = tooltip.updatePosition
    tooltip.updatePosition = function updatePositionWithoutLayout() {
      const attributes = this.attributes ?? {}
      if ((attributes.position ?? 'right-bottom') !== 'right-bottom') {
        originalUpdatePosition.call(this)
        return
      }
      const offset = attributes.offset ?? [10, 10]
      const containerOffset = attributes.container ?? { x: 0, y: 0 }
      this.element.style.left = `${(attributes.x ?? 0) + (containerOffset.x ?? 0) + (offset[0] ?? 0)}px`
      this.element.style.top = `${(attributes.y ?? 0) + (containerOffset.y ?? 0) + (offset[1] ?? 0)}px`
    }
  }
  container.addEventListener?.('pointermove', tuneTooltip, { passive: true })
  container.addEventListener?.('pointerenter', tuneTooltip, { passive: true })
  let destroyed = false
  return {
    chart,
    spec,
    renderer,
    chartOptions,
    ready: Promise.resolve(renderResult),
    destroy() {
      if (destroyed) return
      destroyed = true
      container.removeEventListener?.('pointermove', tuneTooltip)
      container.removeEventListener?.('pointerenter', tuneTooltip)
      try {
        if (typeof chart.destroy === 'function') chart.destroy()
      } catch {
        // Chart teardown must never break the surrounding reply.
      }
    },
  }
}

export async function createOpenUiChart(container, model, options = {}) {
  const runtime = options.runtime ?? await loadOpenUiChartRuntime()
  if (options.isCancelled?.()) return null
  const handle = mountOpenUiChart(container, model, { ...options, runtime })
  options.onMount?.(handle)
  try {
    await handle.ready
  } catch (error) {
    handle.destroy()
    throw error
  }
  if (options.isCancelled?.()) {
    handle.destroy()
    return null
  }
  return handle
}

const OpenUiThemeContext = React.createContext(null)

let themeSource = null

export function configureOpenUiTheme(source) {
  if (source == null) {
    themeSource = null
    return
  }
  if (typeof source === 'function') {
    themeSource = { read: source, subscribe: null }
    return
  }
  if (typeof source === 'object') {
    const read = typeof source.get === 'function' ? source.get : source.read
    themeSource = {
      read: typeof read === 'function' ? read : null,
      subscribe: typeof source.subscribe === 'function' ? source.subscribe : null,
    }
  }
}

export function OpenUiThemeProvider({ useTheme, children }) {
  const value = typeof useTheme === 'function'
    ? useTheme((theme) => theme?.active?.colorScheme)
    : null
  const scheme = value === 'dark' || value === 'light' ? value : null
  return h(OpenUiThemeContext.Provider, { value: scheme }, children)
}

export function readOpenUiColorScheme() {
  if (themeSource?.read) {
    try {
      const value = themeSource.read()
      if (value === 'dark' || value === 'light') return value
    } catch {
      // Fall through to the host CSS and media-query hints.
    }
  }
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    if (root && typeof getComputedStyle === 'function') {
      try {
        const colorScheme = getComputedStyle(root).colorScheme || ''
        const dark = /\bdark\b/.test(colorScheme)
        const light = /\blight\b/.test(colorScheme)
        if (dark && !light) return 'dark'
        if (light && !dark) return 'light'
      } catch {
        // Ignore computed style failures in constrained environments.
      }
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark'
    } catch {
      // Ignore matchMedia failures.
    }
  }
  return 'light'
}

function subscribeColorScheme(listener) {
  if (themeSource?.subscribe) {
    try {
      const unsubscribe = themeSource.subscribe(listener)
      if (typeof unsubscribe === 'function') return unsubscribe
    } catch {
      // Fall back to media query subscription.
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      const media = window.matchMedia('(prefers-color-scheme: dark)')
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', listener)
        return () => media.removeEventListener('change', listener)
      }
      if (typeof media.addListener === 'function') {
        media.addListener(listener)
        return () => media.removeListener(listener)
      }
    } catch {
      return () => {}
    }
  }
  return () => {}
}

export function useOpenUiColorScheme() {
  const provided = React.useContext(OpenUiThemeContext)
  const [detected, setDetected] = React.useState(() => readOpenUiColorScheme())
  React.useEffect(() => {
    if (provided) return undefined
    setDetected(readOpenUiColorScheme())
    return subscribeColorScheme(() => setDetected(readOpenUiColorScheme()))
  }, [provided])
  return provided ?? detected
}
