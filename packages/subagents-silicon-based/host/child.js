const sectionName = 'subagents-silicon-based:persona'

// Use the permission state captured by DSH at delegation. In particular Auto
// uses the same sandbox mode as Full access, but cannot turn off its reviewer.
function applyPermission(ctx, session, permission) {
  if (!permission) return
  const presets = ctx.get('permissionPresets')
  const policy = ctx.get('sandboxPolicy')
  if (!presets || !policy) throw new Error('Template permissions are unavailable')
  const target = permission === 'auto-review' ? 'auto' : permission
  const spec = presets.resolve(target)
  const inherited = presets.current(session)
  const mode = policy.resolve({ session }).mode
  const workspace = target === 'workspace-write' && spec.sandbox === 'workspace-write'
  const full = mode === 'danger-full-access' && inherited === 'danger-full-access'
  if (!['workspace-write', 'danger-full-access'].includes(mode) || (!workspace && !full && inherited !== target)) {
    throw new Error(`Template permission ${permission} exceeds the parent session's access`)
  }
  if (inherited === target) return
  presets.set(session, target)
  // Interactive presets normally enable prompts. Delegated children must
  // retain the Host's noninteractive approval policy, including on resume.
  if (spec.approval !== 'never') session.append('approval/policy', { policy: 'never', source: 'delegation' })
}

// Recover the original literal section even if its template was edited or
// removed. Only inspect the child's own system messages, never a fork seed.
async function restoredPrompt(session) {
  const nodes = session.surface.systemNodes
  for (let i = nodes.length - 1; i >= 0; i--) {
    const { seq } = nodes[i]
    if (!session.isOwnSeq(seq)) break
    const [event] = await session.readEvents(seq, seq + 1)
    const message = event?.data?.message
    if (message?.source?.kind !== 'system-prompt') continue
    const section = message.source.sections?.find(item => item.name === sectionName)
    if (section?.state === 'active') return message.content[section.contentIndex]?.text
    if (section || message.source.reset) break
  }
}

export function createChildSetup(ctx, lifetime) {
  const pending = new Map()
  const sections = new Map()
  return {
    async start(spec, template) {
      const signal = AbortSignal.any([spec.signal, lifetime])
      signal.throwIfAborted()
      if (template) pending.set(spec.childId, template)
      try {
        return await ctx.subagents.startActivation({ ...spec, signal })
      } finally {
        if (template) pending.delete(spec.childId)
      }
    },
    // agent/created is serial and precedes admission of the initial inbox
    // message. A thrown error here rolls back startup before any model call.
    async initialize(agent) {
      const { session } = agent
      if (session.header.origin !== 'subagent') return
      const template = pending.get(agent.id)
      if (template) applyPermission(ctx, session, template.permission)
      const prompt = template ? template.systemPrompt : await restoredPrompt(session)
      if (!prompt || lifetime.aborted || sections.has(agent) || ctx.agents.get(agent.id) !== agent) return
      const systemPrompt = agent.ctx.get('systemPrompt')
      const remove = agent.ctx.effect(function* () {
        yield () => { sections.delete(agent) }
        yield systemPrompt.section({
          name: sectionName, text: prompt, interpolate: false,
          order: systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX'),
        })
      }, 'subagents: template prompt')
      sections.set(agent, remove)
    },
    dispose() {
      for (const remove of sections.values()) remove()
      sections.clear()
    },
  }
}
