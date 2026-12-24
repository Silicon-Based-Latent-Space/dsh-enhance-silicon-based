const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key)

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Upstream setFieldValue stores { value, componentType } entries in the field map
// (componentType is undefined for $variable-bound useStateField inputs). React
// elements and AST nodes never have a bare `value` field container shape.
function isFieldContainer(entry) {
  if (!isPlainRecord(entry) || !hasOwn(entry, 'value')) return false
  if ('$$typeof' in entry || entry.type === 'element' || typeof entry.k === 'string') return false
  return true
}

function formatFieldValue(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value.length > 0 ? value : null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    try {
      const text = JSON.stringify(value)
      return text ?? null
    } catch {
      return null
    }
  }
  return null
}

/**
 * Extract submitted OpenUI form fields into `field: value` lines for the
 * composer draft. Handles getFormPayload(formName)'s nested shape
 * `{ [formName]: { [field]: { value, componentType } } }`, single-level
 * `{ [field]: { value, componentType } }`, and full store snapshots (skipping
 * `$variable` bindings and non-field state entries).
 */
export function formatFormDraftFields(formState, formName) {
  if (!isPlainRecord(formState)) return []
  let scope = formState
  if (typeof formName === 'string' && formName.length > 0
    && isPlainRecord(formState[formName]) && !isFieldContainer(formState[formName])) {
    scope = formState[formName]
  }
  const lines = []
  for (const [name, entry] of Object.entries(scope)) {
    if (name.startsWith('$') || !isFieldContainer(entry)) continue
    const formatted = formatFieldValue(entry.value)
    if (formatted === null) continue
    lines.push(`${name}: ${formatted}`)
  }
  return lines
}
