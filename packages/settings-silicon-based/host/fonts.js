// Download-on-demand Chinese serif fonts for the appearance menu.
//
// Fonts are fetched from each project's GitHub "latest release" asset and kept
// in <DSH_HOME>/silicon-based/fonts.  No font binaries live in this package.
// When direct GitHub access is slow or blocked, the same URL is retried
// through https://gh-proxy.com/.
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { resolveConfigRoot } from './store.js'

export const FONT_DEFINITIONS = {
  'source-han-serif': {
    name: '思源宋体',
    repo: 'adobe-fonts/source-han-serif',
    asset: '14_SourceHanSerifCN.zip',
    member: 'SubsetOTF/CN/SourceHanSerifCN-Medium.otf',
    file: 'SourceHanSerifCN-Medium.otf',
    format: 'opentype',
    downloadBytes: 68961106,
  },
  'lxgw-wenkai': {
    name: '霞鹜文楷',
    repo: 'lxgw/LxgwWenKai',
    asset: 'LXGWWenKai-Medium.ttf',
    file: 'LXGWWenKai-Medium.ttf',
    format: 'truetype',
    downloadBytes: 25800076,
  },
}

const MAX_FONT_BYTES = 128 * 1024 * 1024
const DIRECT_TIMEOUT_MS = 20_000
const PROXY_TIMEOUT_MS = 180_000
const GH_PROXY = 'https://gh-proxy.com/'
const downloads = new Map()

export function resolveFontsRoot(home = process.env.DSH_HOME) {
  return join(dirname(resolveConfigRoot(home)), 'fonts')
}

function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function fontFile(id, root) {
  const def = FONT_DEFINITIONS[id]
  if (!def) throw Object.assign(new Error('unknown font'), { code: 'invalid' })
  return join(root, def.file)
}

async function isInstalled(id, root) {
  try {
    const info = await stat(fontFile(id, root))
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

function zipEntry(buffer, wanted) {
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found')
  const count = buffer.readUInt16LE(eocd + 10)
  let cursor = buffer.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('zip: bad central directory')
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    if (name === wanted) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip: bad local header')
      const localNameLength = buffer.readUInt16LE(localOffset + 26)
      const localExtraLength = buffer.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLength + localExtraLength
      const compressed = buffer.subarray(start, start + compressedSize)
      const output = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed)
      if (output.length !== uncompressedSize) throw new Error('zip: size mismatch')
      return output
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`zip: ${wanted} not found`)
}

async function fetchBuffer(url, timeoutMs, onProgress = () => {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { redirect: 'follow', signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (declared > MAX_FONT_BYTES) throw new Error('font too large')
    if (!response.body) throw new Error('empty response')
    const reader = response.body.getReader()
    const chunks = []
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > MAX_FONT_BYTES) throw new Error('font too large')
      chunks.push(Buffer.from(value))
      onProgress(received, declared)
    }
    if (declared > 0 && received !== declared) throw new Error('truncated download')
    return Buffer.concat(chunks)
  } finally {
    clearTimeout(timer)
  }
}

function candidateUrls(def, preferProxy) {
  const direct = `https://github.com/${def.repo}/releases/latest/download/${encodeURIComponent(def.asset)}`
  const proxy = `${GH_PROXY}${direct}`
  return preferProxy ? [proxy, direct] : [direct, proxy]
}

async function writeAtomic(path, bytes) {
  const tmp = `${path}.${randomUUID()}.part`
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await rename(tmp, path)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

export async function installFont(id, { preferProxy = false, root = resolveFontsRoot() } = {}) {
  const def = FONT_DEFINITIONS[id]
  if (!def) throw Object.assign(new Error('unknown font'), { code: 'invalid' })
  await mkdir(root, { recursive: true, mode: 0o700 })
  let lastError
  downloads.set(id, { phase: 'downloading', received: 0, total: def.downloadBytes ?? 0 })
  for (const url of candidateUrls(def, preferProxy)) {
    try {
      const bytes = await fetchBuffer(url, url.startsWith(GH_PROXY) ? PROXY_TIMEOUT_MS : DIRECT_TIMEOUT_MS,
        (received, total) => downloads.set(id, { phase: 'downloading', received, total }))
      const font = def.member === undefined ? bytes : zipEntry(bytes, def.member)
      if (font.length < 1024) throw new Error('invalid font')
      await writeAtomic(fontFile(id, root), font)
      downloads.set(id, { phase: 'done', received: bytes.length, total: bytes.length })
      return { id, name: def.name, bytes: font.length, url }
    } catch (error) {
      lastError = error
    }
  }
  downloads.set(id, { phase: 'error' })
  throw Object.assign(new Error(`font download failed: ${lastError?.message ?? 'unknown'}`), { code: 'download-failed' })
}

export function fontRoute({ root = resolveFontsRoot() } = {}) {
  return {
    path: '/api/settings-silicon-based/font', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        const url = new URL(request.url)
        if (request.method === 'GET') {
          const id = url.searchParams.get('id')
          if (!id) {
            const fonts = []
            for (const [key, def] of Object.entries(FONT_DEFINITIONS)) {
              fonts.push({ id: key, name: def.name, installed: await isInstalled(key, root), downloadBytes: def.downloadBytes })
            }
            return json(200, { ok: true, fonts })
          }
          if (!FONT_DEFINITIONS[id]) return json(400, { ok: false, code: 'invalid' })
          if (url.searchParams.get('file') === '1') {
            const bytes = await readFile(fontFile(id, root))
            return new Response(bytes, {
              headers: { 'content-type': FONT_DEFINITIONS[id].format === 'opentype' ? 'font/otf' : 'font/ttf', 'cache-control': 'no-store' },
            })
          }
          return json(200, { ok: true, id, installed: await isInstalled(id, root), downloadBytes: FONT_DEFINITIONS[id].downloadBytes, progress: downloads.get(id) ?? null })
        }
        if (request.method !== 'POST') return json(405, { ok: false, code: 'invalid' })
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'invalid' })
        }
        const body = JSON.parse(await request.text())
        const id = body?.id
        if (typeof id !== 'string' || !FONT_DEFINITIONS[id]) return json(400, { ok: false, code: 'invalid' })
        const result = await installFont(id, { preferProxy: body.preferProxy === true, root })
        return json(200, { ok: true, ...result })
      } catch (error) {
        const code = error?.code ?? 'download-failed'
        return json(code === 'invalid' ? 400 : 502, { ok: false, code, message: error?.message })
      }
    },
  }
}
