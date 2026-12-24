import React from 'react'
import { PlaceholderLogo } from './ModelLogo.js'

const h = React.createElement

// Trigger chip (kept inline: it must sit inside the composer's measured row).
const mpTrigger = {
  display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, maxWidth: '360px', height: '28px',
  padding: '0 6px 0 8px', border: 'none', borderRadius: 'var(--dsw-radius-sm)',
  background: 'transparent', color: 'var(--dsw-alias-label-secondary)', fontSize: '13px', lineHeight: '20px',
  fontWeight: 400, cursor: 'pointer',
}
const mpTriggerLabel = { display: 'var(--dsh-composer-model-text-display, block)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const mpTriggerEffort = {
  ...mpTriggerLabel, flexShrink: 1000,
  color: 'var(--dsw-alias-label-caption)',
}

export function ModelTrigger({
  currentModel, currentGroup, effortName, loading, t, triggerRef, anchorName, locked, open, busy, setPanel,
  placeholder, variant = 'composer', labelText, hintId, onKeyDown,
}) {
  const triggerModel = currentModel
    ? currentModel.name
    : placeholder ?? (loading ? t('loading') : t('select'))
  const triggerTitle = [currentModel && currentGroup.displayName, triggerModel, effortName].filter(Boolean).join(' · ')
  const setting = variant === 'setting'
  return h(
    'button',
    {
      type: 'button',
      ref: triggerRef,
      style: {
        ...mpTrigger, '--lmp-anchor': anchorName,
        ...setting ? {
          height: '36px', padding: '0 14px', gap: '12px', maxWidth: '100%',
          borderRadius: 'var(--dsw-radius-md)', background: 'var(--dsw-alias-bg-module-platform)',
          color: 'var(--dsw-alias-label-primary)',
        } : {},
      },
      className: setting ? 'lmp-trigger lmp-trigger-setting' : 'lmp-trigger',
      disabled: locked,
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'aria-label': labelText ? `${labelText} ${triggerTitle}` : triggerTitle,
      'aria-describedby': hintId,
      'aria-busy': busy,
      title: triggerTitle,
      onClick: () => setPanel(!open),
      onKeyDown,
    },
    h('span', { style: { display: 'var(--dsh-composer-model-icon-display, none)', width: 16, height: 16 } }, h(PlaceholderLogo)),
    h('span', { style: mpTriggerLabel }, triggerModel),
    effortName ? h('span', { style: mpTriggerEffort }, `· ${effortName}`) : null,
    h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, style: { flex: '0 0 auto', color: 'var(--dsw-alias-label-caption)' } },
      h('path', { d: 'M4 6l4 4 4-4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })),
  )
}
