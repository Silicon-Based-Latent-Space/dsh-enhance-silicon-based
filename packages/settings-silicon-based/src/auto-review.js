import React from 'react'
import { PermissionSelect } from './permission-select.js'
import { autoReviewPreferences, setSkipAutoReviewConfirmation } from './auto-review-preferences.js'
import { createPermissionCatalog } from './permission-catalog.js'
import { advanceAutoReviewConfirmation } from './permission-logic.js'

async function submitPreset(sessions, sessionId, preset) {
  const live = sessions.binding(sessionId)?.session
  if (live === undefined) throw new Error('this session is not materialized yet')
  const result = await live.command(`/permission ${preset}`)
  if (!result.ok) {
    throw new Error(`permission switch failed: ${result.error.code}: ${result.error.message}`)
  }
  if (!result.value.matched) throw new Error('the host offers no /permission command')
  return true
}

/**
 * Headless per-session watcher for the shipped `/permission` slash popup. The
 * popup owns its risk gate inside `commandUi`; when the preference is enabled
 * we acknowledge and submit only the Auto review gate at the controller layer.
 * Full access and every other confirmation stay untouched.
 */
function AutoReviewConfirmation({ popup }) {
  const preferences = React.useSyncExternalStore(
    autoReviewPreferences.subscribe, autoReviewPreferences.getSnapshot)

  React.useEffect(() => {
    if (popup === null || !preferences.skipAutoReviewConfirmation) return undefined
    const adopt = () => { advanceAutoReviewConfirmation(popup) }
    adopt()
    return popup.state.subscribe(adopt)
  }, [popup, preferences.skipAutoReviewConfirmation])

  return null
}

/**
 * Add the preference row and, when the Web command surface is available,
 * install the two Auto review bypass paths:
 *  - shadow the composer permission slot so choosing Auto skips its inline
 *    risk confirmation;
 *  - watch `/permission` popup controllers so choosing Auto skips the shared
 *    popup's risk confirmation.
 */
export function installAutoReview(ctx, sections, t) {
  ctx.inject(
    ['commandUi', 'sessions', 'connection', 'remote', 'remote:permissionPresets'],
    child => {
      const directory = createPermissionCatalog(child)
      child.effect(() => () => { directory.dispose() }, 'settings-silicon-based: auto-review permission catalog')

      child.effect(() => sections.register({
        id: 'settings-silicon-based-auto-review', order: 40, title: () => t('autoReviewTitle'),
        store: autoReviewPreferences,
        rows: [{
          field: 'skipAutoReviewConfirmation',
          label: () => t('autoReviewSkipLabel'),
          hint: () => t('autoReviewSkipHint'),
          onChange: setSkipAutoReviewConfirmation,
        }],
      }), 'settings-silicon-based: auto-review setting')

      child.slots.inject('conversation.input.permission', () => child.slots.register({
        name: 'conversation.input.permission',
        // Single slots render their lowest-priority occupant. Shadow the
        // shipped picker (priority 0) while keeping it registered underneath.
        priority: -10,
        locale: 'permission.access',
        inject: sessionId => ({
          hooks: { permissionCatalog: directory.store },
          select: preset => submitPreset(child.sessions, sessionId, preset),
        }),
      }, PermissionSelect))

      child.slots.inject('conversation.input.overlay', () => child.slots.register({
        name: 'conversation.input.overlay',
        id: 'settings-silicon-based-auto-review-confirmation',
        order: 0,
        inject: (sessionId) => {
          const scope = child.sessions.scope(sessionId)
          return { popup: scope === undefined ? null : child.commandUi.popupFor(scope) }
        },
      }, AutoReviewConfirmation))
    },
  )
}
