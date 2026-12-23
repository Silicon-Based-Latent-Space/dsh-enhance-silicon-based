/**
 * Pure notification copy builders. Every string here is local text shown only
 * to the user; nothing here enters the model context or the session log.
 */

const ANSI_SEQUENCE = /\u001b\[[0-?]*[ -/]*[@-~]/g
// XML 1.0, and so a Windows toast, rejects lone surrogates and these non-characters.
const INVALID_XML = /[\p{Cs}\ufffe\uffff]/gu

/**
 * Collapse whitespace and control characters, then cap one string for a
 * notification surface. The cap counts code points so it never splits an emoji.
 */
export function cleanText(value, max = 240) {
  const text = String(value ?? '')
    .replace(ANSI_SEQUENCE, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .replace(INVALID_XML, '')
    .trim()
  const points = Array.from(text)
  return points.length > max ? `${points.slice(0, max - 1).join('').trimEnd()}…` : text
}

/**
 * Pick a display string from a `{ en, [locale]: string }` map. The settings
 * and surrounding UI are Chinese-first, so Chinese keys win over English.
 */
export function localizedText(value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  for (const key of ['zh', 'zh-CN', 'zh-Hans', 'zh-Hant', 'en']) {
    if (typeof value[key] === 'string' && value[key].trim()) return value[key]
  }
  return ''
}

/** Join the plain text blocks of one persisted message content array. */
export function contentText(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

function withSession(sessionTitle, detail) {
  const head = sessionTitle ? `「${cleanText(sessionTitle, 60)}」` : ''
  return head && detail ? `${head}\n${detail}` : head || detail
}

/** Build the visible copy for one pending tool approval. */
export function approvalNotice({ toolName, reason, sessionTitle }) {
  const tool = cleanText(toolName) || '工具'
  const why = cleanText(localizedText(reason))
  return {
    title: '需要你的审批',
    body: withSession(sessionTitle, `工具 ${tool}${why ? `：${why}` : ''}`),
  }
}

/** Build the visible copy for one pending structured question. */
export function questionNotice({ questions, sessionTitle }) {
  const list = Array.isArray(questions) ? questions : []
  const first = list[0]
  const text = cleanText(
    localizedText(first?.intent?.display?.question)
      || first?.question
      || first?.header
      || '',
    160,
  )
  const extra = list.length > 1 ? `（另有 ${list.length - 1} 个问题）` : ''
  return {
    title: '需要你的选择',
    body: withSession(sessionTitle, `${text || '等待你的回答'}${extra}`),
  }
}

/** Build the visible copy after one top-level turn completes. */
export function completionNotice({ sessionTitle }) {
  return {
    title: '任务完成',
    body: withSession(sessionTitle, ''),
  }
}

/** Build the visible copy after one top-level turn fails. */
export function errorNotice({ sessionTitle, message }) {
  return {
    title: '任务出错',
    body: withSession(sessionTitle, cleanText(message, 160) || '任务未能完成'),
  }
}

/** Build the visible copy when work stops early without a model error. */
export function stoppedNotice({ sessionTitle, message }) {
  return {
    title: '任务已停止',
    body: withSession(sessionTitle, cleanText(message, 160)),
  }
}
