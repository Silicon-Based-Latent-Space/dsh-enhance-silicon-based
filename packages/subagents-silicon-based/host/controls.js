const waitError = (message, code = 'WAIT_UNAVAILABLE') => Object.assign(new Error(message), { code })

// A program can call wait_agent more than once before the next model step.
// Only wake it once for a given inbox item in the same root call.
function inboxWait(ctx, lifetime) {
  const reported = new WeakMap()
  return async ({ timeout_ms: duration = 30_000 }, { agent, signal, rootCallId }) => {
    if (!Number.isSafeInteger(duration) || duration < 10_000 || duration > 3_600_000) {
      throw waitError('timeout_ms must be an integer from 10000 through 3600000', 'WAIT_INVALID_TIMEOUT')
    }
    if (ctx.agents.get(agent.id) !== agent) throw waitError('The calling agent is no longer available')
    const previous = reported.get(agent)
    const seen = previous?.call === rootCallId ? previous?.ids : undefined
    const cancel = AbortSignal.any([signal, lifetime])
    cancel.throwIfAborted()
    const { promise, resolve, reject } = Promise.withResolvers()
    const onAbort = () => reject(cancel.reason)
    const check = () => {
      const pending = agent.inbox.nextStep
      if (pending.some(item => !seen?.has(item.id))) resolve(pending.map(item => item.id))
    }
    const off = []
    const timer = setTimeout(() => resolve(null), duration)
    try {
      cancel.addEventListener('abort', onAbort, { once: true })
      off.push(ctx.on('agent/inbox/inserted', event => { if (event.agent === agent) check() }))
      off.push(ctx.on('agent/disposed', event => {
        if (event.agent === agent) reject(waitError('The calling agent was disposed'))
      }))
      check()
      const ids = await promise
      if (ids) reported.set(agent, { call: rootCallId, ids: new Set(ids) })
      return { timedOut: ids === null }
    } finally {
      clearTimeout(timer)
      cancel.removeEventListener('abort', onAbort)
      for (const remove of off) remove()
    }
  }
}

export function createControls(ctx, lifetime) {
  const service = ctx.subagents
  const activity = id => ctx.agents.get(id)?.status === 'running' ? 'running' : 'inactive'
  return {
    wait_agent: inboxWait(ctx, lifetime),
    async list_agents(_, { agent, signal }) {
      const root = service.rootOf(agent)
      const entries = await service.listDescendants(root.id, signal)
      const agents = [{ name: 'lead', status: activity(root.id), description: 'root agent' }]
      for (const entry of entries) {
        const name = entry.path ?? entry.id
        if (entry.kind === 'diagnostic') agents.push({ name, status: entry.reason })
        else if (entry.mode === 'continuable') agents.push({ name, status: activity(entry.id), description: entry.label })
      }
      return { ...service.capacityOf(agent), agents }
    },
    async send_message(args, { agent, signal }) {
      const target = await service.resolveName(agent, args.agent, signal)
      const messageId = await service.sendMessage(agent, target, [{ type: 'text', text: args.message }], { signal })
      return { messageId }
    },
    async interrupt_agent(args, { agent, signal }) {
      const target = await service.resolveName(agent, args.agent, signal)
      signal.throwIfAborted()
      service.interrupt(target, { kind: 'ancestor', agent })
      return { accepted: true }
    },
  }
}
