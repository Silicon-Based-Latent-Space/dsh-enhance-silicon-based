/**
 * Host half of [硅基]系统通知 (notifications-silicon-based).
 *
 * Observes the existing Host events for pending approvals, pending user
 * questions, and top-level agent completion, then raises one desktop
 * notification through the operating system's own tool. The browser half only
 * contributes the Plugin Manager/settings metadata and preference switches.
 *
 * @module notifications-silicon-based
 */

import { installNotificationObservers } from './host/observe.js'
import { createFocusReporter } from './host/focus.js'
import { createNotifier } from './host/notify.js'
import { readSettings } from './host/settings.js'

export { Config } from './host/settings.js'
export const inject = ['connection']

export function apply(ctx, config) {
  const focus = createFocusReporter()
  ctx.effect(() => ctx.connection.fetch.register(focus.route), 'notifications: focus state')
  const notify = createNotifier({ logger: ctx.logger })
  ctx.effect(() => installNotificationObservers(ctx, {
    notify,
    readSettings: () => readSettings(config),
    isWindowFocused: () => focus.isFocused(),
    logger: ctx.logger,
  }), 'notifications: observers')
}
