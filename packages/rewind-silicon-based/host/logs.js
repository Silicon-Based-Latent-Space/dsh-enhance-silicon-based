import { lstatSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { requireState } from './boundary.js'

// DSH 0.4 JSONL paths. Refuse other backends, unexpected generations,
// linked files and directories with any content we do not own.
const logName = /^session(?:\.v[1-4])?\.jsonl(?:\.zstd)?$/
function encoded(value) {
  if (value === '.' || value === '..') return '~002E'.repeat(value.length)
  return value.replace(/[^A-Za-z0-9._-]/g, c => `~${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
}

export function checkLog(persistence, snapshot, header) {
  const root = persistence.config?.root
  const { id, cwd } = header
  requireState(id && cwd && root && isAbsolute(root) && snapshot?.location?.kind === 'jsonl' &&
    snapshot.header.id === id && snapshot.header.cwd === cwd && snapshot.header.createdAt === header.createdAt &&
    snapshot.formatStatus === 'current', 'unsupported')
  const path = snapshot.location.path
  const slug = cwd.replace(/[/\\:]+/g, '-').replace(/^-+/, '') || 'root'
  const dir = join(root, `--${encoded(slug).slice(0, 251)}--`, encoded(id))
  requireState(path === join(dir, basename(path)) && logName.test(basename(path)) &&
    realpathSync(dir) === resolve(dir), 'unsupported')
  const files = readdirSync(dir)
  requireState(files.includes(basename(path)))
  for (const file of files) {
    const stat = lstatSync(join(dir, file))
    requireState((file === 'session.lock' || (logName.test(file) && file.endsWith('.zstd') === path.endsWith('.zstd')))
      && stat.isFile() && stat.nlink === 1, 'unsupported')
  }
  const st = lstatSync(path, { bigint: true })
  requireState([st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':') === snapshot.revision)
  return { path, files }
}

// Exclusively reopen the retired log, verifying its complete contents and
// generation under the backend's own kernel lock. Removing the active log is
// the commit point. Old format generations must not reappear after restart.
export async function eraseClosed(ctx, header, events, check) {
  const { id } = header
  const store = ctx.get('sessionPersistence')
  const before = await store.stat(id)
  checkLog(store, before, header)
  const writer = await store.open(id, 'write')
  let removed = false
  let warning = false
  try {
    const read = await writer.read()
    requireState(isDeepStrictEqual(read.events, events))
    const latest = await store.stat(id)
    requireState(before.revision === latest?.revision && ctx.get('sessionPersistence').config.root === store.config.root)
    const { path, files } = checkLog(store, latest, header)
    requireState(!ctx.get('agents').get(id) && !ctx.get('sessions').get(id), 'busy')
    check()
    for (const file of files) {
      if (file !== 'session.lock' && file !== basename(path)) unlinkSync(join(dirname(path), file))
    }
    unlinkSync(path)
    removed = true
  } finally {
    try { await writer.close() } catch (error) {
      if (!removed) throw error
      warning = true
    }
  }
  // Never unlink a lock while held. Only tidy an otherwise empty directory.
  try {
    const dir = dirname(before.location.path)
    const files = readdirSync(dir)
    if (realpathSync(dir) !== dir || files.some(file => file !== 'session.lock')) return true
    if (files.length) unlinkSync(join(dir, 'session.lock'))
    rmdirSync(dir)
  } catch { warning = true }
  return warning
}
