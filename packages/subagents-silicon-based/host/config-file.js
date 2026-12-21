// Independent persistence for subagent templates. The subagents plugin does
// not depend on settings-silicon-based: it writes its own file directly under
// <DSH_HOME>/silicon-based/config-subagents-silicon-based.json using the same
// on-disk contract and atomic publish protocol as the shared store.
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const PLUGIN_ID = 'subagents-silicon-based'
const VERSION = 1

function dshHome(home = process.env.DSH_HOME) {
  return typeof home === 'string' && home.trim() ? home.trim() : join(homedir(), '.dsh')
}

export function templatesConfigPath(home) {
  return join(dshHome(home), 'silicon-based', `config-${PLUGIN_ID}.json`)
}

export function legacyTemplatesPath(home) {
  return join(dshHome(home), 'storages', 'silicon_subagents.json')
}

const failure = code => Object.assign(new Error(code), { code })

async function fsyncDirectory(path) {
  if (process.platform === 'win32') return
  const handle = await open(path, 'r')
  try { await handle.sync() } finally { await handle.close() }
}

async function writeAtomic(path, text) {
  const tmp = join(dirname(path), `.${randomUUID()}.tmp`)
  try {
    const handle = await open(tmp, 'wx', 0o600)
    try { await handle.writeFile(text, 'utf8'); await handle.sync() } finally { await handle.close() }
    await rename(tmp, path)
    await fsyncDirectory(dirname(path))
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

// A whole-file unit adapter matching the shape the template registry expects.
export function createTemplateFile({ path = templatesConfigPath(), legacy = legacyTemplatesPath() } = {}) {
  let records = null
  let revision = 0
  let loaded = false

  async function persist() {
    const text = `${JSON.stringify({ plugin: PLUGIN_ID, version: VERSION, revision, data: { templates: records } }, null, 2)}\n`
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await writeAtomic(path, text)
  }

  async function migrateLegacy() {
    records = {}
    revision = 0
    loaded = true
    let text
    try { text = await readFile(legacy, 'utf8') } catch { return }
    try {
      const doc = JSON.parse(text)
      const templates = doc?.tables?.templates
      if (templates && typeof templates === 'object' && !Array.isArray(templates)) {
        records = templates
        revision = 1
        await persist()
      }
    } catch { /* a corrupt legacy file is left untouched */ }
  }

  async function readDisk() {
    let text
    try { text = await readFile(path, 'utf8') } catch (error) {
      if (error?.code === 'ENOENT') return migrateLegacy()
      throw error
    }
    let doc
    try { doc = JSON.parse(text) } catch { throw failure('malformed') }
    if (doc?.plugin !== PLUGIN_ID || typeof doc.revision !== 'number'
      || !doc.data?.templates || typeof doc.data.templates !== 'object' || Array.isArray(doc.data.templates)) {
      throw failure('malformed')
    }
    records = doc.data.templates
    revision = doc.revision
    loaded = true
  }

  async function ensure() { if (!loaded) await readDisk() }

  return {
    async loadAll() { await ensure(); return { tables: { templates: records }, global: null } },
    async putRecord(_table, key, value) {
      await ensure()
      records = { ...records, [key]: value }
      revision += 1
      await persist()
    },
    async deleteRecord(_table, key) {
      await ensure()
      const next = { ...records }
      delete next[key]
      records = next
      revision += 1
      await persist()
    },
    async close() { loaded = false; records = null },
  }
}