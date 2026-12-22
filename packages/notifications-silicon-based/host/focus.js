/**
 * Process-local window focus state reported by the browser half.
 *
 * The Host cannot inspect the desktop window itself, so the page posts its
 * `document.hasFocus()` / visibility state while it is open. A stale report is
 * treated as "not focused": if the page is closed or suspended, notifications
 * must still be delivered.
 */

/** Client-to-Host focus report route. */
export const FOCUS_PATH = '/api/notifications-silicon-based/focus'

/** How long one report keeps the window considered focused. */
export const FOCUS_FRESH_MS = 60_000

/**
 * @param {object} [options]
 * @param {() => number} [options.now] - clock for tests.
 * @param {number} [options.freshMs] - report lifetime.
 */
export function createFocusReporter(options = {}) {
  const now = options.now ?? Date.now
  const freshMs = options.freshMs ?? FOCUS_FRESH_MS
  let focused = false
  let updatedAt = 0

  const json = (status, body) => Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  })

  return {
    /** Whether a recent report says the DSH window is focused. */
    isFocused() {
      return focused && now() - updatedAt < freshMs
    },

    /** Record one validated report; returns whether it was accepted. */
    update(value) {
      if (typeof value !== 'boolean') return false
      focused = value
      updatedAt = now()
      return true
    },

    route: {
      path: FOCUS_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'bad-request' })
        }
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, code: 'bad-body' })
        }
        if (!body || typeof body !== 'object' || typeof body.focused !== 'boolean') {
          return json(400, { ok: false, code: 'bad-body' })
        }
        focused = body.focused
        updatedAt = now()
        return json(200, { ok: true, focused: body.focused })
      },
    },
  }
}
