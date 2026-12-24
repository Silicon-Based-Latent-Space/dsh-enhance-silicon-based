import React from 'react'
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Renderer } from '@openuidev/react-lang'
import css from './openui.css'
import dataCss from './data.css'
import { openUiLibrary } from './library.js'
import { createOpenUiActionHandler } from './actions.js'
import { OpenUiThemeProvider } from './chart.js'
import { createOpenUiController } from './controller.js'
import { getOpenUiControls } from './components.js'
import { openUiInteractiveCss } from './interactive-renderers.js'
import {
  OPENUI_SOURCE_VIEW_LIMIT, createSourceViewRegistry, createSourceViewStore, openUiBlockSourceKey,
} from './source-view.js'
import './controls.js'
import './renderers.js'

const h = React.createElement
const FALLBACK_LABELS = Object.freeze({
  openuiSource: 'View source', openuiView: 'View rendered', actionRejected: 'This action is not available',
  draftFilled: 'Added to the input. Edit it before sending.',
})

// Bounded instance-scoped source-view state. A block's own toggle only writes its
// React.useId() key; LayoutAction resolves a reply's mounted instances via the
// registry. Cleared on plugin dispose from main.js.
export const openUiSourceViewStore = createSourceViewStore(OPENUI_SOURCE_VIEW_LIMIT)
const sourceViewRegistry = createSourceViewRegistry(openUiSourceViewStore, OPENUI_SOURCE_VIEW_LIMIT)

export const subscribeOpenUiSourceView = openUiSourceViewStore.subscribe
export const openUiSourceViewTargets = (sessionId, turn, codes, messageId) =>
  sourceViewRegistry.targetsForReply(sessionId, turn, codes, messageId)

export function clearOpenUiSourceView() {
  openUiSourceViewStore.clear()
  sourceViewRegistry.clearMounted()
}

export class OpenUiErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {}

  componentDidUpdate(prevProps) {
    if (this.state.failed && (prevProps.code !== this.props.code || prevProps.streaming !== this.props.streaming)) {
      this.setState({ failed: false })
    }
  }

  render() {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}

export function OpenUiBlock(props) {
  const controllerRef = React.useRef(null)
  if (!controllerRef.current) {
    controllerRef.current = createOpenUiController({
      code: props.code,
      streaming: Boolean(props.streaming),
    })
  }
  const controller = controllerRef.current
  const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  React.useEffect(() => {
    controller.update(props.code, Boolean(props.streaming))
  }, [controller, props.code, props.streaming])
  React.useEffect(() => () => controller.dispose(), [controller])
  const sessionId = typeof props.sessionId === 'string' && props.sessionId ? props.sessionId : null
  const instanceId = React.useId()
  const instanceKey = openUiBlockSourceKey(sessionId, instanceId)
  const shellRef = React.useRef(null)
  React.useEffect(() => () => openUiSourceViewStore.delete(instanceKey), [instanceKey])
  React.useEffect(() => {
    const node = shellRef.current
    const row = node && typeof node.closest === 'function' ? node.closest('[data-chat-turn]') : null
    const turn = row && typeof row.getAttribute === 'function' ? row.getAttribute('data-chat-turn') : null
    return sourceViewRegistry.track({ key: instanceKey, sessionId: sessionId ?? '', code: props.code, turn, node })
  }, [instanceKey, sessionId, props.code, snapshot.mode])
  const source = React.useSyncExternalStore(subscribeOpenUiSourceView, () => openUiSourceViewStore.get(instanceKey), () => false)
  const [draftToast, setDraftToast] = React.useState(0)
  const fillDraft = props.fillDraft
  const openUrl = props.openUrl
  const notify = props.notify
  const actionHandler = React.useMemo(() => createOpenUiActionHandler({
    // The host's info notice is a persistent bar next to the composer, so the
    // filled-draft confirmation is a self-dismissing toast instead.
    fillDraft: typeof fillDraft === 'function'
      ? (message, meta) => {
          if (fillDraft(message, meta) === false) return
          setDraftToast((seq) => seq + 1)
        }
      : null,
    openUrl: typeof openUrl === 'function' ? openUrl : null,
  }), [fillDraft, openUrl])

  if (snapshot.mode !== 'rendered' || !snapshot.code) return props.children

  const label = (key) => {
    const value = typeof props.t === 'function' ? props.t(key) : undefined
    return value && value !== key ? value : FALLBACK_LABELS[key] ?? key
  }
  const controls = getOpenUiControls()
  const Button = controls?.Button
  const onError = (errors) => {
    if (!Array.isArray(errors) || errors.length === 0) return
    if (errors.some((error) => error?.severity !== 'warning')) controller.fail('runtime')
  }
  const onAction = (event) => {
    const result = actionHandler.handle(event, { userInitiated: true })
    if (!result.ok && typeof notify === 'function') notify('error', label('actionRejected'))
  }
  const toggle = () => {
    openUiSourceViewStore.set(instanceKey, !source)
  }
  return h('div', { className: 'sbo-shell', ref: shellRef },
    h('style', null, css + openUiInteractiveCss + dataCss),
    source
      ? props.children
      : h('div', { className: 'sbo-render' },
        h(OpenUiThemeProvider, { useTheme: props.useTheme },
          h(Renderer, {
            response: snapshot.code,
            library: openUiLibrary,
            isStreaming: snapshot.isStreaming,
            onAction,
            onError,
            publishObservability: false,
          }))),
    ...(Toast && draftToast > 0 ? [h(Toast, {
      key: draftToast,
      text: label('draftFilled'),
      tone: 'success',
      onDone: () => setDraftToast(0),
    })] : []),
    Button && h('div', { className: 'sbo-toggle' }, h(Button, {
      variant: 'ghost',
      size: 'sm',
      'aria-pressed': source,
      onClick: toggle,
    }, label(source ? 'openuiView' : 'openuiSource'))))
}

export function OpenUiFence(props) {
  if (typeof props.code !== 'string' || !props.code.trim()) return props.children
  return h(OpenUiErrorBoundary, {
    code: props.code,
    streaming: Boolean(props.streaming),
    fallback: props.children,
  }, h(OpenUiBlock, props))
}
