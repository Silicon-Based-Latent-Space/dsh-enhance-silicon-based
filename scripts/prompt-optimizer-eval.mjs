#!/usr/bin/env node
/**
 * prompt-optimizer 质量评测：确定性打分 + 命令行入口。
 *
 *   node scripts/prompt-optimizer-eval.mjs list
 *   node scripts/prompt-optimizer-eval.mjs dump > eval-input.json
 *   node scripts/prompt-optimizer-eval.mjs score results.json
 *
 * results.json 接受 [{ "id": "...", "output": "..." }]，也接受
 * { "<id>": "<output>", ... } 或 { "<id>": { "output": "..." }, ... }。
 * 这些只是可判定的代理指标，不能替代真实模型的人工抽检。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SYSTEM_PROMPT } from '../packages/prompt-optimizer-silicon-based/host/optimizer.js'
import { EVAL_CASES } from './prompt-optimizer-eval-cases.mjs'

export { EVAL_CASES }

const PREAMBLE = /^(?:好的|当然|以下是|以下为|这是(?:优化|改写)后的|Here(?:'s|’s| is)\b|Sure\b|Certainly\b|Optimized prompt\b)/i
const LEAKS = ['你是提示词改写助手', '<examples>', '<rewrite>']
const PLACEHOLDER = /\[[^\]\n]{1,80}\]|\{\{[^}\n]{1,80}\}\}|请(?:先)?(?:提供|补充|粘贴|告诉|发送|附上)|待(?:翻译|补充|填写)/

/** 去掉空白和常见标点后，以字符二元组的 Dice 系数衡量两段文本的相似度。 */
export function similarity(left, right) {
  const clean = value => value.toLowerCase()
    .replace(/[\s，。！？、；：,.!?;:「」『』“”‘’"'`*_#>—–…（）()[\]{}]/g, '')
  const a = clean(left)
  const b = clean(right)
  if (a === b) return 1
  if (!a.length || !b.length) return 0
  const grams = value => {
    const counts = new Map()
    for (let index = 0; index < value.length - 1; index++) {
      const gram = value.slice(index, index + 2)
      counts.set(gram, (counts.get(gram) ?? 0) + 1)
    }
    return counts
  }
  const leftGrams = grams(a)
  const rightGrams = grams(b)
  let common = 0
  let total = 0
  for (const [gram, count] of leftGrams) {
    total += count
    common += Math.min(count, rightGrams.get(gram) ?? 0)
  }
  for (const count of rightGrams.values()) total += count
  if (total === 0) return 0
  return (2 * common) / total
}

function cjkShare(text) {
  const cjk = (text.match(/[\u2e80-\u9fff\uac00-\ud7af]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  return cjk + latin === 0 ? 0 : cjk / (cjk + latin)
}

export function scoreCase(testCase, rawOutput) {
  const checks = []
  const add = (name, pass, detail) => checks.push({ name, pass: Boolean(pass), ...(detail ? { detail } : {}) })
  const output = typeof rawOutput === 'string' ? rawOutput.trim() : ''
  const draft = testCase.draft

  add('non-empty', output.length > 0)
  if (!output) return { id: testCase.id, category: testCase.category, passed: false, checks }

  add('no-preamble', !PREAMBLE.test(output))
  const outerFence = /^```[^\n]*\n[\s\S]*\n```$/.test(output)
    && (output.match(/^```/gm) ?? []).length === 2
    && !draft.trim().startsWith('```')
  add('no-outer-fence', !outerFence)

  if (testCase.language === 'zh') {
    const share = cjkShare(output)
    add('language', share >= 0.15, `CJK share ${share.toFixed(2)} < 0.15`)
  } else if (testCase.language === 'en') {
    const share = cjkShare(output)
    add('language', share <= 0.05, `CJK share ${share.toFixed(2)} > 0.05`)
  }

  const cap = draft.length * 4 + 2000
  add('length-cap', output.length <= cap, `${output.length} > ${cap}`)
  const ratio = output.length / Math.max(1, draft.length)
  if (testCase.minLengthRatio !== undefined) {
    add('min-length', ratio >= testCase.minLengthRatio, `ratio ${ratio.toFixed(2)} < ${testCase.minLengthRatio}`)
  }
  if (testCase.maxLengthRatio !== undefined) {
    add('max-length', ratio <= testCase.maxLengthRatio, `ratio ${ratio.toFixed(2)} > ${testCase.maxLengthRatio}`)
  }

  if (testCase.similarityMin !== undefined) {
    const value = similarity(draft, output)
    add('similarity', value >= testCase.similarityMin, `${value.toFixed(2)} < ${testCase.similarityMin}`)
  }

  if (testCase.preserve?.length) {
    const missing = testCase.preserve.filter(part => !output.includes(part))
    add('preserve', missing.length === 0, `missing ${JSON.stringify(missing)}`)
  }

  if (testCase.mustMention?.length) {
    const lower = output.toLowerCase()
    const missing = testCase.mustMention.filter(term => !lower.includes(term.toLowerCase()))
    add('must-mention', missing.length === 0, `missing ${JSON.stringify(missing)}`)
  }

  if (testCase.expectPlaceholder) {
    add('placeholder', PLACEHOLDER.test(output), 'no placeholder or request for the missing input')
  }

  const forbidden = [...LEAKS, ...(testCase.mustNotContain ?? [])]
  const found = forbidden.filter(part => output.includes(part))
  add('must-not-contain', found.length === 0, `found ${JSON.stringify(found)}`)

  return { id: testCase.id, category: testCase.category, passed: checks.every(check => check.pass), checks }
}

export function scoreAll(rawResults) {
  const byId = new Map()
  if (Array.isArray(rawResults)) {
    for (const item of rawResults) {
      if (item && typeof item.id === 'string') byId.set(item.id, item.output ?? item.text)
    }
  } else if (rawResults && typeof rawResults === 'object') {
    for (const [id, value] of Object.entries(rawResults)) {
      byId.set(id, typeof value === 'string' ? value : value?.output ?? value?.text)
    }
  }
  const results = EVAL_CASES.map(testCase => {
    if (!byId.has(testCase.id)) {
      return {
        id: testCase.id, category: testCase.category, passed: false,
        checks: [{ name: 'result', pass: false, detail: 'missing result' }],
      }
    }
    return scoreCase(testCase, byId.get(testCase.id))
  })
  const known = new Set(EVAL_CASES.map(testCase => testCase.id))
  const unknown = [...byId.keys()].filter(id => !known.has(id))
  return { results, unknown }
}

function usage() {
  return [
    'Usage:',
    '  node scripts/prompt-optimizer-eval.mjs list',
    '  node scripts/prompt-optimizer-eval.mjs dump > eval-input.json',
    '  node scripts/prompt-optimizer-eval.mjs score <results.json>',
  ].join('\n')
}

function main(argv) {
  const [command, file] = argv
  if (command === 'list') {
    const categories = new Map()
    for (const testCase of EVAL_CASES) categories.set(testCase.category, (categories.get(testCase.category) ?? 0) + 1)
    for (const [category, count] of categories) console.log(`${category}\t${count}`)
    console.log(`total\t${EVAL_CASES.length}`)
    return 0
  }
  if (command === 'dump') {
    const cases = EVAL_CASES.map(({ id, category, draft }) => ({ id, category, draft }))
    console.log(JSON.stringify({ systemPrompt: SYSTEM_PROMPT, cases }, null, 2))
    return 0
  }
  if (command === 'score' && file) {
    const { results, unknown } = scoreAll(JSON.parse(readFileSync(file, 'utf8')))
    for (const result of results) {
      console.log(`${result.passed ? '✓' : '✗'} ${result.id}`)
      for (const check of result.checks) {
        if (!check.pass) console.log(`    ${check.name}: ${check.detail ?? 'failed'}`)
      }
    }
    if (unknown.length) console.log(`unknown ids: ${unknown.join(', ')}`)
    const passed = results.filter(result => result.passed).length
    console.log(`\n${passed}/${results.length} passed`)
    return passed === results.length && unknown.length === 0 ? 0 : 1
  }
  console.error(usage())
  return 2
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2))
}
