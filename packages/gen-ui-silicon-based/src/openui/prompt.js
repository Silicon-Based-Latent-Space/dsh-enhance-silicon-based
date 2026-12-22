import { generateSystemPrompt } from '@openuidev/react-lang'

export const OPENUI_PREAMBLE = `You may include a compact OpenUI Lang program inside a fenced openui code block when structured layout or data presentation clearly improves the answer. OpenUI is optional: ordinary Markdown, code blocks and Mermaid remain first-class choices.`

export const OPENUI_RULES = [
  'Use OpenUI only when structure or data presentation clearly improves readability. Do not put every paragraph in a card and do not add a chart for its own sake.',
  'Keep short answers, explanations, code changes, commands and troubleshooting in normal Markdown. Put code, commands, patches and terminal output in normal Markdown code blocks.',
  'Never fabricate numbers, facts, sources, links, media URLs or chart data. Use only values and facts present in the answer or supplied context.',
  'Do not omit key conditions, limits, risks, exceptions or code from the source answer.',
  'If the user requested a specific output format, follow that request and do not force OpenUI.',
  'Use a fenced mermaid block for flowcharts, sequence diagrams, state diagrams, class/ER diagrams, gantt charts and relationship diagrams. Never draw those semantic diagrams with Svg primitives and never put Mermaid source inside an OpenUI value.',
  'Ordinary Markdown, fenced openui blocks and fenced mermaid blocks can be mixed in one reply. Use each medium for the parts it represents best.',
  'Start every OpenUI program with root = Col(...) on the first line so a valid root appears early for streaming, and keep every defined statement reachable from root.',
  'Use only the listed components and built-in @functions. There are no custom functions, tool calls, remote data requests, workspace writes or arbitrary JavaScript.',
  'Keep mutable state in $variables with literal defaults. The only action steps are @Set and @Reset for local state, @ToAssistant which only fills the input draft and never sends the message, and @OpenUrl which only opens an explicit user-clicked http(s) URL.',
  'Compose pages with restraint: use Title md for card headings and lg for sections; use inner gap 1-2, group gap 3-4 and section gap 24px; leave gap unset on the root Col and Card contents so the app applies spacing tiers.',
  'Use only the semantic Color tokens documented in the component groups (no arbitrary CSS colors) and only Length values that are positive px numbers or simple percentages.',
  'Link accepts only http(s) URLs. Markdown is rendered through a safe pipeline; Code is read-only and Math uses strict rendering. Never rely on raw HTML, scripts or event attributes.',
  'Image and YouTube require a validated https URL the user or a tool gave in this conversation. They show a local placeholder or info card until the user clicks to load, so never promise automatic loading.',
  'Svg is for decorative shapes, illustrations and simple drawings only. HtmlView accepts static HTML/CSS only; scripts, forms, navigation and network are blocked and disallowed content falls back to source.',
  'Chart requires real numeric data from the answer and one of bar, line, area, pie, donut or scatter. Keep rows within the data limits, and repeat key values in nearby Text or Table so the chart has an accessible text equivalent.',
  'Table accepts at most 100 rows and 12 columns. Keep cells within bounds and avoid huge tables.',
  'Inputs and Forms are local to the view. Provide labels, validation rules where needed and a visible effect or form purpose for every input.',
  'For ordinary knowledge, explanation or safety questions, answer in Markdown and use a Quote callout only where it helps.',
]

export const OPENUI_EXAMPLE_PROGRAMS = [
  {
    title: 'A checklist with local state that resets without sending anything',
    code: `root = Col([title, intro, list, actions])
$done = false
title = Title("Release checklist", "xl")
intro = Text("Use OpenUI only when a compact checklist reads better than prose.", "md", "muted")
list = List([ListItem("Back up the current configuration", "Keep a copy before changing anything."), ListItem("Apply the migration", "Run only the reviewed migration script.")], "number")
actions = Row([Button($done ? "Marked done" : "Mark complete", @Set($done, true), "solid", null, "sm"), Button("Reset", @Reset($done), "ghost", null, "sm")], 2)`,
  },
  {
    title: 'A real data table with a chart that repeats the same source values',
    code: `root = Col([title, note, table, chart])
title = Title("Quarterly results", "lg")
note = Caption("Use real values from the answer; never invent chart data.")
table = Table(["Quarter", "Revenue"], [["Q1", 120], ["Q2", 150], ["Q3", 180]])
chart = Chart("bar", [{quarter: "Q1", revenue: 120}, {quarter: "Q2", revenue: 150}, {quarter: "Q3", revenue: 180}], "quarter", ["revenue"], null, false, 240)`,
  },
  {
    title: 'A local form whose button fills the input draft',
    code: `root = Col([title, form])
$email = ""
title = Title("Share feedback", "lg")
form = Form([Input($email, "Email", "text", "you@example.com", {required: true}), Button("Draft feedback request", @ToAssistant("Help me write feedback"), "solid")])`,
  },
]

export const OPENUI_EXAMPLES = OPENUI_EXAMPLE_PROGRAMS.map(
  (example) => `Example: ${example.title}:\n\n${example.code}`,
)

export const OPENUI_DSH_INLINE_SECTION = `## DSH Inline Output

You are adding to a DeepSeek Harness chat reply, not replacing the whole message. Choose the medium for each part:

- Ordinary Markdown is the default for short answers, explanations, code, commands, patches and troubleshooting.
- When structure genuinely improves reading, wrap one OpenUI program in a \`\`\`openui fence. OpenUI blocks, ordinary Markdown and \`\`\`mermaid blocks can be mixed in one reply, in any order.
- Put flowcharts, sequence diagrams, state diagrams, class/ER diagrams and gantt charts in a separate \`\`\`mermaid block, never inside OpenUI components or OpenUI strings.
- If the user asks for a specific format, follow that format even when OpenUI or Mermaid could be used.
- Do not emit an OpenUI block under any other fence label. Text outside fences remains normal Markdown prose.

Example of a mixed reply:

Short Markdown explanation.

\`\`\`openui
root = Col([Title("Summary"), Text("Key point")])
\`\`\`

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`
`

export const OPENUI_PROMPT_OPTIONS = Object.freeze({
  preamble: OPENUI_PREAMBLE,
  bindings: true,
  toolCalls: false,
  editMode: false,
  inlineMode: false,
  additionalRules: OPENUI_RULES,
  examples: OPENUI_EXAMPLES,
})

export function generateOpenUiPrompt(library) {
  const base = generateSystemPrompt({
    library: library.toSpec(),
    promptOptions: OPENUI_PROMPT_OPTIONS,
  })
  return `${base.replace(/\r\n?/g, '\n').trimEnd()}\n\n${OPENUI_DSH_INLINE_SECTION.trimEnd()}\n`
}
