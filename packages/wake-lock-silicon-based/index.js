/**
 * wake-lock-silicon-based — host half.
 *
 * Keeps this Mac awake on demand by running `caffeinate` as a managed child
 * process (through `ctx.subprocess`, so it dies with the Host):
 *
 *   - always  → the machine is kept awake for as long as the mode stays on;
 *   - agent   → kept awake only while at least one Agent is running;
 *   - off     → no assertion beyond an explicit display-only request.
 *
 * The composer control in the browser half reads and changes this state
 * through the small JSON route registered here. The assertion lives on the
 * Host, next to the machine, so it keeps working while the page is in the
 * background or an Agent runs without focus.
 */
import { createWakeLock, MAX_BODY_CHARS, NS, normalizeMode, readRequest } from './host/controller.js'

export { NS, normalizeMode }

export const name = NS
export const inject = ['connection']

const HEADER = 'x-dsh-wake-lock'

function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

export function route(wake) {
  return {
    path: `/api/${NS}/state`,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method !== 'POST'
          || request.headers.get(HEADER) !== '1'
          || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'invalid' })
        }
        const raw = await request.text()
        if (raw.length > MAX_BODY_CHARS) return json(413, { ok: false, code: 'too-large' })
        let body
        try { body = raw === '' ? {} : JSON.parse(raw) } catch { return json(400, { ok: false, code: 'invalid' }) }
        const step = readRequest(body)
        if (step === undefined) return json(400, { ok: false, code: 'invalid' })
        if (step.action === 'set') wake.configure(step)
        return json(200, { ok: true, ...wake.snapshot() })
      } catch {
        return json(500, { ok: false, code: 'failed' })
      }
    },
  }
}

export function apply(ctx) {
  // Optional dependencies: the plugin still loads on Hosts without a
  // subprocess provider, where the menu simply reports the feature as
  // unsupported instead of spawning anything.
  let subprocess
  try { subprocess = ctx.get('subprocess') } catch { subprocess = undefined }
  let cwd = process.cwd()
  try {
    const workingDirectory = ctx.get('workingDirectory')
    if (typeof workingDirectory?.defaultDirectory === 'string' && workingDirectory.defaultDirectory !== '') {
      cwd = workingDirectory.defaultDirectory
    }
  } catch { /* keep process.cwd() */ }

  const wake = createWakeLock({
    subprocess,
    platform: process.platform,
    cwd,
    getAgentStatuses: () => {
      try {
        const agents = ctx.get('agents')
        return agents === undefined ? [] : agents.list().map(agent => ({ id: agent.id, status: agent.status }))
      } catch { return [] }
    },
  })

  ctx.effect(() => ctx.connection.fetch.register(route(wake)), 'wake-lock: state route')
  ctx.effect(() => ctx.on('agent/status', payload => {
    wake.setAgent(payload.agent.id, payload.status === 'running')
  }), 'wake-lock: agent status')
  ctx.effect(() => ctx.on('agent/disposed', payload => {
    wake.removeAgent(payload.agent.id)
  }), 'wake-lock: agent disposed')
  ctx.effect(() => () => wake.dispose(), 'wake-lock: assertion cleanup')

  wake.init()
}
