import React from 'react'
import { ModelPicker } from '../../../shared/model-picker/ModelPicker.js'
import { createModelDirectory } from '../../../shared/model-catalog.js'

const h = React.createElement

const PICKER_LABELS = {
  title: 'modelTitle', search: 'modelSearch', saving: 'modelSaving', empty: 'modelEmpty',
  noResults: 'modelNoResults', reasoning: 'modelReasoning', loading: 'modelLoading',
  retry: 'modelRetry', providerFailure: 'modelProviderFailure', failed: 'modelFailed',
  inUse: 'modelInUse', select: 'modelChoose', providerAccount: 'modelProviderAccount',
  providerDefault: 'modelProviderDefault', all: 'modelAll', resize: 'modelResize',
}

export function ModelChoice({
  label, hintId, value, onChange, disabled, catalog, t,
  useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery,
}) {
  const valueRef = React.useRef(value)
  valueRef.current = value
  const onChangeRef = React.useRef(onChange)
  onChangeRef.current = onChange
  const directoryRef = React.useRef(null)
  if (!directoryRef.current) {
    directoryRef.current = createModelDirectory(catalog, {
      readValue: () => valueRef.current,
      onChange: next => onChangeRef.current(next),
      errorText: () => t('modelLoadFailed'),
    })
  }
  const directory = directoryRef.current
  React.useEffect(() => { void catalog.load() }, [catalog])
  const translate = React.useMemo(() => key => t(PICKER_LABELS[key] ?? 'modelTitle'), [t])
  return h('div', { className: 'sbc-model-field' },
    h(ModelPicker, {
      directory,
      load: directory.load,
      select: selection => selection === null ? directory.clear() : directory.select(selection),
      unsetLabel: t('modelFollow'),
      variant: 'setting',
      labelText: label,
      hintId,
      locked: disabled,
      t: translate,
      useDocumentPortal, useDocumentViewport, useMobile, useMediaQuery,
    }))
}
