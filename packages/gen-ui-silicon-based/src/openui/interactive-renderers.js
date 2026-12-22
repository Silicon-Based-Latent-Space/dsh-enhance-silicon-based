import React from 'react'
import {
  useStateField, useTriggerAction, useIsStreaming,
  useFormValidation, useFormName, useCreateFormValidation,
  FormValidationContext, FormNameContext, validate, parseStructuredRules,
} from '@openuidev/react-lang'
import {
  Button as PrimitivesButton,
  Input as PrimitivesInput,
  Checkbox as PrimitivesCheckbox,
  SegmentedControl as PrimitivesSegmentedControl,
  Menu as PrimitivesMenu,
  Pill as PrimitivesPill,
  IconChevronDownOutlineRegular,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCopyOutlineRegular,
  IconPauseOutlineRegular,
  IconPlayOutlineRegular,
  IconRefreshOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import katex from 'katex'
import css from './interactive.css'
import { OPENUI_LIMITS } from './limits.js'
import { getOpenUiControls } from './components.js'
import { isAllowedOpenUiUrl, validateOpenUiAction } from './actions.js'

const h = React.createElement

export const openUiInteractiveCss = css

const LOCAL_ICONS = Object.freeze({
  copy: IconCopyOutlineRegular,
  play: IconPlayOutlineRegular,
  pause: IconPauseOutlineRegular,
  'rotate-ccw': IconRefreshOutlineRegular,
  refresh: IconRefreshOutlineRegular,
  'chevron-down': IconChevronDownOutlineRegular,
  'chevron-left': IconChevronLeftOutlineRegular,
  'chevron-right': IconChevronRightOutlineRegular,
})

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

const RADIUS = Object.freeze({
  sm: 'var(--dsw-radius-sm, 6px)',
  md: 'var(--dsw-radius-md, 8px)',
  lg: 'var(--dsw-radius-lg, 12px)',
  xl: 'var(--dsw-radius-xl, 14px)',
})

const BUTTON_VARIANTS = Object.freeze({
  solid: 'primary',
  outline: 'outline',
  soft: 'toolbar',
  ghost: 'ghost',
})

const ICON_BUTTON_VARIANTS = Object.freeze({
  outline: 'outline',
  ghost: 'ghost',
  solid: 'primary',
})

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const POPOVER_INTERACTIVE = new Set([
  'Button', 'IconButton', 'Link', 'Pressable', 'Checkbox', 'Input', 'TextArea', 'Select', 'Slider',
  'RadioGroup', 'SegmentedControl', 'DatePicker', 'Form', 'Timer', 'Flashcard', 'Carousel', 'Popover',
  'HtmlView', 'YouTube',
])

function resolveIcon(name, size = 16) {
  if (typeof name !== 'string' || !name) return undefined
  const configured = getOpenUiControls()?.icons
  if (configured && Object.prototype.hasOwnProperty.call(configured, name)) {
    const Icon = configured[name]
    return Icon ? h(Icon, { size }) : undefined
  }
  if (Object.prototype.hasOwnProperty.call(LOCAL_ICONS, name)) {
    const Icon = LOCAL_ICONS[name]
    return Icon ? h(Icon, { size }) : undefined
  }
  return undefined
}

function space(value) {
  if (!Number.isFinite(value)) return undefined
  return `${Math.min(200, Math.max(0, value)) * 4}px`
}

function radius(value) {
  if (typeof value === 'string') return RADIUS[value]
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= OPENUI_LIMITS.radiusMax) return `${value}px`
  return undefined
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return ''
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
}

function renderChildren(renderNode, value) {
  if (typeof renderNode === 'function') return renderNode(value)
  return Array.isArray(value) ? value : value == null ? null : String(value)
}

function textOf(value, depth = 0) {
  if (depth > 6 || value == null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map((item) => textOf(item, depth + 1)).filter(Boolean).join(' ')
  if (typeof value !== 'object') return ''
  if (value.type === 'element') {
    const props = value.props ?? {}
    return textOf(props.text ?? props.label ?? props.title ?? props.children ?? '', depth + 1)
  }
  return ''
}

function normalizeOptions(raw, withDescription = false) {
  const list = Array.isArray(raw) ? raw.flat(Infinity) : []
  const out = []
  for (const item of list) {
    if (item == null) continue
    if (typeof item !== 'object') {
      const text = String(item)
      out.push({ value: text, label: text })
      continue
    }
    const label = item.label ?? item.value
    if (label == null) continue
    const option = { value: String(item.value ?? item.label), label: String(label) }
    if (withDescription && typeof item.description === 'string') option.description = item.description
    out.push(option)
  }
  return out
}

function useOpenUiFieldId(label, statementId) {
  const generated = React.useId()
  const name = statementId || (typeof label === 'string' && label) || generated
  return { id: generated, name }
}

function useFieldRules(name, rules, value) {
  const form = useFormValidation()
  const parsed = React.useMemo(() => parseStructuredRules(rules), [JSON.stringify(rules ?? null)])
  const [localError, setLocalError] = React.useState(null)
  const latest = React.useRef(value)
  latest.current = value
  const register = form?.registerField
  const unregister = form?.unregisterField
  const active = parsed.length > 0
  React.useEffect(() => {
    if (!register || !unregister || !active) return undefined
    register(name, parsed, () => latest.current)
    return () => unregister(name)
  }, [register, unregister, name, parsed, active])
  const formError = form && active ? form.errors?.[name] : undefined
  const check = (override) => {
    if (!active) return true
    const target = override !== undefined ? override : latest.current
    const error = validate(target, parsed)
    setLocalError(error ?? null)
    if (form && typeof form.validateField === 'function') form.validateField(name, target, parsed)
    return !error
  }
  const clear = () => {
    setLocalError(null)
    if (form && typeof form.clearFieldError === 'function') form.clearFieldError(name)
  }
  return {
    required: parsed.some((rule) => rule.type === 'required'),
    error: localError ?? formError ?? undefined,
    check,
    clear,
    active,
  }
}

function Field({ id, label, required, error, errorId, children }) {
  const errorText = typeof error === 'string' && error ? error : null
  return h('div', { className: 'sbo-i-field' },
    label ? h('label', { className: 'sbo-i-field-label', htmlFor: id },
      label,
      required ? h('span', { className: 'sbo-i-required', 'aria-hidden': true }, '*') : null) : null,
    h('div', { className: 'sbo-i-control-row' }, children),
    errorText ? h('div', { id: errorId, className: 'sbo-i-error', role: 'alert' }, errorText) : null)
}

function useOpenUiActionRunner() {
  const trigger = useTriggerAction()
  const formName = useFormName()
  const form = useFormValidation()
  const streaming = useIsStreaming()
  return (message, action, sendLabel) => {
    if (streaming) return false
    if (action == null && !sendLabel) return false
    let verdict = null
    if (action != null) {
      verdict = validateOpenUiAction(action)
      if (!verdict.ok) return false
    }
    const planSteps = verdict?.steps ?? []
    const sends = action == null ? Boolean(sendLabel) : planSteps.some((step) => step.name === '@ToAssistant')
    if (form && sends && typeof form.validateForm === 'function') {
      if (!form.validateForm()) return false
    }
    try {
      if (action != null) trigger(message, formName, action)
      else trigger(message, formName)
    } catch {
      return false
    }
    return true
  }
}

function stripDangerousMarkup(html) {
  let text = String(html ?? '')
  text = text.replace(/<(script|style|iframe|object|embed|template|noscript|svg|math|link|meta|base|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  text = text.replace(/<(script|style|iframe|object|embed|template|noscript|svg|math|link|meta|base|form)\b[^>]*\/?>/gi, '')
  if (DOMPurify && DOMPurify.isSupported && typeof DOMPurify.sanitize === 'function') {
    try {
      text = DOMPurify.sanitize(text, {
        ALLOWED_TAGS: [],
        ALLOWED_ATTR: [],
        KEEP_CONTENT: true,
        FORBID_CONTENTS: ['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'form'],
      })
    } catch {}
  }
  return text.replace(/<[^>]*>/g, '')
}

function safeMarkdownUrl(url) {
  if (!isAllowedOpenUiUrl(url)) return null
  return url
}

function renderInlineTokens(tokens, prefix) {
  if (!Array.isArray(tokens)) return ''
  const out = []
  tokens.forEach((token, index) => {
    const key = `${prefix}-${index}`
    if (token == null) return
    switch (token.type) {
      case 'text': {
        if (Array.isArray(token.tokens) && token.tokens.length > 0) out.push(renderInlineTokens(token.tokens, key))
        else out.push(String(token.text ?? ''))
        break
      }
      case 'escape':
      case 'escapeText':
        out.push(String(token.text ?? ''))
        break
      case 'strong':
        out.push(h('strong', { key, className: 'sbo-i-md-strong' }, renderInlineTokens(token.tokens ?? [], key)))
        break
      case 'em':
        out.push(h('em', { key, className: 'sbo-i-md-em' }, renderInlineTokens(token.tokens ?? [], key)))
        break
      case 'del':
        out.push(h('del', { key, className: 'sbo-i-md-del' }, renderInlineTokens(token.tokens ?? [], key)))
        break
      case 'codespan':
        out.push(h('code', { key, className: 'sbo-i-md-code-inline' }, String(token.text ?? '')))
        break
      case 'br':
        out.push(h('br', { key }))
        break
      case 'link': {
        const children = renderInlineTokens(token.tokens ?? [{ type: 'text', text: token.text }], key)
        const href = safeMarkdownUrl(token.href)
        if (href) {
          out.push(h('a', {
            key,
            className: 'sbo-i-link',
            href,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: typeof token.title === 'string' && token.title ? token.title : undefined,
          }, children))
        } else {
          out.push(h('span', { key, className: 'sbo-i-md-link-blocked' }, children))
        }
        break
      }
      case 'image': {
        const alt = String(token.text ?? '').trim()
        out.push(h('span', { key, className: 'sbo-i-md-image-note' }, alt ? `[Image: ${alt}]` : '[Image]'))
        break
      }
      case 'html': {
        const safe = stripDangerousMarkup(token.text ?? token.raw ?? '').trim()
        if (safe) out.push(h('span', { key, className: 'sbo-i-md-html' }, safe))
        break
      }
      default: {
        if (Array.isArray(token.tokens) && token.tokens.length > 0) out.push(renderInlineTokens(token.tokens, key))
        else if (typeof token.text === 'string') out.push(token.text)
        break
      }
    }
  })
  return out
}

function renderListItems(tokens, prefix) {
  if (!Array.isArray(tokens)) return []
  const out = []
  tokens.forEach((token, index) => {
    if (!token) return
    const key = `${prefix}-${index}`
    if (token.type === 'list_item') {
      const children = renderBlockTokens(token.tokens ?? [], key)
      out.push(h('li', { key, className: 'sbo-i-md-li' },
        token.task ? h('span', { className: 'sbo-i-md-task', 'aria-hidden': true }, token.checked ? '[x]' : '[ ]') : null,
        children))
    } else {
      out.push(h('li', { key, className: 'sbo-i-md-li' }, renderBlockTokens([token], key)))
    }
  })
  return out
}

function renderBlockTokens(tokens, prefix) {
  if (!Array.isArray(tokens)) return ''
  const out = []
  tokens.forEach((token, index) => {
    const key = `${prefix}-${index}`
    if (token == null) return
    switch (token.type) {
      case 'space':
      case 'def':
        break
      case 'heading': {
        const depth = Math.min(6, Math.max(1, Number.isFinite(token.depth) ? token.depth : 1))
        out.push(h(`h${depth}`, { key, className: `sbo-i-md-heading sbo-i-md-h${depth}` }, renderInlineTokens(token.tokens ?? [{ type: 'text', text: token.text }], key)))
        break
      }
      case 'paragraph':
        out.push(h('p', { key, className: 'sbo-i-md-paragraph' }, renderInlineTokens(token.tokens ?? [{ type: 'text', text: token.text }], key)))
        break
      case 'text': {
        const content = Array.isArray(token.tokens) && token.tokens.length > 0
          ? renderInlineTokens(token.tokens, key)
          : String(token.text ?? '')
        out.push(h(React.Fragment, { key }, content))
        break
      }
      case 'code':
        out.push(h('pre', { key, className: 'sbo-i-md-pre', tabIndex: 0 },
          h('code', { className: token.lang ? `sbo-i-md-code lang-${String(token.lang).replace(/[^A-Za-z0-9_+-]/g, '')}` : 'sbo-i-md-code' }, String(token.text ?? ''))))
        break
      case 'blockquote':
        out.push(h('blockquote', { key, className: 'sbo-i-md-quote' }, renderBlockTokens(token.tokens ?? [], key)))
        break
      case 'list': {
        const ordered = Boolean(token.ordered)
        const tag = ordered ? 'ol' : 'ul'
        const start = ordered && Number.isFinite(Number(token.start)) && Number(token.start) > 0 ? Number(token.start) : undefined
        out.push(h(tag, {
          key,
          className: `sbo-i-md-list${ordered ? ' sbo-i-md-list-ordered' : ''}${token.task ? ' sbo-i-md-list-task' : ''}`,
          start,
        }, renderListItems(token.items ?? [], key)))
        break
      }
      case 'table': {
        const align = Array.isArray(token.align) ? token.align : []
        const header = Array.isArray(token.header) ? token.header : []
        const rows = Array.isArray(token.rows) ? token.rows : []
        const cellStyle = (cell, columnIndex) => {
          const value = cell?.align ?? align[columnIndex] ?? null
          return value ? { textAlign: value } : undefined
        }
        out.push(h('div', { key, className: 'sbo-i-md-table-wrap', tabIndex: 0 },
          h('table', { className: 'sbo-i-md-table' },
            h('thead', null, h('tr', null, header.map((cell, columnIndex) => h('th', {
              key: `${key}-h-${columnIndex}`,
              className: 'sbo-i-md-th',
              style: cellStyle(cell, columnIndex),
            }, renderInlineTokens(cell?.tokens ?? [{ type: 'text', text: cell?.text ?? '' }], `${key}-h-${columnIndex}`))))),
            h('tbody', null, rows.map((row, rowIndex) => h('tr', { key: `${key}-r-${rowIndex}` },
              (Array.isArray(row) ? row : []).map((cell, columnIndex) => h('td', {
                key: `${key}-r-${rowIndex}-c-${columnIndex}`,
                className: 'sbo-i-md-td',
                style: cellStyle(cell, columnIndex),
              }, renderInlineTokens(cell?.tokens ?? [{ type: 'text', text: cell?.text ?? '' }], `${key}-r-${rowIndex}-c-${columnIndex}`)))))))))
        break
      }
      case 'html': {
        const safe = stripDangerousMarkup(token.text ?? token.raw ?? '').trim()
        if (safe) out.push(h('p', { key, className: 'sbo-i-md-html' }, safe))
        break
      }
      case 'hr':
        out.push(h('hr', { key, className: 'sbo-i-md-hr' }))
        break
      default: {
        if (Array.isArray(token.tokens) && token.tokens.length > 0) out.push(h(React.Fragment, { key }, renderBlockTokens(token.tokens, key)))
        else if (typeof token.text === 'string') out.push(h(React.Fragment, { key }, token.text))
        break
      }
    }
  })
  return out
}

function renderMarkdown(text) {
  const source = typeof text === 'string' ? text.slice(0, OPENUI_LIMITS.markdownChars) : ''
  if (!source.trim()) return null
  let tokens
  try {
    tokens = marked.lexer(source, { gfm: true, breaks: false })
  } catch {
    return h('p', { className: 'sbo-i-md-paragraph' }, source)
  }
  return renderBlockTokens(tokens, 'md')
}

function Markdown({ props = {} }) {
  const source = typeof props.text === 'string' ? props.text : ''
  const content = React.useMemo(() => renderMarkdown(source), [source])
  return h('div', { className: 'sbo-i-md' }, content)
}

function useCopyAction(text) {
  const [state, setState] = React.useState('idle')
  const timerRef = React.useRef(null)
  const aliveRef = React.useRef(true)
  const clear = () => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  React.useEffect(() => {
    aliveRef.current = true
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        clear()
        if (aliveRef.current) setState('idle')
      }
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    return () => {
      aliveRef.current = false
      clear()
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
    }
  }, [])
  const markCopied = () => {
    if (!aliveRef.current) return
    setState('copied')
    clear()
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      if (aliveRef.current) setState('idle')
    }, 1600)
  }
  const copy = () => {
    const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setState('error')
      return false
    }
    try {
      const result = clipboard.writeText(text)
      if (result && typeof result.then === 'function') {
        result.then(() => markCopied(), () => { if (aliveRef.current) setState('error') })
      } else {
        markCopied()
      }
      return true
    } catch {
      setState('error')
      return false
    }
  }
  return { state, copy }
}

function Code({ props = {} }) {
  const code = typeof props.code === 'string' ? props.code.slice(0, OPENUI_LIMITS.codeChars) : ''
  const language = typeof props.language === 'string' && props.language.trim() ? props.language.trim().slice(0, 40) : ''
  const { state, copy } = useCopyAction(code)
  const label = state === 'copied' ? 'Copied' : state === 'error' ? 'Copy failed' : 'Copy'
  return h('div', { className: 'sbo-i-code' },
    h('div', { className: 'sbo-i-code-head' },
      language ? h('span', { className: 'sbo-i-code-lang' }, language) : h('span', { className: 'sbo-i-code-lang', 'aria-hidden': true }),
      h('div', { className: 'sbo-i-code-actions' },
        h(PrimitivesButton, {
          variant: 'ghost',
          size: 'sm',
          icon: resolveIcon('copy', 14),
          onClick: copy,
        }, label))),
    h('pre', {
      className: 'sbo-i-code-pre',
      tabIndex: 0,
      'aria-label': language ? `Code (${language})` : 'Code',
    }, h('code', null, code)))
}

function renderMath(tex, inline) {
  if (typeof tex !== 'string' || !tex.trim()) return { html: null }
  try {
    const html = katex.renderToString(tex, {
      displayMode: !inline,
      throwOnError: true,
      strict: 'error',
      trust: false,
      output: 'mathml',
      macros: {},
      maxExpand: 100,
      maxSize: 20,
    })
    const checked = html.replace(/<annotation[\s\S]*?<\/annotation>/gi, '')
    if (/<(?:script|iframe|object|embed)\b|\son[a-z]+\s*=|\bhref\s*=|\bsrc\s*=|javascript:/i.test(checked)) {
      return { html: null }
    }
    return { html }
  } catch {
    return { html: null }
  }
}

const MATHML_TAGS = new Set([
  'math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace', 'mover', 'munder', 'munderover',
  'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mstyle', 'mpadded', 'mphantom', 'menclose',
  'mtable', 'mtr', 'mtd',
])
const MATHML_ATTRS = new Set([
  'xmlns', 'mathvariant', 'stretchy', 'lspace', 'rspace', 'width', 'height', 'depth', 'voffset', 'columnalign',
  'rowalign', 'scriptlevel', 'displaystyle', 'mathsize', 'linethickness', 'open', 'close', 'separators',
  'notation', 'accent', 'accentunder', 'dir',
])

// KaTeX's MathML is parsed by the browser and mapped onto React elements the
// same way the official primitives do, so no generated markup is injected.
function mathMarkupToReact(html) {
  if (typeof DOMParser === 'undefined') return null
  let body
  try {
    body = new DOMParser().parseFromString(html, 'text/html').body
  } catch {
    return null
  }
  const findMath = (node) => {
    if (!node || node.nodeType !== 1) return null
    if (node.localName.toLowerCase() === 'math') return node
    for (const child of node.childNodes) {
      const found = findMath(child)
      if (found) return found
    }
    return null
  }
  const root = findMath(body)
  if (!root) return null
  const convert = (node, key) => {
    if (node.nodeType === 3) return node.nodeValue
    if (node.nodeType !== 1) return null
    const name = node.localName.toLowerCase()
    if (!MATHML_TAGS.has(name)) return null
    const attrs = { key }
    for (const attr of node.attributes) {
      if (MATHML_ATTRS.has(attr.name.toLowerCase())) attrs[attr.name.toLowerCase()] = attr.value
    }
    const children = Array.from(node.childNodes, (child, index) => convert(child, index)).filter((child) => child !== null)
    return children.length > 0 ? h(name, attrs, ...children) : h(name, attrs)
  }
  return convert(root, 0)
}

function MathComponent({ props = {} }) {
  const tex = typeof props.tex === 'string' ? props.tex.slice(0, OPENUI_LIMITS.mathChars) : ''
  const inline = Boolean(props.inline)
  const rendered = React.useMemo(() => renderMath(tex, inline), [tex, inline])
  const tree = React.useMemo(() => (rendered.html ? mathMarkupToReact(rendered.html) : null), [rendered])
  const tag = inline ? 'span' : 'div'
  return h(tag, { className: `sbo-i-math ${inline ? 'sbo-i-math-inline' : 'sbo-i-math-block'}` },
    tree
      ? h('span', { className: 'sbo-i-math-output' }, tree)
      : h('code', { className: 'sbo-i-math-fallback' }, tex))
}

function Link({ props = {} }) {
  const text = typeof props.text === 'string' ? props.text : String(props.text ?? '')
  const url = typeof props.url === 'string' ? props.url : ''
  if (!isAllowedOpenUiUrl(url)) return h('span', { className: 'sbo-i-link-blocked' }, text)
  return h('a', {
    className: 'sbo-i-link',
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, text)
}

function Button({ props = {} }) {
  const run = useOpenUiActionRunner()
  const streaming = useIsStreaming()
  const label = String(props.label ?? '')
  const variant = BUTTON_VARIANTS[props.variant] ?? 'ghost'
  const size = props.size === 'sm' ? 'sm' : 'md'
  const icon = resolveIcon(props.icon, 16)
  const control = h(PrimitivesButton, {
    variant,
    size,
    icon,
    disabled: Boolean(props.disabled) || streaming,
    'data-color': typeof props.color === 'string' ? props.color : undefined,
    onClick: () => { run(label, props.action, true) },
  }, label)
  if (props.block) return h('span', { className: 'sbo-i-button-block' }, control)
  return control
}

function IconButton({ props = {} }) {
  const run = useOpenUiActionRunner()
  const streaming = useIsStreaming()
  const iconName = typeof props.icon === 'string' ? props.icon : ''
  const label = typeof props.label === 'string' && props.label ? props.label : iconName || 'Action'
  const icon = resolveIcon(iconName, 16) ?? h('span', { className: 'sbo-i-icon-fallback', 'aria-hidden': true }, label.slice(0, 1).toUpperCase())
  const variant = ICON_BUTTON_VARIANTS[props.variant] ?? 'ghost'
  return h(PrimitivesButton, {
    variant,
    size: 'md',
    icon,
    disabled: streaming,
    'aria-label': label,
    title: typeof props.label === 'string' && props.label ? props.label : undefined,
    onClick: () => { run(label, props.action, false) },
  })
}

function Pressable({ props = {}, renderNode }) {
  const run = useOpenUiActionRunner()
  const streaming = useIsStreaming()
  const selected = props.selected === true ? true : props.selected === false ? false : undefined
  const style = {}
  if (Number.isFinite(props.padding)) style.padding = space(props.padding)
  if (props.background && BG[props.background]) {
    style.background = BG[props.background]
    style.color = props.background === 'ink' ? 'var(--dsw-alias-label-primary-foreground)' : FG[props.background]
  }
  const borderRadius = radius(props.radius)
  if (borderRadius) style.borderRadius = borderRadius
  const classes = ['sbo-i-pressable']
  if (props.radius === 'full') classes.push('sbo-i-radius-full')
  const message = textOf(props.children)
  return h('button', {
    type: 'button',
    className: classes.join(' '),
    style,
    'data-selected': selected === undefined ? undefined : String(selected),
    'aria-pressed': selected,
    disabled: streaming,
    onClick: () => { run(message, props.action, false) },
  }, renderChildren(renderNode, props.children ?? []))
}

function InputField({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const rules = useFieldRules(name, props.rules, field.value)
  const [draft, setDraft] = React.useState(null)
  const numeric = props.type === 'number'
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const placeholder = typeof props.placeholder === 'string' ? props.placeholder : undefined
  const display = draft !== null ? draft : (field.value == null ? '' : String(field.value))
  const errorId = `${id}-error`
  const error = rules.error
  const control = h(PrimitivesInput, {
    id,
    type: 'text',
    inputMode: numeric ? 'decimal' : undefined,
    value: display,
    placeholder,
    spellCheck: false,
    'aria-label': label ? undefined : (placeholder || 'Text input'),
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onChange: (event) => {
      rules.clear()
      const text = event && event.target ? String(event.target.value ?? '') : ''
      if (!numeric) {
        setDraft(null)
        field.setValue(text)
        return
      }
      setDraft(text)
      if (text.trim() === '') {
        field.setValue(null)
        return
      }
      const parsed = Number(text.replace(/,/g, ''))
      if (Number.isFinite(parsed)) field.setValue(parsed)
    },
    onBlur: () => {
      setDraft(null)
      rules.check()
    },
  })
  return h(Field, { id, label, required: rules.required, error, errorId }, control)
}

function TextArea({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const rules = useFieldRules(name, props.rules, field.value)
  const rows = Number.isFinite(props.rows) ? Math.min(20, Math.max(2, Math.round(props.rows))) : 3
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const placeholder = typeof props.placeholder === 'string' ? props.placeholder : undefined
  const value = field.value == null ? '' : String(field.value)
  const errorId = `${id}-error`
  const error = rules.error
  const control = h('textarea', {
    id,
    className: 'sbo-i-textarea',
    rows,
    value,
    placeholder,
    'aria-label': label ? undefined : (placeholder || 'Text area'),
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onChange: (event) => {
      rules.clear()
      field.setValue(String(event?.target?.value ?? ''))
    },
    onBlur: () => { rules.check() },
  })
  return h(Field, { id, label, required: rules.required, error, errorId }, control)
}

function Select({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const value = field.value == null ? '' : String(field.value)
  const rules = useFieldRules(name, props.rules, value)
  const options = normalizeOptions(props.options)
  const [open, setOpen] = React.useState(false)
  const streaming = useIsStreaming()
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const placeholder = typeof props.placeholder === 'string' && props.placeholder ? props.placeholder : 'Choose…'
  const selected = options.find((option) => option.value === value)
  const errorId = `${id}-error`
  const error = rules.error
  const disabled = streaming || options.length === 0
  const anchor = h(PrimitivesButton, {
    id,
    variant: 'outline',
    size: 'md',
    disabled,
    icon: h(IconChevronDownOutlineRegular, { size: 16 }),
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-label': label ? undefined : placeholder,
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onClick: () => { if (!disabled) setOpen((current) => !current) },
  }, selected ? selected.label : placeholder)
  const menu = h(PrimitivesMenu, {
    open: open && !disabled,
    anchor,
    items: options.map((option) => ({ id: option.value, label: option.label })),
    selectedId: value || undefined,
    onSelect: (nextValue) => {
      setOpen(false)
      rules.clear()
      field.setValue(nextValue)
    },
    onClose: () => setOpen(false),
    portal: true,
    align: 'start',
  })
  return h(Field, { id, label, required: rules.required, error, errorId }, menu)
}

function SegmentedControl({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(undefined, statementId)
  const field = useStateField(name, props.value)
  const options = normalizeOptions(props.options)
  const value = field.value == null ? '' : String(field.value)
  // The official control places its indicator by the selected index; an
  // unmatched value leaves that index at -1 and the indicator outside the track.
  const matched = options.some((option) => option.value === value)
  const setValue = field.setValue
  // Keep this hook unconditional: a streaming prefix can render the same
  // component with options: [] before the option list has arrived.
  React.useEffect(() => {
    if (!matched && options.length > 0) setValue(options[0].value)
  }, [matched, options, setValue])
  if (options.length === 0) return h('div', { className: 'sbo-i-seg sbo-i-empty' }, 'No options')
  const label = typeof props.label === 'string' && props.label ? props.label : 'Options'
  const control = h(PrimitivesSegmentedControl, {
    id,
    value,
    options,
    label,
    onChange: (nextValue) => field.setValue(nextValue),
  })
  return h('div', { className: `sbo-i-seg${props.block ? ' sbo-i-seg-block' : ''}` }, control)
}

function Slider({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const min = Number.isFinite(props.min) ? props.min : 0
  const max = Number.isFinite(props.max) && props.max > min ? props.max : min + 100
  const step = Number.isFinite(props.step) && props.step > 0 ? props.step : 1
  const raw = typeof field.value === 'number' ? field.value : Number(field.value)
  const value = Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : min
  const unit = typeof props.unit === 'string' ? props.unit : ''
  const readout = /^[$€£¥₹]/.test(unit) ? `${unit}${formatNumber(value)}` : `${formatNumber(value)}${unit}`
  const marks = (Array.isArray(props.marks) ? props.marks : [])
    .filter((mark) => mark && Number.isFinite(mark.value) && mark.value >= min && mark.value <= max)
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const head = (label || unit)
    ? h('div', { className: 'sbo-i-slider-head' },
      label ? h('label', { htmlFor: id, className: 'sbo-i-slider-label' }, label) : null,
      h('output', { htmlFor: id, className: 'sbo-i-slider-value' }, readout))
    : null
  const markNodes = marks.map((mark, index) => {
    const ratio = (mark.value - min) / (max - min)
    return h('span', {
      key: `mark-${index}`,
      className: 'sbo-i-slider-mark',
      'data-edge': ratio <= 0.02 ? 'start' : ratio >= 0.98 ? 'end' : undefined,
      style: { '--sbo-mark-at': String(ratio) },
    }, mark.label != null ? String(mark.label) : '')
  })
  return h('div', { className: 'sbo-i-slider' },
    head,
    h('input', {
      id,
      className: 'sbo-i-slider-range',
      type: 'range',
      min,
      max,
      step,
      value,
      'aria-label': label ? undefined : 'Value',
      'aria-valuetext': readout,
      onChange: (event) => {
        const next = Number(event?.target?.value)
        if (Number.isFinite(next)) field.setValue(next)
      },
    }),
    marks.length > 0 ? h('div', { className: 'sbo-i-slider-marks', 'aria-hidden': true }, markNodes) : null)
}

function Checkbox({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.checked)
  const checked = field.value === true
  const rules = useFieldRules(name, props.rules, checked ? true : '')
  const label = String(props.label ?? '')
  const error = rules.error
  const errorId = `${id}-error`
  const control = h(PrimitivesCheckbox, {
    checked,
    label,
    className: props.lineThrough && checked ? 'sbo-i-check-through' : undefined,
    title: error || undefined,
    onChange: (next) => {
      const nextChecked = next === true
      rules.clear()
      field.setValue(nextChecked)
      if (rules.active) rules.check(nextChecked ? true : '')
    },
  })
  return h('div', { className: 'sbo-i-check' },
    control,
    error ? h('div', { id: errorId, className: 'sbo-i-error', role: 'alert' }, error) : null)
}

function RadioGroup({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const value = field.value == null ? '' : String(field.value)
  const rules = useFieldRules(name, props.rules, value)
  const options = normalizeOptions(props.options, true)
  const variant = props.variant === 'pills' || props.variant === 'cards' ? props.variant : 'list'
  const selectedIndex = options.findIndex((option) => option.value === value)
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const labelId = `${id}-label`
  const errorId = `${id}-error`
  const error = rules.error
  const select = (nextValue) => {
    rules.clear()
    field.setValue(nextValue)
  }
  const tabIndexFor = (index) => {
    if (selectedIndex < 0) return index === 0 ? 0 : -1
    return index === selectedIndex ? 0 : -1
  }
  const onKeyDown = (event, index) => {
    const key = event?.key
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(key)) return
    if (event.preventDefault) event.preventDefault()
    if (event.stopPropagation) event.stopPropagation()
    if (options.length === 0) return
    let nextIndex
    if (key === 'Home') nextIndex = 0
    else if (key === 'End') nextIndex = options.length - 1
    else {
      const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1
      const base = selectedIndex >= 0 ? selectedIndex : step > 0 ? -1 : 0
      nextIndex = (base + step + options.length) % options.length
    }
    const next = options[nextIndex]
    if (!next) return
    select(next.value)
    const siblings = event?.currentTarget?.parentElement?.children
    const target = siblings && siblings[nextIndex]
    if (target && typeof target.focus === 'function') target.focus()
  }
  let body
  if (variant === 'pills') {
    body = h('div', { className: 'sbo-i-radio-pills' }, options.map((option, index) => h(PrimitivesPill, {
      key: `${option.value}-${index}`,
      active: option.value === value,
      role: 'radio',
      'aria-checked': option.value === value,
      tabIndex: tabIndexFor(index),
      onClick: () => select(option.value),
      onKeyDown: (event) => onKeyDown(event, index),
    }, option.label)))
  } else {
    body = h('div', { className: variant === 'cards' ? 'sbo-i-radio-cards' : 'sbo-i-radio-list' },
      options.map((option, index) => h('button', {
        key: `${option.value}-${index}`,
        type: 'button',
        className: 'sbo-i-radio-option',
        role: 'radio',
        'aria-checked': option.value === value,
        tabIndex: tabIndexFor(index),
        onClick: () => select(option.value),
        onKeyDown: (event) => onKeyDown(event, index),
      },
      h('span', { className: 'sbo-i-radio-dot', 'aria-hidden': true }),
      h('span', { className: 'sbo-i-radio-body' },
        h('span', { className: 'sbo-i-radio-text' }, option.label),
        option.description ? h('span', { className: 'sbo-i-radio-desc' }, option.description) : null))))
  }
  const groupProps = {
    role: 'radiogroup',
    className: `sbo-i-radio-group sbo-i-radio-${variant}-group`,
    'aria-labelledby': label ? labelId : undefined,
    'aria-label': label ? undefined : 'Options',
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onBlur: (event) => {
      const next = event?.relatedTarget
      const current = event?.currentTarget
      if (!next || !current || typeof current.contains !== 'function' || !current.contains(next)) rules.check()
    },
  }
  return h('div', { className: 'sbo-i-field' },
    label ? h('div', { id: labelId, className: 'sbo-i-field-label' },
      label,
      rules.required ? h('span', { className: 'sbo-i-required', 'aria-hidden': true }, '*') : null) : null,
    h('div', groupProps, body),
    error ? h('div', { id: errorId, className: 'sbo-i-error', role: 'alert' }, error) : null)
}

function DatePicker({ props = {}, statementId }) {
  const { id, name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.value)
  const value = field.value == null ? '' : String(field.value)
  const rules = useFieldRules(name, props.rules, value)
  const [rangeError, setRangeError] = React.useState(null)
  const min = typeof props.min === 'string' && DATE_PATTERN.test(props.min) ? props.min : undefined
  const max = typeof props.max === 'string' && DATE_PATTERN.test(props.max) ? props.max : undefined
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const errorId = `${id}-error`
  const outOfRange = (text) => {
    if (!text) return null
    if (min && text < min) return `Choose ${min} or later`
    if (max && text > max) return `Choose ${max} or earlier`
    return null
  }
  const error = rangeError ?? rules.error
  const control = h('input', {
    id,
    className: 'sbo-i-date',
    type: 'date',
    value,
    min,
    max,
    'aria-label': label ? undefined : 'Date',
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onChange: (event) => {
      rules.clear()
      const text = String(event?.target?.value ?? '')
      const problem = outOfRange(text)
      setRangeError(problem ?? null)
      if (problem) return
      field.setValue(text)
    },
    onBlur: () => { rules.check() },
  })
  return h(Field, { id, label, required: rules.required, error, errorId }, control)
}

function clockText(seconds) {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return `${hours ? `${hours}:` : ''}${hours ? String(minutes).padStart(2, '0') : String(minutes)}:${String(rest).padStart(2, '0')}`
}

function Timer({ props = {}, statementId }) {
  const { name } = useOpenUiFieldId(props.label, statementId)
  const field = useStateField(name, props.seconds)
  const streaming = useIsStreaming()
  const numeric = Number.isFinite(Number(field.value)) ? Number(field.value) : 0
  const left = Math.min(OPENUI_LIMITS.timerSeconds.max, Math.max(0, Math.floor(numeric)))
  const [running, setRunning] = React.useState(false)
  const [startedAt, setStartedAt] = React.useState(null)
  const live = React.useRef({ left, setValue: field.setValue })
  live.current = { left, setValue: field.setValue }
  React.useEffect(() => {
    if (!running || typeof setInterval !== 'function') return undefined
    const id = setInterval(() => {
      const next = Math.max(0, live.current.left - 1)
      live.current.left = next
      live.current.setValue(next)
      if (next === 0) setRunning(false)
    }, 1000)
    return () => {
      if (typeof clearInterval === 'function') clearInterval(id)
    }
  }, [running])
  React.useEffect(() => {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
    const onVisibility = () => {
      if (document.hidden) setRunning(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      if (typeof document.removeEventListener === 'function') document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  const label = typeof props.label === 'string' && props.label ? props.label : undefined
  const toggle = () => {
    if (streaming || left <= 0) return
    if (!running && startedAt === null) setStartedAt(left)
    setRunning((current) => !current)
  }
  const reset = () => {
    if (streaming) return
    setRunning(false)
    if (startedAt !== null) {
      field.setValue(startedAt)
      setStartedAt(null)
    }
  }
  const done = left === 0 && startedAt !== null
  const startLabel = running ? 'Pause' : (startedAt === null || left === 0 ? 'Start' : 'Resume')
  return h('div', {
    className: 'sbo-i-timer',
    role: 'timer',
    'aria-label': label || 'Timer',
    'data-state': done ? 'done' : running ? 'running' : undefined,
  },
  h('div', { className: 'sbo-i-timer-read' },
    label ? h('span', { className: 'sbo-i-timer-label' }, label) : null,
    h('span', { className: 'sbo-i-timer-time' }, clockText(left))),
  h('div', { className: 'sbo-i-timer-actions' },
    h(PrimitivesButton, {
      variant: 'primary',
      size: 'sm',
      icon: resolveIcon(running ? 'pause' : 'play', 14),
      disabled: streaming || left === 0,
      onClick: toggle,
    }, startLabel),
    h(PrimitivesButton, {
      variant: 'ghost',
      size: 'sm',
      icon: resolveIcon('refresh', 14),
      disabled: streaming || startedAt === null,
      onClick: reset,
    }, 'Reset')))
}

function Form({ props = {}, renderNode, statementId }) {
  const generated = React.useId()
  const validation = useCreateFormValidation()
  const formName = statementId || generated
  return h(FormValidationContext.Provider, { value: validation },
    h(FormNameContext.Provider, { value: formName },
      h('div', { className: 'sbo-i-form', role: 'form' }, renderChildren(renderNode, props.children ?? []))))
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = React.useState(false)
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!query) return undefined
    const update = () => setReduced(Boolean(query.matches))
    update()
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update)
      return () => query.removeEventListener('change', update)
    }
    if (typeof query.addListener === 'function') {
      query.addListener(update)
      return () => query.removeListener(update)
    }
    return undefined
  }, [])
  return reduced
}

function Carousel({ props = {}, renderNode }) {
  const trackRef = React.useRef(null)
  const [edges, setEdges] = React.useState({ prev: false, next: false })
  const reducedMotion = usePrefersReducedMotion()
  const itemWidth = Math.min(640, Math.max(80, Number.isFinite(props.itemWidth) ? props.itemWidth : 240))
  const gapPx = props.gap == null ? 12 : Math.min(200, Math.max(0, props.gap)) * 4
  const rawChildren = Array.isArray(props.children) ? props.children.flat() : props.children == null ? [] : [props.children]
  const items = rawChildren.filter((item) => item != null)
  const updateEdges = (target) => {
    const el = target ?? trackRef.current
    if (!el) return
    const left = Number(el.scrollLeft ?? 0)
    const width = Number(el.clientWidth ?? 0)
    const full = Number(el.scrollWidth ?? 0)
    setEdges({ prev: left > 1, next: width > 0 && left + width < full - 1 })
  }
  React.useEffect(() => {
    updateEdges()
  }, [items.length])
  const behavior = reducedMotion ? 'auto' : 'smooth'
  const scrollByDelta = (delta, target) => {
    const el = target ?? trackRef.current
    if (!el) return
    if (typeof el.scrollBy === 'function') {
      try {
        el.scrollBy({ left: delta, behavior })
      } catch {
        try { el.scrollBy(delta, 0) } catch {}
      }
    } else if (typeof el.scrollLeft === 'number') {
      el.scrollLeft = Math.max(0, el.scrollLeft + delta)
    }
    updateEdges(el)
  }
  const scrollToEdge = (end, target) => {
    const el = target ?? trackRef.current
    if (!el) return
    const left = end ? Number(el.scrollWidth ?? 0) : 0
    if (typeof el.scrollTo === 'function') {
      try {
        el.scrollTo({ left, behavior })
      } catch {
        try { el.scrollTo(left, 0) } catch {}
      }
    } else if (typeof el.scrollLeft === 'number') {
      el.scrollLeft = left
    }
    updateEdges(el)
  }
  const onKeyDown = (event) => {
    const key = event?.key
    const target = event?.currentTarget ?? trackRef.current
    if (key === 'ArrowRight') {
      if (event.preventDefault) event.preventDefault()
      scrollByDelta(itemWidth + gapPx, target)
    } else if (key === 'ArrowLeft') {
      if (event.preventDefault) event.preventDefault()
      scrollByDelta(-(itemWidth + gapPx), target)
    } else if (key === 'PageDown') {
      if (event.preventDefault) event.preventDefault()
      scrollByDelta(Number(target?.clientWidth) > 0 ? Number(target.clientWidth) : itemWidth, target)
    } else if (key === 'PageUp') {
      if (event.preventDefault) event.preventDefault()
      scrollByDelta(-(Number(target?.clientWidth) > 0 ? Number(target.clientWidth) : itemWidth), target)
    } else if (key === 'Home') {
      if (event.preventDefault) event.preventDefault()
      scrollToEdge(false, target)
    } else if (key === 'End') {
      if (event.preventDefault) event.preventDefault()
      scrollToEdge(true, target)
    } else if (key === 'Escape') {
      if (event.preventDefault) event.preventDefault()
      scrollToEdge(false, target)
      if (target && typeof target.focus === 'function') target.focus()
    }
  }
  const label = typeof props.label === 'string' && props.label ? props.label : 'Carousel'
  if (items.length === 0) {
    return h('div', {
      className: 'sbo-i-carousel',
      role: 'region',
      'aria-roledescription': 'carousel',
      'aria-label': label,
    }, h('div', { className: 'sbo-i-carousel-empty' }, 'No items'))
  }
  return h('div', {
    className: 'sbo-i-carousel',
    role: 'region',
    'aria-roledescription': 'carousel',
    'aria-label': label,
  },
  h('div', {
    ref: trackRef,
    className: 'sbo-i-carousel-track',
    tabIndex: 0,
    style: { '--sbo-carousel-gap': `${gapPx}px` },
    onScroll: (event) => updateEdges(event?.currentTarget),
    onKeyDown,
  }, items.map((item, index) => h('div', {
    key: index,
    className: 'sbo-i-carousel-item',
    style: { width: `${itemWidth}px` },
  }, renderChildren(renderNode, item)))),
  h('div', { className: 'sbo-i-carousel-nav' },
    h(PrimitivesButton, {
      variant: 'ghost',
      size: 'sm',
      icon: h(IconChevronLeftOutlineRegular, { size: 16 }),
      'aria-label': 'Previous',
      disabled: !edges.prev,
      onClick: () => scrollByDelta(-(itemWidth + gapPx)),
    }),
    h(PrimitivesButton, {
      variant: 'ghost',
      size: 'sm',
      icon: h(IconChevronRightOutlineRegular, { size: 16 }),
      'aria-label': 'Next',
      disabled: !edges.next,
      onClick: () => scrollByDelta(itemWidth + gapPx),
    })))
}

function isElementNode(value) {
  return value != null && typeof value === 'object' && value.type === 'element' && typeof value.typeName === 'string'
}

function plainTrigger(value) {
  if (Array.isArray(value)) return value.map(plainTrigger).filter((item) => item != null)
  if (typeof value === 'string' || typeof value === 'number') return value
  if (!isElementNode(value)) return value
  if (!POPOVER_INTERACTIVE.has(value.typeName)) {
    const props = {}
    for (const [key, propValue] of Object.entries(value.props ?? {})) props[key] = plainTrigger(propValue)
    return { ...value, props }
  }
  const props = value.props ?? {}
  if (value.typeName === 'Link') return typeof props.text === 'string' ? props.text : null
  if (value.typeName === 'IconButton') return { ...value, typeName: 'Icon', props: { name: props.icon, size: 'sm' } }
  if (value.typeName === 'Pressable') return plainTrigger(props.children)
  return typeof props.label === 'string' ? props.label : null
}

function Popover({ props = {}, renderNode }) {
  const [open, setOpen] = React.useState(false)
  const wrapperRef = React.useRef(null)
  const triggerRef = React.useRef(null)
  const panelRef = React.useRef(null)
  const generated = React.useId()
  const triggerId = `${generated}-trigger`
  const panelId = `${generated}-panel`
  const triggerSlot = plainTrigger(props.trigger)
  const rawTriggerContent = typeof triggerSlot === 'string' || triggerSlot == null
    ? triggerSlot
    : renderChildren(renderNode, triggerSlot)
  const triggerIsBlank = rawTriggerContent == null
    || typeof rawTriggerContent === 'string' && rawTriggerContent.trim() === ''
    || Array.isArray(rawTriggerContent) && rawTriggerContent.length === 0
  const triggerContent = triggerIsBlank ? 'Show details' : rawTriggerContent
  const triggerText = triggerIsBlank ? '' : (typeof triggerSlot === 'string' ? triggerSlot.trim() : textOf(triggerSlot).trim())
  const content = typeof props.content === 'string'
    ? props.content
    : renderChildren(renderNode, props.content)
  const close = (refocus) => {
    setOpen(false)
    if (refocus) {
      const button = triggerRef.current
      if (button && typeof button.focus === 'function') button.focus()
    }
  }
  React.useEffect(() => {
    if (!open) return undefined
    const panel = panelRef.current
    if (panel && typeof panel.focus === 'function') {
      try { panel.focus({ preventScroll: true }) } catch { panel.focus() }
    }
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
    const onPointerDown = (event) => {
      const target = event?.target
      if (!target) return
      const inside = [wrapperRef.current, panelRef.current, triggerRef.current]
        .some((el) => el && typeof el.contains === 'function' && el.contains(target))
      if (!inside) close(false)
    }
    const onKeyDown = (event) => {
      if (event?.key === 'Escape') {
        if (event.preventDefault) event.preventDefault()
        close(true)
      }
    }
    const onVisibility = () => {
      if (document.hidden) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [open])
  return h('span', { ref: wrapperRef, className: 'sbo-i-popover' },
    h(PrimitivesButton, {
      ref: triggerRef,
      id: triggerId,
      variant: 'ghost',
      size: 'sm',
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'aria-controls': open ? panelId : undefined,
      'aria-label': triggerText ? undefined : 'Show details',
      onClick: () => { if (open) close(false); else setOpen(true) },
      onKeyDown: (event) => {
        if (event?.key === 'ArrowDown' || event?.key === 'ArrowUp') {
          if (event.preventDefault) event.preventDefault()
          setOpen(true)
        } else if (event?.key === 'Escape' && open) {
          if (event.preventDefault) event.preventDefault()
          close(true)
        }
      },
    }, triggerContent),
    open ? h('span', {
      ref: panelRef,
      id: panelId,
      role: 'dialog',
      'aria-labelledby': triggerId,
      tabIndex: -1,
      className: 'sbo-i-popover-panel',
      onKeyDown: (event) => {
        if (event?.key === 'Escape') {
          if (event.preventDefault) event.preventDefault()
          close(true)
        }
      },
      onBlur: (event) => {
        const next = event?.relatedTarget
        const panel = panelRef.current
        const trigger = triggerRef.current
        if (next && panel && typeof panel.contains === 'function' && !panel.contains(next) && next !== trigger) {
          setOpen(false)
        }
      },
    }, content) : null)
}

function renderFace(value, renderNode) {
  if (typeof value === 'string') return value
  if (value == null) return ''
  return renderChildren(renderNode, Array.isArray(value) ? value.flat() : value)
}

function Flashcard({ props = {}, renderNode }) {
  const [flipped, setFlipped] = React.useState(false)
  const front = renderFace(props.front, renderNode)
  const back = renderFace(props.back, renderNode)
  const hint = typeof props.hint === 'string' && props.hint.trim() ? props.hint : 'Tap to flip'
  const toggle = () => setFlipped((current) => !current)
  return h('button', {
    type: 'button',
    className: 'sbo-i-flashcard',
    'data-flipped': flipped ? 'true' : 'false',
    'aria-pressed': flipped,
    'aria-roledescription': 'flashcard',
    onClick: toggle,
    onKeyDown: (event) => {
      const key = event?.key
      if (key === 'Escape' || key === 'ArrowLeft' || key === 'ArrowUp') {
        if (event.preventDefault) event.preventDefault()
        setFlipped(false)
      } else if (key === 'ArrowRight' || key === 'ArrowDown') {
        if (event.preventDefault) event.preventDefault()
        setFlipped(true)
      }
    },
  },
  h('span', { className: 'sbo-i-flashcard-inner' },
    h('span', { className: 'sbo-i-flashcard-face sbo-i-flashcard-face-front', 'aria-hidden': flipped },
      h('span', { className: 'sbo-i-flashcard-content' }, front),
      h('span', { className: 'sbo-i-flashcard-hint' }, hint)),
    h('span', { className: 'sbo-i-flashcard-face sbo-i-flashcard-face-back', 'aria-hidden': !flipped },
      h('span', { className: 'sbo-i-flashcard-content' }, back))))
}

export const openUiInteractiveRenderers = Object.freeze({
  Link,
  Markdown,
  Code,
  Math: MathComponent,
  Button,
  IconButton,
  Pressable,
  Input: InputField,
  TextArea,
  Select,
  SegmentedControl,
  Slider,
  Checkbox,
  RadioGroup,
  DatePicker,
  Timer,
  Form,
  Carousel,
  Popover,
  Flashcard,
})
