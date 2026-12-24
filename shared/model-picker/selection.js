import React from 'react'

export const sameModel = (selection, provider, model) => selection?.provider === provider && selection.model === model
export const isSaving = (state) => state.pending !== null || state.status === 'selecting'

/** Subscribe once to the same selection and pending writes used by /model. */
export function useSelection({ directory, select, locked, t }) {
  const state = React.useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  )
  const [error, setError] = React.useState(null)
  const current = state.current
  const busy = isSaving(state)

  const fail = (reason) => {
    if (!reason) { setError(t('failed')); return }
    if (reason && reason.code === 'session/writer-held') { setError(t('inUse')); return }
    const message = reason && reason.message !== undefined ? reason.message : String(reason)
    setError(`${t('failed')}: ${message}`)
  }
  const submit = async (provider, model, effort) => {
    // The shared directory publishes pending synchronously. Check the live
    // snapshot too, since two events may arrive before React renders again.
    if (locked || isSaving(directory.getSnapshot())) return false
    setError(null)
    try {
      const result = await select(provider === null ? null : {
        provider, model, ...(effort === undefined ? {} : { reasoningEffort: effort }),
      })
      if (result?.ok === false) { fail(result.error); return false }
      return true
    } catch (reason) {
      fail(reason)
      return false
    }
  }
  return { state, current, busy, error, submit, clearError: () => setError(null) }
}
