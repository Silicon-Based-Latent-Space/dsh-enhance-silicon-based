/**
 * Best-effort operating-system notifications through the tools every desktop
 * already has, matching how mainstream DSH notification plugins deliver them:
 * `osascript` on macOS, PowerShell toast on Windows, `notify-send` on Linux.
 * Nothing here imports Electron: a DSH Host plugin runs in the desktop host
 * child process, not in the Electron main process.
 */

import { execFile } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_NAME = 'DeepSeek Harness'
const DSH_BUNDLE_ID = 'com.deepseek.dsh'

/** Bundled custom chime used by the `silicon` sound option. */
const SILICON_SOUND = fileURLToPath(new URL('../assets/silicon-based.wav', import.meta.url))

/** Supported `播放提示音` choices, in display order. */
export const SOUND_MODES = ['off', 'system', 'silicon']

/** Normalize old booleans and unknown values to a supported sound mode. */
export function normalizeSound(value) {
  if (value === false) return 'off'
  if (value === true) return 'system'
  return SOUND_MODES.includes(value) ? value : 'system'
}

/**
 * Embed text in a PowerShell script as Base64 data. Quoting is not enough:
 * PowerShell also ends a single-quoted string at the typographic quotes
 * U+2018-U+201B, so notification text could otherwise run as a command.
 */
function psText(value) {
  const encoded = Buffer.from(String(value), 'utf8').toString('base64')
  return `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')))`
}

function escapeMarkup(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeXml(value) {
  return escapeMarkup(value)
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Turn one notice into a directly spawnable command. `system` asks the
 * platform for its normal notification sound; `off` and `silicon` stay silent
 * here because the bundled chime is played separately.
 * @param {NodeJS.Platform} platform - current or simulated OS.
 * @param {{ title: string, body: string, sound?: string | boolean }} notice
 * @returns {{ command: string, args: string[] } | null}
 */
export function buildNotificationCommand(platform, notice) {
  const title = String(notice.title ?? '')
  const body = String(notice.body ?? '')
  const sound = normalizeSound(notice.sound)

  if (platform === 'darwin') {
    const lines = [
      'on run argv',
      `display notification (item 2 of argv) with title (item 1 of argv)${sound === 'system' ? ' sound name "default"' : ''}`,
      'end run',
    ]
    return { command: '/usr/bin/osascript', args: ['-e', lines.join('\n'), title, body] }
  }

  if (platform === 'linux') {
    // The body, unlike the title, may carry markup on freedesktop servers.
    return {
      command: 'notify-send',
      args: ['--app-name', APP_NAME, '--urgency=normal', '--expire-time=10000', title, escapeMarkup(body)],
    }
  }

  if (platform === 'win32') {
    // PowerShell 5.1 is the only Windows PowerShell with the WinRT toast
    // projection. The well-known PowerShell AUMID avoids installing an
    // application identity just to raise a notification.
    const appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
    const xml = '<toast><visual><binding template="ToastGeneric">'
      + `<text>${escapeXml(title)}</text><text>${escapeXml(body)}</text>`
      + `</binding></visual>${sound === 'system' ? '' : '<audio silent="true"/>'}</toast>`
    const script = [
      '$ErrorActionPreference = "Stop"',
      '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
      '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null',
      `$appId = '${appId}'`,
      '$reg = "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\" + $appId',
      'if (-not (Test-Path -LiteralPath $reg)) {',
      '  New-Item -Path $reg -Force | Out-Null',
      '  New-ItemProperty -Path $reg -Name ShowInActionCenter -Value 1 -PropertyType DWORD -Force | Out-Null',
      '}',
      '$xml = New-Object Windows.Data.Xml.Dom.XmlDocument',
      `$xml.LoadXml(${psText(xml)})`,
      '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
      `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)`,
    ].join('\n')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    return { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded] }
  }

  return null
}

/**
 * Locate an optional terminal-notifier install. Only macOS uses it, and only
 * when present: without it the osascript backend keeps working.
 */
export function findTerminalNotifier(envPath = process.env.PATH ?? '') {
  const candidates = []
  const configured = process.env.TERMINAL_NOTIFIER
  if (typeof configured === 'string' && configured !== '') candidates.push(configured)
  for (const dir of String(envPath).split(delimiter)) {
    if (dir !== '') candidates.push(join(dir, 'terminal-notifier'))
  }
  candidates.push('/opt/homebrew/bin/terminal-notifier', '/usr/local/bin/terminal-notifier')
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // Try the next path.
    }
  }
  return null
}

/**
 * Build a terminal-notifier command. `-activate` returns to DSH when the
 * notification is clicked, unlike osascript notifications that macOS attributes
 * to Script Editor.
 */
export function buildTerminalNotifierCommand(command, notice) {
  const title = String(notice.title ?? '')
  const body = String(notice.body ?? '')
  const sound = normalizeSound(notice.sound)
  const args = ['-title', title, '-message', body, '-activate', DSH_BUNDLE_ID]
  if (sound === 'system') args.push('-sound', 'default')
  return { command, args }
}

/**
 * Build a best-effort command that plays the bundled Silicon-based chime.
 * The notification command stays silent for this mode, so sound failures never
 * affect whether the notification appears.
 */
export function buildSiliconSoundCommand(platform) {
  if (!existsSync(SILICON_SOUND)) return null
  if (platform === 'darwin') return { command: '/usr/bin/afplay', args: [SILICON_SOUND] }
  if (platform === 'linux') return { command: 'paplay', args: [SILICON_SOUND] }
  if (platform === 'win32') {
    const script = [
      '$ErrorActionPreference = "Stop"',
      `$player = New-Object System.Media.SoundPlayer ${psText(SILICON_SOUND)}`,
      '$player.PlaySync()',
    ].join('\n')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    return { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded] }
  }
  return null
}

/**
 * Build one notifier bound to the current platform. Failures are reported
 * once through the logger and otherwise swallowed: a missing notification
 * must never fail or delay an approval, a question, or an agent turn.
 */
export function createNotifier(options = {}) {
  const platform = options.platform ?? process.platform
  const run = options.execFile ?? execFile
  const logger = options.logger
  const notifierPath = platform === 'darwin'
    ? (options.notifierPath !== undefined ? options.notifierPath : findTerminalNotifier())
    : null
  let warned = false
  let soundWarned = false

  const invoke = ({ command, args }) => new Promise((resolve) => {
    let called = false
    const finish = (error) => {
      if (called) return
      called = true
      resolve({ ok: !error, error })
    }
    try {
      run(command, args, { windowsHide: true, timeout: 10_000 }, finish)
    } catch (error) {
      finish(error)
    }
  })

  return async function notify(notice) {
    let command
    try {
      command = buildNotificationCommand(platform, notice)
    } catch (error) {
      command = null
      if (!warned) {
        warned = true
        logger?.warn?.('notifications: could not build a system notification', error)
      }
    }
    if (!command) return Promise.resolve(false)

    if (normalizeSound(notice.sound) === 'silicon') {
      try {
        const sound = buildSiliconSoundCommand(platform)
        if (sound) {
          run(sound.command, sound.args, { windowsHide: true, timeout: 10_000 }, (error) => {
            if (!error || soundWarned) return
            soundWarned = true
            logger?.warn?.('notifications: could not play the Silicon-based sound', error)
          })
        }
      } catch (error) {
        if (!soundWarned) {
          soundWarned = true
          logger?.warn?.('notifications: could not play the Silicon-based sound', error)
        }
      }
    }

    if (platform === 'darwin' && notifierPath) {
      const first = await invoke(buildTerminalNotifierCommand(notifierPath, notice))
      if (first.ok) return true
      // terminal-notifier may still be waiting for its notification permission.
      // Keep the notification visible through the osascript fallback.
    }

    const result = await invoke(command)
    if (!result.ok && !warned) {
      warned = true
      logger?.warn?.(`notifications: ${command.command} could not show a notification`, result.error)
    }
    return result.ok
  }
}
