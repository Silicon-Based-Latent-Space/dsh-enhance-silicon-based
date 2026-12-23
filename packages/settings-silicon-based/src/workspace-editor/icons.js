import React from 'react'
import {
  IconCodeOutlineRegular,
  IconCordisPluginOutlineRegular,
  IconDatabaseOutlineRegular,
  IconFolderCloseRegular,
  IconGaugeOutlineRegular,
  IconGlobeOutlineRegular,
  IconHubOutlineRegular,
  IconLayersOutlineRegular,
  IconPersonalizationOutlineRegular,
  IconPlanOutlineRegular,
  IconShieldOutlineRegular,
  IconSkillOutlineRegular,
  IconSparkleRegular,
  IconTerminalOutlineRegular,
  IconWorkspaceTreeOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ICON_DEFS } from './icon-ids.js'

const COMPONENTS = {
  folder: IconFolderCloseRegular,
  code: IconCodeOutlineRegular,
  terminal: IconTerminalOutlineRegular,
  database: IconDatabaseOutlineRegular,
  globe: IconGlobeOutlineRegular,
  layers: IconLayersOutlineRegular,
  plan: IconPlanOutlineRegular,
  skill: IconSkillOutlineRegular,
  sparkle: IconSparkleRegular,
  gauge: IconGaugeOutlineRegular,
  hub: IconHubOutlineRegular,
  tree: IconWorkspaceTreeOutlineRegular,
  shield: IconShieldOutlineRegular,
  plugin: IconCordisPluginOutlineRegular,
  personalization: IconPersonalizationOutlineRegular,
}

export const ICON_CHOICES = Object.freeze(ICON_DEFS.map(def => ({ ...def, Icon: COMPONENTS[def.id] })))
