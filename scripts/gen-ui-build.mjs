import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openUiLibrary } from '../packages/gen-ui-silicon-based/src/openui/library.js'
import { generateOpenUiPrompt } from '../packages/gen-ui-silicon-based/src/openui/prompt.js'

export const GEN_UI_PACKAGE_DIR = fileURLToPath(new URL('../packages/gen-ui-silicon-based', import.meta.url))

export const GEN_UI_ARTIFACT_FILES = Object.freeze({
  spec: 'generated/openui.spec.json',
  prompt: 'generated/openui.prompt.md',
})

const toLf = (text) => text.replace(/\r\n?/g, '\n')

function withTelemetryDisabled(fn) {
  const previous = {
    OPENUI_TELEMETRY_DISABLED: process.env.OPENUI_TELEMETRY_DISABLED,
    DO_NOT_TRACK: process.env.DO_NOT_TRACK,
  }
  process.env.OPENUI_TELEMETRY_DISABLED = '1'
  process.env.DO_NOT_TRACK = '1'
  try {
    return fn()
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

export function renderOpenUiArtifacts() {
  return withTelemetryDisabled(() => ({
    spec: toLf(`${JSON.stringify(openUiLibrary.toSpec(), null, 2)}\n`),
    prompt: toLf(generateOpenUiPrompt(openUiLibrary)),
  }))
}

export function writeOpenUiArtifacts({ targetDir = GEN_UI_PACKAGE_DIR } = {}) {
  const artifacts = renderOpenUiArtifacts()
  const written = []
  for (const [kind, rel] of Object.entries(GEN_UI_ARTIFACT_FILES)) {
    const file = join(targetDir, rel)
    const content = artifacts[kind]
    if (existsSync(file) && readFileSync(file, 'utf8') === content) continue
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content, 'utf8')
    written.push(rel)
  }
  return { written, files: Object.values(GEN_UI_ARTIFACT_FILES) }
}

export function checkOpenUiArtifacts({ targetDir = GEN_UI_PACKAGE_DIR } = {}) {
  const artifacts = renderOpenUiArtifacts()
  const stale = []
  for (const [kind, rel] of Object.entries(GEN_UI_ARTIFACT_FILES)) {
    const file = join(targetDir, rel)
    if (!existsSync(file) || readFileSync(file, 'utf8') !== artifacts[kind]) stale.push(rel)
  }
  return { ok: stale.length === 0, stale }
}

function runCli() {
  let mode = 'write'
  let targetDir = GEN_UI_PACKAGE_DIR
  const args = process.argv.slice(2)
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--check') mode = 'check'
    else if (arg === '--write') mode = 'write'
    else if (arg === '--dir' && args[index + 1]) targetDir = resolve(args[++index])
    else throw new Error(`Unexpected gen-ui generator option: ${arg}`)
  }

  if (mode === 'check') {
    const result = checkOpenUiArtifacts({ targetDir })
    if (!result.ok) {
      console.error(`gen-ui-silicon-based generated artifacts are missing or out of date: ${result.stale.join(', ')}. Run npm run build.`)
      process.exitCode = 1
      return
    }
    console.log('Checked gen-ui-silicon-based generated/openui.spec.json and generated/openui.prompt.md')
    return
  }

  const result = writeOpenUiArtifacts({ targetDir })
  console.log(result.written.length > 0
    ? `Generated gen-ui-silicon-based ${result.written.join(', ')}`
    : 'Checked gen-ui-silicon-based generated artifacts (up to date)')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runCli()
