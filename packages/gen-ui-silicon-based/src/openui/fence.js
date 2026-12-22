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
import './controls.js'
import './renderers.js'

const h = React.createElement
const FALLBACK_LABELS = Object.freeze({
  openuiSource: 'View source', openuiView: 'View rendered', actionRejected: 'This action is not available',
  draftFilled: 'Added to the input. Edit it before sending.',
})

// Session-scoped source-view state shared by an OpenUI block and the
// assistant-actions button: an already-rendered reply keeps the button in its
// active state until the user asks to see the pre-layout source again.
const sourceViewKeys = new Set()
const sourceViewListeners = new Set()

function sourceViewKey(sessionId, code) {
  return `${sessionId}\u0000${code}`
}

export function subscribeOpenUiSourceView(listener) {
  sourceViewListeners.add(listener)
  return () => { sourceViewListeners.delete(listener) }
}

export function isOpenUiSourceView(sessionId, code) {
  return typeof sessionId === 'string' && sessionId.length > 0
    && sourceViewKeys.has(sourceViewKey(sessionId, code))
}

export function setOpenUiSourceView(sessionId, code, showSource) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return
  const key = sourceViewKey(sessionId, code)
  const shown = sourceViewKeys.has(key)
  if (shown === showSource) return
  if (showSource) sourceViewKeys.add(key)
  else sourceViewKeys.delete(key)
  for (const listener of [...sourceViewListeners]) listener()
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
  const externalSource = React.useSyncExternalStore(
    subscribeOpenUiSourceView,
    () => (sessionId === null ? false : isOpenUiSourceView(sessionId, props.code)),
    () => false)
  const [localSource, setLocalSource] = React.useState(false)
  const source = sessionId === null ? localSource : externalSource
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
    if (sessionId === null) setLocalSource((value) => !value)
    else setOpenUiSourceView(sessionId, props.code, !source)
  }
  return h('div', { className: 'sbo-shell' },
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
