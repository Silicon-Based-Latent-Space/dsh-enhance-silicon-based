import React from 'react'
import { download } from './export.js'

// Keep focus on the invoking control during asynchronous clipboard/PNG work.
export function useActions(image, code) {
  const [status, setStatus] = React.useState('')
  const busy = status === 'saving' || status === 'busy'
  React.useEffect(() => {
    if (!status || busy) return
    const timer = setTimeout(() => setStatus(''), 3000)
    return () => clearTimeout(timer)
  }, [status, busy])
  async function perform(format) {
    if (busy) return
    setStatus(format === 'png' ? 'saving' : 'busy')
    try {
      if (format) await download(image, format)
      else await navigator.clipboard.writeText(code)
      setStatus(format ? 'started' : 'copied')
    } catch {
      setStatus(format ? 'downloadError' : 'copyError')
    }
  }
  return { perform, busy, status: status === 'busy' ? '' : status }
}
