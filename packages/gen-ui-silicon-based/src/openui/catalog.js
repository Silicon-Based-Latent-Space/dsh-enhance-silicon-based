import { action, defineComponent, reactive, tagSchemaId } from '@openuidev/react-lang'
import { z } from 'zod/v4'
import { OPENUI_LIMITS } from './limits.js'
import { getOpenUiRenderers } from './components.js'

export const OPENUI_BASELINE = Object.freeze({
  package: '@openuidev/intelligent-ui-library',
  version: '0.0.6',
  root: 'Col',
  componentCount: 52,
})

export const OPENUI_COMPONENT_GROUPS = Object.freeze([
  {
    name: 'Layout',
    components: Object.freeze(['Col', 'Row', 'Box', 'Grid', 'Card', 'Carousel', 'Popover', 'Divider', 'Spacer']),
    notes: Object.freeze([
      '- gap and padding count 4px steps, so 4 means 16px and 8 means 32px; leave Card padding out to keep its default. Length is a positive px number or a simple percentage like "50%". Radius is "sm", "md", "lg", "xl", "full" or a non-negative px number up to 64.',
      '- Color is one of "ink", "muted", "faint", "surface", "info", "success", "warning", "danger", "purple", "pink", "chart1" to "chart6". As a background, status colors are soft tints.',
    ]),
  },
  {
    name: 'Text',
    components: Object.freeze(['Title', 'Text', 'Caption', 'Label', 'Badge', 'Link', 'List', 'ListItem', 'Markdown', 'Quote', 'Code', 'Math']),
  },
  {
    name: 'Inputs',
    components: Object.freeze(['Button', 'IconButton', 'Pressable', 'Input', 'TextArea', 'Select', 'SegmentedControl', 'Slider', 'Checkbox', 'RadioGroup', 'DatePicker', 'Timer', 'Form']),
    notes: Object.freeze([
      "- An input's first argument is its value, usually a $variable that other statements read.",
      '- Every input either changes something shown on the page, or sits in a Form whose Button uses @ToAssistant to fill the input draft with a short first-person message; nothing is sent automatically. No dead inputs.',
      '- In a Form, a field\'s last argument rules is checked before a draft is filled, and an error shows under the field. Rules is {required?, min?, max?, minLength?, maxLength?, email?, url?, numeric?, pattern?}: Input($email, "Email", "text", null, {required: true, email: true}).',
    ]),
  },
  {
    name: 'Media and data',
    components: Object.freeze(['Image', 'Icon', 'Table', 'Chart', 'YouTube']),
  },
  {
    name: 'Play',
    components: Object.freeze(['Flashcard', 'Celebration']),
  },
  {
    name: 'Drawing',
    components: Object.freeze(['Svg', 'G', 'Circle', 'Ellipse', 'Rect', 'Line', 'Path', 'Polyline', 'Polygon', 'SvgText', 'HtmlView']),
  },
])

const node = z.any()
tagSchemaId(node, 'Node')
const children = z.array(node)

export const OPENUI_COLOR_TOKENS = Object.freeze([
  'ink', 'muted', 'faint', 'surface', 'info', 'success', 'warning', 'danger', 'purple', 'pink',
  'chart1', 'chart2', 'chart3', 'chart4', 'chart5', 'chart6',
])
const color = z.enum(OPENUI_COLOR_TOKENS)
tagSchemaId(color, 'Color')

const length = z.union([
  z.number().finite().positive(),
  z.string().regex(/^(?:100(?:\.0+)?|[0-9]{1,2}(?:\.[0-9]+)?)%$/),
])
tagSchemaId(length, 'Length')

const radiusSchema = z.union([
  z.enum(['sm', 'md', 'lg', 'xl', 'full']),
  z.number().finite().min(0).max(OPENUI_LIMITS.radiusMax),
])
tagSchemaId(radiusSchema, 'Radius')

const fitSchema = z.enum(['cover', 'contain'])

const SAFE_PATTERN = (pattern) => {
  if (pattern.length > OPENUI_LIMITS.rulesPatternChars) return false
  if (/\\[1-9]/.test(pattern)) return false
  return !/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(pattern)
}

const rulesSchema = z.object({
  required: z.boolean().optional(),
  email: z.boolean().optional(),
  url: z.boolean().optional(),
  numeric: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
  pattern: z.string().max(OPENUI_LIMITS.rulesPatternChars).refine(SAFE_PATTERN, 'pattern must be a simple bounded regular expression').optional(),
}).strict()
tagSchemaId(rulesSchema, 'Rules')

const option = z.union([
  z.string(),
  z.object({ value: z.string(), label: z.string() }).strict(),
])
const choice = z.union([
  z.string(),
  z.object({ value: z.string(), label: z.string(), description: z.string().optional() }).strict(),
])
const options = z.array(option)
const choices = z.array(choice)

const align = z.enum(['start', 'center', 'end', 'stretch'])
const justify = z.enum(['start', 'center', 'end', 'between'])
const slot = z.union([z.string(), children])

const httpUrl = z.string().max(OPENUI_LIMITS.urlChars).regex(/^https?:\/\/[^\s]+$/i)
const httpsUrl = z.string().max(OPENUI_LIMITS.urlChars).regex(/^https:\/\/[^\s]+$/i)
const youtubeVideo = z.string().max(OPENUI_LIMITS.urlChars).regex(
  /^(?:[A-Za-z0-9_-]{11}|https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{11}(?:[&?][^\s]*)?)$/,
)

const SVG_POINTS = /^[\d\s,.eE+-]*$/
const SVG_PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]*$/
const TRANSFORM_ARGS = {
  translate: [1, 2],
  rotate: [1, 3],
  scale: [1, 2],
  skewX: [1],
  skewY: [1],
  matrix: [6],
}
const safeTransform = (value) => {
  if (value.length > OPENUI_LIMITS.transformChars) return false
  const parts = [...value.matchAll(/\s*([a-zA-Z]+)\(([^()]*)\)\s*/g)]
  if (!parts.length || parts.map((part) => part[0]).join('') !== value) return false
  return parts.every(([, name, args]) => {
    const numbers = args.trim().split(/\s*,\s*|\s+/).filter(Boolean)
    return (TRANSFORM_ARGS[name]?.includes(numbers.length) ?? false) && numbers.every((number) => Number.isFinite(Number(number)))
  })
}
const safeViewBox = (value) => {
  const parts = value.trim().split(/[\s,]+/)
  if (parts.length !== 4 || parts.some((part) => part === '' || !Number.isFinite(Number(part)))) return false
  const width = Number(parts[2])
  const height = Number(parts[3])
  return width > 0 && height > 0 && width <= OPENUI_LIMITS.svgViewBoxMax && height <= OPENUI_LIMITS.svgViewBoxMax
}

const paint = {
  fill: color.optional(),
  stroke: color.optional(),
  strokeWidth: z.number().optional(),
  opacity: z.number().optional(),
}
const strokePaint = {
  stroke: color.optional(),
  strokeWidth: z.number().optional(),
  opacity: z.number().optional(),
}

function component(name, props, description) {
  // Resolved at render time: the registry is configured by the Client entry,
  // after this contract has loaded. A missing renderer throws inside the
  // block's error boundary, so the fence falls back to its source.
  function OpenUiComponent(componentProps) {
    const renderer = getOpenUiRenderers()?.[name]
    if (typeof renderer !== 'function') throw new Error(`OpenUI component ${name} has no renderer`)
    return renderer(componentProps)
  }
  OpenUiComponent.displayName = `OpenUi(${name})`
  return defineComponent({
    name,
    props: props.strict(),
    description,
    component: OpenUiComponent,
  })
}

const Col = component('Col', z.object({
  children,
  gap: z.number().optional(),
  align: align.optional(),
}), 'Vertical layout. Without gap it spaces blocks like an article.')

const Row = component('Row', z.object({
  children,
  gap: z.number().optional(),
  align: align.optional(),
  justify: justify.optional(),
  wrap: z.boolean().optional(),
}), 'Horizontal layout; items are vertically centered.')

const Box = component('Box', z.object({
  children: children.optional(),
  direction: z.enum(['row', 'col']).optional(),
  gap: z.number().optional(),
  padding: z.number().optional(),
  background: color.optional(),
  radius: radiusSchema.optional(),
  border: z.boolean().optional(),
  width: length.optional(),
  height: length.optional(),
  flex: z.number().optional(),
  align: align.optional(),
  justify: justify.optional(),
  wrap: z.boolean().optional(),
}), 'Flex container, a column by default. radius also clips the content.')

const Grid = component('Grid', z.object({
  children,
  columns: z.number().int().min(1).max(12).optional(),
  minChildWidth: z.number().optional(),
  gap: z.number().optional(),
}), 'Equal columns, 1 to 12 (default 2). With minChildWidth (px), columns drop on narrow screens.')

const Card = component('Card', z.object({
  children,
  variant: z.enum(['outline', 'soft']).optional(),
  gap: z.number().optional(),
  padding: z.number().optional(),
}), 'Panel with a border; soft is a filled panel for summaries.')

const Carousel = component('Carousel', z.object({
  children,
  itemWidth: z.number().optional(),
  gap: z.number().optional(),
}), 'Horizontal row that scrolls and snaps, each child an item itemWidth px wide (default 240): photos, cards, options, days.')

const Popover = component('Popover', z.object({
  trigger: slot,
  content: slot,
}), 'Shows content in a small panel when the trigger is clicked: a definition, a source, details behind an Icon("info", "sm"). The trigger is text or an Icon, never a Button: it is a button already.')

const Divider = component('Divider', z.object({}), 'A thin horizontal rule between blocks.')
const Spacer = component('Spacer', z.object({}), 'Fills the free space in a Row.')

const Title = component('Title', z.object({
  text: z.string(),
  size: z.enum(['sm', 'md', 'lg', 'xl', '2xl', '3xl']).optional(),
  color: color.optional(),
}), 'Heading; md for a card title, lg for a section, 2xl for a big number.')

const richText = z.union([z.string(), children])
const Text = component('Text', z.object({
  text: richText,
  size: z.enum(['xs', 'sm', 'md', 'lg']).optional(),
  color: color.optional(),
  weight: z.enum(['normal', 'medium', 'semibold']).optional(),
  italic: z.boolean().optional(),
  lineThrough: z.boolean().optional(),
  tabularNums: z.boolean().optional(),
  maxLines: z.number().optional(),
}), 'Paragraph; supports **bold**, *italic*, `code` and [links](https://…). text may be a list mixing strings and inline components: [Icon("clock", "sm"), " 25 min · ", Badge("Easy")].')

const Caption = component('Caption', z.object({
  text: z.string(),
  color: color.optional(),
}), 'Small secondary text.')

const Label = component('Label', z.object({ text: z.string() }), 'Field or group label.')

const Badge = component('Badge', z.object({
  text: z.string(),
  color: z.enum(['neutral', 'info', 'success', 'warning', 'danger', 'purple', 'pink']).optional(),
  icon: z.string().optional(),
}), 'Pill tag; icon is an optional leading Icon name.')

const Link = component('Link', z.object({
  text: z.string(),
  url: httpUrl,
}), 'Opens an http(s) URL in a new tab.')

const ListItem = component('ListItem', z.object({
  title: z.string(),
  description: z.string().optional(),
  marker: z.string().optional(),
  children: children.optional(),
}), 'marker replaces the bullet or number, e.g. a time or an emoji.')

const List = component('List', z.object({
  items: z.array(z.union([z.string(), ListItem.ref])),
  marker: z.enum(['bullet', 'number', 'none']).optional(),
  timeline: z.boolean().optional(),
}), 'timeline joins the markers with a line.')

const Markdown = component('Markdown', z.object({
  text: z.string().max(OPENUI_LIMITS.markdownChars),
}), 'Prose with headings, lists, quotes, code and tables.')

const Quote = component('Quote', z.object({
  text: z.string(),
  cite: z.string().optional(),
}), 'A quotation or a callout with a side rule; cite names the source.')

const Code = component('Code', z.object({
  code: z.string().max(OPENUI_LIMITS.codeChars),
  language: z.string().optional(),
}), 'Code block with a copy button.')

const Math = component('Math', z.object({
  tex: z.string().max(OPENUI_LIMITS.mathChars),
  inline: z.boolean().optional(),
}), 'LaTeX formula, e.g. Math("E = mc^2"); inline true to sit in a Text list.')

const Button = component('Button', z.object({
  label: z.string(),
  action: action().optional(),
  variant: z.enum(['solid', 'outline', 'soft', 'ghost']).optional(),
  color: z.enum(['primary', 'danger', 'success']).optional(),
  size: z.enum(['sm', 'md', 'lg']).optional(),
  icon: z.string().optional(),
  disabled: z.boolean().optional(),
  block: z.boolean().optional(),
}), 'icon is an optional Icon name. Without an action it fills the input draft with its label; nothing is sent automatically.')

const IconButton = component('IconButton', z.object({
  icon: z.string(),
  action: action().optional(),
  label: z.string().optional(),
  variant: z.enum(['outline', 'ghost', 'solid']).optional(),
}), 'Round icon-only button; label is read aloud. Needs an action.')

const Pressable = component('Pressable', z.object({
  children,
  action: action().optional(),
  selected: z.boolean().optional(),
  padding: z.number().optional(),
  background: color.optional(),
  radius: radiusSchema.optional(),
}), 'Makes any content clickable, such as a tile or a swatch. Needs an action.')

const Input = component('Input', z.object({
  value: reactive(z.union([z.string(), z.number()])),
  label: z.string().optional(),
  type: z.enum(['text', 'number']).optional(),
  placeholder: z.string().optional(),
  rules: rulesSchema.optional(),
}), 'Text or number field; a number field stores numbers, and null when emptied.')

const TextArea = component('TextArea', z.object({
  value: reactive(z.string()),
  label: z.string().optional(),
  placeholder: z.string().optional(),
  rows: z.number().int().min(2).max(20).optional(),
  rules: rulesSchema.optional(),
}), 'Multi-line text field; rows is 2 to 20 (default 3).')

const Select = component('Select', z.object({
  value: reactive(z.string()),
  options,
  label: z.string().optional(),
  placeholder: z.string().optional(),
  rules: rulesSchema.optional(),
}), 'Dropdown, for long option lists.')

const SegmentedControl = component('SegmentedControl', z.object({
  value: reactive(z.string()),
  options,
  block: z.boolean().optional(),
}), '2 to 4 short choices in a row.')

const Slider = component('Slider', z.object({
  value: reactive(z.number()),
  min: z.number(),
  max: z.number(),
  step: z.number().optional(),
  label: z.string().optional(),
  unit: z.string().optional(),
  marks: z.array(z.object({ value: z.number(), label: z.string() }).strict()).optional(),
}), 'Shows label and value; unit like "%" or "$" formats the value.')

const Checkbox = component('Checkbox', z.object({
  checked: reactive(z.boolean()),
  label: z.string(),
  lineThrough: z.boolean().optional(),
  rules: rulesSchema.optional(),
}), "lineThrough strikes the label when checked, for to-do lists. rules takes only required.")

const RadioGroup = component('RadioGroup', z.object({
  value: reactive(z.string()),
  options: choices,
  label: z.string().optional(),
  variant: z.enum(['list', 'pills', 'cards']).optional(),
  rules: rulesSchema.optional(),
}), 'pills for short choices; cards for choices that need a description line.')

const DatePicker = component('DatePicker', z.object({
  value: reactive(z.string()),
  label: z.string().optional(),
  min: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  max: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  rules: rulesSchema.optional(),
}), 'Dates, min and max are "YYYY-MM-DD". rules takes only required.')

const Timer = component('Timer', z.object({
  seconds: reactive(z.number().finite().min(OPENUI_LIMITS.timerSeconds.min).max(OPENUI_LIMITS.timerSeconds.max)),
  label: z.string().optional(),
}), 'Countdown with start, pause and reset. It counts the bound seconds down to 0, so other statements can react, e.g. $left == 0.')

const Form = component('Form', z.object({ children }), "Groups fields; their values go with any @ToAssistant inside, once every field's rules pass.")

const Image = component('Image', z.object({
  src: httpsUrl,
  alt: z.string(),
  aspectRatio: z.number().finite().min(OPENUI_LIMITS.imageAspectRatio.min).max(OPENUI_LIMITS.imageAspectRatio.max).optional(),
  radius: radiusSchema.optional(),
  fit: fitSchema.optional(),
}), 'Photo from an https URL the user or a tool gave; never invent a URL. Shows a local placeholder until the user clicks to load. aspectRatio is 0.2 to 5 (default 1.5).')

const Icon = component('Icon', z.object({
  name: z.string(),
  size: z.enum(['sm', 'md', 'lg', 'xl']).optional(),
  color: color.optional(),
}), 'Icon from the host set by name, one of: "check", "circle-check", "list-checks", "info", "clock", "alarm-clock", "alert", "warning", "x", "close", "star", "sparkles", "globe", "link", "help", "heart", "like", "play", "pause", "stop", "download", "upload", "code", "trash", "edit", "search", "copy", "refresh", "external-link", "send", "paper-plane", "mail", "paperclip", "mic", "user", "users", "map-pin", "pin", "settings", "sliders", "sun", "moon", "monitor", "chevron-down", "chevron-left", "chevron-right", "chevron-up", "ellipsis", "plus", "eye", "eye-off", "list", "database", "folder", "terminal", "api", "puzzle", "target", "layers", "save", "camera", "share", "shield", "expand", "quote", "wifi", "keyboard". Any other name renders nothing.')

const Table = component('Table', z.object({
  columns: z.array(z.string().max(256)).max(OPENUI_LIMITS.tableColumns),
  rows: z.array(z.array(z.any()).max(OPENUI_LIMITS.tableColumns)).max(OPENUI_LIMITS.tableRows),
}), 'Each row lists its cells in column order; a cell may be a component. Number columns align right.')

const Chart = component('Chart', z.object({
  type: z.enum(['bar', 'line', 'area', 'pie', 'donut', 'scatter']),
  data: z.array(z.record(
    z.string().max(128),
    z.union([z.string().max(512), z.number().finite()]),
  )).max(OPENUI_LIMITS.chartPoints),
  x: z.string().max(128).optional(),
  series: z.array(z.string().max(128)).max(OPENUI_LIMITS.chartSeries).optional(),
  format: z.enum(['number', 'percent']).optional(),
  stacked: z.boolean().optional(),
  height: z.number().finite().min(OPENUI_LIMITS.chartHeight.min).max(OPENUI_LIMITS.chartHeight.max).optional(),
}), 'Rows of data; x is the category key (a number key for scatter), series the value keys (default: every number key). format applies to pie and donut only: "percent" shows each slice as a share of the total, "number" its value. stacked stacks bar and area series. height sets the plot height in px; pie and donut ignore it and size themselves.')

const YouTube = component('YouTube', z.object({
  video: youtubeVideo,
  title: z.string().max(OPENUI_LIMITS.youtubeTitleChars).optional(),
}), 'YouTube video by id or https URL. Only a video you know exists. Shows a local info card until the user clicks to load.')

const Flashcard = component('Flashcard', z.object({
  front: slot,
  back: slot,
  hint: z.string().optional(),
}), 'Card that flips between front and back when tapped. Put several in a Carousel or Grid.')

const Celebration = component('Celebration', z.object({
  when: z.boolean(),
}), 'Bursts confetti when its condition turns true, e.g. Celebration($score == 5) at the end of a quiz.')

const Circle = component('Circle', z.object({
  cx: z.number(),
  cy: z.number(),
  r: z.number(),
  ...paint,
}), 'fill defaults to the text color; with only a stroke it stays unfilled.')

const Ellipse = component('Ellipse', z.object({
  cx: z.number(),
  cy: z.number(),
  rx: z.number(),
  ry: z.number(),
  ...paint,
}), 'fill defaults to the text color; with only a stroke it stays unfilled.')

const Rect = component('Rect', z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  ...paint,
  rx: z.number().optional(),
}), 'rx rounds the corners; fill defaults to the text color, and with only a stroke it stays unfilled.')

const Line = component('Line', z.object({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  ...strokePaint,
}), 'Stroked in the text color, 2 wide, unless stroke and strokeWidth are set.')

const Path = component('Path', z.object({
  d: z.string().max(OPENUI_LIMITS.svgPathChars).regex(SVG_PATH),
  ...paint,
}), 'd is SVG path data only (M, L, C, A, Z...), else nothing draws; unfilled unless fill is set.')

const Polyline = component('Polyline', z.object({
  points: z.string().max(OPENUI_LIMITS.svgPathChars).regex(SVG_POINTS),
  ...paint,
}), 'points like "0,0 10,5 20,0".')

const Polygon = component('Polygon', z.object({
  points: z.string().max(OPENUI_LIMITS.svgPathChars).regex(SVG_POINTS),
  ...paint,
}), 'Closed shape; points like "0,0 10,5 20,0". fill defaults to the text color; with only a stroke it stays unfilled.')

const SvgText = component('SvgText', z.object({
  text: z.string(),
  x: z.number(),
  y: z.number(),
  size: z.number().optional(),
  fill: color.optional(),
  anchor: z.enum(['start', 'middle', 'end']).optional(),
  weight: z.enum(['normal', 'medium', 'semibold']).optional(),
}), 'A text label at x, y; anchor sets which end sits on x.')

const shapeComponents = [Circle, Ellipse, Rect, Line, Path, Polyline, Polygon, SvgText]
const shapeRefs = shapeComponents.map((shape) => shape.ref)

const G = component('G', z.object({
  children: z.array(z.union(shapeRefs)),
  transform: z.string().max(OPENUI_LIMITS.transformChars).refine(safeTransform, 'transform must use translate/rotate/scale/skew/matrix with valid numeric arguments').optional(),
  opacity: z.number().optional(),
}), 'Group; transform like "rotate(30 50 50)" or "translate(10 0)"; one with the wrong number of arguments is dropped.')

const Svg = component('Svg', z.object({
  children: z.array(z.union([...shapeRefs, G.ref])),
  viewBox: z.string().max(OPENUI_LIMITS.viewBoxChars).refine(safeViewBox, 'viewBox must have four finite numbers with width and height in 1..4096'),
  label: z.string().optional(),
  width: length.optional(),
  height: length.optional(),
}), 'A drawing for decorative shapes, illustrations and simple diagrams (never flowcharts, sequence, state, class, ER or gantt charts—use Mermaid for those). Scales to its width; label says in a few words what it shows, for screen readers: always give one.')

const HtmlView = component('HtmlView', z.object({
  html: z.string().max(OPENUI_LIMITS.htmlChars),
  height: z.number().finite().min(OPENUI_LIMITS.htmlHeight.min).max(OPENUI_LIMITS.htmlHeight.max).optional(),
  title: z.string().max(OPENUI_LIMITS.youtubeTitleChars).optional(),
}), 'Static sandboxed HTML/CSS view; scripts, forms, navigation and network are blocked. The view is 200px tall unless height (80 to 1200) is set, so pass a height close to the content height.')

// Official intelligent-ui-library@0.0.6 insertion order; groups above keep the
// prompt order. Svg shapes and G stay together because their schemas reference
// each other by component ref.
export const openUiComponents = Object.freeze([
  Col, Row, Box, Grid, Card, Carousel, Popover, Divider, Spacer,
  Title, Text, Caption, Label, Badge, Link, List, ListItem, Markdown, Quote, Code, Math,
  Button, IconButton, Pressable, Input, TextArea, Select, SegmentedControl, Slider, Checkbox, RadioGroup, DatePicker, Timer, Form,
  Image, Icon, Table, Chart, YouTube,
  Flashcard, Celebration,
  Svg, ...shapeComponents, G, HtmlView,
])

export const OPENUI_COMPONENT_NAMES = Object.freeze(openUiComponents.map((item) => item.name))
