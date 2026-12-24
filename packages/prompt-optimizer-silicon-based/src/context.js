import { CONTEXT_MAX_CHARS_DEFAULT, CONTEXT_TURNS_DEFAULT } from './context-limits.js'
import {
  CONTEXT_WRAPPER_COST, conversationBlock, escapeContext, messageContextCost,
} from '../host/conversation.js'

export { conversationBlock }

function textOf(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

/** Plain user/assistant text messages from a Session event window, oldest first. */
export function conversationMessages(entries) {
  const messages = []
  if (!Array.isArray(entries)) return messages
  for (const entry of entries) {
    if (!entry || entry.type !== 'event' || !entry.event) continue
    const event = entry.event
    if (event.type === 'user/message') {
      // `user/message` also carries injected context (AGENTS.md, goals, notices).
      // Only direct human prompts are useful as conversation context.
      if (event.data?.source?.kind !== 'user') continue
      const text = textOf(event.data?.content)
      if (text) messages.push({ role: 'user', text })
    } else if (event.type === 'assistant/message') {
      const text = textOf(event.data?.message?.content)
      if (text) messages.push({ role: 'assistant', text })
    }
  }
  return messages
}

// Tail-keep code points (never lone surrogates), reserving one '…' character
// and counting XML escaping against the exact remaining character budget.
function tailWithinBudget(text, maxEscapedLength) {
  const chars = Array.from(text)
  let tail = ''
  let used = 1 // '…'
  for (let index = chars.length - 1; index >= 0; index--) {
    const char = chars[index]
    const extra = escapeContext(char).length
    if (used + extra > maxEscapedLength) break
    tail = char + tail
    used += extra
  }
  return `…${tail}`
}

/**
 * Keep the last `turns` user messages (plus the assistant text that follows).
 * Older messages are dropped whole — never sliced into half-sentences — until
 * the serialized <conversation> XML block fits `maxChars`. Only when even the
 * newest single message alone exceeds the budget is its tail truncated by code
 * point with an ellipsis counted inside the budget.
 */
export function selectConversationContext(entries, {
  turns = CONTEXT_TURNS_DEFAULT, maxChars = CONTEXT_MAX_CHARS_DEFAULT,
} = {}) {
  const messages = conversationMessages(entries)
  let start = 0
  let seen = 0
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role !== 'user') continue
    seen += 1
    start = index
    if (seen >= turns) break
  }
  const selected = messages.slice(start)
  const budget = Math.max(0, Number(maxChars) || 0)
  const kept = []
  let used = 0
  for (let index = selected.length - 1; index >= 0; index--) {
    const message = selected[index]
    const cost = messageContextCost(message)
    if (CONTEXT_WRAPPER_COST + used + cost <= budget) {
      kept.unshift(message)
      used += cost
      continue
    }
    if (kept.length === 0) {
      const fixedMessageCost = messageContextCost({ role: message.role, text: '' })
      const escapedBudget = budget - CONTEXT_WRAPPER_COST - fixedMessageCost
      if (escapedBudget > 1) kept.unshift({ role: message.role, text: tailWithinBudget(message.text, escapedBudget) })
    }
    break
  }
  // Avoid leading with an assistant reply whose user turn was dropped.
  while (kept.length > 1 && kept[0].role === 'assistant') kept.shift()
  return kept
}

/** Read the current session event window without retaining or loading anything. */
export function readConversationContext(ctx, sessionId, options) {
  try {
    const entries = ctx.sessions?.binding?.(sessionId)?.eventSource?.getSnapshot?.()?.entries
    return selectConversationContext(entries, options)
  } catch {
    return []
  }
}
