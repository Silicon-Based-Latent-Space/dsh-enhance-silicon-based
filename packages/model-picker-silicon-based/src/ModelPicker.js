import React from 'react'
import { PickerSearchIcon } from './icons.js'
import { isComposing } from './keyboard.js'
import { ModelList } from './ModelList.js'
import { ModelTrigger } from './ModelTrigger.js'
import { ProviderRail, useRailWidth } from './ProviderRail.js'
import { orderedGroups, rankModels } from './search.js'
import { isSaving, sameModel, useSelection } from './selection.js'
import { EffortSlider } from './effort/EffortSlider.js'
import { useEffort } from './effort/useEffort.js'
import pickerCss from './styles/picker.css'
import effortCss from './styles/effort.css'

const h = React.createElement
// Mounted inside the portal so closing it removes both stylesheets.
const MP_CSS = pickerCss + '\n' + effortCss

/**
 * The replacement model seat. The trigger shows the current model and
 * effort; the panel is a searchable two-pane overlay with an effort slider.
 */
export function ModelPicker({
  locked, directory, load, select, t, useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery,
  unsetLabel, variant = 'composer', labelText, hintId,
  multiple = false, selectedRoutes, onToggleRoute, multipleLabel,
}) {
  const Portal = useDocumentPortal()
  const viewport = useDocumentViewport()
  const mobile = useMobile()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const { state, current, busy, error, submit, clearError } = useSelection({ directory, select, locked, t })
  const sizing = useRailWidth(viewport.width)
  const [open, setOpen] = React.useState(false)
  // Closing keeps the panel mounted for the exit animation; `leaving` is
  // the half-transparent state between the close request and unmount.
  const [leaving, setLeaving] = React.useState(false)
  const closeTimer = React.useRef(null)
  const [railSel, setRailSel] = React.useState(null)
  const [query, setQuery] = React.useState('')
  const [highlight, setHighlight] = React.useState(null)
  const triggerRef = React.useRef(null)
  const searchRef = React.useRef(null)
  const highlightedRef = React.useRef(null)
  const rootRef = React.useRef(null)
  const popRef = React.useRef(null)
  const anchorName = '--lmp-' + React.useId().replace(/[^\w-]/g, '')

  const accountName = t('providerAccount')
  const groups = React.useMemo(
    () => orderedGroups(state.groups).filter(group => group.models.length > 0).map((group) => ({
      ...group,
      displayName: group.id === 'deepseek-account' ? accountName : group.name,
    })),
    [state.groups, accountName],
  )
  const rowsBusy = locked || busy || !open
  const currentGroup = current === null ? undefined : groups.find((group) => group.id === current.provider)
  const currentModel = currentGroup && current !== null
    ? currentGroup.models.find((model) => model.id === current.model)
    : undefined
  const activeRail = groups.some(group => group.id === railSel) ? railSel : null
  const visibleGroups = React.useMemo(() => {
    const scoped = activeRail === null ? groups : groups.filter(group => group.id === activeRail)
    if (!query.trim()) return scoped
    return scoped.map(group => ({ ...group, models: rankModels(group.models, query) }))
      .filter(group => group.models.length > 0)
  }, [groups, query, activeRail])
  const showUnset = Boolean(unsetLabel) && !multiple && !query.trim() && activeRail === null
  const choices = React.useMemo(() => {
    const rows = visibleGroups.flatMap(group => group.models.map(model => ({ group, model })))
    if (showUnset) rows.unshift(null)
    return rows
  }, [visibleGroups, showUnset])
  const selectedIndex = choices.findIndex(row => row === null
    ? current === null : sameModel(current, row.group.id, row.model.id))
  const activeIndex = Math.min(highlight ?? Math.max(0, selectedIndex), choices.length - 1)
  const showHeadings = activeRail === null && groups.length > 1
  // A catalog refresh keeps the last good groups; only the very first load
  // has nothing to show, so only then may the list paint a loading row.
  const initialLoading = state.status === 'loading' && groups.length === 0
  const { effortName, cancelEffort, slider } = useEffort({
    state, currentModel, directory, submit, open, locked, busy, reducedMotion, t,
    visible: !multiple && selectedIndex >= 0,
  })
  const selectedKeys = React.useMemo(
    () => new Set((selectedRoutes ?? []).map(route => `${route.provider}\0${route.model}`)),
    [selectedRoutes],
  )

  React.useLayoutEffect(() => {
    if (open && !mobile) searchRef.current?.focus()
  }, [open, mobile])

  React.useLayoutEffect(() => {
    if (open) highlightedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, choices])

  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      const target = event.target
      if (rootRef.current && rootRef.current.contains(target)) return
      if (popRef.current && popRef.current.contains(target)) return
      setPanel(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape' || isComposing(event) || event.defaultPrevented) return
      event.preventDefault()
      setPanel(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  React.useEffect(() => () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current)
  }, [])

  /**
   * Open the panel, or start its exit animation. A pending exit is
   * cancelled when the panel is reopened mid-flight.
   * @param next - whether the panel should end up open.
   */
  const setPanel = (next) => {
    if (next === open || (next && locked)) return
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
    if (next) {
      setRailSel(null)
      setQuery('')
      setHighlight(null)
      clearError()
      load()
      setLeaving(false)
      setOpen(true)
      return
    }
    cancelEffort()
    setOpen(false)
    setLeaving(true)
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setLeaving(false)
    }, 140)
  }

  const chooseModel = (index) => {
    if (rowsBusy || isSaving(directory.getSnapshot())) return
    const row = choices[index]
    if (multiple) {
      // Multi-select toggles in place and keeps the panel open for more picks.
      if (!row) return
      setHighlight(index)
      onToggleRoute?.({ provider: row.group.id, model: row.model.id })
      return
    }
    if (index === selectedIndex) {
      setPanel(false)
      triggerRef.current?.focus()
      return
    }
    if (!mobile) searchRef.current?.focus()
    setHighlight(index)
    const save = row === null ? submit(null) : submit(row.group.id, row.model.id, row.model.reasoning?.defaultEffort)
    void save.then((saved) => {
      // The composer keeps the panel open for effort adjustment. A settings
      // picker selects only the model, so return to its trigger once saved.
      if (saved && variant === 'setting') {
        setPanel(false)
        triggerRef.current?.focus()
      }
    })
  }

  const onSearchKey = (event) => {
    if (isComposing(event)) { event.stopPropagation(); return }
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (activeIndex < 0 || rowsBusy) return
    if (event.key === 'Enter') { chooseModel(activeIndex); return }
    const step = event.key === 'ArrowDown' ? 1 : -1
    setHighlight((activeIndex + step + choices.length) % choices.length)
  }

  const chooseRail = (provider) => {
    setRailSel(provider)
    setHighlight(null)
    if (!mobile) searchRef.current?.focus()
  }

  const trigger = h(ModelTrigger, {
    currentModel, currentGroup, effortName, loading: state.status === 'loading', t,
    triggerRef, anchorName, locked, open, busy, setPanel, variant, labelText, hintId,
    placeholder: multiple
      ? multipleLabel
      : current === null ? unsetLabel : variant === 'setting' ? `${current.provider} · ${current.model}` : undefined,
  })
  const root = { ref: rootRef, style: { position: 'relative', minWidth: 0 } }
  if (!open && !leaving) return h('div', root, trigger)

  const problem = error ?? state.error
  const failures = activeRail === null ? state.failures : []
  const showEmpty = !initialLoading && !problem && (!failures.length || groups.length) && !choices.length
  const popup = h(
    'div',
    {
      ref: popRef,
      className: 'lmp-pop',
      role: 'dialog',
      'aria-label': t('title'),
      inert: leaving || undefined,
      'data-leaving': leaving ? '' : undefined,
      onBlur: event => {
        const next = event.relatedTarget
        if (next && !popRef.current?.contains(next) && !rootRef.current?.contains(next)) setPanel(false)
      },
      style: { '--lmp-anchor': anchorName },
    },
    h('style', { key: 'lmp-css' }, MP_CSS),
    h(
      'div',
      { className: 'lmp-search' },
      h('span', { className: 'lmp-search-icon', 'aria-hidden': 'true' }, h(PickerSearchIcon)),
      h('input', {
        ref: searchRef, type: 'text', placeholder: t('search'), value: query, 'aria-label': t('search'),
        role: 'combobox', 'aria-expanded': open, 'aria-autocomplete': 'list',
        'aria-controls': `${anchorName}-models`,
        'aria-activedescendant': activeIndex >= 0 ? `${anchorName}-row-${activeIndex}` : undefined,
        onChange: event => { setQuery(event.target.value); setHighlight(0) },
        onKeyDown: onSearchKey,
      }),
      busy ? h('span', { className: 'lmp-saving', role: 'status' }, t('saving')) : null,
    ),
    problem ? h('div', { className: 'lmp-error', role: 'alert' }, problem,
      error === null ? h('button', { type: 'button', onClick: load }, t('retry')) : null) : null,
    // A partial catalog is cached as ready. load() cannot retry it until
    // the Host invalidates that cache, e.g. after a settings change.
    failures.length ? h('div', { className: 'lmp-error', role: 'status' }, t('providerFailure'), failures.map(failure =>
      h('div', { key: failure.id }, `${failure.id === 'deepseek-account' ? accountName : failure.name} · ${failure.message}`))) : null,
    h('div', { className: 'lmp-body' },
      h(ProviderRail, { sizing, anchorName, groups, activeRail, chooseRail, t }),
      h(ModelList, {
        unsetLabel: showUnset ? unsetLabel : undefined,
        visibleGroups, showHeadings, selectedIndex, activeIndex, highlight, highlightedRef,
        anchorName, rowsBusy, chooseModel, initialLoading, showEmpty, hasProviders: groups.length > 0, t,
        multiple, selectedKeys,
      }),
    ),
    slider ? h(EffortSlider, { ...slider, t }) : null,
  )

  return h('div', root, trigger, h(Portal, null, popup))
}
