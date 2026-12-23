/**
 * Report whether the DSH window is focused so the Host can honor the
 * "notify when focused" setting. Notifications are emitted by the Host, which
 * cannot see the desktop window; this small authenticated report is the only
 * bridge, and it stays entirely local.
 */
const FOCUS_PATH = 'api/notifications-silicon-based/focus'

/** Refresh a focused report well inside the Host's freshness window. */
const HEARTBEAT_MS = 20_000

export function installFocusReporter() {
  if (typeof document === 'undefined' || typeof globalThis.fetch !== 'function') return

  // Several windows can be open at once; the Host tracks each one separately.
  const client = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let timer
  let disposed = false

  function focused() {
    try {
      return document.visibilityState !== 'hidden' && document.hasFocus()
    } catch {
      return false
    }
  }

  function send(value) {
    try {
      void globalThis.fetch(FOCUS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        keepalive: true,
        body: JSON.stringify({ client, focused: value }),
      }).catch(() => {})
    } catch {
      // Focus reporting is best-effort; notifications must keep working.
    }
  }

  function schedule() {
    clearTimeout(timer)
    timer = undefined
    if (disposed) return
    timer = globalThis.setTimeout(report, HEARTBEAT_MS)
    timer?.unref?.()
  }

  function report() {
    if (disposed) return
    const value = focused()
    send(value)
    schedule()
  }

  globalThis.addEventListener('focus', report)
  globalThis.addEventListener('blur', report)
  document.addEventListener('visibilitychange', report)
  report()

  return () => {
    disposed = true
    clearTimeout(timer)
    globalThis.removeEventListener('focus', report)
    globalThis.removeEventListener('blur', report)
    document.removeEventListener('visibilitychange', report)
    send(false)
  }
}
