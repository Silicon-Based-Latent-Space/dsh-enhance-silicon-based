import { NS } from './locale.js'

export const DEFAULTS = {
  direction: 'default',
  language: 'zh',
  model: '',
  fallbackModel: '',
  mode: 'fast',
  reasoningEffort: 'lowest',
  maxTokens: 8192,
  timeoutSeconds: 120,
  temperature: 0.2,
  autoMaxTokens: true,
  includeContext: true,
}

// Keep in sync with the Host Config schema (host/settings.js).
export const CHOICE_FIELDS = {
  direction: ['default', 'concise', 'detailed', 'structured'],
  language: ['zh', 'en'],
  mode: ['fast', 'full'],
  reasoningEffort: ['lowest', 'session'],
  maxTokens: [4096, 8192, 16384, 32768],
  timeoutSeconds: [60, 120, 300, 600],
  temperature: [0, 0.2, 0.5, 1],
}
export const MODEL_FIELDS = ['model', 'fallbackModel']
// Menu ids cannot be empty, so the "no pinned model" states get sentinel ids.
export const MODEL_FOLLOW = 'follow'
export const MODEL_NONE = 'none'
const sentinelFor = field => (field === 'model' ? MODEL_FOLLOW : MODEL_NONE)
const BOOLEAN_FIELDS = ['autoMaxTokens', 'includeContext']

export function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const values = { ...DEFAULTS }
  for (const [field, allowed] of Object.entries(CHOICE_FIELDS)) {
    if (allowed.includes(source[field])) values[field] = source[field]
  }
  for (const field of MODEL_FIELDS) {
    if (typeof source[field] === 'string') values[field] = source[field]
  }
  for (const field of BOOLEAN_FIELDS) {
    if (typeof source[field] === 'boolean') values[field] = source[field]
  }
  return values
}

export function createSettings(ctx) {
  const form = ctx.configForms.get(NS)
  const t = ctx.locale.bind(NS)
  const listeners = new Set()
  const failures = new Set()
  let catalog = { status: 'idle', groups: [], error: null }
  let catalogVersion = 0
  let unsubscribeForm = null

  let cachedMenu = null
  let menuForm = null
  let menuVersion = -1
  let cachedValues = null
  let valuesForm = null
  let valuesRaw = null

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  function subscribe(listener) {
    listeners.add(listener)
    if (!unsubscribeForm) {
      const off = form?.subscribe?.(() => notify())
      unsubscribeForm = () => {
        try {
          off?.()
        } catch {
          // The form may already be disposed.
        }
      }
    }
    return () => {
      listeners.delete(listener)
      if (!listeners.size && unsubscribeForm) {
        unsubscribeForm()
        unsubscribeForm = null
      }
    }
  }

  function formSnapshot() {
    return form?.getSnapshot?.() ?? { status: 'loading' }
  }

  // Menu-shaped snapshot for the config page rows: every choice value is a string id.
  function menuSnapshot() {
    const raw = formSnapshot()
    if (raw !== menuForm || catalogVersion !== menuVersion) {
      menuForm = raw
      menuVersion = catalogVersion
      const stored = raw.status === 'ready' ? raw.value ?? {} : {}
      const next = {}
      for (const [field, allowed] of Object.entries(CHOICE_FIELDS)) {
        next[field] = allowed.some(option => String(option) === String(stored[field]))
          ? String(stored[field])
          : String(DEFAULTS[field])
      }
      for (const field of MODEL_FIELDS) {
        next[field] = typeof stored[field] === 'string' && stored[field] ? stored[field] : sentinelFor(field)
      }
      cachedMenu = next
    }
    return cachedMenu
  }

  // Normalized values for the optimizer controller; stable reference until the form changes.
  function values() {
    const raw = formSnapshot()
    if (raw !== valuesForm || raw.value !== valuesRaw) {
      valuesForm = raw
      valuesRaw = raw.value
      cachedValues = normalizeSettings(raw.status === 'ready' ? raw.value ?? {} : {})
    }
    return cachedValues
  }

  function modelOptions(field) {
    const sentinel = sentinelFor(field)
    const options = [{ id: sentinel, label: () => t(field === 'model' ? 'modelFollow' : 'modelNone') }]
    const seen = new Set([sentinel])
    for (const group of catalog.groups) {
      for (const model of group.models ?? []) {
        const id = `${group.id}/${model.id}`
        if (seen.has(id)) continue
        seen.add(id)
        const label = `${group.name ?? group.id} · ${model.name ?? model.id}`
        options.push({ id, label: () => label })
      }
    }
    const current = menuSnapshot()[field]
    if (current && !seen.has(current)) options.splice(1, 0, { id: current, label: () => current })
    return options
  }

  async function setField(field, id) {
    const current = form?.getSnapshot?.()
    if (!current || current.status !== 'ready' || current.writable === false) return
    let value
    if (MODEL_FIELDS.includes(field)) {
      value = id === sentinelFor(field) ? '' : String(id ?? '')
    } else {
      const allowed = CHOICE_FIELDS[field]
      if (!allowed) return
      value = allowed.includes(id) ? id : allowed.find(option => String(option) === id)
      if (value === undefined) return
    }
    let saved = false
    try {
      saved = await form.set(field, value)
    } catch {
      saved = false
    }
    if (saved) {
      if (failures.delete(field)) notify()
    } else if (!failures.has(field)) {
      failures.add(field)
      notify()
    }
  }

  async function loadCatalog() {
    if (catalog.status === 'loading' || catalog.status === 'ready') return
    catalog = { status: 'loading', groups: catalog.groups, error: null }
    catalogVersion += 1
    notify()
    try {
      const remote = ctx.get?.('remote') ?? ctx.remote
      const models = remote?.models
      if (typeof models?.catalog !== 'function') throw new Error('remote.models.catalog is unavailable')
      const result = await models.catalog()
      if (result?.ok === false) throw new Error(result.error?.message ?? result.error?.code ?? 'model catalog failed')
      const value = result?.ok === true ? result.value : result
      catalog = { status: 'ready', groups: Array.isArray(value?.groups) ? value.groups : [], error: null }
    } catch (error) {
      catalog = { status: 'error', groups: catalog.groups, error: error instanceof Error ? error.message : String(error) }
    }
    catalogVersion += 1
    notify()
  }

  const failureHint = field => () => (failures.has(field) ? t('saveFailed') : '')
  const modelHint = field => () => (
    failures.has(field) ? t('saveFailed')
      : catalog.status === 'error' ? t('modelCatalogError', { error: catalog.error ?? '' })
        : catalog.status === 'loading' ? t('modelCatalogLoading') : '')

  const literalOptions = values => values.map(value => ({ id: String(value), label: () => String(value) }))
  const rows = [
    {
      field: 'direction',
      label: () => t('settingsDirection'),
      hint: failureHint('direction'),
      options: CHOICE_FIELDS.direction.map(id => ({ id, label: () => t(`direction${id[0].toUpperCase()}${id.slice(1)}`) })),
      onChange: id => { void setField('direction', id) },
    },
    {
      field: 'model',
      label: () => t('settingsModel'),
      hint: modelHint('model'),
      options: () => modelOptions('model'),
      onChange: id => { void setField('model', id) },
    },
    {
      field: 'fallbackModel',
      label: () => t('settingsFallbackModel'),
      hint: modelHint('fallbackModel'),
      options: () => modelOptions('fallbackModel'),
      onChange: id => { void setField('fallbackModel', id) },
    },
    {
      field: 'language',
      label: () => t('settingsLanguage'),
      hint: () => (failures.has('language') ? t('saveFailed') : t('settingsLanguageHint')),
      options: [{ id: 'zh', label: () => t('languageZh') }, { id: 'en', label: () => t('languageEn') }],
      onChange: id => { void setField('language', id) },
    },
    {
      field: 'mode',
      label: () => t('settingsMode'),
      hint: () => (failures.has('mode') ? t('saveFailed') : t('settingsModeHint')),
      options: [{ id: 'fast', label: () => t('modeFast') }, { id: 'full', label: () => t('modeFull') }],
      onChange: id => { void setField('mode', id) },
    },
    {
      field: 'reasoningEffort',
      label: () => t('settingsEffort'),
      hint: () => (failures.has('reasoningEffort') ? t('saveFailed') : t('settingsEffortHint')),
      options: [{ id: 'lowest', label: () => t('effortLowest') }, { id: 'session', label: () => t('effortSession') }],
      onChange: id => { void setField('reasoningEffort', id) },
    },
    {
      field: 'maxTokens',
      label: () => t('settingsMaxTokens'),
      hint: failureHint('maxTokens'),
      options: literalOptions(CHOICE_FIELDS.maxTokens),
      onChange: id => { void setField('maxTokens', id) },
    },
    {
      field: 'timeoutSeconds',
      label: () => t('settingsTimeout'),
      hint: failureHint('timeoutSeconds'),
      options: CHOICE_FIELDS.timeoutSeconds.map(seconds => ({ id: String(seconds), label: () => t('seconds', { n: seconds }) })),
      onChange: id => { void setField('timeoutSeconds', id) },
    },
    {
      field: 'temperature',
      label: () => t('settingsTemperature'),
      hint: failureHint('temperature'),
      options: literalOptions(CHOICE_FIELDS.temperature),
      onChange: id => { void setField('temperature', id) },
    },
  ]

  return { form, subscribe, menuSnapshot, values, rows, loadCatalog }
}

// Declare the rows through the shared settings page; booleans ride the Host form's switches.
export function registerSiliconSettings(ctx, settings) {
  ctx.inject(['siliconSettings'], child => {
    const t = ctx.locale.bind(NS)
    child.effect(() => child.siliconSettings.registerGeneralSection({
      id: NS,
      order: 30,
      title: () => t('title'),
      form: settings.form,
      switches: [
        { field: 'autoMaxTokens', label: () => t('settingsAutoMaxTokens'), hint: () => t('settingsAutoMaxTokensHint') },
        { field: 'includeContext', label: () => t('settingsIncludeContext'), hint: () => t('settingsIncludeContextHint') },
      ],
      store: { subscribe: settings.subscribe, getSnapshot: settings.menuSnapshot },
      rows: settings.rows,
    }))
    void settings.loadCatalog()
  })
}
