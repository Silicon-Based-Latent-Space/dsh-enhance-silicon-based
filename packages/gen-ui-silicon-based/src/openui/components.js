import React from 'react'
import { OPENUI_LIMITS } from './limits.js'

const h = React.createElement

let controls = null
// Renderers are registered by the Client entry (renderers.js) because they import
// the official controls; the contract in catalog.js must stay loadable in Node
// for spec and prompt generation.
let renderers = null

export function configureOpenUiControls(next) {
  controls = next ?? null
}

export function getOpenUiControls() {
  return controls
}

export function configureOpenUiRenderers(next) {
  renderers = next ?? null
}

export function getOpenUiRenderers() {
  return renderers
}

const FG = Object.freeze({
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
  chart6: 'var(--dsw-alias-state-business-primary)',
})

const BG = Object.freeze({
  ink: 'var(--dsw-alias-label-primary)',
  muted: 'var(--dsw-alias-bg-module-platform)',
  faint: 'var(--dsw-alias-bg-module-platform)',
  surface: 'var(--dsw-alias-bg-module-platform)',
  info: 'var(--dsw-alias-state-business-tertiary)',
  success: 'var(--dsw-alias-state-success-tertiary)',
  warning: 'var(--dsw-alias-state-warn-tertiary)',
  danger: 'var(--dsw-alias-interactive-bg-hover-danger)',
  purple: 'var(--dsw-alias-bg-module-platform)',
  pink: 'var(--dsw-alias-interactive-bg-hover-danger)',
  chart1: 'var(--dsw-alias-state-business-tertiary)',
  chart2: 'var(--dsw-alias-state-success-tertiary)',
  chart3: 'var(--dsw-alias-state-business-tertiary)',
  chart4: 'var(--dsw-alias-state-warn-tertiary)',
  chart5: 'var(--dsw-alias-interactive-bg-hover-danger)',
  chart6: 'var(--dsw-alias-state-business-tertiary)',
})

const ALIGN = Object.freeze({ start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' })
const JUSTIFY = Object.freeze({ start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' })
const RADIUS = Object.freeze({
  sm: 'var(--dsw-radius-sm, 6px)',
  md: 'var(--dsw-radius-md, 8px)',
  lg: 'var(--dsw-radius-lg, 12px)',
  xl: 'var(--dsw-radius-xl, 14px)',
})
const PERCENT = /^(?:100(?:\.0+)?|[0-9]{1,2}(?:\.[0-9]+)?)%$/
const TITLE_LEVEL = Object.freeze({ '3xl': 1, '2xl': 2, xl: 2, lg: 2, md: 3, sm: 4 })
const BADGE_TONES = Object.freeze({
  neutral: 'neutral',
  info: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  purple: 'neutral',
  pink: 'neutral',
})

function space(value) {
  if (!Number.isFinite(value)) return undefined
  return `${Math.min(200, Math.max(0, value)) * 4}px`
}

function length(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return `${value}px`
  if (typeof value === 'string' && PERCENT.test(value)) return value
  return undefined
}

function radius(value) {
  if (typeof value === 'string') return RADIUS[value]
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= OPENUI_LIMITS.radiusMax) return `${value}px`
  return undefined
}

function renderChildren(renderNode, value) {
  if (typeof renderNode === 'function') return renderNode(value)
  return Array.isArray(value) ? value : value == null ? null : String(value)
}

function safeHref(url) {
  return typeof url === 'string'
    && url.length <= OPENUI_LIMITS.urlChars
    && /^https?:\/\/[^\s]+$/i.test(url)
}

function renderInline(text, prefix = 'i') {
  if (typeof text !== 'string') return text == null ? '' : String(text)
  if (!/[*`[]/.test(text)) return text
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g
  const out = []
  let last = 0
  let index = 0
  let match
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${prefix}-${index++}`
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      out.push(h('strong', { key, className: 'sbo-strong' }, token.slice(2, -2)))
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      out.push(h('em', { key, className: 'sbo-em' }, token.slice(1, -1)))
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      out.push(h('code', { key, className: 'sbo-inline-code' }, token.slice(1, -1)))
    } else if (token.startsWith('[')) {
      const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(token)
      if (link && safeHref(link[2])) {
        out.push(h('a', {
          key, className: 'sbo-link', href: link[2], target: '_blank', rel: 'noopener noreferrer',
        }, link[1]))
      } else {
        out.push(token)
      }
    } else {
      out.push(token)
    }
    last = match.index + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function renderRich(text, renderNode, prefix = 't') {
  if (Array.isArray(text)) {
    return text.map((part, index) => {
      if (typeof part === 'string') return h(React.Fragment, { key: `${prefix}-${index}` }, renderInline(part, `${prefix}-${index}`))
      return h(React.Fragment, { key: `${prefix}-${index}` }, renderChildren(renderNode, part))
    })
  }
  return renderInline(text, prefix)
}

function Col({ props = {}, renderNode }) {
  const { children, gap, align } = props
  const flow = gap == null
  const style = {
    gap: gap == null ? undefined : space(gap),
    alignItems: ALIGN[align],
    textAlign: align === 'center' || align === 'end' ? align : undefined,
  }
  return h('div', { className: `sbo-col${flow ? ' sbo-flow' : ''}`, style }, renderChildren(renderNode, children ?? []))
}

function Row({ props = {}, renderNode }) {
  const { children, gap, align, justify, wrap } = props
  const style = {
    gap: gap == null ? undefined : space(gap),
    alignItems: ALIGN[align],
    justifyContent: JUSTIFY[justify],
    flexWrap: wrap ? 'wrap' : undefined,
  }
  return h('div', { className: 'sbo-row', style }, renderChildren(renderNode, children ?? []))
}

function Box({ props = {}, renderNode }) {
  const {
    children, direction, gap, padding, background, radius: radiusProp, border,
    width, height, flex, align, justify, wrap,
  } = props
  const row = direction === 'row'
  const flow = !row && gap == null
  const style = {
    gap: gap == null ? undefined : space(gap),
    padding: space(padding),
    alignItems: ALIGN[align],
    justifyContent: JUSTIFY[justify],
    flexWrap: wrap ? 'wrap' : undefined,
    textAlign: !row && (align === 'center' || align === 'end') ? align : undefined,
    width: length(width),
    height: length(height),
    flex: flex != null ? `${Math.max(0, flex)} 1 0%` : typeof width === 'number' ? '0 0 auto' : undefined,
    overflow: radiusProp !== undefined ? 'clip' : undefined,
    background: background ? BG[background] : undefined,
    color: background ? (background === 'ink' ? 'var(--dsw-alias-label-primary-foreground)' : FG[background]) : undefined,
    borderRadius: radius(radiusProp),
    border: border ? '0.5px solid var(--dsw-alias-border-l2)' : undefined,
  }
  const classes = ['sbo-box', row ? 'sbo-row' : 'sbo-col']
  if (flow) classes.push('sbo-flow')
  if (radiusProp === 'full') classes.push('sbo-radius-full')
  return h('div', { className: classes.join(' '), style }, renderChildren(renderNode, children ?? []))
}

function Grid({ props = {}, renderNode }) {
  const columns = Number.isFinite(props.columns) ? Math.min(12, Math.max(1, Math.round(props.columns))) : 2
  const gap = props.gap == null ? '12px' : space(props.gap) ?? '12px'
  const hasMin = Number.isFinite(props.minChildWidth)
  const style = {
    '--sbo-columns': String(columns),
    '--sbo-gap': gap,
  }
  if (hasMin) {
    const min = Math.max(0, props.minChildWidth)
    style.gridTemplateColumns = `repeat(auto-fill, minmax(min(100%, max(${min}px, (100% - ${columns - 1} * ${gap}) / ${columns})), 1fr))`
  }
  return h('div', {
    className: 'sbo-grid',
    'data-sbo-grid': hasMin ? 'auto' : 'fixed',
    style,
  }, renderChildren(renderNode, props.children ?? []))
}

function Card({ props = {}, renderNode }) {
  const variant = props.variant === 'soft' ? 'soft' : 'outline'
  const style = {
    padding: space(props.padding),
    gap: space(props.gap),
  }
  const flow = props.gap == null ? ' sbo-flow' : ''
  return h('section', {
    className: `sbo-card sbo-card-${variant}${flow}`,
    style,
  }, renderChildren(renderNode, props.children ?? []))
}

function Divider() {
  return h('hr', { className: 'sbo-divider' })
}

function Spacer() {
  return h('div', { className: 'sbo-spacer', 'aria-hidden': true })
}

function Title({ props = {} }) {
  const size = props.size ?? 'md'
  const style = props.color ? { color: FG[props.color] } : undefined
  return h('div', {
    role: 'heading',
    'aria-level': TITLE_LEVEL[size] ?? 3,
    className: `sbo-title sbo-title-${size}`,
    style,
  }, typeof props.text === 'string' ? props.text : '')
}

function Text({ props = {}, renderNode }) {
  const size = props.size ?? 'md'
  const weight = props.weight ?? 'normal'
  const lines = Number.isFinite(props.maxLines) && props.maxLines > 0 ? Math.min(100, Math.round(props.maxLines)) : undefined
  const style = {
    color: props.color ? FG[props.color] : undefined,
    fontStyle: props.italic ? 'italic' : undefined,
    textDecoration: props.lineThrough ? 'line-through' : undefined,
    fontVariantNumeric: props.tabularNums ? 'tabular-nums' : undefined,
    WebkitLineClamp: lines,
    WebkitBoxOrient: lines ? 'vertical' : undefined,
    display: lines ? '-webkit-box' : undefined,
    overflow: lines ? 'hidden' : undefined,
  }
  const classes = ['sbo-text', `sbo-text-${size}`, `sbo-text-weight-${weight}`]
  if (lines) classes.push('sbo-text-clamp')
  return h('p', { className: classes.join(' '), style }, renderRich(props.text, renderNode))
}

function Caption({ props = {} }) {
  const style = props.color ? { color: FG[props.color] } : undefined
  return h('p', { className: 'sbo-caption', style }, typeof props.text === 'string' ? props.text : '')
}

function Label({ props = {} }) {
  return h('div', { className: 'sbo-label' }, typeof props.text === 'string' ? props.text : '')
}

function Badge({ props = {} }) {
  const Tag = controls?.Tag
  if (!Tag) throw new Error('OpenUI Tag primitive is not configured')
  const tone = BADGE_TONES[props.color] ?? 'neutral'
  const icons = controls?.icons
  const Icon = typeof props.icon === 'string' && icons && Object.prototype.hasOwnProperty.call(icons, props.icon)
    ? icons[props.icon]
    : null
  const content = []
  if (Icon) content.push(h('span', { key: 'icon', className: 'sbo-badge-icon', 'aria-hidden': true }, h(Icon, { size: 12 })))
  content.push(h('span', { key: 'text', className: 'sbo-badge-text' }, typeof props.text === 'string' ? props.text : ''))
  return h(Tag, { tone, className: 'sbo-badge' }, content)
}

function ListItemBody({ props = {}, renderNode }) {
  const { title, description, children } = props
  return h('div', { className: 'sbo-list-body' },
    h('div', { className: 'sbo-list-title' }, typeof title === 'string' ? title : ''),
    description != null && h('div', { className: 'sbo-list-desc' }, typeof description === 'string' ? description : ''),
    children !== undefined && h('div', { className: 'sbo-list-children' }, renderChildren(renderNode, children)))
}

function ListItem({ props = {}, renderNode }) {
  return h(ListItemBody, { props, renderNode })
}

function isListItemNode(value) {
  return value != null && typeof value === 'object' && value.type === 'element' && value.typeName === 'ListItem'
}

function List({ props = {}, renderNode }) {
  const items = Array.isArray(props.items) ? props.items : []
  const marker = props.marker ?? 'bullet'
  const timeline = Boolean(props.timeline)
  const customMarkers = items.some((item) => isListItemNode(item)
    && typeof item.props?.marker === 'string' && item.props.marker.trim().length > 0)
  const wide = items.some((item) => isListItemNode(item)
    && typeof item.props?.marker === 'string' && item.props.marker.trim().length > 2)
  const widthClass = wide ? ' sbo-list-wide' : ''
  // Only a marker-less list hides its markers, so only there do item markers
  // need the list to keep the marker column.
  const markerClass = marker === 'none' && customMarkers ? 'item' : marker
  const tag = marker === 'number' ? 'ol' : 'ul'
  const rows = items.map((item, index) => {
    const element = isListItemNode(item)
    const itemProps = element ? (item.props ?? {}) : { title: typeof item === 'string' ? item : String(item ?? '') }
    const custom = element && typeof itemProps.marker === 'string' && itemProps.marker.trim() ? itemProps.marker : null
    const rich = element && (itemProps.description != null || itemProps.children !== undefined)
    let markerContent = null
    let markerClass = 'sbo-list-marker'
    if (custom) {
      if (/^[0-9A-Za-z]{1,2}$/.test(custom)) {
        markerClass += ' sbo-list-marker-custom'
        markerContent = h('span', { className: 'sbo-list-chip' }, custom)
      } else {
        markerClass += ' sbo-list-marker-text'
        markerContent = custom
      }
    } else if (marker === 'number') {
      markerClass += ' sbo-list-marker-number'
      markerContent = h('span', { className: 'sbo-list-number' }, index + 1)
    } else if (marker !== 'none') {
      markerClass += ' sbo-list-marker-dot'
      markerContent = h('span', { className: 'sbo-list-dot' })
    }
    const body = element
      ? h(ListItemBody, { props: itemProps, renderNode })
      : h('div', { className: 'sbo-list-body' }, renderChildren(renderNode, typeof item === 'string' ? item : String(item ?? '')))
    return h('li', {
      key: index,
      className: `sbo-list-row${rich ? ' sbo-list-rich' : ''}${timeline ? ' sbo-list-timeline-row' : ''}`,
    },
    h('span', {
      className: markerClass,
      'aria-hidden': custom ? undefined : true,
    }, markerContent),
    body)
  })
  return h(tag, {
    className: `sbo-list sbo-list-marker-${markerClass}${timeline ? ' sbo-list-timeline' : ''}${widthClass}`,
  }, rows)
}

function Quote({ props = {} }) {
  return h('blockquote', { className: 'sbo-quote' },
    h('p', { className: 'sbo-quote-text' }, typeof props.text === 'string' ? props.text : ''),
    props.cite != null && h('cite', { className: 'sbo-quote-cite' }, typeof props.cite === 'string' ? props.cite : ''))
}

export const openUiRenderers = Object.freeze({
  Col, Row, Box, Grid, Card, Divider, Spacer,
  Title, Text, Caption, Label, Badge, List, ListItem, Quote,
})
