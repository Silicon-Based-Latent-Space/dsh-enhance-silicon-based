/** Account first, official second, then catalog order (matches the host). */
function providerRank(id) {
  return id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2
}
export function orderedGroups(groups) {
  return groups.slice().sort((left, right) => providerRank(left.id) - providerRank(right.id))
}

/* Search follows the shipped @deepseek-ai/dsh-util-text-search rules, so
 * this picker matches the /model popup:
 *   - the query splits into whitespace-separated terms and EVERY term must
 *     match some key of the model;
 *   - a fuzzy key (name, id) matches as a substring, or as a subsequence
 *     whose FIRST character sits at a word start (after a separator, at a
 *     camel-case hump, or in an unspaced script). That is what keeps
 *     "ds" from matching "MiniMax-M3.1-Flash · MiniMax Code": the "d" of
 *     "Code" is not at a word start.
 *   - a substring key (description) matches only as a contiguous string.
 *   - ranking: fuzzy prefix, then fuzzy substring, then a fuzzy
 *     subsequence (tighter alignment first), then a substring-key hit.
 */
const WORD_CHAR = /[\p{L}\p{N}]/u
const UPPER = /\p{Lu}/u
const LOWER = /\p{Ll}/u
const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u
const DIACRITIC = /[\u0300-\u036f]/gu
const STROKED = { 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'ı': 'i', 'ħ': 'h', 'ŧ': 't' }
const STROKED_CHAR = /[øłđðıħŧ]/gu

/** Width-, diacritic- and stroke-insensitive form that keeps case. */
function stripText(value) {
  return value
    .normalize('NFKD')
    .replace(DIACRITIC, '')
    .normalize('NFKC')
    .replace(STROKED_CHAR, (char) => STROKED[char] ?? char)
}
const foldText = (value) => stripText(value).toLowerCase()

/** The code point starting at UTF-16 offset `index`. */
function codePointAt(text, index) {
  return String.fromCodePoint(text.codePointAt(index))
}
/** The code point ending just before UTF-16 offset `index`. */
function codePointBefore(text, index) {
  const low = text.charCodeAt(index - 1)
  const start = low >= 0xdc00 && low <= 0xdfff && index >= 2 ? index - 2 : index - 1
  return codePointAt(text, start)
}
/** Whether the code point at `index` starts a word. */
function isWordStart(text, index) {
  if (index === 0) return true
  const char = codePointAt(text, index)
  const previous = codePointBefore(text, index)
  return !WORD_CHAR.test(previous) || UNSPACED.test(char) || (UPPER.test(char) && LOWER.test(previous))
}

/** One fuzzy key: its folded text plus the offsets that start a word. */
function prepareKey(value) {
  const stripped = stripText(value)
  const starts = []
  let index = 0
  for (const char of stripped) {
    if (isWordStart(stripped, index)) starts.push(index)
    index += char.length
  }
  return { folded: stripped.toLowerCase(), starts }
}

/** Whether every character of `term` occurs in `text` in order. */
function inOrder(term, text) {
  let at = 0
  for (const char of term) {
    at = text.indexOf(char, at)
    if (at === -1) return false
    at += char.length
  }
  return true
}

/**
 * The tightest word-start subsequence of `key` that matches `term`.
 * @returns the alignment score in (0, 1], or undefined when no match starts at a word start.
 */
function fuzzyNameScore(term, key) {
  if (!inOrder(term, key.folded)) return undefined
  let best
  for (const start of key.starts) {
    if (key.folded[start] !== term[0]) continue
    let matched = 0
    let last = start
    for (let index = start; index < key.folded.length && matched < term.length; index += 1) {
      if (key.folded[index] === term[matched]) {
        matched += 1
        last = index
      }
    }
    if (matched < term.length) continue
    const span = last - start + 1
    const score = Math.max(0, 1 - (span - term.length) / Math.max(span, term.length))
    if (best === undefined || score > best) best = score
  }
  return best
}

/** Tier bases: a fuzzy subsequence hit adds its alignment score in [0, 1]. */
const FUZZY_PREFIX = 4
const FUZZY_SUBSTRING = 3
const FUZZY_SUBSEQUENCE = 2
const SUBSTRING = 1

/** The best score of one term over one model's keys, or undefined. */
function termScore(term, fuzzy, substring) {
  let best
  const take = (score) => { if (best === undefined || score > best) best = score }
  for (const key of fuzzy) {
    const at = key.folded.indexOf(term)
    if (at === 0) take(FUZZY_PREFIX)
    else if (at > 0) take(FUZZY_SUBSTRING)
    else {
      const score = fuzzyNameScore(term, key)
      if (score !== undefined) take(FUZZY_SUBSEQUENCE + Math.min(score, 0.99))
    }
  }
  for (const text of substring) {
    if (text.includes(term)) take(SUBSTRING)
  }
  return best
}

/**
 * Rank one provider's models for a query, best first.
 * @param models - the provider's models in catalog order.
 * @param query - the user's search text.
 * @returns the matching models, ranked; the input order when the query is blank.
 */
export function rankModels(models, query) {
  const terms = query.trim().split(/\s+/u).map(foldText).filter((term) => term !== '')
  if (terms.length === 0) return models
  const ranked = []
  models.forEach((model, index) => {
    const fuzzy = []
    if (model.name) fuzzy.push(prepareKey(model.name))
    if (model.id && model.id !== model.name) fuzzy.push(prepareKey(model.id))
    const substring = model.description ? [foldText(model.description)] : []
    let score = 0
    let matchedAll = true
    for (const term of terms) {
      const hit = termScore(term, fuzzy, substring)
      if (hit === undefined) { matchedAll = false; break }
      score += hit
    }
    if (matchedAll) ranked.push({ model, score, index })
  })
  ranked.sort((left, right) => right.score - left.score || left.index - right.index)
  return ranked.map((entry) => entry.model)
}
