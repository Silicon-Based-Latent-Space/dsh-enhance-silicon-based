const SLOT = 'shell.overlay'
export const EDIT_PROJECT_SLOT_ID = 'workspace.edit-project'

/**
 * The shipped Edit workspace entry (priority 0) in shell.overlay. It owns the
 * official request store, hooks and save callbacks; while it is not the winning
 * entry for its cell it still stays registered on the ledger.
 */
export function findOfficialEditProjectEntry(entries) {
  if (!Array.isArray(entries)) return undefined
  return entries.find(entry =>
    entry?.options?.id === EDIT_PROJECT_SLOT_ID
    && (entry.options.priority ?? 0) === 0
    && entry.locale === 'workspace'
    && typeof entry.inject === 'function')
}

/**
 * Shadow the shipped Edit workspace dialog with our combined editor so every
 * surface that raises the official edit request (the workspace context menu and
 * the session-panel edit button) opens our dialog. Follows official entry
 * replacement during HMR and releases ours on cleanup.
 */
export function followEditProjectDialog(slots, createOptions, component) {
  let currentOfficial
  let remove

  function sync() {
    const official = findOfficialEditProjectEntry(slots.entries(SLOT))
    if (official === currentOfficial) return
    remove?.()
    remove = undefined
    currentOfficial = official
    if (official === undefined) return
    remove = slots.register(createOptions(official), component)
  }

  sync()
  const stop = slots.subscribe(SLOT, sync)
  return () => {
    stop()
    remove?.()
    remove = undefined
    currentOfficial = undefined
  }
}
