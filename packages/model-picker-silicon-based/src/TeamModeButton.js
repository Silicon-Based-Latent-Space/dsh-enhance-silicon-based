import React from 'react'
import {
  Button, IconAgentsOutlineRegular, Modal, Toast, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './team-button.css'

const h = React.createElement

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Composer toolbar switch for official Agent teamwork, placed before the
 * prompt-optimizer wand. Mirrors official TeamModePane semantics: turning on
 * applies immediately; turning off after the session has used a model asks
 * for confirmation in a modal that outlives the composer controls. Copy is
 * read live from the official `agent-team` locale namespace via `tTeam`.
 */
export function TeamModeButton({
  sessionId, useSession, useSessions, useProjection, locked, selectTeamMode, tTeam,
}) {
  const [saving, setSaving] = React.useState(false)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [confirmError, setConfirmError] = React.useState(null)
  const [failure, setFailure] = React.useState(null)
  const failureSeq = React.useRef(0)
  const alive = React.useRef(true)
  React.useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const addressedChild = useSession(snapshot => snapshot.subagent !== null)
  const listedChild = useSessions(state => state.byId[sessionId]?.origin === 'subagent')
  const mode = useProjection('agentTeam')
  const modelSelection = useProjection('modelSelection')
  if (addressedChild || listedChild || mode === undefined) return null

  const disabled = Boolean(locked || saving || modelSelection === undefined)
  const label = tTeam('command.title')
  const reportFailure = message => {
    if (!alive.current) return
    failureSeq.current += 1
    setFailure({ key: failureSeq.current, text: tTeam('mode.failed', { message }) })
  }

  const applyMode = async (enabled, inModal = false) => {
    setSaving(true)
    try {
      const message = await selectTeamMode(enabled)
      if (!alive.current) return false
      if (message === null || message === undefined) {
        if (inModal) {
          setConfirmOpen(false)
          setConfirmError(null)
        }
        return true
      }
      if (inModal) setConfirmError(tTeam('mode.failed', { message: String(message) }))
      else reportFailure(String(message))
      return false
    } catch (error) {
      const text = errorText(error)
      if (!alive.current) return false
      if (inModal) setConfirmError(tTeam('mode.failed', { message: text }))
      else reportFailure(text)
      return false
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  const onToggle = () => {
    if (disabled) return
    if (mode.enabled && modelSelection.lastUsed !== null && modelSelection.lastUsed !== undefined) {
      setConfirmError(null)
      setConfirmOpen(true)
      return
    }
    void applyMode(!mode.enabled)
  }

  const closeConfirm = () => {
    if (saving) return
    setConfirmOpen(false)
    setConfirmError(null)
  }

  return h(React.Fragment, null,
    h('style', { key: 'sbt-css' }, css),
    h(Tooltip, {
      key: 'sbt-tip', label, side: 'top', delayMs: 500, portal: true, disabled: confirmOpen,
    },
    h(Button, {
      variant: 'ghost', size: 'sm', className: 'sbt-button', 'data-on': mode.enabled ? 'true' : undefined,
      disabled, 'aria-pressed': mode.enabled, 'aria-busy': saving || undefined,
      'aria-label': label,
      // Keep the editor's caret on toolbar clicks.
      onMouseDown: event => event.preventDefault(),
      onClick: onToggle,
      icon: h(IconAgentsOutlineRegular, { size: 16, 'aria-hidden': true }),
    })),
    failure !== null && h(Toast, {
      key: `sbt-toast-${failure.key}`, text: failure.text,
      onDone: () => setFailure(current => current?.key === failure.key ? null : current),
    }),
    h(Modal, {
      key: 'sbt-dialog', open: confirmOpen, tone: 'warning',
      title: tTeam('disable.title'), closeLabel: tTeam('disable.close'),
      onClose: closeConfirm, className: 'sbt-dialog', contentClassName: 'sbt-content',
      footer: h(React.Fragment, null,
        h(Button, {
          variant: 'outline', disabled: saving, 'data-modal-autofocus': true, onClick: closeConfirm,
        }, tTeam('disable.cancel')),
        h(Button, {
          variant: 'primary', disabled: saving, onClick: () => { void applyMode(false, true) },
        }, tTeam('disable.confirm'))),
    },
    h('div', { className: 'sbt-copy' },
      h('p', null, tTeam('disable.description')),
      h('p', null, tTeam('disable.warning'))),
    confirmError !== null ? h('p', { className: 'sbt-error', role: 'alert' }, confirmError) : null))
}
