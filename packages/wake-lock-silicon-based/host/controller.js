/**
 * Host-side sleep assertion backed by macOS `caffeinate`.
 *
 * The controller keeps a single child process alive exactly while the current
 * mode and display request ask for one, and restarts it when the requested
 * flags change (for example when `保持屏幕常亮` is toggled while awake).
 * Everything here is plain data + the injected subprocess service, so it can
 * be unit-tested without Electron.
 */
export const NS = 'wake-lock-silicon-based'
export const MAX_BODY_CHARS = 4 * 1024

export const MODES = Object.freeze(['always', 'agent', 'off'])

const CAFFEINATE = '/usr/bin/caffeinate'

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
 */
export function createWakeLock({ subprocess, platform, cwd, getAgentStatuses }) {
  const supported = platform === 'darwin' && subprocess !== undefined && typeof subprocess.spawn === 'function'
  let mode = 'off'
  let display = false
  const running = new Set()
  let handle = null
  let handleArgv = ''
  let disposed = false

  const prevent = () => mode === 'always' || (mode === 'agent' && running.size > 0)
  const shouldRun = () => supported && (prevent() || display)

  function stop() {
    const current = handle
    handle = null
    handleArgv = ''
    try { current?.terminate() } catch { /* already gone */ }
  }

  function start() {
    const argv = buildArgv({ display, prevent: prevent() })
    try {
      const next = subprocess.spawn({
        argv,
        cwd,
        stdio: { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
        graceMs: 1000,
      })
      handle = next
      handleArgv = argv.join(' ')
      next.done.then(() => {
        if (handle !== next) return
        handle = null
        handleArgv = ''
        if (!disposed) sync()
      }, () => {
        if (handle !== next) return
        handle = null
        handleArgv = ''
      })
    } catch {
      handle = null
      handleArgv = ''
    }
  }

  function sync() {
    if (disposed) return
    if (shouldRun()) {
      const argv = buildArgv({ display, prevent: prevent() }).join(' ')
      if (handle === null) start()
      else if (handleArgv !== argv) { stop(); start() }
    } else if (handle !== null) {
      stop()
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
      return { mode, display, active: handle !== null, supported }
    },
    dispose() {
      disposed = true
      stop()
    },
  }
}
