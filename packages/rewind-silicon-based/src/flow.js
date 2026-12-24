// Preview tokens authorize one exact cut. Keep all writes behind a fresh,
// explicit confirmation, even after a timeout or an ambiguous server reply.
export const NS = 'rewind-silicon-based'
export const MODES = ['both', 'conversation']
export const restoresFiles = mode => mode === 'both'

// A preview describes the forward diff. Confirmation describes its inverse.
export function fileImpact(files) {
  const counts = { add: 0, modify: 0, delete: 0, skipped: 0, restored: 0 }
  for (const file of files) {
    if (file.conflict) counts.skipped++
    else { counts[file.kind]++; counts.restored++ }
  }
  return counts
}

export function validPreview(value, role) {
  return value?.role === role && typeof value.text === 'string'
    && typeof value.token === 'string' && !!value.token
    && Number.isSafeInteger(value.turns) && value.turns >= 0
    && (value.untrackedFiles === undefined || Array.isArray(value.untrackedFiles) && value.untrackedFiles.every(path => typeof path === 'string'))
    && Array.isArray(value.files) && value.files.every(file =>
      typeof file?.path === 'string' && ['add', 'modify', 'delete'].includes(file.kind)
      && Number.isSafeInteger(file.added) && file.added >= 0 && Number.isSafeInteger(file.removed) && file.removed >= 0
      && typeof file.conflict === 'boolean' && typeof file.diff === 'string')
    && (value.jobs === undefined || Array.isArray(value.jobs) && value.jobs.every(job =>
      typeof job?.id === 'string' && typeof job.label === 'string'))
    && ['canRewind', 'hasAttachments', 'incomplete'].every(key => typeof value[key] === 'boolean')
}

export function unavailable(mode, preview, settings, draft) {
  if (!MODES.includes(mode) || !settings.enabled || !settings.showButton) return 'disabled'
  if (!preview.canRewind) return 'cannotRewind'
  if (draft.blocked) return 'draft'
  if (restoresFiles(mode)) {
    if (!settings.trackFiles || preview.incomplete) return 'incomplete'
    if (!preview.files.length) return 'noFiles'
    if (preview.files.every(file => file.conflict)) return 'allConflicts'
  }
}

export function applyBody(request, choice, settings) {
  const { sessionId, messageId, preview, draft } = request
  const { mode, skipConflicts } = choice
  if (unavailable(mode, preview, settings, draft)) return null
  const body = { action: 'apply', sessionId, messageId, mode, token: preview.token }
  if (restoresFiles(mode) && preview.files.some(file => file.conflict)) {
    if (skipConflicts !== true) return null
    body.skipConflicts = true
  }
  return body
}

async function bounded(operation, milliseconds, controller) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Error('timeout'))
      controller?.abort()
    }, milliseconds)
  })
  try { return await Promise.race([operation, timeout]) }
  finally { clearTimeout(timer) }
}

function post(body, controller) {
  const limit = body.action === 'preview' ? 30_000 : 120_000
  const operation = fetch(`api/${NS}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-rewind': '1' },
    body: JSON.stringify(body), signal: controller.signal,
  }).then(async response => {
    const data = await response.json()
    if (response.ok !== data?.ok || typeof data.ok !== 'boolean') throw Error('invalid response')
    return data
  })
  return bounded(operation, limit, controller)
}

const refresh = ctx => bounded(ctx.sessions.refresh(), 8000)

function readDraft(ctx, id) {
  const binding = ctx.sessions.binding(id)
  if (!binding || binding.sessionId !== id) throw Error('missing binding')
  const input = ctx.conversation.input.for(binding.ctx)
  const state = input.state.getSnapshot()
  return {
    binding, input, text: state.draft, rev: state.draftRev,
    blocked: state.phase !== 'plain' || state.attachmentIds.length > 0 || state.occurrences.length > 0,
  }
}

function unchanged(draft) {
  const state = draft.input.state.getSnapshot()
  return state.draftRev === draft.rev && state.draft === draft.text && state.phase === 'plain'
    && !state.attachmentIds.length && !state.occurrences.length
}

const showing = (ctx, id) => ctx.sessions.retainInfo(id).getSnapshot().retainedBy.mainView > 0

// Only IDs travel between windows. Never move a peer's draft on a broadcast,
// and never follow a redirect unless the host catalog corroborates it.
export function connectWindows(ctx, onReplaced) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(NS)
  let disposed = false
  channel.onmessage = async ({ data }) => {
    const { from, to } = data ?? {}
    if (typeof from !== 'string' || !from || typeof to !== 'string' || !to || from === to) return
    try {
      await refresh(ctx)
      if (disposed) return
      const { ids } = ctx.sessions.list.getSnapshot()
      if (ids.includes(from) || !ids.includes(to)) return
      onReplaced(from)
      if (showing(ctx, from)) ctx.uiWorkspace.openSession(to)
    } catch { /* Another window's successful operation must never be retried. */ }
  }
  return {
    send: (from, to) => channel.postMessage({ from, to }),
    close() { disposed = true; channel.close() },
  }
}

// The Host has already committed at this point. Failures here can only offer
// recovery of unsent text or a refresh, never replay of the destructive request.
export async function finish(ctx, request, result, settings, windows) {
  const { sessionId: from, draft, preview } = request
  const to = result.sessionId
  // The original message wins over an existing draft. Only fall back to carrying
  // the draft when there is nothing to refill, so unsent text is never dropped
  // without a replacement. The dialog warns before a draft is overwritten.
  const prompt = (settings.refill && preview.role === 'user' && result.draft) || draft.text || ''
  const notices = result.notice === 'cleanup' ? ['cleanup'] : []
  let recovery = prompt
  // If an existing draft is overwritten and the fill later fails, keep the draft
  // recoverable too — the old session is already permanently gone.
  if (draft.text && prompt && draft.text !== prompt) recovery = `${prompt}\n\n${draft.text}`
  try {
    await refresh(ctx)
  } catch { notices.push('refreshFailed') }
  try {
    if (!to || typeof to !== 'string') throw Error('missing replacement')
    if (from !== to) {
      windows?.send(from, to)
      // A pre-existing catalog read can settle after the write but lack its new row.
      if (!notices.includes('refreshFailed') && !ctx.sessions.list.getSnapshot().ids.includes(to)) await refresh(ctx)
      if (!ctx.sessions.list.getSnapshot().ids.includes(to)) throw Error('not listed')
      ctx.uiWorkspace.openSession(to)
    }
    if (!showing(ctx, to)) throw Error('navigation superseded')
    const target = readDraft(ctx, to)
    if (prompt && target.text !== prompt) {
      const status = ctx.conversation.input.requestDraftInitialization(target.binding, { prompt, whenDraftExists: 'replace' })
      if (status !== 'applied') return { notices: [...notices, 'fillBlocked'], recovery }
    }
    recovery = ''
    if (from !== to && draft.text && unchanged(draft) && ctx.sessions.binding(from) === draft.binding) {
      draft.input.setDraft('')
      request.inputActions.persistDraft()
    }
    return { notices, focus: () => {
      if (showing(ctx, to) && ctx.sessions.binding(to) === target.binding) target.input.focus()
    } }
  } catch {
    return { notices: [...notices, 'switchFailed'], recovery }
  }
}

export function createFlow(ctx, preferences) {
  let state = null
  let timer, controller, windows
  const listeners = new Set()
  const publish = value => {
    state = value
    for (const notify of listeners) notify()
  }
  const fail = code => publish({ phase: 'failed', code: code === 'cleanup' ? 'cleanupFailed' : code })
  function dismiss() {
    if (state?.phase === 'applying') return
    controller?.abort()
    clearTimeout(timer)
    const focus = state?.focus
    publish(null)
    if (focus && !state) requestAnimationFrame(() => { if (!state) focus() })
  }
  return {
    get: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    start() {
      windows = connectWindows(ctx, from => {
        if (state?.sessionId === from && state.phase !== 'applying') fail('stale')
      })
      return () => {
        clearTimeout(timer)
        windows?.close()
        controller?.abort()
        state = null
        listeners.clear()
      }
    },
    dismiss,
    async open({ sessionId, messageId, role, inputActions }) {
      if (state?.phase === 'toast') {
        clearTimeout(timer)
        publish(null)
      }
      if (state || !sessionId || !messageId) return
      const request = { phase: 'loading', sessionId, messageId, role, inputActions }
      publish(request)
      controller = new AbortController()
      try {
        const result = await post({ action: 'preview', sessionId, messageId }, controller)
        if (state !== request) return
        if (!result.ok) return fail(result.code)
        if (!validPreview(result.preview, role)) return fail('invalid')
        publish({ ...request, phase: 'ready', preview: result.preview, draft: readDraft(ctx, sessionId) })
      } catch { if (state === request) fail('previewFailed') }
    },
    async apply(request, choice) {
      if (request !== state || request?.phase !== 'ready') return
      const settings = preferences.getSnapshot()
      const body = applyBody(request, choice, settings)
      if (!body) return
      const { sessionId, draft } = request
      if (ctx.sessions.binding(sessionId) !== draft.binding || draft.binding.session.getSnapshot().removed) return fail('stale')
      if (!unchanged(draft)) return fail('draft')
      const applying = { ...request, phase: 'applying' }
      publish(applying)
      try {
        const result = await post(body, controller)
        if (state !== applying) return
        if (!result.ok) return fail(result.code)
        const done = await finish(ctx, request, result, settings, windows)
        if (state !== applying) return
        const impact = restoresFiles(body.mode) ? fileImpact(request.preview.files) : undefined
        const phase = done.notices.length ? 'notice' : 'toast'
        publish({ ...done, phase, impact })
        if (phase === 'toast') {
          if (done.focus) requestAnimationFrame(() => { if (state?.focus === done.focus) done.focus() })
          timer = setTimeout(() => publish(null), 3000)
        }
      } catch { if (state === applying) fail('unconfirmed') }
    },
  }
}
