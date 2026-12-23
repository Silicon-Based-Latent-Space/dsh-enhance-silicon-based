import workerSource from './diagram.worker.js'

// One worker per plugin. Serializing work also bounds peak memory when DSH
// restores history with many diagrams. Drop the engine after a quiet period.
let worker, idle, cancelActive, sequence = 0, generation = 0
let queue = Promise.resolve()

function reset() {
  clearTimeout(idle)
  worker?.terminate()
  worker = undefined
}

function startWorker() {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  try {
    return new Worker(url, { name: 'Mermaid' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function run(code, dark, signal) {
  if (signal.aborted) return
  if (code.length > 50000) return { error: 'limit' }
  clearTimeout(idle)
  return new Promise(resolve => {
    const abort = () => finish(null, true)
    const timeout = setTimeout(() => finish({ error: 'timeout' }, true), 10000)
    function finish(result, stop = false) {
      cancelActive = undefined
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      if (worker) worker.onmessage = worker.onerror = null
      if (stop) reset()
      else idle = setTimeout(reset, 60000)
      resolve(result)
    }
    try {
      cancelActive = abort
      worker ??= startWorker()
      worker.onmessage = event => finish(event.data)
      worker.onerror = () => finish({ error: 'unavailable' }, true)
      signal.addEventListener('abort', abort, { once: true })
      worker.postMessage({ code, dark, id: `smm-${++sequence}` })
    } catch {
      finish({ error: 'unavailable' }, true)
    }
  })
}

export function draw(code, dark, signal) {
  const current = generation
  const task = queue.then(() => current === generation ? run(code, dark, signal) : undefined)
  queue = task.then(() => undefined, () => undefined)
  return task
}

export function disposeRenderer() {
  // Invalidate queued work as well as the active job on plugin disposal.
  generation++
  if (cancelActive) cancelActive()
  else reset()
}
