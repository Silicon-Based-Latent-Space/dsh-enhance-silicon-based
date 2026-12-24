// Download-on-demand Chinese serif fonts for the appearance menu.
//
// Fonts are fetched from pinned GitHub release tags and verified against
// pinned SHA-256 checksums plus SFNT header magic before they are stored in
// <DSH_HOME>/silicon-based/fonts. No font binaries live in this package.
// When direct GitHub access is slow or blocked, the same pinned URL is
// retried through https://gh-proxy.com/ (checksum verified either way).
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { resolveConfigRoot } from './store.js'

export const FONT_DEFINITIONS = {
  'source-han-serif': {
    name: '思源宋体',
    repo: 'adobe-fonts/source-han-serif',
    tag: '2.003R',
    asset: '14_SourceHanSerifCN.zip',
    member: 'SubsetOTF/CN/SourceHanSerifCN-Medium.otf',
    file: 'SourceHanSerifCN-Medium.otf',
    format: 'opentype',
    downloadBytes: 68961106,
    sha256: 'aa3f9134809de83bb2add0bd965e61421772ce2fd8628fe98516b77c93e1d819',
  },
  'lxgw-wenkai': {
    name: '霞鹜文楷',
    repo: 'lxgw/LxgwWenKai',
    tag: 'v1.530',
    asset: 'LXGWWenKai-Medium.ttf',
    file: 'LXGWWenKai-Medium.ttf',
    format: 'truetype',
    downloadBytes: 25800076,
    sha256: 'f4b8a34d1f838fe411540cb7c97b1c384ac9738a876c4104500bc42508b2312a',
  },
}

const MAX_FONT_BYTES = 128 * 1024 * 1024
const MAX_SFNT_BYTES = 128 * 1024 * 1024
const DIRECT_TIMEOUT_MS = 20_000
const PROXY_TIMEOUT_MS = 180_000
const GH_PROXY = 'https://gh-proxy.com/'
const SFNT_MAGIC_TRUETYPE = 0x00010000
const SFNT_MAGIC_OTTO = 0x4f54544f // 'OTTO'
const downloads = new Map()
const inflight = new Map()

export function resolveFontsRoot(home = process.env.DSH_HOME) {
  return join(dirname(resolveConfigRoot(home)), 'fonts')
}

function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function fontFile(id, root, definitions = FONT_DEFINITIONS) {
  const def = definitions[id]
  if (!def) throw Object.assign(new Error('unknown font'), { code: 'invalid' })
  return join(root, def.file)
}

async function isInstalled(id, root, definitions = FONT_DEFINITIONS) {
  let handle = null
  try {
    const path = fontFile(id, root, definitions)
    const info = await stat(path)
    if (!info.isFile() || info.size < 28) return false
    // Read just the SFNT header so stale corrupt downloads are not reported as installed.
    handle = await open(path, 'r')
    const header = Buffer.alloc(6)
    const { bytesRead } = await handle.read(header, 0, 6, 0)
    if (bytesRead < 6) return false
    const magic = header.readUInt32BE(0)
    const numTables = header.readUInt16BE(4)
    return (magic === SFNT_MAGIC_TRUETYPE || magic === SFNT_MAGIC_OTTO) && numTables >= 1
  } catch {
    return false
  } finally {
    if (handle) { try { await handle.close() } catch { /* already closed */ } }
  }
}

export function assertValidFont(font) {
  if (!Buffer.isBuffer(font) || font.length < 12) {
    throw Object.assign(new Error('font too short'), { code: 'invalid-font' })
  }
  const magic = font.readUInt32BE(0)
  if (magic !== SFNT_MAGIC_OTTO && magic !== SFNT_MAGIC_TRUETYPE) {
    throw Object.assign(new Error('bad sfnt magic'), { code: 'invalid-font' })
  }
  const numTables = font.readUInt16BE(4)
  if (numTables < 1 || numTables > 1024 || font.length < 12 + numTables * 16) {
    throw Object.assign(new Error('bad sfnt table directory'), { code: 'invalid-font' })
  }
  return font
}

export function zipEntry(buffer, wanted, maxOutputBytes = MAX_FONT_BYTES) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error('zip: buffer too small')
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0 || eocd + 22 > buffer.length) throw new Error('zip: end of central directory not found')
  const count = buffer.readUInt16LE(eocd + 10)
  let cursor = buffer.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('zip: bad central directory')
    }
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    if (cursor + 46 + nameLength + extraLength + commentLength > buffer.length) {
      throw new Error('zip: truncated central directory')
    }
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    if (name === wanted) {
      // Reject declared bombs from the directory before touching zlib.
      if (uncompressedSize > maxOutputBytes) throw new Error('zip: uncompressed size exceeds limit')
      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error('zip: bad local header')
      }
      const localNameLength = buffer.readUInt16LE(localOffset + 26)
      const localExtraLength = buffer.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLength + localExtraLength
      if (start + compressedSize > buffer.length) throw new Error('zip: truncated entry data')
      const compressed = buffer.subarray(start, start + compressedSize)
      let output
      if (method === 0) {
        output = Buffer.from(compressed)
      } else if (method === 8) {
        output = inflateRawSync(compressed, { maxOutputLength: maxOutputBytes })
      } else {
        throw new Error(`zip: unsupported compression method ${method}`)
      }
      if (output.length !== uncompressedSize || output.length > maxOutputBytes) {
        throw new Error('zip: size mismatch')
      }
      return output
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`zip: ${wanted} not found`)
}

async function fetchBuffer(url, timeoutMs, onProgress = () => {}, signal, fetchImpl) {
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  let reader = null
  try {
    const response = await doFetch(url, { redirect: 'follow', signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (declared > MAX_FONT_BYTES) throw new Error('font too large')
    if (!response.body) throw new Error('empty response')
    reader = response.body.getReader()
    // Aborting must also cancel the reader so an idle pending read() cannot hang.
    const onAbort = () => { void reader?.cancel().catch(() => {}) }
    if (controller.signal.aborted) onAbort()
    else controller.signal.addEventListener('abort', onAbort, { once: true })
    try {
      const chunks = []
      let received = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (controller.signal.aborted) throw new Error('download aborted')
        received += value.byteLength
        if (received > MAX_FONT_BYTES) throw new Error('font too large')
        chunks.push(Buffer.from(value))
        onProgress(received, declared)
      }
      if (controller.signal.aborted) throw new Error('download aborted')
      if (declared > 0 && received !== declared) throw new Error('truncated download')
      return Buffer.concat(chunks)
    } finally {
      controller.signal.removeEventListener('abort', onAbort)
    }
  } catch (error) {
    if (reader) {
      try { await reader.cancel() } catch { /* stream already errored or released */ }
    }
    if (signal?.aborted) throw Object.assign(new Error('download aborted'), { code: 'aborted' })
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
    reader?.releaseLock?.()
  }
}

function candidateUrls(def, preferProxy) {
  const direct = `https://github.com/${def.repo}/releases/download/${encodeURIComponent(def.tag)}/${encodeURIComponent(def.asset)}`
  const proxy = `${GH_PROXY}${direct}`
  return preferProxy ? [proxy, direct] : [direct, proxy]
}

async function writeAtomic(path, bytes) {
  const tmp = `${path}.${randomUUID()}.part`
  let handle = null
  try {
    handle = await open(tmp, 'wx', 0o600)
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      const openHandle = handle
      handle = null
      await openHandle.close()
    }
    await rename(tmp, path)
  } catch (error) {
    if (handle) {
      try { await handle.close() } catch { /* already closed */ }
    }
    try { await rm(tmp, { force: true }) } catch { /* best-effort temp cleanup */ }
    throw error
  }
}

async function runInstall(id, def, definitions, root, preferProxy, signal, fetchImpl) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  downloads.set(id, { phase: 'downloading', received: 0, total: def.downloadBytes ?? 0 })
  for (const url of candidateUrls(def, preferProxy)) {
    if (signal?.aborted) break
    try {
      const bytes = await fetchBuffer(url, url.startsWith(GH_PROXY) ? PROXY_TIMEOUT_MS : DIRECT_TIMEOUT_MS,
        (received, total) => downloads.set(id, { phase: 'downloading', received, total }), signal, fetchImpl)
      const expected = typeof def.sha256 === 'string' ? def.sha256.toLowerCase() : ''
      const actual = createHash('sha256').update(bytes).digest('hex')
      if (!expected || actual !== expected) {
        throw Object.assign(new Error('checksum mismatch'), { code: 'checksum-mismatch' })
      }
      const font = def.member === undefined ? bytes : zipEntry(bytes, def.member, MAX_SFNT_BYTES)
      assertValidFont(font)
      await writeAtomic(fontFile(id, root, definitions), font)
      downloads.set(id, { phase: 'done', received: bytes.length, total: bytes.length })
      return { id, name: def.name, bytes: font.length, url }
    } catch {
      if (signal?.aborted) break
      // Try the next mirror (direct vs gh-proxy); both enforce the same SHA-256.
    }
  }
  if (signal?.aborted) downloads.delete(id)
  else downloads.set(id, { phase: 'error' })
  throw Object.assign(new Error('font download failed'), { code: signal?.aborted ? 'aborted' : 'download-failed' })
}

export function installFont(id, options = {}) {
  const { preferProxy = false, root = resolveFontsRoot(), fetchImpl, definitions = FONT_DEFINITIONS, signal } = options
  const def = definitions[id]
  if (!def) return Promise.reject(Object.assign(new Error('unknown font'), { code: 'invalid' }))

  // One shared in-flight install per font id: duplicate clicks or multiple
  // windows await the same download rather than pulling ~68MB twice.
  let entry = inflight.get(id)
  if (!entry) {
    const controller = new AbortController()
    entry = { controller, signals: new Set(), promise: null }
    entry.promise = runInstall(id, def, definitions, root, preferProxy, controller.signal, fetchImpl)
      .finally(() => { inflight.delete(id) })
    inflight.set(id, entry)
  }
  if (!signal) return entry.promise

  entry.signals.add(signal)
  const maybeAbort = () => {
    // Only cancel the shared transfer once every attached caller aborted.
    if ([...entry.signals].every(item => item.aborted)) entry.controller.abort()
  }
  if (signal.aborted) maybeAbort()
  else signal.addEventListener('abort', maybeAbort, { once: true })
  return entry.promise.finally(() => {
    entry.signals.delete(signal)
    signal.removeEventListener('abort', maybeAbort)
  })
}

export function fontRoute({ root = resolveFontsRoot(), fetchImpl, definitions = FONT_DEFINITIONS } = {}) {
  return {
    path: '/api/settings-silicon-based/font', methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      try {
        const url = new URL(request.url)
        if (request.method === 'GET') {
          const id = url.searchParams.get('id')
          if (!id) {
            const fonts = []
            for (const [key, def] of Object.entries(definitions)) {
              fonts.push({
                id: key, name: def.name, installed: await isInstalled(key, root, definitions), downloadBytes: def.downloadBytes,
              })
            }
            return json(200, { ok: true, fonts })
          }
          if (!definitions[id]) return json(400, { ok: false, code: 'invalid' })
          if (url.searchParams.get('file') === '1') {
            if (!await isInstalled(id, root, definitions)) return json(404, { ok: false, code: 'not-installed' })
            let bytes
            try { bytes = await readFile(fontFile(id, root, definitions)) } catch { return json(404, { ok: false, code: 'not-installed' }) }
            return new Response(bytes, {
              headers: { 'content-type': definitions[id].format === 'opentype' ? 'font/otf' : 'font/ttf', 'cache-control': 'no-store' },
            })
          }
          return json(200, {
            ok: true, id, installed: await isInstalled(id, root, definitions),
            downloadBytes: definitions[id].downloadBytes, progress: downloads.get(id) ?? null,
          })
        }
        if (request.method !== 'POST') return json(405, { ok: false, code: 'invalid' })
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json(400, { ok: false, code: 'invalid' })
        }
        let body
        try { body = JSON.parse(await request.text()) } catch { return json(400, { ok: false, code: 'invalid' }) }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { ok: false, code: 'invalid' })
        const id = body.id
        if (typeof id !== 'string' || !definitions[id]) return json(400, { ok: false, code: 'invalid' })
        try {
          const result = await installFont(id, {
            preferProxy: body.preferProxy === true, root, fetchImpl, definitions, signal: request.signal,
          })
          return json(200, { ok: true, ...result })
        } catch (error) {
          if (error?.code === 'invalid') return json(400, { ok: false, code: 'invalid' })
          if (error?.code === 'aborted') return json(400, { ok: false, code: 'aborted' })
          return json(502, { ok: false, code: 'download-failed' })
        }
      } catch {
        return json(500, { ok: false, code: 'internal' })
      }
    },
  }
}
