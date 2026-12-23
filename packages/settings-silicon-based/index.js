/**
 * Host half of DSH 硅基配置 (settings-silicon-based).
 *
 * The page itself is browser UI. This Host half turns off the automatic
 * config editor for the profile and owns the unified preference persistence:
 * one JSON file per plugin under <DSH_HOME>/settings-silicon-based/. Feature
 * options that the DSH runtime consumes stay in each feature plugin's Config.
 *
 * @module settings-silicon-based
 */

import { createConfigStore, configRoute } from './host/store.js'
import { fontRoute } from './host/fonts.js'
import { installWorkspaceEditorHost } from './host/workspace-editor.js'

export const inject = ['connection']

export function apply(ctx) {
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })
  const store = createConfigStore()
  ctx.effect(() => () => store.dispose(), 'settings-silicon-based: config store')
  ctx.effect(() => ctx.connection.fetch.register(configRoute(store)), 'settings-silicon-based: config API')
  ctx.effect(() => ctx.connection.fetch.register(fontRoute()), 'settings-silicon-based: font API')
  ctx.provide('siliconConfigStore', store)
  installWorkspaceEditorHost(ctx, store)
}
