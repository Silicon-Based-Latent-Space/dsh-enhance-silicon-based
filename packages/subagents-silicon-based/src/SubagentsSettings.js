import React from 'react'
import { ModelPicker } from '../../model-picker-silicon-based/src/ModelPicker.js'
import { createModelDirectory } from '../../settings-silicon-based/src/model-catalog.js'
import { PICKER_LABELS } from './locale.js'
import { pickerGroups } from './settings.js'

const h = React.createElement

function InfoIcon() {
  return h('svg', {
    width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
  },
  h('circle', { cx: 8, cy: 8, r: 6.5, stroke: 'currentColor' }),
  h('path', { d: 'M8 7v4', stroke: 'currentColor', strokeLinecap: 'round' }),
  h('circle', { cx: 8, cy: 5, r: .75, fill: 'currentColor' }))
}

function NumberField({ label, help, helpLabel, invalid, invalidText, value, onChange, disabled, overridden, onReset, t }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const description = [invalid && `${id}-error`, open && `${id}-help`].filter(Boolean).join(' ')
  return h('div', { className: 'sbs-field' },
    h('div', { className: 'sbs-head-row' },
      h('div', { className: 'sbs-label-group' },
        h('label', { className: 'sbs-label', htmlFor: id }, label),
        h('button', {
          type: 'button', className: 'sbs-help-button', 'aria-expanded': open,
          'aria-label': helpLabel, 'aria-controls': `${id}-help`, onClick: () => setOpen(!open),
        }, h(InfoIcon))),
      overridden && h('span', { className: 'sbs-badges' },
        h('span', { className: 'sbs-badge' }, t('overridden')),
        h('button', {
          type: 'button', className: 'sbs-reset', disabled, onClick: onReset, 'aria-label': `${t('reset')} · ${label}`,
        }, t('reset')))),
    h('input', {
      id, className: 'sbs-input', type: 'text', inputMode: 'numeric', value, disabled,
      'aria-invalid': invalid || undefined, 'aria-describedby': description || undefined,
      onChange: event => onChange(event.target.value),
    }),
    invalid && h('p', { id: `${id}-error`, className: 'sbs-invalid', role: 'alert' }, invalidText),
    open && h('div', { className: 'sbs-help', id: `${id}-help`, role: 'region', 'aria-label': helpLabel }, help))
}

// All three pickers use the same live catalog. The two settings pickers retain
// their own saved choices, while templates see only the saved authorization.
export function SubagentPicker({ catalog, t, value = null, onChange, retained, allowed, ...props }) {
  const unavailable = t('unavailableModel')
  const directory = React.useMemo(() => {
    let last, cached
    const source = {
      ...catalog,
      getSnapshot() {
        const snapshot = catalog.getSnapshot()
        if (snapshot === last) return cached
        const groups = pickerGroups(snapshot.value?.groups ?? [], retained, unavailable, allowed)
        cached = { ...snapshot, value: { ...snapshot.value, groups } }
        last = snapshot
        return cached
      },
    }
    return createModelDirectory(source, {
      readValue: () => value, onChange, errorText: () => t('pLoadFailed'),
    })
  }, [catalog, retained, unavailable, allowed, value, onChange, t])
  return h('div', { className: 'sbs-model-field' }, h(ModelPicker, {
    ...props, directory, load: directory.load, variant: 'setting', t: key => t(PICKER_LABELS[key] ?? 'pTitle'),
    select: selection => selection === null ? directory.clear() : directory.select(selection),
  }))
}

export function SubagentsSettings({ controller, t, ...hooks }) {
  const state = React.useSyncExternalStore(controller.store.subscribe, controller.store.getSnapshot)
  const id = React.useId()
  React.useEffect(() => {
    if (state.modelsReady && state.enabled) void controller.catalog.load()
  }, [controller, state.modelsReady, state.enabled, state.generation])
  if (!state.limitsReady && !state.modelsReady) {
    return h('p', { className: 'sbs-notice', role: 'status' }, t(state.loading ? 'loadingSettings' : 'unavailable'))
  }

  const disabled = !state.writable || state.saving
  const picker = { catalog: controller.catalog, locked: disabled, t, ...hooks }
  const catalogFeedback = h(React.Fragment, null,
    state.catalogStatus === 'loading' && h('p', { className: 'sbs-notice', role: 'status' }, t('loading')),
    state.catalogStatus === 'error' && h('div', { className: 'sbs-catalog-error', role: 'alert' },
      h('span', null, t('loadFailed')),
      h('button', { type: 'button', disabled: state.saving, onClick: () => controller.refreshCatalog() }, t('retry'))),
    state.catalogStatus === 'ready' && !state.groups.some(group => group.models.length) && !state.catalogFailures.length
      && h('p', { className: 'sbs-notice', role: 'status' }, t('empty')),
    state.catalogFailures.length > 0 && h('p', { className: 'sbs-notice', role: 'status' }, t('partial')))

  const allowList = state.enabled && h('div', { className: 'sbs-selection' },
    h('div', { className: 'sbs-toggle-row sbs-choice-row' },
      h('p', { className: 'sbs-label' }, t('allowed')),
      h(SubagentPicker, {
        ...picker, multiple: true, selectedRoutes: state.routes, retained: state.retainedRoutes,
        onToggleRoute: controller.toggleRoute, multipleLabel: t('multiCount', { count: state.routes.length }),
        labelText: t('allowed'), hintId: !state.routes.length ? `${id}-required` : undefined,
      })),
    !state.routes.length && h('p', { className: 'sbs-invalid', id: `${id}-required`, role: 'status' }, t('required')))

  const limitsSection = state.limitsReady && h('section', { className: 'sbs-section', 'aria-label': t('limitsTitle') },
    h('h2', { className: 'sbs-heading' }, t('limitsTitle')),
    h('div', { className: 'sbs-limits' },
      h(NumberField, {
        label: t('maxDepth'), value: state.depthText, helpLabel: t('depthHelpLabel'),
        help: h(React.Fragment, null,
          h('p', null, t('depthHelp')),
          h('table', { 'aria-label': t('depthHelpLabel') }, h('tbody', null,
            h('tr', null, h('th', { scope: 'row' }, 0), h('td', null, t('depthZero'))),
            h('tr', null, h('th', { scope: 'row' }, 1), h('td', null, t('depthOne'))))),
          h('p', null, t('depthOverride'))),
        invalid: state.depthInvalid, invalidText: t('depthInvalid'), disabled, t,
        onChange: controller.stageDepth, overridden: state.depthOverridden, onReset: () => controller.resetLimit('maxDepth'),
      }),
      h(NumberField, {
        label: t('maxActive'), help: t('capacityHelp'), helpLabel: t('capacityHelpLabel'), value: state.activeText,
        invalid: state.activeInvalid, invalidText: t('capacityInvalid'), disabled, t,
        onChange: controller.stageActive, overridden: state.activeOverridden, onReset: () => controller.resetLimit('maxActiveSubagents'),
      })))

  const modelsSection = state.modelsReady && h('section', { className: 'sbs-section', 'aria-label': t('modelTitle') },
    h('h2', { className: 'sbs-heading' }, t('modelTitle')),
    h('div', { className: 'sbs-permission' },
      h('div', { className: 'sbs-toggle-row' },
        h('span', { className: 'sbs-toggle-label' }, t('toggle')),
        h('button', {
          type: 'button', role: 'switch', 'aria-checked': state.enabled, className: 'sbs-switch',
          disabled, onClick: controller.toggleEnabled, 'aria-label': t('toggle'), 'aria-describedby': `${id}-toggle`,
        }, h('span', { className: 'sbs-thumb', 'aria-hidden': true }))),
      h('p', { className: 'sbs-hint', id: `${id}-toggle` }, t(state.enabled ? 'toggleOnHint' : 'toggleOffHint'))),
    state.enabled && catalogFeedback, allowList)

  return h('div', { className: 'sbs-embedded' },
    !state.writable && h('p', { className: 'sbs-notice', role: 'status' }, t('readOnly')),
    limitsSection, modelsSection,
    state.conflicted && h('p', { className: 'sbs-invalid', role: 'status' }, t('conflict')),
    h('footer', { className: 'sbs-footer' },
      state.failed && !state.conflicted && h('p', { className: 'sbs-failed', role: 'alert' }, t('saveFailed')),
      h('button', {
        type: 'button', className: 'sbs-save', disabled: !state.dirty || state.invalid || disabled,
        onClick: () => { void controller.save() },
      }, t(state.saving ? 'saving' : 'save')),
      state.dirty && h('button', {
        type: 'button', className: 'sbs-reset', disabled: state.saving, onClick: controller.discard,
      }, t('discard'))))
}
