/**
 * Host half of [硅基]删除会话 (delete-session-silicon-based).
 *
 * This package is one Loader row (`delete-session-silicon-based`) and owns
 * both its Host route (./index.js) and its browser UI (./client.js). The
 * Loader row's enablement controls the whole feature: disabling it unloads
 * both halves.
 *
 * DSH has no delete-session API. Validate the JSONL layout before unlinking
 * the current log generation, release the write lease, then clean older
 * generations. `session.lock` and its directory are kept so flock exclusion
 * keeps one stable inode. A live session keeps its writer even after the main
 * view moves away, so flush it and archive its in-memory row after removing
 * its logs.
 *
 * This is not an officially supported operation: another window holding the
 * Session, or an already-built search index, can disagree with the removal
 * until the profile recomposes.
 *
 * @module delete-session-silicon-based
 */

import { deleteSession } from './host/delete-session.js'
import { DeleteError } from './host/errors.js'

/** Absolute path of the route the Client posts one deletion to. */
export const DELETE_SESSION_PATH = '/api/delete-session-silicon-based'

/**
 * Services this Host half needs. `connection` carries the exact Fetch route the
 * browser posts to; without it the bundle stays inactive instead of throwing.
 */
export const inject = ['connection']

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY', 'EAGAIN'])

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

/**
 * Register the deletion route.
 * @param {object} ctx - Host context carrying the connection carrier.
 */
export function apply(ctx) {
  const connection = ctx.get('connection')
  if (connection === undefined) return
  const deleting = new Set()
  ctx.effect(() => connection.fetch.register({
    path: DELETE_SESSION_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      if (request.headers.get('x-dsh-delete-session') !== '1' ||
          request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return json(400, { ok: false, code: 'bad-request' })
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, code: 'bad-body', error: 'Expected a JSON body.' })
      }
      const sessionId = body?.sessionId
      if (typeof sessionId !== 'string' || !sessionId.trim()) {
        return json(400, { ok: false, code: 'bad-request', error: 'A session id is required.' })
      }
      if (deleting.has(sessionId)) return json(409, { ok: false, code: 'delete-in-progress' })
      deleting.add(sessionId)
      try {
        return json(200, await deleteSession(ctx, sessionId))
      } catch (error) {
        if (error instanceof DeleteError) return json(error.status, { ok: false, code: error.code, error: error.message })
        if (error?.name === 'SessionAlreadyOwnedError' || LOCKED.has(error?.code)) {
          return json(409, { ok: false, code: 'session-locked' })
        }
        if (error?.name === 'SessionPersistenceNotFoundError' || error?.code === 'ENOENT') {
          return json(404, { ok: false, code: 'not-found' })
        }
        return json(500, { ok: false, code: 'internal' })
      } finally {
        deleting.delete(sessionId)
      }
    },
  }), 'delete-session-silicon-based: delete-session route')
}
