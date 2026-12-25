export const NS = 'workspace-relink-silicon-based'

export const DICTIONARIES = {
  en: {
    separator: ', ',
    'notice.migrated': 'Found the moved folder at {to}. The original path was relinked, so your existing conversations can continue.',
    'notice.ambiguous': 'Several folders could be the moved {from}: {candidates}. Nothing was changed. Choose the right folder and migrate it manually.',
    'notice.not-found': 'The folder {from} is gone and no moved copy was found. Move it back or migrate the folder manually to continue.',
    'notice.failed': 'Found the folder at {to}, but could not relink it automatically ({reason}). Migrate the folder manually.',
    'notice.failedNoTarget': 'Could not check for the moved folder automatically ({reason}). Migrate the folder manually.',
    'reason.parent-missing': 'the old parent folder is missing',
    'reason.path-exists': 'something already uses the old path',
    'reason.link-failed': 'the system refused the directory link',
    'reason.invalid-target': 'the new folder could not be verified',
    'reason.search-failed': 'the folder search failed',
    'reason.unknown': 'unknown error',
  },
  zh: {
    separator: '、',
    'notice.migrated': '已找到移动后的文件夹：{to}。原路径已自动重连，原会话可以继续使用。',
    'notice.ambiguous': '有多个文件夹都可能是移动后的 {from}：{candidates}。未做任何修改，请确认后手动迁移。',
    'notice.not-found': '文件夹 {from} 已不存在，也没有找到移动后的位置。请把文件夹移回原处，或手动迁移后再继续。',
    'notice.failed': '已找到新位置 {to}，但无法自动重连（{reason}）。请手动迁移文件夹。',
    'notice.failedNoTarget': '无法自动查找移动后的文件夹（{reason}）。请手动迁移文件夹。',
    'reason.parent-missing': '原来的上级文件夹不存在',
    'reason.path-exists': '原路径已被占用',
    'reason.link-failed': '系统无法创建目录链接',
    'reason.invalid-target': '无法确认新文件夹',
    'reason.search-failed': '文件夹搜索失败',
    'reason.unknown': '未知错误',
  },
}

/**
 * Localize one host report. Kept free of React so Node tests can import it.
 * @param {(key: string, params?: Record<string, string>) => string} t
 * @param {{ outcome?: string, from?: string, to?: string, code?: string, candidates?: string[] }} item
 */
export function noticeText(t, item) {
  const from = typeof item?.from === 'string' ? item.from : ''
  switch (item?.outcome) {
    case 'migrated':
      return t('notice.migrated', { to: typeof item.to === 'string' ? item.to : '' })
    case 'ambiguous':
      return t('notice.ambiguous', {
        from,
        candidates: Array.isArray(item.candidates) ? item.candidates.join(t('separator')) : '',
      })
    case 'not-found':
      return t('notice.not-found', { from })
    case 'failed': {
      const reason = t(`reason.${item.code ?? 'unknown'}`)
      if (typeof item.to === 'string' && item.to !== '') return t('notice.failed', { to: item.to, reason })
      return t('notice.failedNoTarget', { reason })
    }
    default:
      return t('notice.not-found', { from })
  }
}

/** How long the Toast should stay at full opacity. */
export function noticeHold(item) {
  return item?.outcome === 'migrated' ? 9000 : 16000
}
