import { CONTEXT_MAX_CHARS_DEFAULT, CONTEXT_TURNS_DEFAULT } from './context-limits.js'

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

/**
 * Keep the last `turns` user messages (plus the assistant text that follows)
 * and fit the result in `maxChars`, dropping the oldest text first.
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
  const kept = []
  let budget = maxChars
  for (let index = selected.length - 1; index >= 0 && budget > 0; index--) {
    const message = selected[index]
    if (message.text.length <= budget) {
      kept.unshift(message)
      budget -= message.text.length
    } else {
      const text = budget > 1 ? `…${message.text.slice(-(budget - 1))}` : message.text.slice(-budget)
      kept.unshift({ role: message.role, text })
      budget = 0
    }
  }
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
