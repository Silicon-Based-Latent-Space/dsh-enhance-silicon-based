const slot = 'settings.launcher'

// Account access can arrive after the settings shell and can be withdrawn
// independently. Only decorate the stock, unopposed function launcher.
export function followAccountLauncher(slots, decorate) {
  let original, wrapper, remove
  function update() {
    const entries = slots.entries(slot).filter(entry => entry.component !== wrapper)
    const candidate = entries.length === 1 ? entries[0] : undefined
    const next = candidate?.locale === 'settings.account' && !candidate.children && !candidate.store && !candidate.select
      && (candidate.options.priority ?? 0) === 0 && typeof candidate.component === 'function'
      && typeof candidate.inject === 'function' ? candidate : undefined
    if (next === original) return
    remove?.()
    remove = wrapper = undefined
    original = next
    if (!next) return
    wrapper = decorate(next.component)
    remove = slots.register({ name: slot, priority: -1, locale: next.locale, inject: next.inject }, wrapper)
  }
  update()
  const stop = slots.subscribe(slot, update)
  return () => { stop(); remove?.() }
}

export const TEXT_SIZE_PRESETS = Object.freeze({ small: 13, default: 14, large: 16 })

export function appearanceGroups({
  theme, locale,
}, preference, t, fontStyle = 'default', selectFontStyle = () => {}, fontSize = TEXT_SIZE_PRESETS.default) {
  const themeText = locale.bind('settings.theme')
  const { active, locales } = locale.getLocale()
  return [
    {
      id: 'mode', label: t('mode'),
      choices: ['light', 'dark', 'system'].map(id => ({
        id: `silicon.theme.${id}`, label: themeText(`appearance.${id}`), icon: id,
        selected: id === preference, select: () => theme.setTheme(id),
      })),
    },
    {
      id: 'language', label: locale.bind('settings.locale')('language.title'),
      choices: locales.map(({ id, label }) => ({
        id: `silicon.locale.${id}`, label, selected: id === active,
        select: () => {
          if (locale.getLocale().locales.some(option => option.id === id)) locale.setLocale(id)
        },
      })),
    },
    {
      id: 'fontStyle', label: t('fontStyle'),
      choices: [
        { id: 'silicon.fontStyle.default', label: t('fontDefault'), selected: fontStyle === 'default',
          select: () => selectFontStyle('default') },
        { id: 'silicon.fontStyle.source-han-serif', label: t('fontSourceHanSerif'), selected: fontStyle === 'source-han-serif',
          preview: 'source-han-serif', select: () => selectFontStyle('source-han-serif') },
        { id: 'silicon.fontStyle.lxgw-wenkai', label: t('fontLxgwWenkai'), selected: fontStyle === 'lxgw-wenkai',
          preview: 'lxgw-wenkai', select: () => selectFontStyle('lxgw-wenkai') },
      ],
    },
    {
      id: 'textSize', label: t('textSize'),
      choices: [
        { id: 'silicon.textSize.small', label: t('textSizeSmall'), selected: fontSize === TEXT_SIZE_PRESETS.small,
          select: () => theme.setFontSize('text', TEXT_SIZE_PRESETS.small) },
        { id: 'silicon.textSize.default', label: t('textSizeDefault'), selected: fontSize === TEXT_SIZE_PRESETS.default,
          select: () => theme.setFontSize('text', TEXT_SIZE_PRESETS.default) },
        { id: 'silicon.textSize.large', label: t('textSizeLarge'), selected: fontSize === TEXT_SIZE_PRESETS.large,
          select: () => theme.setFontSize('text', TEXT_SIZE_PRESETS.large) },
      ],
    },
  ]
}

// The host pads its menu by 4px. Leave another 4px between the two cards.
export function placeChoices(row, width, height, viewportWidth, viewportHeight, inset) {
  const right = row.right + 8
  const top = Math.max(inset, Math.min(row.top, viewportHeight - height - 12))
  if (right + width <= viewportWidth - 12) return { top, left: right }
  // The account menu occupies the left side. Use a page instead of covering it.
  return null
}

// Stock AccountMenu treats *any* unknown id as sign-out. Never forward an
// appearance action (even a stale language-pack id) to its selection handler.
export function extendMenu({ items, onSelect }, appearance, extraItems = []) {
  if (!Array.isArray(items) || typeof onSelect !== 'function' || !Array.isArray(extraItems)) return
  if (items.some(item => item.id === appearance.id)) return
  if (extraItems.some(extra => items.some(item => item.id === extra.id))) return
  const index = items.findIndex(item => item.id === 'settings')
  if (index < 0 || items[index + 1]?.id !== 'contact') return
  return {
    items: [...items.slice(0, index + 1), appearance, ...extraItems, ...items.slice(index + 1)],
    onSelect(id) {
      const extra = extraItems.find(item => item.id === id)
      if (extra) {
        if (!extra.disabled && !extra.type) extra.onSelect?.()
        return
      }
      if (items.some(item => item.id === id && !item.disabled && !item.type)) onSelect(id)
    },
  }
}
