import { effects } from './effects/registry.js'

function optionLabels(language) {
  return Object.fromEntries(effects.map(({ id, label }) => [`option.${id}`, label[language]]))
}

export const dictionaries = {
  en: {
    title: 'Atmosphere',
    holiday: 'Holiday atmosphere',
    holidayHint: 'Shown only from December 20 through 26.',
    description: 'Choose a background effect for the composer.',
    seasonal: 'Holiday atmosphere is showing. Your choice here returns on December 27.',
    reduced: 'Reduce Motion is on. All effects are paused.',
    label: 'Ambient effects',
    ...optionLabels('en'),
  },
  zh: {
    title: '氛围',
    holiday: '节日氛围',
    holidayHint: '仅在每年 12 月 20–26 日显示。',
    description: '选择输入框周围的效果。',
    seasonal: '节日氛围正在显示，此处选择将在 12 月 27 日恢复。',
    reduced: '系统已开启「减少动态效果」，所有氛围动效已暂停。',
    label: '环境氛围',
    ...optionLabels('zh'),
  },
}
