import { escapeMarkupText } from './sanitize.js'

export const HTML_SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  "font-src 'none'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  'sandbox',
].join('; ')

export const HTML_IFRAME_SANDBOX = ''

export function buildHtmlSandboxDocument(html, options = {}) {
  const scheme = options.colorScheme === 'dark' ? 'dark' : 'light'
  const title = escapeMarkupText(String(options.title ?? 'HTML view').slice(0, 200))
  const baseCss = [
    `:root{color-scheme:${scheme}}`,
    'html,body{margin:0}',
    'body{padding:12px;font-family:ui-sans-serif,system-ui,sans-serif;font-size:14px;line-height:1.5;color:CanvasText;background:Canvas;overflow-wrap:anywhere}',
    '*,*::before,*::after{box-sizing:border-box}',
    'img{max-width:100%;height:auto}',
    'table{border-collapse:collapse}',
  ].join('')
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_SANDBOX_CSP}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${baseCss}</style></head><body>${html}</body></html>`
}
