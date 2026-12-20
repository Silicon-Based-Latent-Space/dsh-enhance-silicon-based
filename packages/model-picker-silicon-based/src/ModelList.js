import React from 'react'
import { ModelLogo } from './ModelLogo.js'
import { PickerCheckIcon } from './icons.js'
import { pickerPreferences } from './preferences.js'

const h = React.createElement

export function ModelList({
  visibleGroups, showHeadings, selectedIndex, activeIndex, highlight, highlightedRef, unsetLabel,
  anchorName, rowsBusy, chooseModel, initialLoading, showEmpty, hasProviders, t,
  multiple = false, selectedKeys,
}) {
  const { showModelIcons } = React.useSyncExternalStore(pickerPreferences.subscribe, pickerPreferences.getSnapshot)
  const rows = []
  let rowIndex = 0
  function option(label, group, model) {
    const index = rowIndex++
    const selected = multiple
      ? Boolean(model) && selectedKeys.has(`${group.id}\0${model.id}`)
      : index === selectedIndex
    return h('button', {
      key: model ? JSON.stringify([group.id, model.id]) : 'unset',
      id: `${anchorName}-row-${index}`,
      ref: index === activeIndex ? highlightedRef : null,
      type: 'button', role: 'option', tabIndex: -1,
      'aria-selected': selected, 'aria-label': label, disabled: rowsBusy,
      title: model && model.id !== model.name ? `${label} · ${model.id}` : label,
      className: 'lmp-row',
      'data-sel': selected ? '' : undefined,
      'data-highlight': index === activeIndex && (highlight !== null || !selected) ? '' : undefined,
      onMouseDown: event => event.preventDefault(),
      onClick: () => chooseModel(index),
    },
    showModelIcons && model && h(ModelLogo, { key: 'logo', model, group }),
    h('span', { className: 'lmp-name' }, model ? model.name : label),
    selected ? h('span', { className: 'lmp-check' }, h(PickerCheckIcon)) : null)
  }
  if (unsetLabel) rows.push(option(unsetLabel))
  for (const group of visibleGroups) {
    if (showHeadings) rows.push(h('div', { key: `g:${group.id}`, role: 'presentation', className: 'lmp-group' }, group.displayName))
    for (const model of group.models) {
      rows.push(option(`${group.displayName} · ${model.name}`, group, model))
    }
  }

  return h(
    'div',
    { className: 'lmp-list', id: `${anchorName}-models`, role: 'listbox', 'aria-label': t('title'), 'aria-multiselectable': multiple || undefined },
    initialLoading ? h('div', { className: 'lmp-status', role: 'status' }, t('loading')) : null,
    showEmpty ? h('div', { className: 'lmp-status', role: 'status' }, t(hasProviders ? 'noResults' : 'empty')) : null,
    ...rows,
  )
}
