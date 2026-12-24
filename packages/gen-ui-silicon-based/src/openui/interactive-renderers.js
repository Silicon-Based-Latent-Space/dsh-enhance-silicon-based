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
  IconPauseOutlineRegular,
  IconPlayOutlineRegular,
  IconRefreshOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './interactive.css'
import { OPENUI_LIMITS } from './limits.js'
import { getOpenUiControls, OPENUI_FG_COLORS } from './components.js'
import { OPENUI_PATTERN_TARGET_MAX_CHARS, isSafePattern } from './pattern.js'
import { validateOpenUiAction } from './actions.js'

const h = React.createElement

export const openUiInteractiveCss = css

const LOCAL_ICONS = Object.freeze({
  play: IconPlayOutlineRegular,
  pause: IconPauseOutlineRegular,
  'rotate-ccw': IconRefreshOutlineRegular,
  refresh: IconRefreshOutlineRegular,
  'chevron-down': IconChevronDownOutlineRegular,
  'chevron-left': IconChevronLeftOutlineRegular,
  'chevron-right': IconChevronRightOutlineRegular,
})

const FG = OPENUI_FG_COLORS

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

export const OPENUI_PATTERN_RULE_ERROR = 'Invalid format'

function isSafeParsedRule(rule) {
  if (rule?.type !== 'pattern') return true
  return typeof rule.arg === 'string' && isSafePattern(rule.arg)
}

/**
 * Guarded replacement for upstream validate(): pattern rules only run upstream
 * RegExp matching after isSafePattern passes and on strings bounded to
 * OPENUI_PATTERN_TARGET_MAX_CHARS; unsafe or oversized patterns fail closed with
 * a plain error string and never reach `new RegExp` inside upstream validate.
 */
export function safeValidate(value, parsedRules) {
  if (!Array.isArray(parsedRules)) return undefined
  for (const rule of parsedRules) {
    if (rule?.type === 'pattern') {
      if (!isSafeParsedRule(rule)) return OPENUI_PATTERN_RULE_ERROR
      if (typeof value === 'string' && value.length > OPENUI_PATTERN_TARGET_MAX_CHARS) {
        return OPENUI_PATTERN_RULE_ERROR
      }
    }
    const error = validate(value, [rule])
    if (error) return error
  }
  return undefined
}

function useFieldRules(name, rules, value) {
  const form = useFormValidation()
  const parsed = React.useMemo(() => parseStructuredRules(rules), [JSON.stringify(rules ?? null)])
  // Upstream FormValidationContext.validateForm/validateField call raw validate
  // on registered rules, so only safe pattern rules may be registered there.
  const formRules = React.useMemo(() => parsed.filter(isSafeParsedRule), [parsed])
  const [localError, setLocalError] = React.useState(null)
  const latest = React.useRef(value)
  latest.current = value
  const register = form?.registerField
  const unregister = form?.unregisterField
  const active = parsed.length > 0
  React.useEffect(() => {
    if (!register || !unregister || !active) return undefined
    register(name, formRules, () => latest.current)
    return () => unregister(name)
  }, [register, unregister, name, formRules, active])
  const formError = form && active ? form.errors?.[name] : undefined
  const check = (override) => {
    if (!active) return true
    const target = override !== undefined ? override : latest.current
    const error = safeValidate(target, parsed)
    setLocalError(error ?? null)
    if (form && typeof form.validateField === 'function') form.validateField(name, target, formRules)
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
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-label': label ? undefined : placeholder,
    'aria-required': rules.required || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    onClick: () => { if (!disabled) setOpen((current) => !current) },
  }, selected ? selected.label : placeholder, h(IconChevronDownOutlineRegular, { size: 16, 'aria-hidden': true }))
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

function Form({ props = {}, renderNode, statementId }) {
  const generated = React.useId()
  const validation = useCreateFormValidation()
  const formName = statementId || generated
  return h(FormValidationContext.Provider, { value: validation },
    h(FormNameContext.Provider, { value: formName },
      h('div', { className: 'sbo-i-form', role: 'form' }, renderChildren(renderNode, props.children ?? []))))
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
  Form,
  Flashcard,
})
