import { createRequire } from 'node:module'

// This adapter depends on AgentLoop.initializeAgent and Fiber.effect internals.
// Check the running installation even if an engines exemption was granted.
const effect = Symbol.for('cordis.effect')
const original = Symbol.for('cordis.original')
const ACTIVE = 2
const version = '0.4.0-alpha.1'

function supported(ctx) {
  try {
    const fromHost = createRequire(ctx.get('profileContext').installAnchor)
    return fromHost('@deepseek-ai/dsh-app-boot/package.json').version === version &&
      fromHost('@deepseek-ai/dsh-agent-loop/package.json').version === version &&
      fromHost('@deepseek-ai/cordis/package.json').version === '4.2.2-alpha.3'
  } catch {
    return false
  }
}

function singleEffect(fibers, label) {
  const matches = []
  for (const fiber of fibers) {
    if (!fiber) continue
    if (fiber.state !== ACTIVE || !fiber._disposables?.[Symbol.iterator]) return
    for (const fn of fiber._disposables) {
      if (fn[effect]?.label === label) matches.push(fn)
    }
  }
  if (matches.length === 1 && typeof matches[0] === 'function') return matches[0]
}

function lifecycle(ctx, agent) {
  const fiber = agent?.ctx?.fiber
  const loop = ctx.get('agentLoop')?.[original]?.runtime?.ctx
  if (!loop || fiber?.state !== ACTIVE || fiber.parent !== loop || agent.loopCtx !== loop ||
      agent.lifetimeSignal?.aborted !== false || agent.scope?.ctx !== agent.ctx ||
      agent.scope.rawDispose !== fiber.dispose || !fiber.dispose?.[effect] ||
      ctx.get('agents')?.get(agent.id) !== agent || ctx.get('sessions')?.get(agent.id) !== agent.session) return

  // Require object identity, not just a matching session id. Only the actual
  // loop composite adopted this exact generation's raw scope effect.
  const scope = singleEffect([loop.fiber], `agentLoop.scope(${agent.id})`)
  const children = scope?.[effect].children
  if (children?.length !== 1 || children[0] !== fiber.dispose[effect]) return

  // The SessionController owns ordinary GUI Agents. The caller can also own
  // Agents it created directly. Never walk unrelated plugin scopes by label.
  const controller = ctx.get('sessionController')?.[original]?.ctx?.fiber
  const owners = new Set([ctx.fiber, controller ?? ctx[Symbol.for('cordis.root')]?.fiber])
  const owner = singleEffect(owners, `agentLoop.lifecycle(${agent.id})`)
  if (owner?.[effect].children?.length === 0) return { scope, owner }
}

/** Resolve one active Agent. The caller checks activity, drains writes and
 * rechecks the event sequence before invoking this outside runMaintenance. */
export function findDisposer(ctx, agent) {
  if (!supported(ctx)) return
  const pair = lifecycle(ctx, agent)
  if (!pair) return
  return async () => {
    const current = lifecycle(ctx, agent)
    if (current?.scope !== pair.scope || current.owner !== pair.owner || agent.phase?.kind !== 'idle') {
      throw new Error('Agent lifecycle changed')
    }
    // The scope composite awaits the loop's own teardown before unwinding the
    // scope. Release the owner too: it joins that same memoized teardown and
    // drops its references to the old Session. Do not call rawDispose alone.
    try {
      await pair.scope()
    } finally {
      await pair.owner()
    }
  }
}
