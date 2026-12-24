import React from 'react'
import { MODES, fileImpact, restoresFiles, unavailable } from './flow.js'
import { counted, dictionaries, impactLabel, successLabel } from './locale.js'

const h = React.createElement

function Recovery({ t, text, label }) {
  const [status, setStatus] = React.useState(null)
  const field = React.useRef(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      field.current?.select()
      setStatus('copyFailed')
    }
  }
  return h('div', { className: 'sbr-recovery' },
    h('label', null, label ?? t('recovery'), h('textarea', { ref: field, rows: 4, readOnly: true, value: text })),
    h('button', { type: 'button', className: 'sbr-button', onClick: copy }, t('copy')),
    h('span', { role: 'status' }, status && t(status)))
}

function FileChange({ file, t }) {
  const [open, setOpen] = React.useState(false)
  return h('details', { className: 'sbr-file', onToggle: event => setOpen(event.currentTarget.open) },
    h('summary', null,
      h('bdi', null, file.path), ' ', h('span', null, t(file.kind)), ' ',
      file.conflict && h('strong', { className: 'sbr-error' }, t('conflict'), ' '),
      h('span', { className: 'sbr-plus' }, `+${file.added}`), ' ', h('span', { className: 'sbr-minus' }, `−${file.removed}`)),
    open && (file.diff ? h('pre', { dir: 'ltr', tabIndex: 0 }, file.diff.split('\n').map((line, i) =>
      h('span', { key: i, className: line.startsWith('+') ? 'sbr-plus' : line.startsWith('-') ? 'sbr-minus' : undefined }, line, '\n')))
      : h('p', null, t('noDiff'))),
    open && file.truncated && h('small', null, t('truncated')))
}

function Options({ state, t, settings, flow, id }) {
  const { preview, draft } = state
  const [mode, select] = React.useState(() => unavailable(settings.defaultMode, preview, settings, draft) ? null : settings.defaultMode)
  const [skipConflicts, skip] = React.useState(false)
  const [explaining, explain] = React.useState(null)
  const restoring = restoresFiles(mode)
  const impact = React.useMemo(() => fileImpact(preview.files), [preview.files])
  const conflicts = impact.skipped
  const overwritesDraft = settings.refill && preview.role === 'user' && !!preview.text && !!draft?.text
  const reason = unavailable(mode ?? settings.defaultMode, preview, settings, draft)
  const explainDefault = !mode && settings.defaultMode === 'both' && !unavailable('conversation', preview, settings, draft)
  const blocked = !mode || !!reason || (restoring && conflicts > 0 && !skipConflicts)
  return h(React.Fragment, null,
    h('div', { className: 'sbr-content' },
      h('div', { className: 'sbr-subject', id: `${id}-subject`, dir: 'auto' }, preview.text || t('empty')),
      h('fieldset', { 'aria-label': t('choose') }, MODES.map(value => {
        const disabled = unavailable(value, preview, settings, draft)
        const explanation = disabled && t(disabled)
        return h('label', { key: value, className: 'sbr-option', 'data-disabled': disabled ? '' : undefined,
          ...(disabled && { title: explanation, tabIndex: 0, onFocus: () => explain(value),
            onClick: event => event.currentTarget.focus(), onBlur: () => explain(null) }) },
          h('input', { type: 'radio', name: id, value, checked: mode === value, disabled: !!disabled,
            'aria-description': explanation,
            onChange: () => { select(value); skip(false) } }),
          h('span', null, t(value)),
          mode === value && preview.role === 'assistant' && !disabled && h('small', null, t('assistant')),
          disabled && (explaining === value && disabled !== reason || explainDefault && value === 'both') && h('small', null, explanation))
      })),
      overwritesDraft && h('div', { className: 'sbr-overwrite' },
        h(Recovery, { text: draft.text, t, label: t('currentDraft') })),
      restoring && preview.files.length > 0 && h('details', { className: 'sbr-changes' },
        h('summary', null, t('changes', { count: preview.files.length })),
        preview.files.map(file => h(FileChange, { file, t, key: file.path }))),
      restoring && preview.untracked && h('p', null, t('untracked')),
      restoring && !!preview.untrackedFiles?.length && h('details', { className: 'sbr-changes' },
        h('summary', null, t('untrackedList')),
        preview.untrackedFiles.map(path => h('div', { key: path, dir: 'auto' }, path)))),
    h('div', { className: 'sbr-bottom' },
      restoring && conflicts > 0 && h('label', { className: 'sbr-conflicts' },
        h('input', { type: 'checkbox', checked: skipConflicts, onChange: event => skip(event.target.checked) }),
        counted(t, 'skip', conflicts)),
      h('div', { role: 'status', className: 'sbr-impact', id: `${id}-impact` },
        reason && !explainDefault && h('div', null, t(reason)),
        restoring && h('div', null, impactLabel(t, impact)),
        mode && preview.role === 'user' && preview.hasAttachments && h('div', { className: 'sbr-error' }, t('attachments')),
        overwritesDraft && h('div', { className: 'sbr-error' }, t('overwriteDraft')),
        mode && preview.jobs?.length > 0 && h('div', { className: 'sbr-error' }, counted(t, 'stopJobs', preview.jobs.length)),
        mode && h('div', { className: 'sbr-error' }, counted(t, 'permanent', preview.turns))),
      h('div', { className: 'sbr-footer' },
        h('button', { type: 'button', className: 'sbr-button', onClick: flow.dismiss }, t('cancel')),
        h('button', { type: 'button', className: 'sbr-button sbr-danger',
          'aria-describedby': `${id}-impact`, disabled: blocked,
          onClick: () => flow.apply(state, { mode, skipConflicts }) }, t('confirm')))))
}

export function RewindDialog({ state, flow, settings, t }) {
  const id = React.useId()
  const dialog = React.useRef(null)
  const { phase } = state
  const busy = phase === 'applying'
  const loading = phase === 'loading'
  const error = phase === 'failed'
  const title = error ? t(state.code === 'unconfirmed' ? 'timedOut' : 'failedTitle') : phase === 'notice' ? successLabel(t, state) : t('action')

  // The browser's modal top layer makes other windows of the shell inert and
  // restores the opener. No app-wide key handlers or direct body mutations.
  React.useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  React.useLayoutEffect(() => {
    const element = dialog.current
    const target = phase === 'ready' ? element.querySelector('input:checked') ?? element.querySelector('input:enabled')
      : element.querySelector('.sbr-recovery button')
    const initial = target ?? element.querySelector('button:enabled') ?? element
    initial.focus()
    initial.scrollIntoView({ block: 'nearest' })
  }, [phase])

  return h('dialog', { ref: dialog, className: 'sbr-dialog', role: 'dialog', 'aria-labelledby': `${id}-title`,
    'aria-modal': true, 'aria-busy': loading || busy, 'aria-describedby': phase === 'ready' ? `${id}-subject` : undefined,
    onCancel: event => { event.preventDefault(); flow.dismiss() },
    onKeyDown: event => {
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.stopPropagation()
        event.preventDefault()
        if (!event.repeat) flow.dismiss()
      }
    },
    onClick: event => {
      if (state.recovery || event.target !== dialog.current) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) flow.dismiss()
    } },
  h('div', { className: 'sbr-head' },
    h('h2', { id: `${id}-title` }, title),
    h('button', { type: 'button', className: 'sbr-action', 'aria-label': t('close'), disabled: busy, onClick: flow.dismiss },
      h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true },
        h('path', { d: 'M3 3l10 10M3 13 13 3', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })))),
  phase === 'ready' ? h(Options, { id, state, flow, t, settings }) : h('div', { className: 'sbr-content sbr-status' },
    busy || loading ? h('div', { role: 'status' }, t(loading ? 'loading' : 'applying'),
      h('progress', { 'aria-label': title })) : null,
    error && h('p', { role: 'alert', className: 'sbr-error' }, t(Object.hasOwn(dictionaries.en, state.code) ? state.code : 'failed')),
    state.notices?.map(key => h('p', { role: 'status', key }, t(key))),
    state.recovery && h(Recovery, { text: state.recovery, t }),
    !busy && h('div', { className: 'sbr-footer' }, h('button', { type: 'button', className: 'sbr-button', onClick: flow.dismiss }, t(loading ? 'cancel' : 'close')))))
}
