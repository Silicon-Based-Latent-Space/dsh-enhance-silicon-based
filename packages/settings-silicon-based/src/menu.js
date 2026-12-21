import React from 'react'
import { IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'

const h = React.createElement

export function ChoiceMenu({ label, hintId, options, value, onChange, disabled }) {
  const [open, setOpen] = React.useState(false)
  const close = React.useCallback(() => setOpen(false), [])
  const selected = options.find(item => item.id === value)
  return h(Menu, {
    open,
    onClose: close,
    onSelect: id => {
      setOpen(false)
      if (!disabled) onChange(id)
    },
    portal: true,
    align: 'end',
    selectedId: value,
    items: options.map(item => ({ id: item.id, label: item.label })),
    anchor: h('button', {
      type: 'button',
      className: 'sbc-select',
      disabled: disabled || !options.length,
      'aria-label': `${label} ${selected?.label ?? ''}`,
      'aria-describedby': hintId,
      'aria-haspopup': 'menu',
      'aria-expanded': open,
      onClick: () => setOpen(open => !open),
    }, selected?.label ?? '—', h(IconChevronDownOutlineRegular, { size: 14 })),
  })
}
