import { renderDiagram } from './compat.js'
import { artwork } from './artwork.js'

// Mermaid 13 runs without a DOM. Only the integrator can set these limits
// and link schemes, even when the source contains a configuration directive.
self.onmessage = async ({ data: { code, dark, id } }) => {
  try {
    const themeVariables = artwork(dark)
    const { svg, width, height, diagramType } = await renderDiagram(id, code, { config: {
      theme: dark ? 'dark' : 'default', themeVariables, securityLevel: 'strict',
      startOnLoad: false, linkSchemes: [], secure: ['theme', 'themeVariables', 'darkMode'],
      output: { cssVariables: false, dataAst: false },
      limits: { maxNodes: 500, maxEdges: 600, maxDepth: 32, maxSourceLength: 50000, maxOutputLength: 2000000 },
    } })
    self.postMessage({ svg, width, height, diagramType, dark, background: themeVariables.background })
  } catch (error) {
    self.postMessage({ error: error.code === 'LIMIT' ? 'limit' : 'invalid', detail: String(error.message).slice(0, 800) })
  }
}
