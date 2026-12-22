/**
 * Best-effort operating-system notifications through the tools every desktop
 * already has, matching how mainstream DSH notification plugins deliver them:
 * `osascript` on macOS, PowerShell toast on Windows, `notify-send` on Linux.
 * Nothing here imports Electron: a DSH Host plugin runs in the desktop host
 * child process, not in the Electron main process.
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const APP_NAME = 'DeepSeek Harness'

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

function psQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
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
    return {
      command: 'notify-send',
      args: ['--app-name', APP_NAME, '--urgency=normal', '--expire-time=10000', title, body],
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
      `$appId = ${psQuote(appId)}`,
      '$reg = "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\" + $appId',
      'if (-not (Test-Path -LiteralPath $reg)) {',
      '  New-Item -Path $reg -Force | Out-Null',
      '  New-ItemProperty -Path $reg -Name ShowInActionCenter -Value 1 -PropertyType DWORD -Force | Out-Null',
      '}',
      '$xml = New-Object Windows.Data.Xml.Dom.XmlDocument',
      `$xml.LoadXml(${psQuote(xml)})`,
      '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
      `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)`,
    ].join('\n')
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    return { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded] }
  }

  return null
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
      `$player = New-Object System.Media.SoundPlayer ${psQuote(SILICON_SOUND)}`,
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
  let warned = false
  let soundWarned = false

  return function notify(notice) {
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

    return new Promise((resolve) => {
      let called = false
      const finish = (ok, error) => {
        if (called) return
        called = true
        if (!ok && !warned) {
          warned = true
          logger?.warn?.(`notifications: ${command.command} could not show a notification`, error)
        }
        resolve(ok)
      }
      try {
        run(command.command, command.args, { windowsHide: true, timeout: 10_000 }, (error) => finish(!error, error))
      } catch (error) {
        finish(false, error)
      }
    })
  }
}
