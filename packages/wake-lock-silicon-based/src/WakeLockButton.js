import React from 'react'
import { Button, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './style.css'
import { DEFAULT_STATE, normalizeMode, readSaved, requestState, writeSaved } from './transport.js'

const h = React.createElement

function CoffeeIcon() {
  return h('svg', {
    width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true,
  },
  // Same visual footprint as the prompt-optimizer wand: the strokes reach
  // from about 4 to 22 of the 24-unit box in both directions.
  h('path', { d: 'M4 9.4h12.8v5.1a5.4 5.4 0 0 1-5.4 5.4h-2a5.4 5.4 0 0 1-5.4-5.4z' }),
  h('path', { d: 'M16.8 11.2h2.1a2.8 2.8 0 0 1 0 5.6h-2.1' }),
  h('g', { className: 'wl-steam' },
    h('path', { className: 'wl-steam-puff', d: 'M8 6.2c-.9-1.2-.9-2.4 0-3.6' }),
    h('path', { className: 'wl-steam-puff', d: 'M12.2 6.2c-.9-1.2-.9-2.4 0-3.6' })),
  h('path', { d: 'M3.8 21.4h16.4' }))
}

function optionNode(title, description) {
  return h('span', { className: 'wl-option' },
    h('span', { className: 'wl-option-title' }, title),
    h('span', { className: 'wl-option-desc' }, description))
}

/**
 * The composer control: a coffee trigger that opens a DSH menu for the sleep
 * assertion, mirroring the native menu surface and switch.
 */
export function WakeLockButton({ t }) {
  const [open, setOpen] = React.useState(false)
  const [state, setState] = React.useState(() => ({
    ...readSaved(), active: false, supported: true,
  }))
  const alive = React.useRef(true)

  React.useEffect(() => {
    alive.current = true
    const saved = readSaved()
    requestState('set', { mode: saved.mode, display: saved.display }).then(
      next => { if (alive.current) setState(next) },
      () => { if (alive.current) setState(previous => ({ ...previous, supported: false })) },
    )
    return () => { alive.current = false }
  }, [])

  // While the menu is open, read the live assertion so Agent-mode standby and
  // activity stay accurate without polling the rest of the time.
  React.useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    const tick = () => {
      requestState('get').then(
        next => { if (!cancelled) setState(next) },
        () => {},
      )
    }
    tick()
    const timer = setInterval(tick, 4000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [open])

  function commit(next) {
    setState(next)
    writeSaved(next)
    requestState('set', { mode: next.mode, display: next.display }).then(
      result => setState(result),
      () => setState(previous => ({ ...previous, supported: false })),
    )
  }

  function chooseMode(id) {
    if (!state.supported) return
    const mode = normalizeMode(id)
    if (mode === undefined) return
    // Keep the menu open after switching modes so the new state (and the
    // display toggle below it) stays visible. Escape/outside click still
    // close it through Menu's own onClose.
    commit({ ...state, mode })
  }

  function toggleDisplay(next) {
    if (!state.supported) return
    commit({ ...state, display: next })
  }

  const statusText = !state.supported
    ? t('statusUnsupported')
    : state.active
      ? t('statusActive')
      : state.mode === 'agent'
        ? t('statusStandby')
        : t('statusInactive')
  const label = `${t('button')} · ${statusText}`
  const disabledReason = state.supported ? undefined : t('unsupportedHint')
  const lit = state.supported && (state.mode !== 'off' || state.display || state.active)
  const steaming = state.supported && (state.mode === 'always' || state.display)
  const statusKey = !state.supported ? 'unsupported'
    : state.active ? 'active'
      : state.mode === 'agent' ? 'standby'
        : 'inactive'

  const items = [
    { id: 'always', label: optionNode(t('modeAlways'), t('modeAlwaysDesc')), disabled: !state.supported, disabledReason },
    { id: 'agent', label: optionNode(t('modeAgent'), t('modeAgentDesc')), disabled: !state.supported, disabledReason },
    { id: 'off', label: optionNode(t('modeOff'), t('modeOffDesc')), disabled: !state.supported, disabledReason },
  ]

  const trigger = h(Button, {
    // Pass the glyph as children rather than `icon`: the official button's
    // 16px icon slot flex-shrinks an 18px glyph. The prompt-optimizer wand
    // renders at 18px, so the coffee must too.
    variant: 'ghost', size: 'sm',
    className: 'wl-trigger',
    'data-lit': lit ? 'true' : undefined,
    'data-wake-steam': steaming ? 'true' : undefined,
    'data-active': state.active ? 'true' : undefined,
    'aria-label': label,
    'aria-haspopup': 'menu',
    'aria-expanded': open ? 'true' : 'false',
    title: label,
    onClick: () => setOpen(value => !value),
  }, h(CoffeeIcon))

  // The menu's own heading label takes plain text only, so the state-colored
  // header rides the children area and is ordered back to the top.
  const header = h('div', { className: 'wl-header' },
    h('span', { className: 'wl-header-title' }, t('menuTitle')),
    h('span', { className: `wl-status wl-status--${statusKey}` }, statusText))

  const displayRow = h('div', { className: 'wl-display' },
    h('div', { className: 'wl-sep', 'aria-hidden': true }),
    h('div', { className: 'wl-display-row' },
      h('span', { className: 'wl-display-text' },
        h('span', { className: 'wl-display-title' }, t('displayTitle')),
        h('span', { className: 'wl-display-desc' }, t('displayDesc'))),
      h(Switch, {
        checked: state.display,
        onChange: toggleDisplay,
        label: t('displayTitle'),
        disabled: !state.supported,
      })))

  return h(React.Fragment, null,
    h('style', { key: 'style' }, css),
    h(Menu, {
      open,
      anchor: trigger,
      className: 'wl-seat',
      onClose: () => setOpen(false),
      onSelect: chooseMode,
      selectedId: state.mode,
      items,
      autoFocus: true,
      portal: true,
      align: 'end',
      listClassName: 'wl-menu',
    }, h(React.Fragment, null, header, displayRow)))
}
