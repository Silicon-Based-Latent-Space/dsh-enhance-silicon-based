/* [硅基]工作区重连 — workspace-relink-silicon-based client half.
 *
 * The Host half detects a moved folder while validating a session's original
 * working directory and leaves short notices on its reports route. This half
 * polls those notices while the page is visible and shows each one through the
 * official Toast primitive. There is no custom control or stylesheet.
 */

import React from 'react'
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { DICTIONARIES, NS, noticeHold, noticeText } from './locale.js'

const REPORTS_ROUTE = 'api/workspace-relink-silicon-based/reports'
const ACK_ROUTE = 'api/workspace-relink-silicon-based/ack'
const POLL_MS = 2500
const KNOWN_OUTCOMES = new Set(['migrated', 'ambiguous', 'not-found', 'failed'])

const h = React.createElement

async function acknowledge(id) {
  try {
    await fetch(ACK_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-workspace-relink': '1' },
      body: JSON.stringify({ ids: [id] }),
    })
  } catch {
    // The report stays pending on the Host; a later page load may show it again.
  }
}

function isValidReport(item) {
  return item !== null && typeof item === 'object' &&
    typeof item.id === 'string' && KNOWN_OUTCOMES.has(item.outcome) &&
    typeof item.from === 'string'
}

export default {
  inject: ['slots', 'locale'],
  apply(ctx) {
    ctx.effect(
      () => ctx.locale.register(NS, DICTIONARIES),
      'workspace-relink-silicon-based: dictionaries',
    )
    const t = ctx.locale.bind(NS)

    ctx.slots.inject('shell.overlay', () =>
      ctx.slots.register(
        { name: 'shell.overlay', id: `${NS}-notices`, locale: NS, order: 88 },
        function WorkspaceRelinkNotices() {
          const [queue, setQueue] = React.useState([])
          const seen = React.useRef(null)
          if (seen.current === null) seen.current = new Set()

          React.useEffect(() => {
            let stopped = false
            const pull = async () => {
              try {
                const response = await fetch(REPORTS_ROUTE, { cache: 'no-store' })
                if (!response.ok) return
                const payload = await response.json()
                if (stopped || payload?.ok !== true || !Array.isArray(payload.items)) return
                const fresh = []
                for (const item of payload.items) {
                  if (!isValidReport(item) || seen.current.has(item.id)) continue
                  seen.current.add(item.id)
                  fresh.push(item)
                }
                if (fresh.length > 0) setQueue(current => [...current, ...fresh])
              } catch {
                // The Host may be reloading; the next poll retries.
              }
            }
            void pull()
            const timer = setInterval(() => {
              if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void pull()
            }, POLL_MS)
            return () => {
              stopped = true
              clearInterval(timer)
            }
          }, [])

          const current = queue[0]
          if (current === undefined) return null
          const finish = () => {
            setQueue(items => items.slice(1))
            void acknowledge(current.id)
          }
          return h(Toast, {
            key: current.id,
            text: noticeText(t, current),
            tone: current.outcome === 'migrated' ? 'success' : undefined,
            holdMs: noticeHold(current),
            onDone: finish,
          })
        },
      ),
    )
  },
}
