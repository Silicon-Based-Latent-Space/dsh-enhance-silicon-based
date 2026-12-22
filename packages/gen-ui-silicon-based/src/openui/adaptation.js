const layoutSecurity = [
  'Use only --dsw-alias-* semantic tokens; no raw className/style/color literals.',
  'Narrow screens degrade columns to one column without horizontal overflow.',
]
const textSecurity = [
  'Render text through React text nodes; never inject raw HTML.',
  'Links allow only explicit http(s) URLs and open on user click.',
]
const inputSecurity = [
  'State is local to the enhanced view; actions are checked against the runtime whitelist.',
  'Keyboard focus, labels, validation errors and reduced-motion behavior are preserved.',
]
const mediaSecurity = [
  'No third-party request before an explicit user click; no DSH credentials are forwarded.',
  'Only validated https URLs load; failure keeps the original link and description.',
]
const drawingSecurity = [
  'Static vector output only; strip scripts, event attributes, foreignObject, external references and dangerous URLs.',
  'Bound node count, path/point length and canvas dimensions per OPENUI_LIMITS.',
]

export const OPENUI_ADAPTATIONS = Object.freeze([
  {
    name: 'Col', group: 'Layout', target: 'OpenUiCol', status: 'implemented',
    behavior: 'Vertical layout stack with article-style spacing when gap is omitted.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Row', group: 'Layout', target: 'OpenUiRow', status: 'implemented',
    behavior: 'Horizontal layout with alignment, justification and optional wrapping; wraps on narrow screens.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Box', group: 'Layout', target: 'OpenUiBox', status: 'implemented',
    behavior: 'Flex container with direction, gap, padding, surface, border, radius and sizing mapped to DSH semantic styles.',
    security: layoutSecurity,
    propChanges: [
      { prop: 'background', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or theme literals.' },
      { prop: 'radius', change: 'Radius tokens or a finite px number in 0..64', reason: 'Bound geometry to the DSH themes.' },
      { prop: 'width', change: 'Length is a positive px number or simple 0..100% value', reason: 'No arbitrary CSS length injection.' },
      { prop: 'height', change: 'Length is a positive px number or simple 0..100% value', reason: 'No arbitrary CSS length injection.' },
    ],
  },
  {
    name: 'Grid', group: 'Layout', target: 'OpenUiGrid', status: 'implemented',
    behavior: 'Equal-column responsive grid, collapsing to one column on narrow screens and with minChildWidth.',
    security: layoutSecurity,
    propChanges: [
      { prop: 'columns', change: 'Integer in 1..12', reason: 'Enforce the documented grid column range.' },
    ],
  },
  {
    name: 'Card', group: 'Layout', target: 'OpenUiCard', status: 'implemented',
    behavior: 'Bordered or soft-filled grouping panel using elevation/border tokens.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Carousel', group: 'Layout', target: 'OpenUiCarousel', status: 'implemented',
    behavior: 'Horizontally scrollable snap row with bounded item width, keyboard access and reduced-motion behavior.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Popover', group: 'Layout', target: 'OpenUiPopover', status: 'implemented',
    behavior: 'Click-triggered disclosure panel with focus/Esc handling and safe slot content.',
    security: [...layoutSecurity, 'Trigger is text or an icon, not an interactive Button; dismiss restores focus.'],
    propChanges: [],
  },
  {
    name: 'Divider', group: 'Layout', target: 'OpenUiDivider', status: 'implemented',
    behavior: 'Hairline horizontal rule.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Spacer', group: 'Layout', target: 'OpenUiSpacer', status: 'implemented',
    behavior: 'Flexible space filler in a Row.',
    security: layoutSecurity, propChanges: [],
  },
  {
    name: 'Title', group: 'Text', target: 'OpenUiTitle', status: 'implemented',
    behavior: 'Heading with DSH typography scale and semantic heading level.',
    security: textSecurity,
    propChanges: [
      { prop: 'color', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors.' },
    ],
  },
  {
    name: 'Text', group: 'Text', target: 'OpenUiText', status: 'implemented',
    behavior: 'Paragraph or inline component run with safe rich-text handling and typography modifiers.',
    security: textSecurity,
    propChanges: [
      { prop: 'color', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors.' },
    ],
  },
  {
    name: 'Caption', group: 'Text', target: 'OpenUiCaption', status: 'implemented',
    behavior: 'Secondary caption text.',
    security: textSecurity,
    propChanges: [
      { prop: 'color', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors.' },
    ],
  },
  {
    name: 'Label', group: 'Text', target: 'OpenUiLabel', status: 'implemented',
    behavior: 'Field or group label.',
    security: textSecurity, propChanges: [],
  },
  {
    name: 'Badge', group: 'Text', target: 'ui-primitives Tag', status: 'implemented',
    behavior: 'Read-only pill tag mapped to the official Tag primitive with a safe icon lookup.',
    security: textSecurity,
    propChanges: [
      { prop: 'color', change: 'Maps to the eight official Tag tones; purple and pink fall back to neutral', reason: 'The DSH Tag palette has no purple or pink tone.' },
      { prop: 'icon', change: 'About 90 lucide names map to official DSH icons; unknown names are omitted', reason: 'No external icon fetch or third-party icon runtime.' },
    ],
    descriptionChange: 'Says the icon is an Icon name instead of a lucide name.',
  },
  {
    name: 'Link', group: 'Text', target: 'OpenUiLink', status: 'implemented',
    behavior: 'Clickable link that opens in a new tab with noopener/noreferrer.',
    security: ['Only http(s) URLs; javascript:, data: and other schemes are rejected at validation and render time.'],
    propChanges: [
      { prop: 'url', change: 'http(s) URL up to 2048 chars with no whitespace', reason: 'Block javascript:, data: and malformed URL schemes.' },
    ],
  },
  {
    name: 'List', group: 'Text', target: 'OpenUiList', status: 'implemented',
    behavior: 'Bulleted, numbered or timeline list accepting strings or ListItem nodes.',
    security: textSecurity, propChanges: [],
  },
  {
    name: 'ListItem', group: 'Text', target: 'OpenUiListItem', status: 'implemented',
    behavior: 'List item with title, optional description, custom marker and nested children.',
    security: textSecurity, propChanges: [],
  },
  {
    name: 'Markdown', group: 'Text', target: 'OpenUiMarkdown', status: 'implemented',
    behavior: 'Safe Markdown renderer with headings, lists, quotes, code and tables; raw HTML and dangerous URLs are disabled.',
    security: ['Sanitized Markdown pipeline only; no raw HTML, script execution or automatic external resource loading.'],
    propChanges: [
      { prop: 'text', change: 'Maximum 32768 chars', reason: 'Bound rich-text payload size.' },
    ],
  },
  {
    name: 'Quote', group: 'Text', target: 'OpenUiQuote', status: 'implemented',
    behavior: 'Quotation or callout with side rule and optional citation.',
    security: textSecurity, propChanges: [],
  },
  {
    name: 'Code', group: 'Text', target: 'OpenUiCode', status: 'implemented',
    behavior: 'Read-only highlighted code block with copy action; never executes code.',
    security: ['Highlighting escapes code as text and never evaluates it.'],
    propChanges: [
      { prop: 'code', change: 'Maximum 32768 chars', reason: 'Bound code payload size.' },
    ],
  },
  {
    name: 'Math', group: 'Text', target: 'OpenUiMath', status: 'implemented',
    behavior: 'KaTeX formula rendering in strict mode with accessible text fallback.',
    security: ['Strict KaTeX mode; Trust HTML, external resources and script-capable macros are disabled.'],
    propChanges: [
      { prop: 'tex', change: 'Maximum 4096 chars', reason: 'Bound formula input size.' },
    ],
  },
  {
    name: 'Button', group: 'Inputs', target: 'ui-primitives Button', status: 'implemented',
    behavior: 'Official Button variant/size mapping; without an action it fills the input draft with its label and never auto-sends.',
    security: [...inputSecurity, 'Action runtime whitelist rejects @Run and unknown actions; @ToAssistant only fills draft.'],
    propChanges: [],
    descriptionChange: 'Clarifies that a button without action fills the draft and is not sent automatically, and that icon is an Icon name.',
  },
  {
    name: 'IconButton', group: 'Inputs', target: 'ui-primitives Button (icon-only)', status: 'implemented',
    behavior: 'Icon-only official Button with accessible label and required action.',
    security: [...inputSecurity, 'Action runtime whitelist rejects @Run and unknown actions.'],
    propChanges: [],
  },
  {
    name: 'Pressable', group: 'Inputs', target: 'OpenUiPressable', status: 'implemented',
    behavior: 'Clickable content wrapper with selected state, padding and semantic surface/radius.',
    security: [...inputSecurity, 'Action runtime whitelist rejects @Run and unknown actions.'],
    propChanges: [
      { prop: 'background', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors.' },
      { prop: 'radius', change: 'Radius tokens or a finite px number in 0..64', reason: 'Bound geometry to the DSH themes.' },
    ],
  },
  {
    name: 'Input', group: 'Inputs', target: 'ui-primitives Input', status: 'implemented',
    behavior: 'Controlled text/number input with local state, validation and accessible label/error.',
    security: [...inputSecurity, 'No network; pattern rules are bounded and reject nested quantifiers/backreferences.'],
    propChanges: [
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'TextArea', group: 'Inputs', target: 'OpenUiTextArea', status: 'implemented',
    behavior: 'Controlled multi-line input using host styling, validation and bounded rows.',
    security: [...inputSecurity, 'No network; pattern rules are bounded and reject nested quantifiers/backreferences.'],
    propChanges: [
      { prop: 'rows', change: 'Integer in 2..20', reason: 'Enforce the documented row range.' },
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'Select', group: 'Inputs', target: 'ui-primitives Menu', status: 'implemented',
    behavior: 'Controlled dropdown using the official Menu/MenuItemButton primitive and keyboard navigation.',
    security: [...inputSecurity, 'No network; pattern rules are bounded and reject nested quantifiers/backreferences.'],
    propChanges: [
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'SegmentedControl', group: 'Inputs', target: 'ui-primitives SegmentedControl', status: 'implemented',
    behavior: 'Controlled mutually exclusive choices using the official SegmentedControl primitive with arrow-key support.',
    security: inputSecurity, propChanges: [],
  },
  {
    name: 'Slider', group: 'Inputs', target: 'OpenUiSlider', status: 'implemented',
    behavior: 'Controlled numeric slider with label, unit, marks and keyboard/touch support.',
    security: inputSecurity, propChanges: [],
  },
  {
    name: 'Checkbox', group: 'Inputs', target: 'ui-primitives Checkbox', status: 'implemented',
    behavior: 'Controlled checkbox using the official Checkbox primitive with optional line-through label.',
    security: [...inputSecurity, 'No network; rules takes only required.'],
    propChanges: [
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'RadioGroup', group: 'Inputs', target: 'OpenUiRadioGroup', status: 'implemented',
    behavior: 'Controlled radio group with list, pill and card variants and keyboard roving focus.',
    security: [...inputSecurity, 'No network; pattern rules are bounded and reject nested quantifiers/backreferences.'],
    propChanges: [
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'DatePicker', group: 'Inputs', target: 'OpenUiDatePicker', status: 'implemented',
    behavior: 'Controlled date field with YYYY-MM-DD min/max and validation.',
    security: [...inputSecurity, 'Dates must be YYYY-MM-DD strings; no arbitrary format or network calendar.'],
    propChanges: [
      { prop: 'min', change: 'YYYY-MM-DD format enforced', reason: 'Reject malformed or ambiguous date input.' },
      { prop: 'max', change: 'YYYY-MM-DD format enforced', reason: 'Reject malformed or ambiguous date input.' },
      { prop: 'rules', change: 'pattern max 120 chars, no backreferences or nested quantifiers', reason: 'Prevent ReDoS from model-provided validation patterns.' },
    ],
  },
  {
    name: 'Timer', group: 'Inputs', target: 'OpenUiTimer', status: 'implemented',
    behavior: 'Local countdown with start/pause/reset, reduced-motion behavior and cleanup on unmount/hide.',
    security: [...inputSecurity, 'Timer is local-only, bounded to 0..86400 seconds and cleared on unmount/hide.'],
    propChanges: [
      { prop: 'seconds', change: 'Finite number in 0..86400 seconds', reason: 'Bound timer duration and reject invalid values.' },
    ],
  },
  {
    name: 'Form', group: 'Inputs', target: 'OpenUiForm', status: 'implemented',
    behavior: 'Groups local fields; validation runs before @ToAssistant fills the draft, never auto-sending.',
    security: [...inputSecurity, 'Form values stay local and are added to a draft only after explicit submit; no mutation/tool action exists.'],
    propChanges: [],
  },
  {
    name: 'Image', group: 'Media and data', target: 'OpenUiImage', status: 'implemented',
    behavior: 'Shows a local placeholder with alt text; loads an https image only after an explicit user click.',
    security: mediaSecurity,
    propChanges: [
      { prop: 'src', change: 'https URL up to 2048 chars with no whitespace', reason: 'Only validated https external media may load after click.' },
      { prop: 'aspectRatio', change: 'Finite number in 0.2..5', reason: 'Enforce documented aspect ratio range.' },
      { prop: 'radius', change: 'Radius tokens or a finite px number in 0..64', reason: 'Bound geometry to the DSH themes.' },
    ],
    descriptionChange: 'States that a local placeholder is shown until the user clicks to load.',
  },
  {
    name: 'Icon', group: 'Media and data', target: 'ui-primitives icons', status: 'implemented',
    behavior: 'Maps Lucide icon names to the official DSH icon set with accessible hiding.',
    security: ['Only whitelisted local icon names resolve; no external icon fetch.'],
    propChanges: [
      { prop: 'color', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors.' },
      { prop: 'name', change: 'About 90 lucide names map to official DSH icons; unknown names render nothing', reason: 'No external icon fetch or third-party icon runtime.' },
    ],
    descriptionChange: 'Lists the icon names that resolve instead of promising any lucide name.',
  },
  {
    name: 'Table', group: 'Media and data', target: 'OpenUiTable', status: 'implemented',
    behavior: 'Responsive table with bounded horizontal scroll, empty state, right-aligned numeric columns and safe cell rendering.',
    security: ['Cells render as text or whitelisted components; dimensions are capped to prevent resource exhaustion.'],
    propChanges: [
      { prop: 'columns', change: 'At most 12 columns, each header at most 256 chars', reason: 'Bound table complexity and header size.' },
      { prop: 'rows', change: 'At most 100 rows with at most 12 cells per row', reason: 'Bound table complexity.' },
    ],
  },
  {
    name: 'Chart', group: 'Media and data', target: 'OpenUiChart (AntV G2)', status: 'implemented',
    behavior: 'Controlled chart wrapper for bar/line/area/pie/donut/scatter fed flat rows and field names; uses AntV G2 in step 5 with accessible name and text/table alternative.',
    security: ['Fixed chart type enum, flat data rows and field mappings only; arbitrary chart specs/functions are rejected, animation disabled and limits enforced.'],
    propChanges: [
      { prop: 'data', change: 'At most 1000 rows; keys at most 128 chars and string values at most 512 chars', reason: 'Bound chart data points and payload size.' },
      { prop: 'x', change: 'At most 128 chars', reason: 'Bound field name size.' },
      { prop: 'series', change: 'At most 12 series, each name at most 128 chars', reason: 'Bound chart series count.' },
      { prop: 'height', change: 'Finite number in 120..1200 px', reason: 'Bound plot height.' },
    ],
  },
  {
    name: 'YouTube', group: 'Media and data', target: 'OpenUiYouTube', status: 'implemented',
    behavior: 'Shows a local info card with title/link; embeds via official YouTube privacy-enhanced iframe only after an explicit user click, falling back to a link when CSP blocks.',
    security: mediaSecurity,
    propChanges: [
      { prop: 'video', change: '11-char YouTube ID or https youtube.com/youtu.be URL only', reason: 'Restrict video input to known YouTube identifiers/domains.' },
      { prop: 'title', change: 'Maximum 200 chars', reason: 'Bound title size.' },
    ],
    descriptionChange: 'States that a local info card is shown until the user clicks to load.',
  },
  {
    name: 'Flashcard', group: 'Play', target: 'OpenUiFlashcard', status: 'implemented',
    behavior: 'Keyboard-accessible front/back flip card with hint and reduced-motion handling; composes in Carousel or Grid.',
    security: ['No scripts; flip state is local and text/content is rendered safely.'],
    propChanges: [],
  },
  {
    name: 'Celebration', group: 'Play', target: 'OpenUiCelebration', status: 'implemented',
    behavior: 'Local confetti burst when condition becomes true; disabled or static under prefers-reduced-motion and cleaned up on unmount.',
    security: ['No external assets/scripts; animation respects reduced-motion and cleans up.'],
    propChanges: [],
  },
  {
    name: 'Svg', group: 'Drawing', target: 'OpenUiSvg', status: 'implemented',
    behavior: 'Static vector drawing canvas with accessible label, bounded viewBox and sanitized shapes; never used for Mermaid semantic diagrams.',
    security: [...drawingSecurity, 'Not a substitute for Mermaid flowcharts/sequence/state/class/ER/gantt diagrams.'],
    propChanges: [
      { prop: 'children', change: 'Drawing shape refs inherit tightened Color/path/point/transform schemas', reason: 'Keep static SVG sanitization and bounded payloads across nested shapes.' },
      { prop: 'viewBox', change: 'Four finite numbers, width and height in 1..4096, max 128 chars', reason: 'Bound canvas coordinates and dimensions.' },
      { prop: 'width', change: 'Length is a positive px number or simple 0..100% value', reason: 'No arbitrary CSS length injection.' },
      { prop: 'height', change: 'Length is a positive px number or simple 0..100% value', reason: 'No arbitrary CSS length injection.' },
    ],
    descriptionChange: 'Points flowcharts and other semantic diagrams to Mermaid instead of Svg primitives.',
  },
  {
    name: 'Circle', group: 'Drawing', target: 'OpenUiCircle', status: 'implemented',
    behavior: 'Static SVG circle with semantic fill/stroke tokens and opacity clamping.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Ellipse', group: 'Drawing', target: 'OpenUiEllipse', status: 'implemented',
    behavior: 'Static SVG ellipse with semantic fill/stroke tokens and opacity clamping.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Rect', group: 'Drawing', target: 'OpenUiRect', status: 'implemented',
    behavior: 'Static SVG rectangle with optional rounded corners and semantic fill/stroke tokens.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Line', group: 'Drawing', target: 'OpenUiLine', status: 'implemented',
    behavior: 'Static SVG line with semantic stroke token and bounded stroke width/opacity.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Path', group: 'Drawing', target: 'OpenUiPath', status: 'implemented',
    behavior: 'Static SVG path with validated path-data characters, length cap and semantic paint tokens.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'd', change: 'At most 20000 chars and only M/L/H/V/C/S/Q/T/A/Z numeric path commands', reason: 'Reject markup/URL injection and bound path size.' },
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Polyline', group: 'Drawing', target: 'OpenUiPolyline', status: 'implemented',
    behavior: 'Static SVG polyline with validated numeric points and semantic paint tokens.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'points', change: 'At most 20000 chars and only numeric point characters', reason: 'Reject markup injection and bound point payload.' },
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'Polygon', group: 'Drawing', target: 'OpenUiPolygon', status: 'implemented',
    behavior: 'Static SVG polygon with validated numeric points and semantic paint tokens.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'points', change: 'At most 20000 chars and only numeric point characters', reason: 'Reject markup injection and bound point payload.' },
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
      { prop: 'stroke', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'SvgText', group: 'Drawing', target: 'OpenUiSvgText', status: 'implemented',
    behavior: 'Static SVG text label with bounded size, anchors, weights and semantic fill token.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'fill', change: 'Color enum of DSH semantic tokens only', reason: 'No arbitrary CSS colors or URL paints.' },
    ],
  },
  {
    name: 'G', group: 'Drawing', target: 'OpenUiG', status: 'implemented',
    behavior: 'Static SVG group with validated transform syntax and bounded opacity.',
    security: drawingSecurity,
    propChanges: [
      { prop: 'children', change: 'Drawing shape refs inherit tightened Color/path/point/transform schemas', reason: 'Keep static SVG sanitization and bounded payloads across nested shapes.' },
      { prop: 'transform', change: 'At most 500 chars, only translate/rotate/scale/skewX/skewY/matrix with valid numeric arity', reason: 'Reject arbitrary transform strings.' },
    ],
  },
  {
    name: 'HtmlView', group: 'Drawing', target: 'OpenUiHtmlView', status: 'implemented',
    behavior: 'Cleaned static HTML/CSS rendered in an isolated sandboxed iframe via restricted srcdoc+CSP; violations fall back to source and explanation.',
    security: ['Block scripts, inline event handlers, forms, popups, top navigation, same-origin access and default network; no Trust HTML relaxation.'],
    propChanges: [
      { prop: 'html', change: 'Maximum 65536 chars of static HTML/CSS', reason: 'Bound sandbox payload and reject large documents.' },
      { prop: 'height', change: 'Finite number in 80..1200 px, 200 without it', reason: 'A sandboxed iframe cannot measure its content, so the height is fixed.' },
      { prop: 'title', change: 'Maximum 200 chars', reason: 'Bound iframe title size.' },
    ],
    descriptionChange: 'Replaces inline JS/CDN support with static sandboxed HTML/CSS and no network.',
  },
])

export const OPENUI_ADAPTATION_BY_NAME = Object.freeze(
  Object.fromEntries(OPENUI_ADAPTATIONS.map((entry) => [entry.name, entry])),
)
