export const OPENUI_LIMITS = Object.freeze({
  sourceChars: 128 * 1024,
  components: 200,
  depth: 8,
  textChars: 20000,
  tableRows: 100,
  tableColumns: 12,
  tableCellChars: 2000,
  chartPoints: 1000,
  chartSeries: 12,
  chartHeight: Object.freeze({ min: 120, max: 1200 }),
  svgNodes: 500,
  svgPathChars: 20000,
  svgViewBoxMax: 4096,
  htmlChars: 64 * 1024,
  htmlHeight: Object.freeze({ min: 80, max: 1200 }),
  rulesPatternChars: 120,
  urlChars: 2048,
  imageAspectRatio: Object.freeze({ min: 0.2, max: 5 }),
  radiusMax: 64,
  transformChars: 500,
  viewBoxChars: 128,
  viewTitleChars: 200,
  allowedActionSteps: Object.freeze(['@Set', '@Reset', '@ToAssistant', '@OpenUrl']),
  forbiddenActionSteps: Object.freeze(['@Run']),
  allowedUrlSchemes: Object.freeze(['https:', 'http:']),
})

export const OPENUI_SECURITY_POLICY = Object.freeze([
  {
    id: 'untrusted-model-output',
    requirement: 'Every OpenUI program, including replayed history, is checked by component signature parsing, explicit AST resource-limit and form-rule (including ReDoS-safe pattern) checks at the inspectOpenUi entry, strict Zod contracts at component boundaries, and the fixed 40-component whitelist; unknown components are rejected.',
  },
  {
    id: 'text-and-rich-content',
    requirement: 'Plain text renders as React text nodes; SVG and HtmlView use dedicated sanitizers with no raw HTML execution, dangerous URLs or automatic external resource loading. Markdown, links, code blocks and math stay in the native DSH Markdown reply and are not re-rendered inside OpenUI.',
  },
  {
    id: 'local-state-only',
    requirement: 'Only local $variables and pure built-in functions are available; no tools, remote data queries, mutations, workspace writes, custom network actions or arbitrary JavaScript are exposed.',
  },
  {
    id: 'action-whitelist',
    requirement: 'onAction enforces the event whitelist at runtime: @Set and @Reset touch only current-view state, @ToAssistant fills the DSH input draft without sending, @OpenUrl opens only explicit user-clicked http(s) URLs with noopener/noreferrer, and @Run is rejected.',
  },
  {
    id: 'external-media-click-to-load',
    requirement: 'Image shows a local placeholder with no third-party request until the user explicitly clicks; only validated https URLs load; failures keep the link and description and never forward DSH credentials.',
  },
  {
    id: 'svg-static-sanitize',
    requirement: 'Svg and shape components are static vector drawing only; scripts, event attributes, foreignObject, external references and dangerous URLs are removed, and node count, path length and canvas size are bounded.',
  },
  {
    id: 'htmlview-sandbox',
    requirement: 'HtmlView renders cleaned static HTML/CSS in an isolated sandboxed iframe with scripts, form submission, popups, top navigation, same-origin access and default network blocked through srcdoc plus CSP; violations fall back to source/explanation.',
  },
  {
    id: 'chart-controlled-data',
    requirement: 'Chart accepts only fixed chart types, flat rows and field names; arbitrary chart specs and functions are rejected. Rendering uses a mature chart framework and keeps a text or table alternative.',
  },
  {
    id: 'resource-limits',
    requirement: 'Source size, component count, nesting depth, text length, table dimensions, chart points, SVG complexity and HTML size are capped by OPENUI_LIMITS and verified by tests.',
  },
  {
    id: 'animation-and-cleanup',
    requirement: 'Flashcard keeps flip state in React state, uses only React synthetic click/keyboard events (no native or global listeners), and honors prefers-reduced-motion in CSS; unmounting the component discards its state.',
  },
])
