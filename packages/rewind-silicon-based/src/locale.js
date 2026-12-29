// Only stable, known codes cross into UI copy. Never render a Host exception.
export const dictionaries = {
  zh: {
    action: '回溯到此处', close: '关闭', cancel: '取消', choose: '选择操作',
    loading: '正在检查回溯位置…', applying: '正在回溯…',
    both: '回溯对话和代码', conversation: '仅回溯对话',
    assistant: '保留这条回复',
    empty: '无文字内容',
    permanent: '永久删除 {count} 轮对话，无法撤销。',
    stopJobs: '将停止 {count} 个后台任务。',
    undoAdd: '删除新增文件 {count} 个', undoModify: '还原修改 {count} 个', undoDelete: '找回已删文件 {count} 个',
    skipped: '跳过 {count} 个冲突文件', separator: '，',
    attachments: '原消息的附件无法自动恢复，请先另存。',
    confirm: '确认回溯',
    changes: '检查点之后的文件变化（{count}）', add: '新增', modify: '修改', delete: '删除',
    conflict: '有冲突', skip: '跳过 {count} 个冲突文件，保留其当前内容',
    noDiff: '暂无文本差异', truncated: '仅展示部分差异', untracked: '命令行和外部修改不会恢复。',
    untrackedList: '未纳入检查点的文件', cleanupFailed: '清理失败。请先核对会话和文件状态。',
    recoveryPending: '上次回溯尚未恢复，本次回溯未执行。请关闭此窗口，重新打开预览以重试。',
    rewound: '已回溯对话', restored: '已恢复 {count} 个文件',
    failedTitle: '无法完成操作', recovery: '未填入的草稿，请复制保存',
    copy: '复制草稿', copied: '草稿已复制', copyFailed: '请手动复制已选中的草稿。',
    timedOut: '操作结果待确认',
    noFiles: '没有可恢复的文件。', incomplete: '缺少完整的文件检查点。',
    allConflicts: '所有文件都有冲突，无法安全恢复。', cannotRewind: '此处无法回溯对话。',
    draft: '草稿已变化或含附件、引用或命令，请先保存并清空草稿。',
    overwriteDraft: '将用原消息覆盖当前草稿，请先复制保存。',
    currentDraft: '当前草稿',
    busy: '会话仍在运行，请先结束当前任务。', stale: '会话已变化，请重新选择回溯位置。',
    unsupported: '当前会话不支持此操作。', 'not-found': '找不到这条消息。', unauthorized: '你没有权限执行此操作。',
    'files-stale': '文件已变化，请重新查看差异。', 'files-conflict': '文件有冲突，请重新查看差异。',
    'files-unavailable': '文件检查点不可用。', 'files-failed': '恢复文件失败，请检查工作区。',
    'files-rollback': '部分文件未能恢复，请先检查工作区。',
    disabled: '回溯已关闭。', cleanup: '对话已回溯，部分关联数据尚未清理。', invalid: '回溯信息无效，请重新选择消息。',
    fillBlocked: '未能填入原消息，请复制保存。',
    previewFailed: '无法获取回溯预览，请检查连接。', failed: '操作失败，请检查会话及工作区。',
    unconfirmed: '操作已取消或连接中断，未确认替换完成。请刷新会话列表核对：若原会话仍在，则未执行替换。',
    refreshFailed: '操作已完成。会话列表未同步，请刷新。', switchFailed: '回溯已完成。请从侧边栏重新打开会话。',
  },
  en: {
    action: 'Rewind to here', close: 'Close', cancel: 'Cancel', choose: 'Choose an action',
    loading: 'Checking this point…', applying: 'Rewinding…',
    both: 'Conversation and code', conversation: 'Conversation only',
    assistant: 'Keep this reply',
    empty: 'No text',
    permanent: 'Permanently delete {count} turns. This cannot be undone.', permanentOne: 'Permanently delete 1 turn. This cannot be undone.',
    stopJobs: 'Will also stop {count} background jobs.', stopJobsOne: 'Will also stop 1 background job.',
    undoAdd: 'Delete {count} new files', undoAddOne: 'Delete 1 new file',
    undoModify: 'Revert {count} modified files', undoModifyOne: 'Revert 1 modified file',
    undoDelete: 'Recover {count} deleted files', undoDeleteOne: 'Recover 1 deleted file',
    skipped: 'Skip {count} conflicts', skippedOne: 'Skip 1 conflict', separator: ' · ',
    attachments: 'Attachments cannot be restored automatically. Save them first.',
    confirm: 'Confirm rewind',
    changes: 'File changes since this point ({count})', add: 'Added', modify: 'Modified', delete: 'Deleted',
    conflict: 'Conflict', skip: 'Skip {count} conflicting files and keep their contents', skipOne: 'Skip 1 conflicting file and keep its contents',
    noDiff: 'No text diff available', truncated: 'Partial diff', untracked: 'Shell and external edits are excluded.',
    untrackedList: 'Files outside the checkpoint', cleanupFailed: 'Cleanup failed. Check your conversation and files before continuing.',
    recoveryPending: 'The previous rewind still needs recovery. This rewind did not run. Close this dialog and reopen the preview to retry.',
    rewound: 'Conversation rewound', restored: 'Restored {count} files', restoredOne: 'Restored 1 file',
    failedTitle: 'Couldn’t complete the action', recovery: 'Copy this unsaved draft before closing',
    copy: 'Copy draft', copied: 'Draft copied', copyFailed: 'Copy the selected draft manually.',
    timedOut: 'Result unconfirmed',
    noFiles: 'No files to restore.', incomplete: 'A complete file checkpoint is unavailable.',
    allConflicts: 'All files have conflicts. None can be safely restored.', cannotRewind: 'Conversation rewind is unavailable here.',
    draft: 'The draft changed or includes an attachment, reference or command. Save and clear it first.',
    overwriteDraft: 'The original message will replace your current draft. Copy it first to keep it.',
    currentDraft: 'Your current draft',
    busy: 'Finish the active task first.', stale: 'This session changed. Select a message again.',
    unsupported: 'This session does not support this action.', 'not-found': 'Message not found.', unauthorized: 'You do not have permission to do this.',
    'files-stale': 'Files changed. Review the diff again.', 'files-conflict': 'File conflicts detected. Review the diff again.',
    'files-unavailable': 'File checkpoints are unavailable.', 'files-failed': 'File restoration failed. Check your workspace.',
    'files-rollback': 'Some files could not be restored. Check your workspace before continuing.',
    disabled: 'Rewind is disabled.', cleanup: 'Conversation rewound. Some associated data still needs cleanup.', invalid: 'Invalid rewind details. Select a message again.',
    fillBlocked: 'Couldn’t fill in the original message. Copy it to keep it.',
    previewFailed: 'Preview unavailable. Check your connection.', failed: 'Action failed. Check your session and workspace.',
    unconfirmed: 'Cancelled or disconnected before confirmation. Refresh the session list: if the original session is still there, nothing was replaced.',
    refreshFailed: 'Action complete. Refresh the session list.', switchFailed: 'Rewind complete. Reopen the session from the sidebar.',
  },
}

for (const key of ['permanent', 'stopJobs', 'undoAdd', 'undoModify', 'undoDelete', 'restored', 'skip', 'skipped']) dictionaries.zh[`${key}One`] = dictionaries.zh[key]
export const counted = (t, key, count) => t(count === 1 ? `${key}One` : key, { count })

export function impactLabel(t, impact) {
  return [impact.add && counted(t, 'undoAdd', impact.add), impact.modify && counted(t, 'undoModify', impact.modify),
    impact.delete && counted(t, 'undoDelete', impact.delete)]
    .filter(Boolean).join(t('separator'))
}

export function successLabel(t, { impact }) {
  if (!impact) return t('rewound')
  return [t('rewound'), counted(t, 'restored', impact.restored),
    impact.skipped && counted(t, 'skipped', impact.skipped)].filter(Boolean).join(t('separator'))
}
