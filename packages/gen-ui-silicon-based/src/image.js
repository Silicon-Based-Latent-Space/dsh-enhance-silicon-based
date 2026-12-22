import DOMPurify from 'dompurify'

// The same static image is shown in chat, enlarged and exported. Never mount
// Mermaid markup or its event handlers in the application's DOM.
export function makeImage({ svg, width, height, background, diagramType }) {
  if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 100000)) throw new RangeError('size')
  const fragment = DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true }, RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'image', 'foreignObject', 'animate', 'set', 'use'],
    FORBID_ATTR: ['style', 'href', 'xlink:href', 'target'],
  })
  const root = fragment.firstElementChild
  if (root?.localName !== 'svg' || !root.hasAttribute('viewBox')) throw new Error('svg')
  // Paint servers may only refer to definitions in this SVG. Mermaid emits
  // presentation attributes directly when output.cssVariables is disabled.
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const { name, value } of Array.from(element.attributes)) {
      if (/(?:url\s*\(|\\|\/\*)/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)) element.removeAttribute(name)
    }
  }
  root.setAttribute('width', width)
  root.setAttribute('height', height)
  root.style.backgroundColor = background
  const clean = new XMLSerializer().serializeToString(root)
  const src = URL.createObjectURL(new Blob([clean], { type: 'image/svg+xml;charset=utf-8' }))
  const alt = ['title', 'desc'].map(tag => root.querySelector(`:scope > ${tag}`)?.textContent?.trim())
    .filter(Boolean).join(' · ') || `Mermaid · ${diagramType}`
  return { src, svg: clean, width, height, background, alt }
}
