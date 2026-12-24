import { OPENUI_LIMITS } from './limits.js'

// Values longer than this are never handed to a pattern RegExp at runtime.
export const OPENUI_PATTERN_TARGET_MAX_CHARS = 1024

class PatternSyntaxError extends Error {}

function isDigit(char) {
  return char >= '0' && char <= '9'
}

// Lightweight recursive-descent parser for JavaScript regular expressions.
// Produces `{ branches }` on a group where each branch is a flat array of terms.
function parsePatternAst(pattern) {
  let pos = 0
  const peek = () => pattern[pos]
  const startsBraceQuantifier = () => /^\{\d+(?:,\d*)?\}/.exec(pattern.slice(pos))

  function parseQuantifier() {
    const char = peek()
    if (char === '*') { pos += 1; return { min: 0, max: Infinity } }
    if (char === '+') { pos += 1; return { min: 1, max: Infinity } }
    if (char === '?') { pos += 1; return { min: 0, max: 1 } }
    if (char === '{') {
      const match = startsBraceQuantifier()
      if (!match) return null
      const inner = match[0].slice(1, -1)
      const [minText, maxText] = inner.split(',')
      const min = Number(minText)
      const max = maxText === undefined ? min : maxText === '' ? Infinity : Number(maxText)
      if (!Number.isSafeInteger(min) || (max !== Infinity && (!Number.isSafeInteger(max) || max < min))) {
        throw new PatternSyntaxError('invalid repetition bounds')
      }
      pos += match[0].length
      return { min, max }
    }
    return null
  }

  function parseAtom() {
    const char = pattern[pos]
    if (char === undefined) throw new PatternSyntaxError('unexpected end of pattern')
    if (char === '(') {
      pos += 1
      let lookaround = false
      if (pattern.startsWith('?:', pos)) pos += 2
      else if (pattern.startsWith('?=', pos) || pattern.startsWith('?!', pos)) { pos += 2; lookaround = true }
      else if (pattern.startsWith('?<=', pos) || pattern.startsWith('?<!', pos)) { pos += 3; lookaround = true }
      else if (peek() === '?') throw new PatternSyntaxError('unsupported group prefix')
      const branches = parseAlternation()
      if (peek() !== ')') throw new PatternSyntaxError('unclosed group')
      pos += 1
      return { type: 'group', branches, lookaround }
    }
    if (char === '[') {
      pos += 1
      while (pos < pattern.length) {
        if (pattern[pos] === '\\') {
          if (pos + 1 >= pattern.length) throw new PatternSyntaxError('trailing escape')
          pos += 2
          continue
        }
        if (pattern[pos] === ']') {
          pos += 1
          return { type: 'class' }
        }
        pos += 1
      }
      throw new PatternSyntaxError('unclosed character class')
    }
    if (char === '\\') {
      pos += 1
      if (pos >= pattern.length) throw new PatternSyntaxError('trailing escape')
      const escaped = pattern[pos]
      pos += 1
      if (isDigit(escaped) && escaped !== '0') return { type: 'backref' }
      if (escaped === 'k' && peek() === '<') return { type: 'backref' }
      return { type: 'escape' }
    }
    pos += 1
    if (char === '^' || char === '$') return { type: 'anchor' }
    if (char === '.') return { type: 'dot' }
    return { type: 'char' }
  }

  function parseTerm() {
    const atom = parseAtom()
    if (atom.type === 'anchor') {
      if (peek() === '*' || peek() === '+' || peek() === '?' || startsBraceQuantifier()) {
        throw new PatternSyntaxError('quantified anchor')
      }
      return atom
    }
    const quantifier = parseQuantifier()
    if (!quantifier) return atom
    if (peek() === '*' || peek() === '+' || peek() === '?' || startsBraceQuantifier()) {
      throw new PatternSyntaxError('stacked quantifiers')
    }
    return { type: 'quantifier', target: atom, min: quantifier.min, max: quantifier.max }
  }

  function parseSequence() {
    const terms = []
    while (pos < pattern.length && peek() !== ')' && peek() !== '|') terms.push(parseTerm())
    return terms
  }

  function parseAlternation() {
    const branches = [parseSequence()]
    while (peek() === '|') {
      pos += 1
      branches.push(parseSequence())
    }
    return branches
  }

  const branches = parseAlternation()
  if (pos !== pattern.length) throw new PatternSyntaxError('unmatched parenthesis')
  return branches
}

// True when the group body has multiple branches or any quantifier descendant.
function containsAlternationOrQuantifier(branches) {
  if (branches.length > 1) return true
  for (const terms of branches) {
    for (const term of terms) {
      const node = term.type === 'quantifier' ? term.target : term
      if (term.type === 'quantifier') return true
      if (node.type === 'group' && containsAlternationOrQuantifier(node.branches)) return true
    }
  }
  return false
}

function isSequenceSafe(terms) {
  for (const term of terms) {
    let node = term
    if (node.type === 'quantifier') {
      // Repeating quantifiers (*, +, {2,}) around a group containing branches or
      // nested quantifiers are the exponential-backtracking shape. A single `?`
      // adds at most one alternative path and is checked recursively inside.
      if (node.max !== 1 && node.target.type === 'group'
        && containsAlternationOrQuantifier(node.target.branches)) return false
      node = node.target
    }
    if (node.type === 'backref') return false
    if (node.type === 'group') {
      for (const branch of node.branches) if (!isSequenceSafe(branch)) return false
    }
  }
  return true
}

/**
 * Deterministic ReDoS guard for form `rules.pattern`:
 * - bounded length (OPENUI_LIMITS.rulesPatternChars), valid JS RegExp syntax, no backreferences;
 * - a quantified group (`*`, `+`, `?`, `{...}`) must not contain an alternation (`|`) or a
 *   nested quantifier anywhere inside it (rejects `(a|aa)+`, `(a?)+`, `(a+)+`, `((?:a|b)c)+`);
 * - character-class quantifiers (`[...]+`) and unquantified groups (`^(https?)://`) are unaffected.
 */
export function isSafePattern(pattern) {
  if (typeof pattern !== 'string' || pattern.length > OPENUI_LIMITS.rulesPatternChars) return false
  let branches
  try {
    branches = parsePatternAst(pattern)
    new RegExp(pattern)
  } catch {
    return false
  }
  return branches.every(isSequenceSafe)
}
