/**
 * Runs the real DSH runtime integration tests that ordinary `npm test` skips
 * (they require Electron + the installed DSH runtime and permanently replace
 * session logs in isolated temporary directories).
 *
 * Environment overrides:
 *   DSH_APP_PATH      Path to DeepSeek Harness.app (macOS) or install root
 *   DSH_INSTALL_DIR   Direct path to the `dsh` package root inside the install
 *   ELECTRON          Direct path to the Electron executable
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function candidateAppDirs() {
  const list = []
  if (process.env.DSH_APP_PATH) list.push(process.env.DSH_APP_PATH)
  if (process.platform === 'darwin') {
    list.push('/Applications/DeepSeek Harness.app', path.join(process.env.HOME ?? '', 'Applications/DeepSeek Harness.app'))
  } else if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA
    if (local) list.push(path.join(local, 'Programs', 'DeepSeek Harness'))
  } else {
    list.push('/opt/DeepSeek Harness')
  }
  return list.filter(Boolean)
}

// Plain Node fs cannot stat inside an .asar archive (Electron patches fs at runtime).
function existsTarget(target) {
  const asarIndex = target.indexOf(`app.asar${path.sep}`)
  const fsTarget = asarIndex >= 0 ? target.slice(0, asarIndex + 'app.asar'.length) : target
  return Boolean(fsTarget) && fs.existsSync(fsTarget)
}

function resolveElectronAndInstallDir() {
  for (const app of candidateAppDirs()) {
    const electron = process.platform === 'win32'
      ? path.join(app, 'DeepSeek Harness.exe')
      : process.platform === 'darwin'
        ? path.join(app, 'Contents', 'MacOS', 'DeepSeek Harness')
        : path.join(app, 'deepseek-harness')
    const installDir = path.join(app, process.platform === 'darwin' ? 'Contents/Resources' : 'resources', 'app.asar', 'dsh')
    if (fs.existsSync(electron) && existsTarget(installDir)) return { electron, installDir }
  }
  const electron = process.env.ELECTRON ?? ''
  const installDir = process.env.DSH_INSTALL_DIR ?? ''
  return { electron, installDir }
}

const { electron, installDir } = resolveElectronAndInstallDir()
if (!electron || !installDir || !fs.existsSync(electron) || !existsTarget(installDir)) {
  console.error('未找到 DSH 桌面端 Electron 与 DSH 安装目录。请设置 DSH_APP_PATH（或 ELECTRON + DSH_INSTALL_DIR）后重试。')
  process.exit(2)
}

const extraArgs = process.argv.slice(2)
const files = extraArgs.length > 0
  ? extraArgs
  : [
      'scripts/rewind.test.mjs',
      'scripts/notifications.test.mjs',
      'scripts/subagents.test.mjs',
      'scripts/delete-session.test.mjs',
    ]

console.log(`Using Electron: ${electron}`)
console.log(`Using DSH_INSTALL_DIR: ${installDir}`)
console.log(`Running integration test files: ${files.join(', ')}`)

const result = spawnSync(electron, ['--test', ...files], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    DSH_INSTALL_DIR: installDir,
  },
})

if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
