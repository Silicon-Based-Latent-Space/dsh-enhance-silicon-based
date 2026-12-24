import { createHostConfig } from '../../../shared/host-config.js'
import {
  applyHostPickerPreferences, getStoredRailWidth, onPickerUserChange, pickerPreferences,
} from '../../../shared/model-picker/preferences.js'

export { pickerPreferences, setShowModelIcons } from '../../../shared/model-picker/preferences.js'

const modelPickerHostConfig = createHostConfig({
  id: 'model-picker-silicon-based',
  defaults: { showModelIcons: true, railWidth: null },
  collect: () => ({
    showModelIcons: pickerPreferences.getSnapshot().showModelIcons,
    railWidth: getStoredRailWidth(),
  }),
  apply: applyHostPickerPreferences,
})

export function syncModelPickerHost() {
  return modelPickerHostConfig.sync().catch(() => undefined)
}

onPickerUserChange(() => { void syncModelPickerHost() })
