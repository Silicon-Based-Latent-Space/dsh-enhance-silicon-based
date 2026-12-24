export function requireState(ok, code = 'stale') {
  if (!ok) throw Object.assign(new Error(code), { code })
}

function visible(event) {
  if (event.type === 'user/message' && event.data.source?.kind === 'user') return event.data
  if (event.type === 'assistant/message') return event.data.message
}

// Chat actions carry a durable message id, not an index in the paged view.
// A human message is rewound before admission. A reply keeps its containing
// step, including any tool calls and their results in that step.
export function locate(events, messageId) {
  const index = events.findIndex(e => visible(e)?.id === messageId)
  requireState(index >= 0 && !events.slice(index + 1).some(e => visible(e)?.id === messageId), 'not-found')
  const current = events[index]
  const message = visible(current)
  const human = current.type === 'user/message'
  const start = events.slice(0, index).findLastIndex(e => e.type === 'turn/start')
  const end = events.findIndex((e, i) => i > index && e.type === 'turn/end')
  requireState(start >= 0 && end >= 0 && events[start].data.turn === events[end].data.turn, 'unsupported')
  const step = events.slice(start, index).findLast(e => e.type === 'step/start')
  const laterStep = events.slice(index + 1, end).some(e => e.type === 'step/start')
  let atSeq = human ? start - 1 : end
  let partial = false
  if (human && events.slice(start, index).some(visible)) {
    // A message may have been steered into a later step, or batched with
    // another prompt. Never discard an earlier human message in the batch.
    const batched = step && events.slice(step.seq + 1, index).some(visible)
    atSeq = batched ? index - 1 : events.slice(start, index).findLast(e => e.type === 'step/end')?.seq
    requireState(atSeq > start, 'unsupported')
    partial = true
  } else if (!human && laterStep) {
    atSeq = events.slice(index, end).find(e => e.type === 'step/end')?.seq
    requireState(atSeq > index, 'unsupported')
    partial = true
  }
  const text = message.content.filter(part => part.type === 'text').map(part => part.text).join('\n')
  const turns = events.slice(atSeq + 1).filter(e => e.type === 'turn/end').length
  return { role: human ? 'user' : 'assistant', text, turns, atSeq, partial,
    hasAttachments: human && message.content.some(part => part.type === 'image' || part.type === 'file') }
}

// A queued prompt can be inserted several turns before its first user/message.
// Replay each splice in its original coordinate space and emit it in the
// filtered space, retaining event sequence numbers used by surface references.
function cleanQueue(seed) {
  const admitted = new Set(seed.filter(e => e.type === 'user/message').map(e => e.data.id))
  const queues = new Map([['next-turn', []], ['next-step', []]])
  for (const event of seed) {
    if (event.type !== 'agent/inbox/spliced') continue
    const { target, start, removedCount = 0, inserted } = event.data
    const queue = queues.get(target)
    requireState(queue && start >= 0 && start + removedCount <= queue.length, 'unsupported')
    const keep = message => admitted.has(message.id)
    const offset = queue.slice(0, start).filter(keep).length
    const removed = queue.splice(start, removedCount, ...inserted)
    seed[event.seq] = { ...event, data: { ...event.data, start: offset,
      removedCount: removed.filter(keep).length, inserted: inserted.filter(keep) } }
  }
  for (const queue of queues.values()) requireState(!queue.some(m => admitted.has(m.id)), 'unsupported')
}

export function retainedSeed(events, point, selection) {
  const seed = events.slice(0, point.atSeq + 1)
  const append = (type, data) => seed.push({ type, data, seq: seed.length, time: Date.now() })
  cleanQueue(seed)
  if (point.partial) {
    const step = seed.findLast(e => e.type === 'step/start' || e.type === 'step/end')
    requireState(step, 'unsupported')
    if (step.type === 'step/start') append('step/end', step.data)
    append('turn/end', { turn: step.data.turn, reason: { kind: 'interrupted' } })
  }
  // Preserve explicit preferences without pulling generated summaries or
  // references to retracted prompts into the new history.
  const title = events.findLast(e => e.type === 'session/title')
  if (title?.seq > point.atSeq && title.data.source?.kind === 'user') append('session/title', title.data)
  if (selection?.provider && selection.model) append('model/selection', { ...selection })
  return seed
}
