/**
 * Host-side sleep assertion backed by macOS `caffeinate`.
 *
 * The controller keeps a single child process alive exactly while the current
 * mode and display request ask for one, and restarts it when the requested
 * flags change (for example when `保持屏幕常亮` is toggled while awake).
 * Unexpected child exits restart with exponential backoff and a circuit
 * breaker; intentional stops never respawn. Everything here is plain data +
 * the injected subprocess service, so it can be unit-tested without Electron.
 */
export const NS = 'wake-lock-silicon-based'
export const MAX_BODY_CHARS = 4 * 1024

export const MODES = Object.freeze(['always', 'agent', 'off'])

const CAFFEINATE = '/usr/bin/caffeinate'
const BACKOFF_BASE_MS = 1000
const BACKOFF_MAX_MS = 30_000
const MAX_FAILURES = 5
const STABLE_UPTIME_MS = 5000

/** Validate one requested mode, or undefined when it is not a known mode. */
export function normalizeMode(value) {
  return MODES.includes(value) ? value : undefined
}

/** Validate one request body into an action step, or undefined when invalid. */
export function readRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined
  const { action } = body
  if (action === 'get') {
    return Object.keys(body).length === 1 ? { action: 'get' } : undefined
  }
  if (action !== 'set') return undefined
  const mode = normalizeMode(body.mode)
  if (mode === undefined) return undefined
  if (body.display !== undefined && typeof body.display !== 'boolean') return undefined
  return { action: 'set', mode, display: body.display === true }
}

/**
 * Build the caffeinate argv for the requested assertions.
 * `-d` asserts display wakefulness; `-i` prevents idle system sleep.
 */
export function buildArgv({ display, prevent }) {
  const argv = [CAFFEINATE]
  if (!display && !prevent) return argv
  if (display) argv.push('-d')
  if (prevent) argv.push('-i')
  return argv
}

/**
 * Create the sleep-assertion controller.
 * @param {object} options
 * @param {{ spawn: Function } | undefined} options.subprocess - the Host subprocess service.
 * @param {string} options.platform - `process.platform`.
 * @param {string} options.cwd - working directory handed to the child.
 * @param {() => Array<{ id: string, status: string }>} [options.getAgentStatuses] - initial running Agents.
 * @param {(fn: () => void, ms: number) => unknown} [options.setTimeout] - injectable timer for tests.
 * @param {(id: unknown) => void} [options.clearTimeout] - injectable timer clearer for tests.
 * @param {() => number} [options.now] - injectable clock for tests.
 */
export function createWakeLock(options) {
  const { subprocess, platform, cwd, getAgentStatuses } = options
  const setTimer = options.setTimeout ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = options.clearTimeout ?? (id => clearTimeout(id))
  const now = options.now ?? (() => Date.now())
  const supported = platform === 'darwin' && subprocess !== undefined && typeof subprocess.spawn === 'function'
  let mode = 'off'
  let display = false
  const running = new Set()
  let handle = null
  let handleArgv = ''
  let startedAt = 0
  let failures = 0
  let retryTimer = null
  let failed = false
  let error = null
  let disposed = false

  const prevent = () => mode === 'always' || (mode === 'agent' && running.size > 0)
  const shouldRun = () => supported && (prevent() || display)

  function clearRetry() {
    if (retryTimer !== null) {
      clearTimer(retryTimer)
      retryTimer = null
    }
  }

  function resetFailures() {
    failures = 0
    failed = false
    error = null
    clearRetry()
  }

  function recordFailure(uptimeMs) {
    if (uptimeMs >= STABLE_UPTIME_MS) failures = 0
    failures += 1
    failed = true
    error = 'caffeinate exited unexpectedly'
    if (failures >= MAX_FAILURES) {
      error = 'caffeinate exited repeatedly'
      return
    }
    const delay = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (failures - 1))
    clearRetry()
    retryTimer = setTimer(() => {
      retryTimer = null
      sync()
    }, delay)
  }

  function stop() {
    clearRetry()
    const current = handle
    handle = null
    handleArgv = ''
    if (current) {
      // Intentional termination: mark ownership lost before signaling so a
      // settling `done` cannot be mistaken for an unexpected exit.
      try { current.terminate() } catch { /* already gone */ }
    }
  }

  function start() {
    if (disposed || retryTimer !== null || handle !== null || !shouldRun()) return
    const argv = buildArgv({ display, prevent: prevent() })
    let next
    try {
      next = subprocess.spawn({
        argv,
        cwd,
        stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
        graceMs: 1000,
      })
    } catch {
      recordFailure(0)
      return
    }
    handle = next
    handleArgv = argv.join(' ')
    startedAt = now()
    failed = false
    error = null
    const onExit = () => {
      if (disposed || handle !== next) return
      handle = null
      handleArgv = ''
      recordFailure(now() - startedAt)
    }
    if (next.done && typeof next.done.then === 'function') next.done.then(onExit, onExit)
  }

  function sync() {
    if (disposed) return
    if (!shouldRun()) {
      stop()
      if (failed) { failed = false; error = null }
      return
    }
    const argv = buildArgv({ display, prevent: prevent() }).join(' ')
    if (handle === null) {
      if (retryTimer === null) start()
    } else if (handleArgv !== argv) {
      stop()
      resetFailures()
      start()
    }
  }

  return {
    init() {
      if (typeof getAgentStatuses === 'function') {
        try {
          for (const agent of getAgentStatuses()) {
            if (agent?.status === 'running' && typeof agent.id === 'string') running.add(agent.id)
          }
        } catch { /* start with no known running Agents */ }
      }
      sync()
    },
    configure({ mode: nextMode, display: nextDisplay }) {
      if (nextMode !== undefined) mode = nextMode
      if (nextDisplay !== undefined) display = nextDisplay
      // An explicit mode/display request is a user retry: clear the breaker.
      resetFailures()
      sync()
      return this.snapshot()
    },
    setAgent(id, isRunning) {
      if (typeof id !== 'string' || id === '') return
      if (isRunning) running.add(id)
      else running.delete(id)
      sync()
    },
    removeAgent(id) {
      if (typeof id !== 'string') return
      running.delete(id)
      sync()
    },
    snapshot() {
      return { mode, display, active: handle !== null, supported, failed, error }
    },
    dispose() {
      disposed = true
      stop()
    },
  }
}
