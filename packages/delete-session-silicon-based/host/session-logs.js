import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { DeleteError, unsafePath } from './errors.js'

const LOG_NAME = /^session(?:\.v[1-9]\d*)?\.jsonl(?:\.zstd)?$/
const LOCK_NAME = 'session.lock'

// JSONL encodes individual UTF-16 units. A slash in an id is never a separator.
function encodeSegment(raw) {
  if (raw === '.' || raw === '..') return '~002E'.repeat(raw.length)
  return raw.replace(/[^A-Za-z0-9._-]/g, ch => `~${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
}

function projectName(cwd) {
  if (cwd === undefined) return '_no-cwd'
  if (typeof cwd !== 'string' || !cwd) throw unsafePath()
  const slug = cwd.replace(/[/\\:]+/g, '-').replace(/^-+/, '') || 'root'
  const key = slug === '.' || slug === '..' ? slug : encodeSegment(slug)
  return `--${key.slice(0, 251)}--`
}

// Only the JSONL backend owns a directory per session. Never infer ownership
// from dirname(location.path) alone, e.g. for a shared database file.
export function sessionLog(persistence, snapshot, sessionId) {
  const path = snapshot?.location?.path
  if (!snapshot || !snapshot.location) throw new DeleteError('No stored log was found.', 404, 'not-found')
  const root = persistence.config?.root
  if (snapshot.location.kind !== 'jsonl' || typeof root !== 'string' || !isAbsolute(root)) {
    throw new DeleteError('A local JSONL store with an absolute root is required.', 503, 'no-storage')
  }
  if (snapshot.header?.id !== sessionId || typeof path !== 'string' || !isAbsolute(path)) throw unsafePath()
  const project = projectName(snapshot.header.cwd)
  if (!LOG_NAME.test(basename(path)) || path !== join(root, project, encodeSegment(sessionId), basename(path))) throw unsafePath()
  return path
}

// Validate before open('write') too, since DSH opens session.lock for writing.
export function inspectFiles(log) {
  const dir = dirname(log)
  for (const path of [dirname(dirname(dir)), dirname(dir), dir]) {
    if (!lstatSync(path).isDirectory()) throw unsafePath()
  }
  const files = readdirSync(dir)
  if (!files.includes(basename(log))) throw unsafePath()
  for (const name of files) {
    if (name !== LOCK_NAME && !LOG_NAME.test(name)) throw unsafePath()
    const file = lstatSync(join(dir, name))
    if (!file.isFile() || file.nlink !== 1) throw unsafePath()
  }
  return files
}

/**
 * Commit point of a deletion: unlink only the current generation log.
 * Older generations are left untouched until this succeeds, and the writer
 * (with its flock lease) stays open across the commit.
 */
export function commitLogDeletion(log) {
  inspectFiles(log)
  unlinkSync(log)
}

/**
 * Post-close cleanup of superseded generations so none can become current on
 * a later open. `session.lock` and its directory are deliberately preserved:
 * DSH keys flock exclusion to a stable inode that is never unlinked.
 * @returns {boolean} true when no generation log remains.
 */
export function cleanupGenerations(log) {
  const dir = dirname(log)
  let ok = true
  try {
    for (const name of readdirSync(dir)) {
      if (name === basename(log) || name === LOCK_NAME || !LOG_NAME.test(name)) continue
      try {
        const file = lstatSync(join(dir, name))
        if (!file.isFile() || file.nlink !== 1) { ok = false; continue }
        unlinkSync(join(dir, name))
      } catch {
        ok = false
      }
    }
  } catch {
    return false
  }
  return ok
}
