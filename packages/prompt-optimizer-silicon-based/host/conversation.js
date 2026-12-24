// Shared pure <conversation> serialization used by client budget selection and
// the Host prompt builder so character budgets include exact XML overhead.
export const CONTEXT_OPEN = '<conversation>\n'
export const CONTEXT_CLOSE = '\n</conversation>'

export function escapeContext(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function serializeMessage(message) {
  return `<message role="${message.role}">\n${escapeContext(message.text)}\n</message>`
}

export function conversationBlock(context) {
  if (!Array.isArray(context) || context.length === 0) return ''
  return `${CONTEXT_OPEN}${context.map(serializeMessage).join('\n')}${CONTEXT_CLOSE}`
}

// Each message costs its serialized length plus one separator newline; adding
// CONTEXT_WRAPPER_COST (= open + close minus that extra trailing newline) for a
// non-empty block yields conversationBlock(kept).length exactly.
export const CONTEXT_WRAPPER_COST = CONTEXT_OPEN.length + CONTEXT_CLOSE.length - 1

export function messageContextCost(message) {
  return serializeMessage(message).length + 1
}
