import { createHostConfig } from './host-config.js'
import { menuPreferences, applyMenuFromHost } from './preferences.js'
import { autoReviewPreferences, applyAutoReviewFromHost } from './auto-review-preferences.js'
import { fontStylePreferences, applyFontStyleFromHost } from './font-style.js'

// One file for the settings plugin's own registered preferences.
export const settingsHostConfig = createHostConfig({
  id: 'settings-silicon-based',
  defaults: { menu: true, skipAutoReviewConfirmation: false, fontStyle: 'default' },
  collect: () => ({
    menu: menuPreferences.getSnapshot().menu,
    skipAutoReviewConfirmation: autoReviewPreferences.getSnapshot().skipAutoReviewConfirmation,
    fontStyle: fontStylePreferences.getSnapshot(),
  }),
  apply: data => {
    applyMenuFromHost(data?.menu)
    applyAutoReviewFromHost(data?.skipAutoReviewConfirmation)
    applyFontStyleFromHost(data?.fontStyle)
  },
})

export function syncSettingsHost() {
  settingsHostConfig.sync()
}
