// The two sections share a Save button but own separate Host revision fences.
import { normalizeModel } from '../../settings-silicon-based/src/model-catalog.js'

export const LIMITS_NS = 'subagent'
export const MODELS_NS = 'subagent-model-selection-settings'

export function routeKey(route) { return `${route.provider}\0${route.model}` }

function routeMap(routes) {
  return new Map(routes.filter(Boolean).map(route => [routeKey(route), route]))
}

function readModels(snapshot) {
  const value = snapshot.value
  return {
    revision: snapshot.revision,
    enabled: value?.enabled === true,
    routes: routeMap((value?.allowedModels ?? []).map(normalizeModel)),
    defaultRoute: normalizeModel(value?.defaultModel),
  }
}

function sameRoute(left, right) {
  return left === right || left?.provider === right?.provider && left?.model === right?.model
}

function sameModels(left, right) {
  return left.enabled === right.enabled && sameRoute(left.defaultRoute, right.defaultRoute)
    && left.routes.size === right.routes.size && [...left.routes.keys()].every(key => right.routes.has(key))
}

function limitField(snapshot, field, edit) {
  const stored = Object.hasOwn(snapshot.user ?? {}, field)
  const accepted = String(snapshot.value?.[field] ?? '')
  if (!edit) return { text: accepted, overridden: stored, invalid: false }
  const { text, clear } = edit
  const reset = clear || !text.trim()
  const value = Number(text)
  const invalid = !reset && (!Number.isSafeInteger(value) || Object.is(value, -0) || value < (field === 'maxDepth' ? 0 : 1))
  return { text, overridden: !reset && !invalid, invalid }
}

// Opening a picker reuses any outstanding request. A Host invalidation must
// instead supersede it, even if the previous connection hasn't replied yet.
function createCatalog(getModels) {
  let snapshot = { status: 'idle', value: null }
  let request = null
  const listeners = new Set()
  function publish(status, value) {
    snapshot = { status, value }
    for (const notify of listeners) notify()
  }
  function load() {
    if (request) return request
    const pending = Promise.resolve().then(async () => {
      if (request !== pending) return
      let value
      try {
        const result = await getModels().catalog()
        if (result?.ok && Array.isArray(result.value?.groups)) value = result.value
      } catch { /* Report the localized retry action in the panel and picker. */ }
      if (request !== pending) return
      request = null
      publish(value ? 'ready' : 'error', value ?? snapshot.value)
    })
    request = pending
    publish('loading', snapshot.value)
    return pending
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    load,
    refresh() { request = null; return load() },
    reset() { request = null; publish('idle', null) },
    dispose() { request = null; listeners.clear() },
  }
}

// Keep real provider/model identifiers for the picker's highlighting and
// callbacks. An unavailable saved route may be unselected and reselected.
export function pickerGroups(groups, retained, unavailable, allowed = null) {
  const remaining = routeMap(retained)
  const authorized = allowed && routeMap(allowed)
  const byProvider = new Map()
  for (const group of groups) {
    const models = group.models.filter(model => {
      const key = routeKey({ provider: group.id, model: model.id })
      remaining.delete(key)
      return !authorized || authorized.has(key)
    })
    if (models.length) byProvider.set(group.id, { ...group, models })
  }
  for (const [key, { provider, model }] of remaining) {
    if (authorized && !authorized.has(key)) continue
    if (!byProvider.has(provider)) byProvider.set(provider, { id: provider, name: provider, models: [] })
    byProvider.get(provider).models.push({ id: model, name: `${provider}/${model} · ${unavailable}` })
  }
  return [...byProvider.values()]
}

export function createSettingsController(ctx) {
  const limits = ctx.configForms.get(LIMITS_NS)
  const models = ctx.configForms.get(MODELS_NS)
  const catalog = createCatalog(() => ctx.get('remote.models'))
  const listeners = new Set()
  let limitDraft, modelDraft, cached
  let saving = false
  let disposed = false
  let generation = 0

  function projection() {
    const limit = limits.getSnapshot()
    const model = models.getSnapshot()
    const limitsReady = limit.status === 'ready'
    const modelsReady = model.status === 'ready'
    const ready = [limit, model].filter(section => section.status === 'ready')
    const depth = limitField(limit, 'maxDepth', limitDraft?.fields.maxDepth)
    const active = limitField(limit, 'maxActiveSubagents', limitDraft?.fields.maxActiveSubagents)
    const saved = readModels(model)
    const selected = modelDraft ?? saved
    const catalogState = catalog.getSnapshot()
    const conflicted = !saving && Boolean(limitDraft && limitDraft.revision !== limit.revision
      || modelDraft && modelDraft.revision !== model.revision)
    return {
      generation, limitsReady, modelsReady,
      loading: limit.status === 'loading' || model.status === 'loading',
      modelsPending: model.status === 'loading' || saving && Boolean(modelDraft),
      writable: ready.length > 0 && ready.every(section => section.writable),
      depthText: depth.text, depthInvalid: depth.invalid, depthOverridden: depth.overridden,
      activeText: active.text, activeInvalid: active.invalid, activeOverridden: active.overridden,
      enabled: selected.enabled, routes: [...selected.routes.values()],
      savedDefault: saved.defaultRoute, modelRevision: model.revision, defaultWritable: modelsReady && model.writable,
      retainedRoutes: [...saved.routes.values(), ...selected.routes.values()],
      // Templates are separate writes. Only persisted permissions apply to them.
      allowed: modelsReady && saved.enabled ? [...saved.routes.values()] : null,
      dirty: Boolean(limitsReady && limitDraft || modelsReady && modelDraft),
      invalid: conflicted || limitsReady && (depth.invalid || active.invalid)
        || modelsReady && selected.enabled && !selected.routes.size,
      saving, conflicted, failed: Boolean(limitDraft?.failed || modelDraft?.failed),
      catalogStatus: catalogState.status, groups: catalogState.value?.groups ?? [],
      catalogFailures: catalogState.value?.failures ?? [],
    }
  }

  const store = {
    getSnapshot: () => cached ??= projection(),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  }
  function publish() {
    cached = undefined
    for (const listener of listeners) listener()
  }
  function canEdit(scope) {
    const state = store.getSnapshot()
    return !disposed && !saving && state.writable && scope.getSnapshot().status === 'ready'
  }
  function stageLimit(field, text, clear = false) {
    if (!canEdit(limits)) return
    const snapshot = limits.getSnapshot()
    limitDraft ??= { revision: snapshot.revision, fields: {} }
    limitDraft.failed = false
    if (clear ? !Object.hasOwn(snapshot.user ?? {}, field) : text === String(snapshot.value?.[field] ?? '')) {
      delete limitDraft.fields[field]
    } else {
      limitDraft.fields[field] = { text, clear }
    }
    if (!Object.keys(limitDraft.fields).length) limitDraft = undefined
    publish()
  }
  function editModels(edit) {
    if (!canEdit(models)) return false
    modelDraft ??= readModels(models.getSnapshot())
    edit(modelDraft)
    modelDraft.failed = false
    if (sameModels(modelDraft, readModels(models.getSnapshot()))) modelDraft = undefined
    publish()
    return true
  }
  function discard() {
    if (saving || disposed) return
    limitDraft = modelDraft = undefined
    publish()
  }
  // The default editor owns a single Host field. Do not submit or discard a
  // pending allowlist edit on the Settings tab when this dialog is saved.
  async function saveDefault(value, revision, connection) {
    const snapshot = models.getSnapshot()
    const route = normalizeModel(value)
    if (disposed || saving || connection !== generation || snapshot.status !== 'ready' || !snapshot.writable
      || (!route && value !== null)) return false
    const before = readModels(snapshot)
    if (sameRoute(route, before.defaultRoute)) return true
    if (revision !== snapshot.revision) return false
    saving = true
    publish()
    try {
      const op = route === null ? { op: 'unset', path: ['defaultModel'] } : { op: 'set', path: ['defaultModel'], value: route }
      const accepted = await models.mutate([op], revision)
      if (!accepted || disposed || connection !== generation) return false
      const after = readModels(models.getSnapshot())
      if (!sameRoute(after.defaultRoute, route)) return false
      if (modelDraft?.revision === revision && sameModels({ ...before, defaultRoute: route }, after)) {
        modelDraft.revision = after.revision
        modelDraft.defaultRoute = route
      }
      return true
    } finally {
      if (!disposed && connection === generation) { saving = false; observe() }
    }
  }
  function observe() {
    // A mirror notification may describe another namespace or just a change
    // in writability. Only the revision of a dirty section can conflict.
    const limit = limits.getSnapshot()
    const model = models.getSnapshot()
    if (!saving) {
      if (limit.status !== 'ready') limitDraft = undefined
      if (model.status !== 'ready' || modelDraft && sameModels(modelDraft, readModels(model))) modelDraft = undefined
      if (limitDraft && limit.revision !== limitDraft.revision && Object.entries(limitDraft.fields).every(([field, edit]) => {
        if (edit.clear || !edit.text.trim()) return !Object.hasOwn(limit.user ?? {}, field)
        return !limitField(limit, field, edit).invalid && limit.value?.[field] === Number(edit.text)
      })) limitDraft = undefined
    }
    publish()
  }

  async function save() {
    const state = store.getSnapshot()
    if (disposed || saving || !state.writable || !state.dirty || state.invalid) return
    const current = generation
    const writes = []
    if (limitDraft && state.limitsReady) {
      const ops = Object.entries(limitDraft.fields).map(([field, { text, clear }]) => clear || !text.trim()
        ? { op: 'unset', path: [field] }
        : { op: 'set', path: [field], value: Number(text) })
      writes.push({ scope: limits, draft: limitDraft, ops })
    }
    if (modelDraft && state.modelsReady) {
      const ops = [
        { op: 'set', path: ['enabled'], value: state.enabled },
        { op: 'set', path: ['allowedModels'], value: state.routes },
      ]
      writes.push({ scope: models, draft: modelDraft, ops })
    }
    saving = true
    for (const { draft } of writes) draft.failed = false
    publish()
    const results = await Promise.allSettled(writes.map(async ({ scope, draft, ops }) => {
      if (current === generation) return scope.mutate(ops, draft.revision)
    }))
    if (current !== generation) return
    // A refused section keeps its draft and original fence. Retrying must not
    // re-send the other section with its already-consumed revision.
    writes.forEach(({ scope, draft }, index) => {
      const accepted = results[index].status === 'fulfilled' && results[index].value
      if (scope === limits && accepted) limitDraft = undefined
      else if (scope === models && sameModels(draft, readModels(models.getSnapshot()))) modelDraft = undefined
      else draft.failed = true
    })
    saving = false
    observe()
  }

  const offCatalog = catalog.subscribe(publish)
  const offLimits = limits.subscribe(observe)
  const offModels = models.subscribe(observe)
  return {
    store, catalog, discard, save, saveDefault,
    refreshCatalog() { if (!disposed) return catalog.refresh() },
    resetConnection() {
      if (disposed) return
      generation++
      saving = false
      limitDraft = modelDraft = undefined
      catalog.reset()
    },
    stageDepth(text) { stageLimit('maxDepth', text) },
    stageActive(text) { stageLimit('maxActiveSubagents', text) },
    resetLimit(field) {
      if (field === 'maxDepth' || field === 'maxActiveSubagents') {
        stageLimit(field, String(limits.getSnapshot().base?.[field] ?? ''), true)
      }
    },
    toggleEnabled() { editModels(draft => { draft.enabled = !draft.enabled }) },
    toggleRoute(value) {
      const route = normalizeModel(value)
      if (!route || !store.getSnapshot().enabled) return
      editModels(draft => {
        const key = routeKey(route)
        if (draft.routes.has(key)) draft.routes.delete(key)
        else draft.routes.set(key, route)
      })
    },
    dispose() {
      disposed = true
      generation++
      offCatalog()
      offLimits()
      offModels()
      catalog.dispose()
      listeners.clear()
    },
  }
}
