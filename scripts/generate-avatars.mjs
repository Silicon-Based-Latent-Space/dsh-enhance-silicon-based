/**
 * Derive five selectable avatar SVGs from the project logo silhouette.
 * Flat solid fills (no metallic gradients/sheen), one color per variant.
 * Run: node scripts/generate-avatars.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const source = readFileSync(join(ROOT, 'assets/icon.svg'), 'utf8')
const OUT = join(ROOT, 'packages/subagents-silicon-based/assets/avatars')
mkdirSync(OUT, { recursive: true })

const match = source.match(/<path fill="url\(#base\)" d="([^"]+)"/)
if (!match) throw new Error('base silhouette path not found in assets/icon.svg')
const silhouette = match[1]

const VARIANTS = {
  silver: '#8ea4bc',
  gold: '#d4af37',
  copper: '#c97b5a',
  titanium: '#5a8ab3',
  graphite: '#59616c',
}

for (const [name, color] of Object.entries(VARIANTS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="189" viewBox="0 0 256 189">`
    + `<title>Better DSH avatar ${name}</title>`
    + `<path fill="${color}" d="${silhouette}"/>`
    + `</svg>\n`
  writeFileSync(join(OUT, `${name}.svg`), svg)
  console.log(`wrote ${name}.svg`)
}