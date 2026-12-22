import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createBundleOptions } from '../build-clients.mjs'

test('CRLF checkout preserves Composer Predict and its settings model picker bundles', async t => {
  const packages = fileURLToPath(new URL('../packages/', import.meta.url))
  const root = mkdtempSync(join(tmpdir(), 'composer-predict-crlf-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const predict = 'composer-predict-silicon-based'
  const settings = 'settings-silicon-based'
  const picker = 'model-picker-silicon-based'
  for (const name of [predict, settings, picker]) {
    cpSync(join(packages, name, 'src'), join(root, name, 'src'), { recursive: true })
    cpSync(join(packages, name, 'package.json'), join(root, name, 'package.json'))
  }
  // The shared settings bundle embeds the picker stylesheet, not the prediction dock.
  for (const file of [`${predict}/src/main.js`, `${picker}/src/styles/picker.css`, `${settings}/icon.svg`]) {
    const source = readFileSync(join(packages, file), 'utf8')
    writeFileSync(join(root, file), source.replace(/\r?\n/g, '\r\n'))
  }
  for (const name of [predict, settings]) {
    const options = createBundleOptions(join(root, name), name)
    const { outputFiles } = await build({ ...options, write: false })
    assert.equal(outputFiles[0].text, readFileSync(join(packages, name, 'client.js'), 'utf8'), name)
  }
})
