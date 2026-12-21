import { createHostConfig } from './host-config.js'
import { menuPreferences, applyMenuFromHost } from './preferences.js'
import { autoReviewPreferences, applyAutoReviewFromHost } from './auto-review-preferences.js'

// One file for the settings plugin's own registered preferences.
export const settingsHostConfig = createHostConfig({
  id: 'settings-silicon-based',
  defaults: { menu: true, skipAutoReviewConfirmation: false },
  collect: () => ({
    menu: menuPreferences.getSnapshot().menu,
    skipAutoReviewConfirmation: autoReviewPreferences.getSnapshot().skipAutoReviewConfirmation,
  }),
  apply: data => {
    applyMenuFromHost(data?.menu)
    applyAutoReviewFromHost(data?.skipAutoReviewConfirmation)
  },
})

export function syncSettingsHost() {
  settingsHostConfig.sync()
}