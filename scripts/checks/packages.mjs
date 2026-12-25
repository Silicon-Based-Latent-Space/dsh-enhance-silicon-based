/**
 * Checks the repository-level contract of the standalone plugin packages.
 * Run: node scripts/checks/packages.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const failures = []
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail === undefined ? '' : ` — ${detail}`}`)
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${condition ? '' : `  (${detail})`}`)
}

const expected = [
  {
    dir: 'subagents-silicon-based', name: 'subagents-silicon-based',
    zh: '[硅基]更好的子智能体', en: '[Silicon-based] Better subagents',
    // ui-primitives is the official shared control base (like react), not another
    // feature's code; requiring it is the sanctioned way to reuse official controls.
    forbidden: ['ctx.sessions', 'ctx.conversation'],
  },
  {
    dir: 'prompt-optimizer-silicon-based', name: 'prompt-optimizer-silicon-based',
    zh: '[硅基]提示词优化', en: '[Silicon-based] Prompt optimizer',
    // The shared model picker is the sanctioned cross-plugin component.
    forbidden: ['ComposerEffects', 'DeleteSession'],
  },
  {
    dir: 'wake-lock-silicon-based', name: 'wake-lock-silicon-based',
    zh: '[硅基]保持唤醒', en: '[Silicon-based] Keep awake',
    forbidden: ['ModelPicker', 'ComposerEffects', 'DeleteSession', 'PromptOptimizer'],
  },
  {
    dir: 'composer-predict-silicon-based', name: 'composer-predict-silicon-based',
    zh: '[硅基]输入预测', en: '[Silicon-based] Composer Predict',
    // The shared model picker is the sanctioned cross-plugin component; the
    // bundle check only forbids other feature plugins' private code.
    forbidden: ['ComposerEffects', 'DeleteSession'],
  },
  {
    dir: 'rewind-silicon-based', name: 'rewind-silicon-based',
    zh: '[硅基]回溯', en: '[Silicon-based] Rewind',
    forbidden: ['DeleteSession', 'ComposerEffects', 'ModelPicker', 'archiveSession('],
  },
  {
    dir: 'gen-ui-silicon-based',
    name: 'gen-ui-silicon-based',
    zh: '[硅基]生成式 UI',
    en: '[Silicon-based] Generative UI',
    forbidden: ['DeleteSession', 'ComposerEffects'],
  },
  {
    dir: 'settings-silicon-based',
    name: 'settings-silicon-based',
    zh: '[硅基]DSH 硅基配置',
    en: '[Silicon-based] DSH settings',
    // The settings model row deliberately reuses the picker component.
    forbidden: ['DeleteSession', 'ComposerEffects'],
  },
  {
    dir: 'delete-session-silicon-based',
    name: 'delete-session-silicon-based',
    zh: '[硅基]删除会话',
    en: '[Silicon-based] Delete session',
    forbidden: ['ModelPicker', 'ComposerEffects', 'SCE_NS', 'MODEL_NS', 'composer-effects-silicon-based', 'model-picker-silicon-based'],
  },
  {
    dir: 'model-picker-silicon-based',
    name: 'model-picker-silicon-based',
    zh: '[硅基]模型选择器',
    en: '[Silicon-based] Model picker',
    forbidden: ['DeleteSession', 'ComposerEffects', 'SCE_NS', 'delete-session-silicon-based', 'composer-effects-silicon-based'],
  },
  {
    dir: 'composer-effects-silicon-based',
    name: 'composer-effects-silicon-based',
    zh: '[硅基]氛围',
    en: '[Silicon-based] Atmosphere',
    forbidden: ['ModelPicker', 'DeleteSession', 'MODEL_NS', 'delete-session-silicon-based', 'model-picker-silicon-based'],
  },
  {
    dir: 'notifications-silicon-based',
    name: 'notifications-silicon-based',
    zh: '[硅基]系统通知',
    en: '[Silicon-based] System notifications',
    forbidden: ['ModelPicker', 'DeleteSession', 'ComposerEffects'],
  },
  {
    dir: 'workspace-relink-silicon-based',
    name: 'workspace-relink-silicon-based',
    zh: '[硅基]工作区重连',
    en: '[Silicon-based] Workspace relink',
    forbidden: ['DeleteSession', 'ComposerEffects', 'ModelPicker', 'delete-session-silicon-based', 'composer-effects-silicon-based', 'model-picker-silicon-based'],
  },
]

const rootManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
check('仓库根是私有 workspace，不再是 bundle',
  rootManifest.private === true && rootManifest.workspaces?.includes('packages/*') && rootManifest.dsh === undefined)
check('仓库根没有遗留单包入口', !fs.existsSync(path.join(ROOT, 'client.js')) && !fs.existsSync(path.join(ROOT, 'cordis.patch.yml')))

const actualDirs = fs.readdirSync(path.join(ROOT, 'packages'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
check('packages/ 与插件清单一致', JSON.stringify(actualDirs) === JSON.stringify(expected.map((pkg) => pkg.dir).sort()), JSON.stringify(actualDirs))

// Changing only the accessible title does not give a plugin its own artwork.
const artwork = svg => svg.replace(/<title\b[^>]*>[\s\S]*?<\/title>/g, '').trim()
const projectIcon = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8')
const iconOwners = new Map([[artwork(projectIcon), '项目总标']])

for (const pkg of expected) {
  const pkgRoot = path.join(ROOT, 'packages', pkg.dir)
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'))
  } catch (error) {
    check(`${pkg.dir} 有可读 package.json`, false, error.message)
    continue
  }
  console.log(`\n## ${pkg.name}`)
  check('package name 统一', manifest.name === pkg.name, manifest.name)
  check('版本为 1.14.0', manifest.version === '1.14.0', manifest.version)
  check('每个包都可以独立作为 bundle',
    manifest.dsh?.bundle?.patch === './cordis.patch.yml' && manifest.dsh?.client?.platform === 'web')
  check('根导出指向 Host、Client、locale 和 icon',
    manifest.exports?.['.'] === './index.js' && manifest.exports?.['./client'] === './client.js'
    && manifest.exports?.['./locale/*.json'] === './locale/*.json' && manifest.exports?.['./icon'] === './icon.svg')
  const settings = pkg.dir === 'settings-silicon-based'
  const rewind = pkg.dir === 'rewind-silicon-based'
  const subagents = pkg.dir === 'subagents-silicon-based'
  const notifications = pkg.dir === 'notifications-silicon-based'
  const settingsForm = settings || rewind || subagents || notifications
  const conversationless = settings || subagents || notifications
  const shellPanel = settings || subagents
  check('每个包只带自己需要的 client 依赖',
    manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-locale')
    && settingsForm === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-settings')
    && shellPanel === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-layout')
    && shellPanel === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-sidebar')
    && !conversationless === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-conversation')
    && (pkg.dir === 'gen-ui-silicon-based' || rewind) === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-chat')
    && (pkg.dir === 'model-picker-silicon-based') === manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-model-selection'))

  const pkgIcon = fs.readFileSync(path.join(pkgRoot, 'icon.svg'))
  const iconPath = path.resolve(pkgRoot, manifest.exports?.['./icon'] ?? '')
  const iconExt = path.extname(iconPath).toLowerCase()
  const iconSvg = pkgIcon.toString('utf8')
  const linkedIcon = [...iconSvg.matchAll(/\shref="([^"]*)"/g)]
    .map((match) => match[1])
    .filter((href) => href !== '' && !href.startsWith('#'))
  check('icon 满足 DSH 的图形限制',
    iconPath.startsWith(pkgRoot + path.sep) && fs.existsSync(iconPath)
    && ['.svg', '.png', '.jpg', '.jpeg', '.webp'].includes(iconExt)
    && pkgIcon.length <= 256 * 1024
    && (iconExt !== '.svg'
      || (/viewBox="[^"]+"/.test(iconSvg) && !/<script\b/i.test(iconSvg) && linkedIcon.length === 0)),
    `${iconExt} ${pkgIcon.length} bytes`)
  const drawing = artwork(iconSvg)
  check('插件使用独立图标', !iconOwners.has(drawing), iconOwners.get(drawing))
  iconOwners.set(drawing, pkg.name)

  const patch = fs.readFileSync(path.join(pkgRoot, 'cordis.patch.yml'), 'utf8')
  check('patch 只有一条指向包根的 Loader row',
    patch.split('- insert:').length === 2
    && patch.includes(`id: ${pkg.name}`)
    && patch.includes(`name: '${pkg.name}'`))

  const client = fs.readFileSync(path.join(pkgRoot, 'client.js'), 'utf8')
  const id = /window\.__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/.exec(client)?.[1]
  check('client 注册 id 等于包名', id === pkg.name, id)
  check('client 不再嵌套挂载其他功能', !client.includes('ctx.plugin('))
  check('client 不包含其他功能的代码',
    pkg.forbidden.every((token) => !client.includes(token)),
    pkg.forbidden.filter((token) => client.includes(token)).join(', '))

  for (const [locale, wanted] of [['zh', pkg.zh], ['en', pkg.en]]) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'locale', `${locale}.json`), 'utf8')).meta
      check(`${locale} 展示标题`, meta?.title === wanted, meta?.title)
      check(`${locale} 描述存在`, typeof meta?.description === 'string' && meta.description.length > 0)
    } catch (error) {
      check(`${locale} locale 可读`, false, error.message)
    }
  }

  try {
    const host = await import(pathToFileURL(path.join(pkgRoot, 'index.js')).href)
    check('Host 导出可挂载的 apply', typeof host.apply === 'function')
  } catch (error) {
    check('Host 可导入', false, error.message)
  }

  // Cross-plugin private source imports are forbidden. Shared source lives in
  // the root-level `shared/` source package; official controls live in ui-primitives.
  const sourceFiles = []
  const collectSource = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) collectSource(full)
      else if (entry.name.endsWith('.js')) sourceFiles.push(full)
    }
  }
  collectSource(path.join(pkgRoot, 'src'))
  collectSource(path.join(pkgRoot, 'host'))
  sourceFiles.push(path.join(pkgRoot, 'index.js'))
  const crossImports = []
  for (const file of sourceFiles) {
    const code = fs.readFileSync(file, 'utf8')
    for (const match of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const spec = match[1]
      if (!spec.startsWith('.')) continue
      const resolved = path.resolve(path.dirname(file), spec)
      const rel = path.relative(path.join(ROOT, 'packages'), resolved)
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue
      const ownerPkg = rel.split(path.sep)[0]
      if (ownerPkg !== pkg.dir) {
        crossImports.push(`${path.relative(ROOT, file)} -> ${spec}`)
      }
    }
  }
  check('不导入其他插件包的私有源码（共享代码走 shared/）', crossImports.length === 0, crossImports.join('; '))
}

console.log('')
if (failures.length === 0) {
  console.log('全部通过')
  process.exit(0)
}
console.log(`${failures.length} 项失败:`)
for (const failure of failures) console.log('  - ' + failure)
process.exit(1)
