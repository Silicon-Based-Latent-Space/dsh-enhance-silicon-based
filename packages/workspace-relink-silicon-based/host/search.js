/**
 * Find a folder that was moved away from a session's original directory.
 *
 * The search is deliberately conservative: it only matches a directory with
 * the same basename, starts at drive roots, and explores a bounded number of
 * directories. A single candidate is strong enough to relink; several
 * candidates are left to the user.
 *
 * @module workspace-relink-silicon-based/host/search
 */

import { existsSync } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, parse } from 'node:path'

/** Stop collecting after this many matches; two already mean "ask the user". */
export const MAX_CANDIDATES = 5
const DEFAULT_TIMEOUT_MS = 2500
const DEFAULT_MAX_DEPTH = 4
const DEFAULT_MAX_DIRECTORIES = 4000

const WINDOWS_SKIP = new Set([
  '$recycle.bin', '$windows.~bt', '$windows.~ws', '$winreagent', 'appdata',
  'config.msi', 'msocache', 'node_modules', 'perflogs', 'program files',
  'program files (x86)', 'programdata', 'recovery', 'system volume information',
  'windows', 'windows.old',
])
const POSIX_SKIP = new Set([
  '.cache', '.git', '.pnpm-store', 'node_modules', 'snap',
])

/** Compare two host paths using the host's path rules. */
export function samePath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function pathKey(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

/** Roots worth probing before the bounded walk. */
export function defaultSearchRoots() {
  const roots = new Set()
  if (process.platform === 'win32') {
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      const root = `${letter}:\\`
      try {
        if (existsSync(root)) roots.add(root)
      } catch { /* An unavailable drive is not a search root. */ }
    }
    if (roots.size === 0) roots.add(parse(process.cwd()).root)
  } else {
    for (const root of ['/home', '/Users', '/Volumes', '/mnt', '/media', '/opt', '/srv', '/tmp', homedir()]) {
      try {
        if (existsSync(root)) roots.add(root)
      } catch { /* Ignore unavailable mount points. */ }
    }
    if (roots.size === 0) roots.add(parse(process.cwd()).root)
  }
  return [...roots]
}

/**
 * Search for directories carrying the same basename as `fromPath`.
 *
 * Returned candidates are canonical absolute paths. `complete` is false when
 * a time, directory or abort budget stopped the search early.
 *
 * @param {string} fromPath - the missing original directory
 * @param {{ roots?: string[], timeoutMs?: number, maxDepth?: number, maxDirectories?: number, quickRootMatch?: boolean, rootOnly?: boolean, signal?: AbortSignal }} [options]
 * @returns {Promise<{ candidates: string[], complete: boolean }>}
 */
export async function findMovedDirectories(fromPath, options = {}) {
  if (typeof fromPath !== 'string' || !isAbsolute(fromPath)) return { candidates: [], complete: true }
  const name = basename(fromPath)
  if (!name || name === parse(fromPath).root) return { candidates: [], complete: true }

  const roots = [...new Set((options.roots ?? defaultSearchRoots()).filter(root =>
    typeof root === 'string' && isAbsolute(root)))]
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(0, options.timeoutMs) : DEFAULT_TIMEOUT_MS
  const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : DEFAULT_MAX_DEPTH
  const maxDirectories = Number.isInteger(options.maxDirectories) ? options.maxDirectories : DEFAULT_MAX_DIRECTORIES
  const quickRootMatch = options.quickRootMatch !== false
  const signal = options.signal
  const deadline = Date.now() + timeoutMs
  const needle = pathKey(name)
  const skip = process.platform === 'win32' ? WINDOWS_SKIP : POSIX_SKIP
  const candidates = []
  const seen = new Set()
  let complete = true
  let visited = 0

  const budgetSpent = () => signal?.aborted === true || Date.now() > deadline
  const enough = () => candidates.length >= MAX_CANDIDATES

  const addCandidate = async (candidate) => {
    if (candidates.length >= MAX_CANDIDATES || samePath(candidate, fromPath)) return
    let canonical
    try {
      canonical = await realpath(candidate)
      if (!(await stat(canonical)).isDirectory()) return
    } catch {
      return
    }
    if (samePath(canonical, fromPath)) return
    const key = pathKey(canonical)
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(canonical)
  }

  // Drive roots are the most common destination (C:\Users\...\Desktop\name
  // → D:\name), so check them before walking the wider tree.
  for (const root of roots) {
    if (budgetSpent()) { complete = false; break }
    if (enough()) break
    const candidate = join(root, name)
    if (samePath(candidate, fromPath)) continue
    try {
      if ((await stat(candidate)).isDirectory()) await addCandidate(candidate)
    } catch { /* Missing or inaccessible roots are simply not candidates. */ }
  }
  // Callers that must not make a silent guess (the startup sweep) can stop
  // after the high-confidence direct-root candidates.
  if (options.rootOnly === true) return { candidates, complete: true }
  // A direct child of a drive/root is the common Desktop → D:\folder move.
  // It is high-confidence; probing every subtree for a rarer second match is
  // not worth making the next message wait on a full drive walk.
  if (quickRootMatch && candidates.length > 0) return { candidates, complete: false }

  if (!budgetSpent() && !enough()) {
    const queue = roots.map(root => ({ dir: root, depth: 0 }))
    while (queue.length > 0) {
      if (budgetSpent()) { complete = false; break }
      if (enough()) break
      if (visited >= maxDirectories) { complete = false; break }
      const { dir, depth } = queue.shift()
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      visited += 1
      for (const entry of entries) {
        if (budgetSpent()) { complete = false; break }
        if (enough()) break
        const path = join(dir, entry.name)
        const lower = pathKey(entry.name)
        if (lower === needle) {
          if (!samePath(path, fromPath)) {
            try {
              if ((await stat(path)).isDirectory()) await addCandidate(path)
            } catch { /* A stale or unreadable entry is not a candidate. */ }
          }
          // A matching directory is a candidate, never a place to keep walking.
          continue
        }
        if (depth >= maxDepth || entry.isSymbolicLink() || !entry.isDirectory()) continue
        if (skip.has(lower) || entry.name.startsWith('.')) continue
        queue.push({ dir: path, depth: depth + 1 })
      }
    }
  }

  if (budgetSpent()) complete = false
  return { candidates, complete }
}
