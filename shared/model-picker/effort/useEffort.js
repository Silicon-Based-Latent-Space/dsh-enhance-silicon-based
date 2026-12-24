import React from 'react'
import { sameModel } from '../selection.js'

/** Keep drag previews, pending writes and the trigger's saved label in sync. */
export function useEffort({
  state, currentModel, directory, submit, open, locked, busy, visible, reducedMotion, t,
}) {
  const { current, pending } = state
  const switchingModel = busy && (!current || !sameModel(pending, current.provider, current.model))
  // Effort drags preview a fractional position so the thumb follows the
  // pointer freely; releasing snaps to the nearest level and saves once.
  const [draftPos, setDraftPos] = React.useState(null)
  const [dragging, setDragging] = React.useState(false)
  const draftValue = React.useRef(null)
  const [queuedEffort, setQueuedEffort] = React.useState(null)
  const [peakKey, setPeakKey] = React.useState(null)

  // Without an advertised default, omitting reasoningEffort is a distinct
  // choice. It must not share the first real level's slider position.
  const reasoning = currentModel?.reasoning
  const levels = reasoning?.efforts ?? []
  const hasDefaultStop = levels.length > 0 && reasoning.defaultEffort === undefined
  const efforts = hasDefaultStop
    ? [{ id: undefined, name: t('providerDefault') }, ...levels] : levels
  const activeEffort = current?.reasoningEffort ?? reasoning?.defaultEffort
  const savedLevel = efforts.find(level => level.id === activeEffort)
  const effortName = currentModel ? savedLevel?.name || activeEffort || state.retainedEffort : undefined
  const effortKey = JSON.stringify([current?.provider, current?.model, reasoning?.defaultEffort, ...levels.map(level => level.id)])
  const effortLocked = locked || switchingModel
  const savingEffort = busy && !switchingModel
  const displayedEffort = savingEffort ? pending.reasoningEffort ?? reasoning?.defaultEffort : activeEffort
  const effortIndex = Math.max(0, efforts.findIndex(level => level.id === displayedEffort))
  const effortMax = Math.max(0, efforts.length - 1)
  const queued = queuedEffort?.key === effortKey ? queuedEffort : null
  const selectedPos = queued?.index ?? effortIndex
  const shownPos = Math.min(draftPos ?? selectedPos, effortMax)
  const nearestIndex = Math.max(0, Math.min(effortMax, Math.round(shownPos)))
  const shownLevel = efforts[nearestIndex]
  const shownName = (draftPos !== null || queued || savingEffort) && shownLevel !== undefined
    ? (shownLevel.name || String(shownLevel.id))
    : effortName
  // Reach the endpoint (or snap to it) before playing. After that, small
  // pointer movements within the same level must not restart the effect.
  const atMax = position => effortMax > 0 && position === effortMax
  const isMaxLevel = atMax(nearestIndex) && (atMax(shownPos) || atMax(selectedPos) || peakKey === effortKey)
  const playPeak = peakKey === effortKey && isMaxLevel && open && visible && !effortLocked && !reducedMotion
  React.useLayoutEffect(() => {
    if (peakKey !== null && !playPeak) setPeakKey(null)
  }, [peakKey, playPeak])

  // Only local gestures can trigger the animation. Keep the same CSS
  // animation through pointer release, queued writes and acknowledgements.
  const enterPeak = position => {
    if (!reducedMotion && !isMaxLevel && atMax(position)) setPeakKey(effortKey)
  }

  /** Follow the pointer with a fractional level position, without submitting. */
  const previewEffort = (position) => {
    if (effortLocked || !open || current === null) return
    const clamped = Math.max(0, Math.min(effortMax, position))
    enterPeak(clamped)
    draftValue.current = clamped
    setDraftPos(clamped)
  }
  const cancelEffort = () => {
    draftValue.current = null
    setDraftPos(null)
    setDragging(false)
  }
  // pointerup, lostpointercapture and blur can settle the same gesture.
  const snapEffort = () => {
    const value = draftValue.current
    cancelEffort()
    if (value !== null) commitEffort(Math.round(value))
  }
  const commitEffort = (index) => {
    if (!open || effortLocked || !efforts[index]) return
    enterPeak(index)
    const effort = efforts[index].id
    setQueuedEffort(effort === displayedEffort ? null : { key: effortKey, index, effort, waiting: busy })
  }

  // A new route or effort scale invalidates every old drag, including
  // changes from /model. Never reuse an index against a different scale.
  React.useLayoutEffect(() => {
    cancelEffort()
    setQueuedEffort(null)
  }, [effortKey, effortLocked])

  // Coalesce rapid steps while the same model is saving. The directory
  // subscription wakes this up when pending clears; no retry timer.
  React.useEffect(() => {
    if (!queued || effortLocked || busy || !current) return
    setQueuedEffort(null)
    const live = directory.getSnapshot()
    if (!sameModel(live.current, current.provider, current.model) || (queued.waiting && live.status === 'error')) return
    void submit(current.provider, current.model, queued.effort)
  }, [queued, busy, effortLocked, directory, current])

  return {
    effortName,
    cancelEffort,
    slider: visible && efforts.length > 0 ? {
      efforts, effortKey, nearestIndex, shownPos, hasDefaultStop,
      effortLabel: shownName || t('providerDefault'),
      disabled: !open || effortLocked || effortMax === 0,
      topLabel: atMax(nearestIndex), isMaxLevel, playPeak, dragging,
      setDragging, previewEffort, snapEffort, cancelEffort, commitEffort,
    } : null,
  }
}
