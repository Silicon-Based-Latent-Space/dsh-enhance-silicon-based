import { capConversationContext, compactPartialBuffer, parsePartialOptimizerOutput } from '../host/prompt.js'
import { NS } from './locale.js'

const ROUTE = `api/${NS}/optimize`
export const DIRECTIONS = ['default', 'concise', 'detailed', 'structured']

const INITIAL = { open: false, status: 'idle', error: null, result: null, live: null, last: null, applied: null, direction: 'default' }

/**
 * Split one draft into its optional leading slash command and the body to optimize.
 * A claimed command chip carries its own token; otherwise a typed `/word ...` prefix is split by pattern.
 */
export function parseDraft(input) {
  const draft = typeof input?.draft === 'string' ? input.draft : ''
  const trimmed = draft.trim()
  if (!trimmed) {
    return { draft, empty: true, commandOnly: false, body: '', prefix: undefined, commandToken: undefined, bodyOffset: draft.length }
  }
  const claimToken = typeof input?.claim?.token === 'string' ? input.claim.token : undefined
  let prefix
  let commandToken
  let rest
  if (claimToken && trimmed.startsWith(claimToken.trimEnd())) {
    commandToken = claimToken
    prefix = claimToken.trimEnd()
    rest = trimmed.slice(prefix.length).trim()
  } else {
    const match = /^(\/[A-Za-z][\w-]*)(?:\s+([\s\S]+))?$/.exec(trimmed)
    if (match) {
      prefix = match[1]
      rest = (match[2] ?? '').trim()
    } else {
      rest = trimmed
    }
  }
  if (prefix !== undefined && rest === '') {
    return { draft, empty: false, commandOnly: true, body: '', prefix, commandToken, bodyOffset: draft.length }
  }
  const start = draft.indexOf(rest, prefix ? prefix.length : 0)
  return { draft, empty: false, commandOnly: false, body: rest, prefix, commandToken, bodyOffset: start < 0 ? 0 : start }
}

/** Reference chips inside the optimized body, re-based to body-relative offsets. */
export function captureReferences(input, bodyOffset, bodyLength) {
  const list = []
  for (const occurrence of input?.occurrences ?? []) {
    if (!occurrence || !Number.isInteger(occurrence.offset) || !Number.isInteger(occurrence.length)) continue
    const start = occurrence.offset - bodyOffset
    const end = start + occurrence.length
    if (start < 0 || end > bodyLength) continue
    list.push({
      source: String(occurrence.source ?? ''),
      ref: String(occurrence.ref ?? ''),
      label: String(occurrence.label ?? ''),
      ...(occurrence.appearance !== undefined ? { appearance: String(occurrence.appearance) } : {}),
      clipboardText: String(occurrence.clipboardText ?? ''),
      ...(occurrence.invalid === true ? { invalid: true } : {}),
      offset: start,
      length: occurrence.length,
    })
  }
  return list.sort((a, b) => a.offset - b.offset)
}

/** Editor-independent snapshot of one input state, accepted by InputActions.setDraft to keep chips and the command chip. */
export function draftSnapshot(input) {
  const text = typeof input?.draft === 'string' ? input.draft : ''
  const references = []
  for (const occurrence of input?.occurrences ?? []) {
    if (!occurrence || !Number.isInteger(occurrence.offset) || !Number.isInteger(occurrence.length)) continue
    references.push({
      source: String(occurrence.source ?? ''),
      ref: String(occurrence.ref ?? ''),
      label: String(occurrence.label ?? ''),
      ...(occurrence.appearance !== undefined ? { appearance: String(occurrence.appearance) } : {}),
      clipboardText: String(occurrence.clipboardText ?? ''),
      ...(occurrence.invalid === true ? { invalid: true } : {}),
      offset: occurrence.offset,
      length: occurrence.length,
    })
  }
  references.sort((a, b) => a.offset - b.offset)
  const command = typeof input?.claim?.token === 'string' && input.claim.token ? { token: input.claim.token } : undefined
  return { text, references, ...(command ? { command } : {}) }
}

function snapshotInput(input) {
  const snapshot = draftSnapshot(input)
  return {
    draft: snapshot.text,
    claim: snapshot.command,
    occurrences: snapshot.references.map(reference => ({ ...reference, occurrenceId: 0 })),
  }
}

/**
 * Decide whether the result panel should close because the message was sent.
 * Signals: a submit phase (sending/submitting), an emptied draft, the session starting to run, or the queue growing.
 * While loading, nothing closes the panel; cancelling is explicit (Esc).
 */
export function shouldAutoClose(input) {
  if (!input.open || input.status === 'loading') return false
  return (
    input.phase === 'sending' ||
    input.phase === 'submitting' ||
    !input.draft.trim() ||
    (!input.prevRunning && input.running) ||
    input.queued > input.prevQueued
  )
}

function flattenText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .map(block => (block && typeof block === 'object' && block.type === 'text' ? String(block.text ?? '') : ''))
    .filter(Boolean)
    .join('\n')
    .trim()
}

/** Most recent 4 user messages + 4 assistant replies in original order, then fitted to the shared budget. */
function sampleContextTurns(turns) {
  const users = turns.map((turn, index) => ({ turn, index })).filter(x => x.turn.role === 'user').slice(-4)
  const assistants = turns.map((turn, index) => ({ turn, index })).filter(x => x.turn.role === 'assistant').slice(-4)
  const merged = [...users, ...assistants].sort((a, b) => a.index - b.index).map(x => x.turn)
  return capConversationContext(merged)
}

/**
 * Extract conversation context from the session event window: human user messages
 * (source.kind === 'user') and assistant replies (assistant/message).
 */
export function extractContextTurns(entries) {
  const turns = []
  for (const entry of entries ?? []) {
    const event = entry?.event
    if (!event || typeof event !== 'object') continue
    if (event.type === 'user/message') {
      if (event.data?.source?.kind !== 'user') continue
      const text = flattenText(event.data.content)
      if (text) turns.push({ role: 'user', text })
    } else if (event.type === 'assistant/message') {
      const text = flattenText(event.data?.message?.content)
      if (text) turns.push({ role: 'assistant', text })
    }
  }
  return sampleContextTurns(turns)
}

/**
 * Build the replacement for the composer draft.
 * When the draft still equals the optimized one, the payload is a DraftSnapshot (text + reference chips + command chip)
 * accepted by the runtime's setDraft, so @ references and the command chip survive the replacement.
 * If the user edited the draft meanwhile, fall back to plain text (keeping a currently claimed command).
 */
export function buildReplacePayload(last, result, currentInput) {
  const optimized = typeof result?.optimized === 'string' ? result.optimized : ''
  const fresh = draftSnapshot(currentInput)
  if (!last) return { payload: optimized, text: optimized, backup: fresh }
  if (fresh.text !== last.draft) {
    const parsed = parseDraft(currentInput)
    if (parsed.prefix) {
      const text = `${parsed.prefix} ${optimized}`
      return {
        payload: parsed.commandToken ? { text, references: [], command: { token: parsed.commandToken } } : text,
        text,
        backup: fresh,
      }
    }
    return { payload: optimized, text: optimized, backup: fresh }
  }
  const text = last.prefix ? `${last.prefix} ${optimized}` : optimized
  const shift = last.prefix ? last.prefix.length + 1 : 0
  const references = (Array.isArray(result?.references) ? result.references : [])
    .filter(reference => reference && Number.isInteger(reference.offset) && Number.isInteger(reference.length) && reference.length > 0)
    .map(reference => ({ ...reference, offset: reference.offset + shift }))
  const needsSnapshot = references.length > 0 || Boolean(last.commandToken)
  return {
    payload: needsSnapshot
      ? { text, references, ...(last.commandToken ? { command: { token: last.commandToken } } : {}) }
      : text,
    text,
    backup: last.backup ?? fresh,
  }
}

export function createOptimizerController(ctx, settings, t) {
  let state = INITIAL
  const listeners = new Set()
  let abort = null
  let liveRaw = ''
  let frozenAnalysis = ''
  let frozenOptimized = ''
  let liveTimer = null

  const clearLiveTimer = () => {
    if (liveTimer) {
      clearTimeout(liveTimer)
      liveTimer = null
    }
  }

  const set = patch => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }

  async function optimize(input, sessionId, override = {}) {
    const values = settings.values()
    const direction = DIRECTIONS.includes(override.direction)
      ? override.direction
      : DIRECTIONS.includes(values.direction) ? values.direction : 'default'
    const parsed = parseDraft(input)
    if (parsed.empty || state.status === 'loading') return
    const snapshot = snapshotInput(input)
    if (parsed.commandOnly) {
      set({
        open: true, status: 'error', error: t('errorCommandOnly'), live: null, result: null,
        last: { input: snapshot, sessionId, direction, body: '', draft: parsed.draft, prefix: parsed.prefix, commandToken: parsed.commandToken, backup: draftSnapshot(input) },
        applied: null, direction,
      })
      return
    }
    // Lightweight memory chain: carry the previous result when the draft changed since then.
    const previous = state.result && state.result.wellFormed && state.last?.sessionId === sessionId &&
      state.last.body !== parsed.body && values.includeContext !== false
      ? state.result.optimized
      : undefined
    const references = captureReferences(input, parsed.bodyOffset, parsed.body.length)
    abort?.abort()
    clearLiveTimer()
    liveRaw = ''
    frozenAnalysis = ''
    frozenOptimized = ''
    const controller = new AbortController()
    abort = controller
    const watchdogMs = Math.max(1000, ((Number(values.timeoutSeconds) || 120) + 5) * 1000)
    let clientTimedOut = false
    const watchdog = setTimeout(() => {
      clientTimedOut = true
      controller.abort()
    }, watchdogMs)
    const failTimeout = () => {
      clearLiveTimer()
      const seconds = Math.round(watchdogMs / 1000)
      set({ status: 'error', live: null, error: t('errorTimeout', { seconds }) })
    }
    const startedAt = Date.now()
    set({
      open: true, status: 'loading', error: null, result: null, live: { analysis: '', optimized: '' },
      last: {
        input: snapshot, sessionId, direction, body: parsed.body, draft: parsed.draft,
        prefix: parsed.prefix, commandToken: parsed.commandToken, backup: draftSnapshot(input),
      },
      applied: null, direction,
    })
    try {
      const [selection, context] = await Promise.all([
        (async () => {
          if (String(values.model ?? '').trim()) return undefined
          try {
            const directoryState = await ctx.modelDirectories.directoryFor(sessionId).load()
            const current = directoryState?.current
            if (current?.provider && current.model) {
              return { provider: current.provider, model: current.model, reasoningEffort: current.reasoningEffort }
            }
            console.warn(`[${NS}] 会话没有可用的模型选择,改用 Host 回退:`, directoryState?.error ?? current)
          } catch (cause) {
            console.warn(`[${NS}] 会话模型查询失败,改用 Host 回退:`, cause)
          }
          return undefined
        })(),
        (async () => {
          if (values.includeContext === false) return undefined
          try {
            const entries = ctx.sessions?.binding?.(sessionId)?.eventSource?.getSnapshot?.()?.entries
            if (entries?.length) {
              const turns = extractContextTurns(entries)
              if (turns.length) return turns
            }
          } catch (cause) {
            console.warn(`[${NS}] 读取会话事件窗口失败,按无上下文优化:`, cause)
          }
          return undefined
        })(),
      ])
      const resp = await fetch(ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: parsed.body,
          sessionId,
          provider: selection?.provider,
          model: selection?.model,
          reasoningEffort: selection?.reasoningEffort,
          context,
          previous,
          direction,
          references,
        }),
        signal: controller.signal,
      })
      if (!resp.ok || !(resp.headers.get('content-type') ?? '').includes('text/event-stream')) {
        const data = await resp.json().catch(() => null)
        if (!controller.signal.aborted) {
          set({ status: 'error', live: null, error: String(data?.error ?? `请求失败(HTTP ${resp.status})`) })
        }
        return
      }
      const reader = resp.body?.getReader()
      if (!reader) throw new Error('当前环境不支持流式响应')
      const decoder = new TextDecoder()
      let buffer = ''
      let terminal = false
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let sep
        while ((sep = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, sep)
          buffer = buffer.slice(sep + 2)
          const line = frame.split('\n').find(l => l.startsWith('data:'))
          if (!line) continue
          let event
          try {
            event = JSON.parse(line.slice(5).trim())
          } catch {
            console.warn(`[${NS}] 跳过无法解析的 SSE 帧:`, line.slice(0, 120))
            continue
          }
          if (event.type === 'delta') {
            liveRaw += String(event.text ?? '')
            if (!liveTimer) {
              liveTimer = setTimeout(() => {
                liveTimer = null
                if (state.status === 'loading' && abort === controller) {
                  const compacted = compactPartialBuffer(liveRaw)
                  if (compacted.compacted !== null) {
                    if (compacted.analysis) frozenAnalysis = compacted.analysis
                    if (compacted.optimized) frozenOptimized = compacted.optimized
                    liveRaw = compacted.compacted
                  }
                  const partial = parsePartialOptimizerOutput(liveRaw)
                  const live = { analysis: partial.analysis || frozenAnalysis, optimized: partial.optimized || frozenOptimized }
                  // Fast mode tolerates models that skip the markers: preview the raw stream until a marker forms.
                  if (values.mode === 'fast' && !live.analysis && !live.optimized && liveRaw.trim() && !liveRaw.includes('<<<')) {
                    live.optimized = liveRaw.trim()
                  }
                  set({ live })
                }
              }, 50)
            }
          } else if (event.type === 'done') {
            terminal = true
            clearLiveTimer()
            set({
              status: 'done',
              live: null,
              result: {
                analysis: String(event.analysis ?? ''),
                optimized: String(event.optimized ?? ''),
                wellFormed: event.wellFormed !== false,
                truncated: event.truncated === true,
                provider: String(event.provider ?? ''),
                model: String(event.model ?? ''),
                fallbackUsed: event.fallbackUsed === true,
                fallbackReason: typeof event.fallbackReason === 'string' && event.fallbackReason ? event.fallbackReason : undefined,
                durationMs: Date.now() - startedAt,
                references: Array.isArray(event.references) ? event.references : [],
                protectedLost: event.protectedLost === true,
              },
            })
          } else if (event.type === 'error') {
            terminal = true
            clearLiveTimer()
            set({ status: 'error', live: null, error: String(event.error ?? '未知错误') })
          }
        }
      }
      if (!terminal) {
        if (!controller.signal.aborted) {
          clearLiveTimer()
          set({ status: 'error', live: null, error: '连接中断:响应流提前结束' })
        } else if (clientTimedOut && abort === controller) {
          failTimeout()
        }
      }
    } catch (cause) {
      if (controller.signal.aborted) {
        if (clientTimedOut && abort === controller) failTimeout()
        return
      }
      set({ status: 'error', live: null, error: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      clearTimeout(watchdog)
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => state,
    optimize,
    retry() {
      if (state.last) void optimize(state.last.input, state.last.sessionId, { direction: state.direction })
    },
    changeDirection(direction) {
      if (!DIRECTIONS.includes(direction) || state.status === 'loading' || direction === state.direction) return
      if (!state.last) {
        set({ direction })
        return
      }
      void optimize(state.last.input, state.last.sessionId, { direction })
    },
    markApplied(applied) {
      set({ applied })
    },
    clearApplied() {
      if (state.applied) set({ applied: null })
    },
    close() {
      abort?.abort()
      abort = null
      clearLiveTimer()
      set({ ...INITIAL })
    },
    cancel() {
      if (state.status !== 'loading') return
      abort?.abort()
      abort = null
      clearLiveTimer()
      set({ status: 'cancelled' })
    },
  }
}
