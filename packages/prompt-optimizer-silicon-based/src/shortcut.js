import { NS } from './locale.js'

/** Find the Session shown in the main view and its composer input facade. */
function activeComposer(ctx) {
  const sessions = ctx.sessions
  if (typeof sessions?.list?.getSnapshot !== 'function' || typeof ctx.conversation?.input?.for !== 'function') return undefined
  for (const id of sessions.list.getSnapshot().ids ?? []) {
    const info = sessions.retainInfo?.(id)?.getSnapshot?.()
    if (!((info?.retainedBy?.mainView ?? 0) > 0)) continue
    const binding = sessions.binding?.(id)
    if (!binding?.ctx) continue
    return { sessionId: id, input: ctx.conversation.input.for(binding.ctx) }
  }
  return undefined
}

/**
 * Application command for the shortcut panel: optimizes the active composer draft.
 * Registered through the optional shortcuts service, so the plugin still works without it.
 */
export function registerShortcut(ctx, controller, t) {
  ctx.inject(['shortcuts'], scope => {
    scope.effect(() => scope.shortcuts.register({
      id: 'prompt.optimize',
      label: () => t('shortcutLabel'),
      aliases: ['optimize prompt', 'prompt optimizer', '提示词优化'],
      defaults: {
        'desktop:macos': { code: 'KeyE', modifiers: ['primary', 'shift'] },
        'desktop:windows': { code: 'KeyE', modifiers: ['primary', 'shift'] },
        'desktop:linux': { code: 'KeyE', modifiers: ['primary', 'shift'] },
        'web:macos': { code: 'KeyE', modifiers: ['primary', 'alt'] },
        'web:windows': { code: 'KeyE', modifiers: ['primary', 'alt'] },
      },
      regions: ['page', 'editable'],
      modals: [],
      resolve(context) {
        if (context?.modal) return { status: 'pass' }
        const target = context?.target
        if (context?.region === 'editable' && target && typeof target.closest === 'function' && !target.closest('[data-composer-card]')) {
          return { status: 'pass' }
        }
        const active = activeComposer(ctx)
        if (!active?.input?.state?.getSnapshot) return { status: 'pass' }
        const state = active.input.state.getSnapshot()
        if (!state) return { status: 'pass' }
        if (state.phase === 'sending' || state.phase === 'submitting' || state.phase === 'adjudicating') return { status: 'pass' }
        if (!String(state.draft ?? '').trim()) return { status: 'blocked', reason: t('shortcutEmpty') }
        if (controller.getSnapshot().status === 'loading') return { status: 'blocked', reason: t('buttonOptimizing') }
        return { status: 'handled', run: () => { void controller.optimize(state, active.sessionId) } }
      },
    }), `${NS}: shortcut`)
  })
}
