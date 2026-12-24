// Shared pure output-format normalization for both the Host route and the
// client flow (and reused by the offline evaluator). Kept free of Node/browser
// imports so the client bundle and npm-published Host files can both load it.

export const PREAMBLE = /^(?:好的|当然|以下是|以下为|这是(?:优化|改写)后的|Here(?:'s|’s| is)\b|Sure\b|Certainly\b|Optimized prompt\b)/i

// Complete leading guide lines only (never a sentence that continues a body).
const PREAMBLE_LINE = /^(?:(?:好的|当然|没问题)[，,、\s]*)?(?:以下是|以下为|这是)(?:优化后|润色后|改写后)?的?(?:提示词|提示|结果|文本)?\s*[：:]\s*$|^(?:Here is|Here's|Here’s|The optimized prompt is|The following is)\b[^\n]{0,80}:\s*$|^(?:Sure|Certainly)[,.]?\s*Here(?:'s| is)\b[^\n]{0,60}:\s*$|^Optimized prompt\s*:\s*$/i

/** Whether the entire text is enclosed by an opening ``` fence and a closing ``` line. */
export function hasOuterFence(text) {
  if (typeof text !== 'string') return false
  const lines = text.trim().split('\n')
  if (lines.length < 2) return false
  const first = lines[0].trim()
  return /^```[\w-]*\s*$/.test(first) && lines[lines.length - 1].trim() === '```'
}

/**
 * Strip BOM, whitespace, a short leading preamble line, and one pair of outer
 * wrapping fences. Inner fenced blocks (bash/markdown/...) are preserved
 * verbatim. When the user's own draft starts with a code fence, outer fences are
 * left intact so a bare code block is not unwrapped by mistake.
 */
export function normalizeOptimizedText(raw, original = '') {
  let text = String(raw ?? '').replace(/^\uFEFF/, '').trim()
  for (let count = 0; count < 2 && text; count++) {
    const nl = text.indexOf('\n')
    const firstLine = (nl === -1 ? text : text.slice(0, nl)).trim()
    if (!firstLine || firstLine.length > 120 || !PREAMBLE_LINE.test(firstLine)) break
    text = (nl === -1 ? '' : text.slice(nl + 1)).trim()
  }
  if (text && !String(original ?? '').trimStart().startsWith('```') && hasOuterFence(text)) {
    const lines = text.split('\n')
    const inner = lines.slice(1, -1).join('\n').trim()
    if (inner) text = inner
  }
  return text
}
