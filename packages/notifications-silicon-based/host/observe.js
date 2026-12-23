/**
 * Host-side observation of DSH's existing event vocabulary:
 *
 * - `approval/request` and `user-questions/request` are waterfalls, so this
 *   listener prepends itself, calls `next()` unchanged, and only notifies when
 *   the request is still pending after a short grace period.
 * - `agent/status` is the completion signal; the preceding session events
 *   supply the turn outcome. A goal goes idle between rounds, so completion
 *   waits until the goal stops continuing on its own; `goal/changed` reports a
 *   goal that DSH stopped early.
 *
 * Every listener is observation-only. Any failure inside the notification
 * path is contained so it cannot change the outcome of the observed request.
 */

import {
  approvalNotice, cleanText, completionNotice, contentText, errorNotice, questionNotice, stoppedNotice,
} from './content.js'

/** Wait briefly so an answerer that settles immediately stays silent. */
export const PENDING_DELAY_MS = 500

/**
 * @param {object} ctx - Host context carrying the Cordis event bus.
 * @param {object} options
 * @param {(notice: object) => unknown} options.notify - send one OS notification.
 * @param {() => object} options.readSettings - current boolean switches.
 * @param {() => boolean} [options.isWindowFocused] - recent DSH window focus state.
 * @param {object} [options.logger]
 * @param {number} [options.delayMs]
 * @returns {() => void} dispose listeners and pending timers.
 */
export function installNotificationObservers(ctx, options) {
  const { notify, readSettings, logger } = options
  const delayMs = options.delayMs ?? PENDING_DELAY_MS
  const isWindowFocused = options.isWindowFocused ?? (() => false)

  const wasRunning = new WeakSet()
  const sessionState = new WeakMap()
  const timers = new Set()
  let disposed = false

  const warn = (message, error) => logger?.warn?.(`notifications: ${message}`, error)

  function stateOf(session) {
    let state = sessionState.get(session)
    if (!state) {
      state = { userText: '', turnEnd: undefined, claimedUser: false, goalBlocked: false }
      sessionState.set(session, state)
    }
    return state
  }

  function sessionTitle(session) {
    try {
      const snapshot = ctx.get?.('sessionTitle')?.get?.(session)
      if (typeof snapshot?.title === 'string' && snapshot.title.trim()) return cleanText(snapshot.title, 60)
    } catch {
      // An unavailable title service falls through to local state.
    }
    const state = session ? sessionState.get(session) : undefined
    if (state?.userText) return cleanText(state.userText, 40)
    const id = String(session?.id ?? '')
    return id ? `会话 ${id.slice(0, 8)}` : ''
  }

  /** Whether DSH will start another round by itself once this agent is idle. */
  function goalContinues(agent) {
    try {
      const goal = ctx.get?.('goals')?.get?.(agent)
      return goal?.phase === 'active' && goal.activation === 'armed'
    } catch {
      // Without a readable goal, one finished turn is one finished task.
      return false
    }
  }

  function settings() {
    try {
      return readSettings() ?? {}
    } catch (error) {
      warn('could not read settings', error)
      return {}
    }
  }

  function send(buildNotice, enabledField) {
    try {
      if (disposed) return
      const current = settings()
      if (current.enabled === false) return
      if (!current[enabledField]) return
      if (current.whenFocused !== true && isWindowFocused()) return
      const notice = buildNotice()
      if (!notice) return
      Promise.resolve(notify({ ...notice, sound: current.sound ?? 'system' }))
        .catch(error => warn('system notification failed', error))
    } catch (error) {
      warn('could not show a system notification', error)
    }
  }

  function afterPending(request, buildNotice, enabledField) {
    let settled = false
    let timer
    const clear = () => {
      settled = true
      clearTimeout(timer)
      timers.delete(timer)
      request?.signal?.removeEventListener?.('abort', clear)
    }
    const arm = () => {
      if (disposed || settled || request?.signal?.aborted) return
      timer = setTimeout(() => {
        timers.delete(timer)
        if (disposed || settled || request?.signal?.aborted) return
        send(buildNotice, enabledField)
      }, delayMs)
      timer.unref?.()
      timers.add(timer)
      request?.signal?.addEventListener?.('abort', clear, { once: true })
    }
    return { arm, clear }
  }

  const disposers = []

  // Prepend so this observer runs before an answerer that claims the request.
  disposers.push(ctx.on('approval/request', (request, next) => {
    const pending = next()
    try {
      const waiter = afterPending(request, () => {
        const session = request.agent?.session
        return approvalNotice({
          toolName: request.toolName,
          reason: request.displayReason ?? request.reason,
          sessionTitle: sessionTitle(session),
        })
      }, 'input')
      waiter.arm()
      Promise.resolve(pending).then(waiter.clear, waiter.clear)
    } catch (error) {
      warn('could not schedule the approval notification', error)
    }
    return pending
  }, { prepend: true }))

  disposers.push(ctx.on('user-questions/request', (request, next) => {
    const pending = next()
    try {
      const waiter = afterPending(request, () => questionNotice({
        questions: request.questions,
        sessionTitle: sessionTitle(request.agent?.session),
      }), 'input')
      waiter.arm()
      Promise.resolve(pending).then(waiter.clear, waiter.clear)
    } catch (error) {
      warn('could not schedule the question notification', error)
    }
    return pending
  }, { prepend: true }))

  disposers.push(ctx.on('session/event', (session, event) => {
    try {
      if (!session || !event) return
      const state = stateOf(session)
      if (event.type === 'user/message') {
        if (!state.userText && event.data?.source?.kind === 'user') {
          state.userText = contentText(event.data?.content)
        }
      } else if (event.type === 'turn/start') {
        state.turnEnd = undefined
        state.claimedUser = false
      } else if (event.type === 'turn/end') {
        state.turnEnd = event.data?.reason
      }
    } catch (error) {
      warn('could not follow the session log', error)
    }
  }))

  // A blocked turn only matters when it took the user's own message: DSH also
  // blocks stale goal rounds internally and schedules them again.
  disposers.push(ctx.on('agent/inbox/claimed', (payload) => {
    try {
      const session = payload?.agent?.session
      if (session && payload.message?.source?.kind === 'user') stateOf(session).claimedUser = true
    } catch (error) {
      warn('could not follow the agent inbox', error)
    }
  }))

  disposers.push(ctx.on('goal/changed', (payload) => {
    try {
      const session = payload?.agent?.session
      if (payload?.change?.operation !== 'block' || !session || session.header?.origin === 'subagent') return
      stateOf(session).goalBlocked = true
      send(() => stoppedNotice({
        sessionTitle: sessionTitle(session),
        message: `目标已停止：${payload.change.goal?.blockedReason?.message ?? '无法继续'}`,
      }), 'errors')
    } catch (error) {
      warn('could not follow the goal', error)
    }
  }))

  disposers.push(ctx.on('agent/status', (payload) => {
    try {
      const agent = payload?.agent
      if (!agent) return
      if (payload.status === 'running') {
        wasRunning.add(agent)
        if (agent.session) stateOf(agent.session).goalBlocked = false
        return
      }
      if (payload.status !== 'idle' || !wasRunning.delete(agent)) return
      const session = agent.session
      if (!session || session.header?.origin === 'subagent') return
      const state = sessionState.get(session)
      // The blocked goal has already been reported.
      if (state?.goalBlocked) return
      const kind = state?.turnEnd?.kind
      if (kind === 'completed') {
        if (goalContinues(agent)) return
        send(() => completionNotice({ sessionTitle: sessionTitle(session) }), 'completed')
      } else if (kind === 'error') {
        send(() => errorNotice({
          sessionTitle: sessionTitle(session),
          message: state.turnEnd?.error?.message ?? '',
        }), 'errors')
      } else if (kind === 'max-tokens') {
        send(() => stoppedNotice({
          sessionTitle: sessionTitle(session), message: '模型输出达到 token 上限',
        }), 'errors')
      } else if (kind === 'blocked' && state.claimedUser) {
        send(() => stoppedNotice({
          sessionTitle: sessionTitle(session), message: '消息在执行前被拦截',
        }), 'errors')
      }
    } catch (error) {
      warn('could not inspect the agent status', error)
    }
  }))

  return function dispose() {
    disposed = true
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    for (const dispose of disposers) {
      try { dispose?.() } catch { /* already unloaded */ }
    }
  }
}
