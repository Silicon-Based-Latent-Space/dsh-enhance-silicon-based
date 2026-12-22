import { readFileSync } from 'node:fs'
import { readEnabled } from './config.js'

export const OPENUI_PROMPT_NAME = 'gen-ui-silicon-based:openui'
export const OPENUI_PROMPT_ORDER = 10150
export const OPENUI_PROMPT_RETIREMENT = 'OpenUI layout instructions are no longer active. Reply with ordinary Markdown and Mermaid.'
export const OPENUI_PROMPT_TEXT = readFileSync(new URL('../generated/openui.prompt.md', import.meta.url), 'utf8')

// rc.4 has no dedicated interactive-session marker; delegated and background
// children are the sessions with origin "subagent" or a positive depth.
export function isOpenUiPromptAgent(agent) {
  const header = agent?.session?.header
  if (!header) return false
  return header.origin !== 'subagent' && (header.delegationDepth ?? 0) === 0
}

export function registerOpenUiPrompt(ctx, config) {
  const sections = new Map()
  let closing = false

  function attach(agent) {
    if (closing || sections.has(agent) || !isOpenUiPromptAgent(agent)) return
    const systemPrompt = agent.ctx.get('systemPrompt')
    if (!systemPrompt) return
    const remove = agent.ctx.effect(function* () {
      yield () => { sections.delete(agent) }
      yield systemPrompt.section({
        name: OPENUI_PROMPT_NAME,
        order: OPENUI_PROMPT_ORDER,
        text: OPENUI_PROMPT_TEXT,
        interpolate: false,
        retirement: OPENUI_PROMPT_RETIREMENT,
      })
    }, 'gen-ui: OpenUI prompt')
    sections.set(agent, remove)
  }

  function detach(agent) {
    sections.get(agent)?.()
  }

  function reconcile() {
    if (readEnabled(config)) {
      for (const agent of ctx.agents.list()) attach(agent)
    } else {
      for (const agent of [...sections.keys()]) detach(agent)
    }
  }

  const off = [
    ctx.on('agent/created', ({ agent }) => {
      if (readEnabled(config)) attach(agent)
    }, { global: true }),
    ctx.on('agent/disposed', ({ agent }) => {
      detach(agent)
    }, { global: true }),
    ctx.on('loader/volatile-update', () => {
      reconcile()
    }),
  ]

  function dispose() {
    if (closing) return
    closing = true
    for (const remove of off.splice(0)) remove()
    for (const agent of [...sections.keys()]) detach(agent)
    sections.clear()
  }

  reconcile()
  return dispose
}
