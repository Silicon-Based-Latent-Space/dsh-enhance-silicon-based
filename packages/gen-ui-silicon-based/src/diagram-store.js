// Keep mounted diagrams alive. Only the recently unmounted ones count toward
// the cache budget, which bounds both the source keys and the SVG payloads.
const MAX_RECENT = 64
const MAX_CHARS = 4_000_000
const keyOf = (code, dark) => (dark ? 'd' : 'l') + code

// Reserve the default canvas (including margins) for fixed-size charts. For
// content-sized diagrams use a bounded estimate only until layout completes.
export function estimateSize(code) {
  const kind = code.slice(0, 1024).match(/^[ \t]*([a-z]+)/im)?.[1].toLowerCase()
  switch (kind) {
    case 'radar': return { width: 700, height: 700 }
    case 'quadrantchart': return { width: 500, height: 500 }
    case 'xychart': return { width: 700, height: 500 }
    case 'sankey': return { width: 600, height: 400 }
    case 'pie': return { width: 600, height: 450 }
  }
  const rowHeight = kind === 'sequencediagram' || kind === 'erdiagram' ? 36 : 26
  const rows = code.split('\n', 40).length
  return { width: 720, height: Math.min(960, Math.max(180, rows * rowHeight)) }
}

export function createDiagramStore(load) {
  const active = new Map()
  const recent = new Map()
  const pending = new Set()
  const ready = new Set()
  let chars = 0, timer

  function release(result) {
    if (result?.image) URL.revokeObjectURL(result.image.src)
  }

  function take(key) {
    const result = recent.get(key)
    if (result) {
      recent.delete(key)
      chars -= key.length + result.image.svg.length
    }
    return result
  }

  function remember(key, result) {
    if (!result?.image) return
    recent.set(key, result)
    chars += key.length + result.image.svg.length
    while (recent.size > MAX_RECENT || chars > MAX_CHARS) release(take(recent.keys().next().value))
  }

  // Expose all completed sizes together so a reply with many diagrams doesn't
  // grow once per worker message. A slow sibling must not block the whole reply.
  function publish() {
    clearTimeout(timer)
    timer = undefined
    const batch = [...ready]
    ready.clear()
    for (const entry of batch) entry.snapshot = entry.result
    for (const entry of batch) for (const notify of entry.listeners) notify()
  }

  async function prepare(entry, code, dark) {
    pending.add(entry)
    const { signal } = entry.controller
    let result
    try {
      result = await load(code, dark, signal)
    } catch {
      result = { error: 'unavailable' }
    }
    if (signal.aborted) { release(result); return }
    pending.delete(entry)
    entry.result = result ?? { error: 'unavailable' }
    ready.add(entry)
    if (!pending.size) publish()
    else timer ??= setTimeout(publish, 180)
  }

  function subscribe(code, dark, notify) {
    const key = keyOf(code, dark)
    let entry = active.get(key)
    if (!entry) {
      const cached = take(key)
      entry = { snapshot: cached ?? null, result: cached, listeners: new Set(), controller: new AbortController() }
      active.set(key, entry)
      if (!cached) void prepare(entry, code, dark)
    }
    entry.listeners.add(notify)
    return () => {
      if (!entry.listeners.delete(notify) || entry.listeners.size || active.get(key) !== entry) return
      active.delete(key)
      entry.controller.abort()
      ready.delete(entry)
      remember(key, entry.result)
      if (pending.delete(entry) && !pending.size && ready.size) publish()
    }
  }

  function getSnapshot(code, dark) {
    const key = keyOf(code, dark)
    return active.get(key)?.snapshot ?? recent.get(key) ?? null
  }

  function dispose() {
    clearTimeout(timer)
    timer = undefined
    for (const entry of active.values()) {
      entry.controller.abort()
      release(entry.result)
    }
    for (const result of recent.values()) release(result)
    active.clear()
    recent.clear()
    pending.clear()
    ready.clear()
    chars = 0
  }

  return { subscribe, getSnapshot, dispose }
}
