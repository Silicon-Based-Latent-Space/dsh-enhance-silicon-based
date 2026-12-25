/**
 * Host half of [硅基]工作区重连 (workspace-relink-silicon-based).
 *
 * A moved project folder leaves its old absolute path missing. DSH then
 * refuses every request in the old conversation because both the current and
 * original directories are unavailable. On that exact access check this
 * plugin searches for the folder by name, restores the old path with a
 * directory link, and moves the affected sessions into the new Workspace
 * account. The session log itself is never rewritten.
 *
 * The browser half reads small acknowledgeable notices from the routes below
 * and shows them as native Toast banners.
 *
 * @module workspace-relink-silicon-based
 */

import { createAccessHandler, scanMovedWorkspaces } from './host/handler.js'
import { createReports } from './host/reports.js'

/** @type {string} */
export const REPORTS_PATH = '/api/workspace-relink-silicon-based/reports'
/** @type {string} */
export const ACK_PATH = '/api/workspace-relink-silicon-based/ack'

/** The Host HTTP carrier is required; workspace services are optional peers. */
export const inject = ['connection']

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
})

/**
 * Register relocation handling and the notice routes.
 * @param {object} ctx - Host context carrying the connection carrier.
 */
export function apply(ctx) {
  const connection = typeof ctx.get === 'function' ? ctx.get('connection') : undefined
  if (connection === undefined) return
  const reports = createReports()

  ctx.effect(
    () => ctx.on('working-directory/access', createAccessHandler(ctx, { reports })),
    'workspace-relink-silicon-based: working-directory access',
  )

  ctx.effect(() => connection.fetch.register({
    path: REPORTS_PATH,
    methods: ['GET'],
    fetch: () => json(200, { ok: true, items: reports.list() }),
  }), 'workspace-relink-silicon-based: reports route')

  ctx.effect(() => connection.fetch.register({
    path: ACK_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if (contentType !== 'application/json' || request.headers.get('x-dsh-workspace-relink') !== '1') {
        return json(400, { ok: false, code: 'bad-request' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, code: 'bad-body' })
      }
      if (!Array.isArray(body?.ids) || body.ids.length > 100 ||
          body.ids.some(id => typeof id !== 'string' || id.length > 200)) {
        return json(400, { ok: false, code: 'bad-request' })
      }
      reports.ack(body.ids)
      return json(200, { ok: true })
    },
  }), 'workspace-relink-silicon-based: ack route')

  // A moved workspace is normally detected by the access guard when an old
  // session is next used. Sweep existing missing workspaces at activation too,
  // so the sidebar's duplicate entries merge without requiring a message first.
  ctx.effect(() => {
    const timer = setTimeout(() => {
      void scanMovedWorkspaces(ctx, { reports }).catch(error => {
        try { ctx.logger?.warn?.(`workspace-relink: startup scan failed: ${String(error)}`) } catch { /* best effort */ }
      })
    }, 0)
    return () => clearTimeout(timer)
  }, 'workspace-relink-silicon-based: startup scan')
}
