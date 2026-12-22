import React from 'react'
import { OPENUI_LIMITS } from './limits.js'
import { getOpenUiControls } from './components.js'
import {
  OPENUI_CHART_TYPES,
  buildChartTable,
  chartAccessibleName,
  chartModelKey,
  createOpenUiChart,
  readChartPalette,
  useOpenUiColorScheme,
  validateChartProps,
} from './chart.js'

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

const RADIUS_VARS = Object.freeze({
  sm: 'var(--dsw-radius-sm, 6px)',
  md: 'var(--dsw-radius-md, 8px)',
  lg: 'var(--dsw-radius-lg, 12px)',
  xl: 'var(--dsw-radius-xl, 14px)',
  full: '999px',
})

const ICON_SIZES = Object.freeze({ sm: 14, md: 18, lg: 24, xl: 32 })
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const NUMERIC_CELL = /^[-+\u2212]?[$€£¥₹]?\s?\d[\d,]*(?:\.\d+)?\s?(?:%|[kKmMbB]|bn)?$/

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function colorVar(name) {
  return Object.prototype.hasOwnProperty.call(COLOR_VARS, name) ? COLOR_VARS[name] : undefined
}

function radiusValue(value) {
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(RADIUS_VARS, value)) return RADIUS_VARS[value]
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= OPENUI_LIMITS.radiusMax) return `${value}px`
  return undefined
}

function ActionButton({ children, onClick, ...rest }) {
  const Button = getOpenUiControls()?.Button
  if (Button) {
    return h(Button, { type: 'button', variant: 'outline', size: 'sm', onClick, ...rest }, children)
  }
  return h('button', { type: 'button', className: 'sbo-action', onClick, ...rest }, children)
}

export function isSafeHttpsUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > OPENUI_LIMITS.urlChars) return false
  if (/[\u0000-\u001f\u007f\s\\]/.test(value)) return false
  if (!/^https:\/\//i.test(value)) return false
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return false
    if (!url.hostname) return false
    if (url.username || url.password) return false
    return true
  } catch {
    return false
  }
}

export function parseYouTubeVideo(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text.length > OPENUI_LIMITS.urlChars) return null
  if (YOUTUBE_ID.test(text)) {
    return {
      id: text,
      watchUrl: `https://www.youtube.com/watch?v=${text}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${text}`,
    }
  }
  if (!/^https:\/\//i.test(text) || /\s/.test(text)) return null
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase()
  let id = null
  if (host === 'youtu.be') {
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts.length === 1) id = parts[0]
  } else if (host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'youtube.com') {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v')
    } else {
      const match = /^\/shorts\/([A-Za-z0-9_-]{11})$/.exec(url.pathname)
      if (match) id = match[1]
    }
  }
  if (!id || !YOUTUBE_ID.test(id)) return null
  return {
    id,
    watchUrl: `https://www.youtube.com/watch?v=${id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function Image({ props = {} }) {
  const src = typeof props.src === 'string' ? props.src : ''
  const alt = typeof props.alt === 'string' ? props.alt : ''
  const valid = isSafeHttpsUrl(src)
  const ratioRange = OPENUI_LIMITS.imageAspectRatio
  const ratioNumber = finiteNumber(props.aspectRatio)
  const ratio = ratioNumber === null ? 1.5 : clamp(ratioNumber, ratioRange.min, ratioRange.max)
  const fit = props.fit === 'contain' ? 'contain' : 'cover'
  const radius = radiusValue(props.radius)
  const roundClass = props.radius === 'full' ? ' sbo-round' : ''
  const [phase, setPhase] = React.useState('idle')

  React.useEffect(() => {
    setPhase('idle')
  }, [src])

  if (!valid) {
    return h('figure', { className: 'sbo-media sbo-media-blocked' },
      h('div', { className: 'sbo-media-placeholder' },
        h('p', { className: 'sbo-media-title' }, alt || 'Image unavailable'),
        h('p', { className: 'sbo-media-desc' }, 'Only https image URLs can be loaded.')),
      alt ? h('figcaption', { className: 'sbo-media-caption' }, alt) : null)
  }

  const frameStyle = { aspectRatio: String(ratio), borderRadius: radius }
  return h('figure', { className: `sbo-media${roundClass}` },
    h('div', { className: `sbo-media-frame${roundClass}`, style: frameStyle },
      phase === 'loaded'
        ? h('img', {
          className: `sbo-media-image sbo-media-fit-${fit}`,
          src,
          alt,
          loading: 'lazy',
          decoding: 'async',
          referrerPolicy: 'no-referrer',
          onError: () => setPhase('failed'),
        })
        : h('div', { className: 'sbo-media-placeholder', role: phase === 'failed' ? 'alert' : undefined },
          h('p', { className: 'sbo-media-title' }, alt || 'Image'),
          h('p', { className: 'sbo-media-desc' },
            phase === 'failed'
              ? 'Image failed to load. The link and description are kept.'
              : `Loads from ${hostOf(src)} only after you click.`),
          h('div', { className: 'sbo-media-actions' },
            h(ActionButton, { onClick: () => setPhase('loaded') }, phase === 'failed' ? 'Retry image' : 'Load image'),
            h('a', {
              className: 'sbo-media-link',
              href: src,
              target: '_blank',
              rel: 'noopener noreferrer',
            }, 'Open link')))),
    h('figcaption', { className: 'sbo-media-caption' }, alt))
}

function YouTube({ props = {} }) {
  const parsed = parseYouTubeVideo(props.video)
  const rawTitle = typeof props.title === 'string' ? props.title.trim() : ''
  const title = (rawTitle || 'YouTube video').slice(0, OPENUI_LIMITS.youtubeTitleChars)
  const [loaded, setLoaded] = React.useState(false)

  React.useEffect(() => {
    setLoaded(false)
  }, [parsed?.id])

  if (!parsed) {
    return h('figure', { className: 'sbo-youtube sbo-media-blocked' },
      h('div', { className: 'sbo-youtube-card' },
        h('p', { className: 'sbo-media-title' }, title),
        h('p', { className: 'sbo-media-desc' }, 'Video unavailable: only YouTube IDs or https YouTube links are accepted.')))
  }

  return h('figure', { className: 'sbo-youtube' },
    h('div', { className: 'sbo-youtube-card' },
      h('p', { className: 'sbo-media-title' }, title),
      h('p', { className: 'sbo-media-desc' }, `YouTube video ${parsed.id}`),
      loaded
        ? h('div', { className: 'sbo-youtube-embed' },
          h('iframe', {
            className: 'sbo-youtube-frame',
            src: parsed.embedUrl,
            title,
            loading: 'lazy',
            allow: 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen',
            allowFullScreen: true,
            referrerPolicy: 'no-referrer',
            sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups',
          }))
        : h('div', { className: 'sbo-media-actions' },
          h(ActionButton, { onClick: () => setLoaded(true) }, 'Load video')),
      h('p', { className: 'sbo-youtube-links' },
        h('a', {
          className: 'sbo-media-link',
          href: parsed.watchUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
        }, 'Open on YouTube'))))
}

function Icon({ props = {} }) {
  const name = typeof props.name === 'string' ? props.name.trim() : ''
  const icons = getOpenUiControls()?.icons
  const IconComponent = name && icons && Object.prototype.hasOwnProperty.call(icons, name) ? icons[name] : null
  if (!IconComponent) {
    return h('span', {
      className: 'sbo-icon sbo-icon-empty',
      'aria-hidden': 'true',
      'data-sbo-icon': name.slice(0, 64),
    })
  }
  const size = ICON_SIZES[props.size] ?? ICON_SIZES.md
  return h('span', {
    className: 'sbo-icon',
    'aria-hidden': 'true',
    'data-sbo-icon': name,
    style: { width: `${size}px`, height: `${size}px`, color: colorVar(props.color) },
  }, h(IconComponent, { size }))
}

function isOpenUiElement(value) {
  return value != null && typeof value === 'object' && value.type === 'element' && typeof value.typeName === 'string'
}

export function clampText(value, max) {
  const text = String(value ?? '')
  if (text.length <= max) return text
  if (max <= 1) return text.slice(0, Math.max(0, max))
  return `${text.slice(0, max - 1)}\u2026`
}

function isNumericCell(value) {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '' || /^(?:n\/a|—|–|-)$/i.test(trimmed)) return false
    return NUMERIC_CELL.test(trimmed)
  }
  return false
}

export function normalizeTableProps(props = {}, limits = OPENUI_LIMITS) {
  const rawColumns = Array.isArray(props.columns) ? props.columns : []
  const columns = rawColumns
    .slice(0, limits.tableColumns)
    .map((column) => clampText(typeof column === 'string' ? column : String(column ?? ''), 256))
  const rawRows = Array.isArray(props.rows) ? props.rows : []
  const rows = rawRows
    .slice(0, limits.tableRows)
    .map((row) => (Array.isArray(row) ? row.slice(0, limits.tableColumns) : []))
  const numeric = columns.map((_, index) => {
    const values = rows
      .map((row) => row[index])
      .filter((value) => value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === ''))
    return values.length > 0 && values.every(isNumericCell)
  })
  return { columns, rows, numeric }
}

function formatCell(value, renderNode, limits) {
  if (isOpenUiElement(value)) {
    return typeof renderNode === 'function' ? renderNode(value) : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  if (typeof value === 'string') return clampText(value, limits.tableCellChars)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return ''
}

function Table({ props = {}, renderNode }) {
  const limits = OPENUI_LIMITS
  const { columns, rows, numeric } = normalizeTableProps(props, limits)
  if (columns.length === 0 || rows.length === 0) {
    return h('div', { className: 'sbo-table-empty', role: 'status' }, 'No data')
  }
  return h('div', {
    className: 'sbo-table-wrap',
    tabIndex: 0,
    role: 'region',
    'aria-label': 'Table, scroll horizontally if needed',
  },
  h('table', { className: 'sbo-table', style: { '--sbo-table-columns': String(columns.length) } },
    h('thead', null,
      h('tr', null, columns.map((column, index) => h('th', {
        key: index,
        scope: 'col',
        className: numeric[index] ? 'sbo-table-num' : undefined,
        'data-align': numeric[index] ? 'right' : 'left',
      }, column)))),
    h('tbody', null,
      rows.map((row, rowIndex) => h('tr', { key: rowIndex },
        columns.map((_, columnIndex) => h('td', {
          key: columnIndex,
          className: numeric[columnIndex] ? 'sbo-table-num' : undefined,
          'data-align': numeric[columnIndex] ? 'right' : 'left',
        }, formatCell(row[columnIndex], renderNode, limits))))))))
}

function Chart({ props = {} }) {
  const result = validateChartProps(props)
  const model = result.ok ? result.model : null
  const modelKey = model ? chartModelKey(model) : ''
  const scheme = useOpenUiColorScheme()
  const containerRef = React.useRef(null)
  const handleRef = React.useRef(null)
  const [status, setStatus] = React.useState('idle')

  React.useEffect(() => {
    if (!model || model.empty) return undefined
    const container = containerRef.current
    if (!container) return undefined
    let disposed = false
    let handle = null
    setStatus('loading')
    createOpenUiChart(container, model, {
      scheme,
      palette: readChartPalette(container),
      isCancelled: () => disposed,
      onMount: (instance) => {
        handle = instance
        handleRef.current = instance
      },
    }).then((instance) => {
      if (disposed || !instance) return
      handle = instance
      handleRef.current = instance
      setStatus('ready')
    }).catch(() => {
      if (!disposed) setStatus('failed')
    })
    return () => {
      disposed = true
      const instance = handleRef.current ?? handle
      handleRef.current = null
      if (instance) instance.destroy()
    }
  }, [modelKey, scheme])

  if (!result.ok) {
    return h('div', { className: 'sbo-chart-fallback', role: 'status' },
      `Chart unavailable: ${result.reason}`)
  }
  if (!model || model.empty) {
    return h('figure', { className: 'sbo-chart sbo-chart-empty' },
      h('div', { className: 'sbo-chart-empty-state', role: 'status' }, 'No chart data'))
  }
  const name = chartAccessibleName(model)
  const table = buildChartTable(model)
  const percentNote = (model.type === 'pie' || model.type === 'donut') && model.format === 'percent'
    ? ' (percent of total)'
    : ''
  const caption = `${name}${percentNote}`
  return h('figure', { className: 'sbo-chart', 'aria-label': name },
    h('div', { className: 'sbo-chart-plot-wrap', style: { height: `${model.height}px` } },
      h('div', {
        className: 'sbo-chart-plot',
        ref: containerRef,
        role: 'img',
        'aria-label': name,
      })),
    h('figcaption', { className: 'sbo-chart-caption' }, caption),
    status === 'failed'
      ? h('p', { className: 'sbo-chart-status', role: 'status' },
        'Chart rendering failed; showing the data table.')
      : null,
    h('details', { className: 'sbo-chart-data' },
      h('summary', null, 'Data table'),
      h('div', { className: 'sbo-table-wrap', tabIndex: 0, role: 'region', 'aria-label': `${name} data table` },
        h('table', {
          className: 'sbo-table sbo-chart-table',
          style: { '--sbo-table-columns': String(table.columns.length) },
        },
          h('thead', null,
            h('tr', null, table.columns.map((column, index) => h('th', {
              key: index,
              scope: 'col',
              className: table.align[index] === 'right' ? 'sbo-table-num' : undefined,
            }, column)))),
          h('tbody', null,
            table.rows.map((row, rowIndex) => h('tr', { key: rowIndex },
              row.map((cell, columnIndex) => h('td', {
                key: columnIndex,
                className: table.align[columnIndex] === 'right' ? 'sbo-table-num' : undefined,
              }, cell)))))))))
}

export const CELEBRATION_DURATION_MS = 2200
export const OPENUI_CONFETTI_COUNT = 36

export function createCelebrationRunner(options = {}) {
  const duration = options.durationMs ?? CELEBRATION_DURATION_MS
  const setTimer = options.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer = options.clearTimeout ?? ((id) => globalThis.clearTimeout(id))
  const onChange = options.onChange ?? (() => {})
  let previous = typeof options.initial === 'boolean' ? options.initial : null
  let active = false
  let timer = null
  let sequence = 0
  let disposed = false

  function clearTimerOnly() {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  function stop() {
    clearTimerOnly()
    if (active) {
      active = false
      onChange(false, sequence)
    }
  }

  function update(when, reducedMotion = false) {
    if (disposed) return
    const next = when === true
    const rising = previous === false && next
    previous = next
    if (!rising || reducedMotion) return
    clearTimerOnly()
    active = true
    sequence += 1
    onChange(true, sequence)
    timer = setTimer(() => {
      timer = null
      if (active) {
        active = false
        onChange(false, sequence)
      }
    }, duration)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stop()
  }

  return { update, stop, dispose, getActive: () => active, isDisposed: () => disposed }
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function subscribeReducedMotion(listener) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  try {
    const media = window.matchMedia(REDUCED_MOTION_QUERY)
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
  return () => {}
}

function getReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches === true
  } catch {
    return false
  }
}

function getReducedMotionServer() {
  return false
}

function Celebration({ props = {} }) {
  const [active, setActive] = React.useState(false)
  const [burstId, setBurstId] = React.useState(0)
  const runnerRef = React.useRef(null)
  if (runnerRef.current === null) {
    runnerRef.current = createCelebrationRunner({
      onChange: (running, id) => {
        setActive(running)
        if (running) setBurstId(id)
      },
    })
  }
  const reducedMotion = React.useSyncExternalStore(subscribeReducedMotion, getReducedMotion, getReducedMotionServer)
  const when = Boolean(props.when)

  React.useEffect(() => {
    runnerRef.current.update(when, reducedMotion)
  }, [when, reducedMotion])

  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') runnerRef.current?.stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  React.useEffect(() => () => {
    runnerRef.current?.dispose()
  }, [])

  if (!active || reducedMotion) return null

  return h('div', { className: 'sbo-celebration', 'aria-hidden': 'true' },
    Array.from({ length: OPENUI_CONFETTI_COUNT }, (_, index) => h('i', {
      key: `${burstId}-${index}`,
      className: `sbo-confetti sbo-confetti-${(index % 6) + 1}`,
      style: {
        left: `${(index * 37) % 100}%`,
        animationDelay: `${(index % 10) * 40}ms`,
        animationDuration: `${1200 + ((index * 53) % 900)}ms`,
        '--sbo-confetti-drift': `${((index * 71) % 200) - 100}px`,
        '--sbo-confetti-spin': `${(index * 97) % 720}deg`,
      },
    })))
}

export const openUiDataRenderers = Object.freeze({
  Image,
  Icon,
  Table,
  Chart,
  YouTube,
  Celebration,
})

export { OPENUI_CHART_TYPES }
