/**
 * Process-local focus state for the open DSH pages, reported by the browser half.
 *
 * The Host cannot inspect the desktop window itself, so the page posts its
 * `document.hasFocus()` / visibility state while it is open. A stale report is
 * treated as "not focused": if the page is closed or suspended, notifications
 * must still be delivered. Every page reports under its own id, so a window in
 * the background cannot overwrite the report of the one the user is looking at.
 */

/** Client-to-Host focus report route. */
export const FOCUS_PATH = '/api/notifications-silicon-based/focus'

/** How long one page's focused report stays fresh. */
export const FOCUS_FRESH_MS = 60_000

const MAX_CLIENT_ID = 64

/**
 * @param {object} [options]
 * @param {() => number} [options.now] - clock for tests.
 * @param {number} [options.freshMs] - report lifetime.
 */
export function createFocusReporter(options = {}) {
  const now = options.now ?? Date.now
  const freshMs = options.freshMs ?? FOCUS_FRESH_MS
  const focusedAt = new Map() // page id -> time of its last focused report

  function prune() {
    for (const [client, at] of focusedAt) {
      if (now() - at >= freshMs) focusedAt.delete(client)
    }
  }

  const json = (status, body) => Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  })

  const reporter = {
    /** Whether any page recently reported that its DSH window is focused. */
    isFocused() {
      prune()
      return focusedAt.size > 0
    },

    /** Record one page's report; returns whether it was accepted. */
    update(value, client = '') {
      if (typeof value !== 'boolean' || typeof client !== 'string' || client.length > MAX_CLIENT_ID) return false
      prune()
      if (value) focusedAt.set(client, now())
      else focusedAt.delete(client)
      return true
    },

    route: {
      path: FOCUS_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'bad-request' })
        }
        let body
        try {
          body = await request.json()
        } catch {
          return json(400, { ok: false, code: 'bad-body' })
        }
        if (!body || typeof body !== 'object' || !reporter.update(body.focused, body.client)) {
          return json(400, { ok: false, code: 'bad-body' })
        }
        return json(200, { ok: true, focused: body.focused })
      },
    },
  }

  return reporter
}
