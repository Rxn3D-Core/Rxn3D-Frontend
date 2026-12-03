// Mock API for the Lab Pricing Manager (RXN-162). It plays the backend of design doc section E.
// Usage: node e2e/mock/rxn-162-mock-api.mjs <port>   (task port: 8100 + N mod 100 = 8162). Never 8080.
// Seed data: e2e/fixtures/rxn-162/catalog.json. State is in memory; the Lab Default / group / office
// resolution (office > group > Lab Default, blank inherits, 0.00 is a real price) is simulated here.
//
// Control endpoints (used by the Playwright specs):
//   POST /__mock/reset                reset all state
//   POST /__mock/scenario {...}       { access: "edit"|"view"|"none", sections: "ok"|"disabled"|"forbidden"|"error", publish: ..., invoicing: "stage"|"product" }
//   GET  /__mock/requests             recorded calls to /library/pricing-manager
//   GET  /__mock/state                the current Lab Default, group, office and draft state
//
// RXN-178 (teeth pricing method): products with `method_owner: "lab"` can switch their method through a `method`
// draft entry (key teeth_method:P); others answer 422 method_shared_product. Fields with `method` apply only under
// that method. Review rows carry `blocking`, publish answers 422 teeth_method_incomplete, logs get `method` rows.
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const seed = JSON.parse(fs.readFileSync(path.join(here, "../fixtures/rxn-162/catalog.json"), "utf8"))
const port = Number(process.argv[2] || 8162)
if (port === 8080 || port === 3000) throw new Error("Refusing to use a protected port")

const clone = (x) => JSON.parse(JSON.stringify(x))
const BASE = "/library/pricing-manager"

let state
let scenario
let requests

function reset() {
  state = {
    lab: {},
    groups: clone(seed.groups),
    offices: clone(seed.offices),
    officeOverrides: clone(seed.officeOverrides),
    required: clone(seed.required),
    draft: null, // { id, version, entries: Map, updated_at }
    nextDraftId: 1,
    batches: [],
    nextBatchId: 1,
    logs: [
      // History that survives deleted rows: this product no longer exists in the catalog.
      { id: 1, published_at: "2026-11-20T18:00:00Z", effective_at: "2026-11-21T08:00:00Z", author_id: 1, author_name: "Olivia Admin", scope_type: "lab", scope_id: 0, scope_name: "Lab Default", field_key: "product_base:99", field_label: "Price", product_id: 99, product_name: "Retired Bridge", old: "80.00", new: "85.00", applied_count: 0, skipped_count: 0, status: "applied" },
      { id: 2, published_at: "2026-11-25T18:00:00Z", effective_at: "2026-11-26T08:00:00Z", author_id: 2, author_name: "Sam Manager", scope_type: "group", scope_id: 1, scope_name: "Preferred Partners", field_key: "teeth_per_tooth:1", field_label: "Same price per tooth", product_id: 1, product_name: "Single Crown", old: "90.00", new: "85.00", applied_count: 2, skipped_count: 0, status: "applied" },
    ],
    nextLogId: 3,
    // RXN-178: published teeth method per product (when switched) and price ranges created on publish.
    methods: {},
    tiers: {},
  }
  state.repeat = { lab: {}, group: {}, office: {} }
  for (const list of Object.values(seed.sections)) {
    for (const rec of list)
      for (const f of rec.fields) {
        if (f.kind === "repeat") state.repeat.lab[f.key] = { mode: f.mode ?? "none", value: f.value ?? null }
        else if (f.kind !== "required") state.lab[f.key] = f.value ?? null
      }
  }
  scenario = { access: "edit", sections: "ok" }
  requests = []
}
reset()

const send = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "*",
  })
  res.end(JSON.stringify(body))
}
const ok = (res, data, extra = {}) => send(res, 200, { success: true, message: "ok", data, ...extra })

const money = (v) => (v === null || v === undefined ? null : Number(v).toFixed(2))
const round2 = (n) => Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100 * Math.sign(n)

// ---------- resolution ----------
export const entryKey = (scopeType, scopeId, fieldKey) => `${scopeType}:${scopeId}:${fieldKey}`
const findGroup = (id) => state.groups.find((g) => g.id === Number(id))
const findOffice = (id) => state.offices.find((o) => o.id === Number(id))
const has = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k)

function resolve(scopeType, scopeId, key) {
  const lab = state.lab[key] ?? null
  if (scopeType === "lab") return { value: lab, own: true, source: null }
  if (scopeType === "group") {
    const g = findGroup(scopeId)
    if (g && has(g.template, key)) return { value: g.template[key], own: true, source: { layer: "group", group_name: g.name } }
    return { value: lab, own: false, source: { layer: "lab_default" } }
  }
  const own = state.officeOverrides[scopeId]
  if (has(own, key)) return { value: own[key], own: true, source: { layer: "office" } }
  const office = findOffice(scopeId)
  const g = office?.group_id ? findGroup(office.group_id) : null
  if (g && has(g.template, key)) return { value: g.template[key], own: false, source: { layer: "group", group_name: g.name } }
  return { value: lab, own: false, source: { layer: "lab_default" } }
}

// Repeat-stage rules: office > group > Lab Default, same as prices.
function resolveRepeat(scopeType, scopeId, key) {
  const lab = state.repeat.lab[key] ?? { mode: "none", value: null }
  if (scopeType === "lab") return { rule: lab, own: true, source: null }
  if (scopeType === "group") {
    const r = state.repeat.group[scopeId]?.[key]
    return r ? { rule: r, own: true, source: { layer: "group", group_name: findGroup(scopeId)?.name } } : { rule: lab, own: false, source: { layer: "lab_default" } }
  }
  const own = state.repeat.office[scopeId]?.[key]
  if (own) return { rule: own, own: true, source: { layer: "office" } }
  const g = findGroup(findOffice(scopeId)?.group_id)
  const gr = g ? state.repeat.group[g.id]?.[key] : null
  return gr ? { rule: gr, own: false, source: { layer: "group", group_name: g.name } } : { rule: lab, own: false, source: { layer: "lab_default" } }
}

function draftOverlay(scopeType, scopeId, key) {
  const e = state.draft?.entries.get(entryKey(scopeType, scopeId, key))
  if (!e) return null
  if (key.startsWith("repeat:")) {
    if (e.op === "set") return { op: "set", value: money(e.value), mode: e.mode ?? "none", flag: null }
    // A clear carries the rule the scope inherits afterwards.
    const inh = scopeType === "office" ? (findGroup(findOffice(scopeId)?.group_id) && state.repeat.group[findOffice(scopeId).group_id]?.[key]) || state.repeat.lab[key] : state.repeat.lab[key]
    return { op: "clear", value: money(inh?.value), mode: inh?.mode ?? "none", flag: null }
  }
  // For a clear, value is what the scope inherits afterwards (group value, else Lab Default).
  const inherited = () => {
    if (scopeType === "office") {
      const g = findGroup(findOffice(scopeId)?.group_id)
      if (g && has(g.template, key)) return g.template[key]
    }
    return state.lab[key] ?? null
  }
  return { op: e.op, value: e.op === "set" ? money(e.value) : e.op === "clear" ? money(inherited()) : null, mode: e.mode ?? null, flag: e.flag ?? null }
}

function buildField(def, scopeType, scopeId) {
  const kind = def.kind ?? "price"
  const scopeIdWire = scopeType === "lab" ? 0 : scopeId
  const base = {
    field_key: def.key,
    label: def.label,
    row_label: def.row_label ?? null,
    category: def.category ?? null,
    row_code: def.row_code ?? null,
    tab: def.tab ?? null,
    applicable: def.applicable !== false,
    inactive_reason: def.applicable === false ? (def.reason ?? "Not applicable") : null,
    kind,
    charge_unit: def.unit ?? null,
    readonly: false,
  }
  if (kind === "required") {
    const flag = scopeType === "office" ? !!state.required[scopeId]?.[def.key] : null
    return { ...base, value: null, flag, source: null, own_override: false, lab_default_value: null, draft: draftOverlay(scopeType, scopeIdWire, def.key) }
  }
  if (kind === "repeat") {
    const r = resolveRepeat(scopeType, scopeId, def.key)
    return { ...base, value: money(r.rule.value), mode: r.rule.mode, source: scopeType === "lab" ? null : r.source, own_override: r.own, lab_default_value: money(state.repeat.lab[def.key]?.value), draft: draftOverlay(scopeType, scopeIdWire, def.key) }
  }
  const r = resolve(scopeType, scopeId, def.key)
  return {
    ...base,
    value: money(r.value),
    source: scopeType === "lab" ? null : r.source,
    own_override: r.own,
    lab_default_value: money(state.lab[def.key]),
    draft: draftOverlay(scopeType, scopeIdWire, def.key),
  }
}

const ENTITY = { products: "product", addons: "addon", stages: "stage", repeat_stages: "stage", materials: "material", abutments: "abutment", implants: "implant", advanced_fields: "advance_field" }

// Shapes follow the built API (E addendum 3): category is not resolved, pm_link is an entity reference,
// the required-add-on flag is NOT a section field (it has its own endpoint, E-17).
function rowFor(section, rec, scopeType, scopeId) {
  const row = {
    record: { id: rec.id, name: rec.name, code: rec.code || null, category: rec.category ?? null, subcategory: rec.subcategory ?? null, subcategory_id: null, stage_type: rec.stage_type ?? null, teeth_strategy: rec.teeth_strategy ?? null, config: rec.config ?? null, status: "Active", pm_link: { entity: ENTITY[section] ?? "product", id: rec.id } },
    fields: rec.fields.filter((f) => f.kind !== "required").map((f) => buildField(f, scopeType, scopeId)),
  }
  return section === "products" ? withTeethMethod(row, rec, scopeType, scopeId) : row
}

// ---------- teeth pricing method (RXN-178) ----------
const STRATEGY_NAMES = { same_per_tooth: "Same price per tooth", first_tooth_more: "First tooth costs more", custom_per_count: "Custom price for each count" }
const productRec = (id) => seed.sections.products.find((r) => r.id === Number(id))
const publishedMethod = (rec) => (rec?.teeth_strategy ? state.methods[rec.id] ?? rec.teeth_strategy : null)
const methodDraft = (productId) => state.draft?.entries.get(entryKey("lab", 0, `teeth_method:${productId}`)) ?? null
const tierToken = (t) => `${t.min_teeth}-${t.max_teeth === null || t.max_teeth === undefined ? "n" : t.max_teeth}`
const tierKeyOf = (productId, t) => `teeth_tier:${productId}:${t.stage_id ?? 0}:${t.grade_id ?? 0}:${tierToken(t)}`
const tierLabelOf = (rec, t) => `Tier price · ${rec.name} · ${t.max_teeth === null || t.max_teeth === undefined ? `${t.min_teeth}+ teeth` : `${t.min_teeth}-${t.max_teeth} teeth`}`
const ownTiers = (rec) => state.tiers[rec.id] ?? []
const proposedTiers = (rec) => (ownTiers(rec).length ? [] : (methodDraft(rec.id)?.payload?.tiers ?? []))

function withTeethMethod(row, rec, scopeType, scopeId) {
  const published = publishedMethod(rec)
  const draft = published ? methodDraft(rec.id) : null
  const strategy = draft?.mode ?? published
  const reason = !published ? "not_teeth_based" : rec.method_owner !== "lab" ? "shared_product" : scopeType !== "lab" ? "not_lab_scope" : null
  Object.assign(row.record, {
    teeth_strategy: published,
    teeth_strategy_draft: draft?.mode ?? null,
    teeth_method_editable: reason === null,
    teeth_method_readonly_reason: reason,
    teeth_method_draft_tiers: draft?.payload?.tiers ?? null,
  })
  if (rec.method_owner !== "lab") return row
  const who = draft ? "The pending method" : "Product Management"
  const why = (ok) => (ok ? { applicable: true, inactive_reason: null } : { applicable: false, inactive_reason: `${who} uses ${STRATEGY_NAMES[strategy]}.` })
  row.fields = row.fields.map((f) => {
    const def = rec.fields.find((d) => d.key === f.field_key)
    return def?.method ? { ...f, ...why(def.method === strategy) } : f
  })
  const scopeIdWire = scopeType === "lab" ? 0 : scopeId
  for (const t of ownTiers(rec)) {
    const def = { key: tierKeyOf(rec.id, t), label: tierLabelOf(rec, t), tab: "Tiers" }
    row.fields.push({ ...buildField(def, scopeType, scopeId), ...why(strategy === "custom_per_count") })
  }
  if (scopeType === "lab") {
    for (const t of proposedTiers(rec)) {
      const key = tierKeyOf(rec.id, t)
      row.fields.push({ ...buildField({ key, label: tierLabelOf(rec, t), tab: "Tiers" }, "lab", 0), value: null, lab_default_value: null, proposed: true, draft: draftOverlay("lab", scopeIdWire, key), ...why(strategy === "custom_per_count") })
    }
  }
  return row
}

const fail422 = (error, message, errors = {}) => ({ status: 422, body: { success: false, message, error, errors } })

/** Validates method entries like PriceDraftService::methodEntry; returns an error response or null. */
function checkMethodEntries(entries) {
  for (const [i, e] of entries.entries()) {
    if (!String(e.field_key).startsWith("teeth_method:")) continue
    const rec = productRec(e.field_key.split(":")[1])
    if (e.scope_type !== "lab") return fail422("validation_failed", "The teeth pricing method is set on Lab Default only.", { [`entries.${i}.scope_type`]: ["The teeth pricing method is set on Lab Default only."] })
    if (!STRATEGY_NAMES[e.mode]) return fail422("validation_failed", "Choose a teeth pricing method.", { [`entries.${i}.mode`]: ["Choose a teeth pricing method."] })
    if (!rec || !publishedMethod(rec)) return fail422("field_not_editable", "This product is not priced per tooth.", { [`entries.${i}.field_key`]: ["This product is not priced per tooth."] })
    if (rec.method_owner !== "lab") return fail422("method_shared_product", "This product is shared with other labs, so its teeth pricing method cannot be changed here.", { [`entries.${i}.field_key`]: ["Shared product."] })
  }
  return null
}

/** Drops draft prices of proposed ranges that the product's method entry no longer proposes. */
function pruneProposed(productId) {
  const d = state.draft
  if (!d) return
  const keep = new Set((methodDraft(productId)?.payload?.tiers ?? []).map((t) => tierKeyOf(productId, t)))
  const own = new Set(ownTiers(productRec(productId) ?? { id: productId }).map((t) => tierKeyOf(productId, t)))
  for (const [k, e] of d.entries) {
    if (e.scope_type === "lab" && e.field_key.startsWith(`teeth_tier:${productId}:`) && !keep.has(e.field_key) && !own.has(e.field_key)) d.entries.delete(k)
  }
}

const labDraftValue = (key) => {
  const e = state.draft?.entries.get(entryKey("lab", 0, key))
  return e && e.op === "set" ? e.value : state.lab[key] ?? null
}

/** What publish would refuse for a method entry (same rule as TeethMethodReadiness, product level only). */
function methodBlocking(e) {
  const productId = Number(e.field_key.split(":")[1])
  const rec = productRec(productId)
  if (e.mode === "custom_per_count") {
    const tiers = ownTiers(rec).length ? ownTiers(rec) : (e.payload?.tiers ?? [])
    if (!tiers.length) return [{ field_key: null, label: "Price ranges", reason: "no_tiers" }]
    return tiers.map((t) => ({ key: tierKeyOf(productId, t), label: tierLabelOf(rec, t) })).flatMap(({ key, label }) => blank(key, label))
  }
  const keys = e.mode === "first_tooth_more" ? [`teeth_first:${productId}`, `teeth_addl:${productId}`] : [`teeth_per_tooth:${productId}`]
  return keys.flatMap((key) => blank(key, rec.fields.find((f) => f.key === key)?.label ?? key))
}
function blank(key, label) {
  const v = labDraftValue(key)
  if (v === null || v === undefined || v === "") return [{ field_key: key, label, reason: "blank" }]
  return Number(v) === 0 ? [{ field_key: key, label, reason: "zero" }] : []
}

function sectionResponse(section, q) {
  const list = seed.sections[section]
  if (!list) return null
  const scopeType = q.get("scope_type") || "lab"
  const scopeId = Number(q.get("scope_id") || 0)
  let rows = list.map((rec) => rowFor(section, rec, scopeType, scopeId))
  const search = (q.get("search") || "").toLowerCase()
  if (search) rows = rows.filter((r) => `${r.record.name} ${r.record.code ?? ""}`.toLowerCase().includes(search))
  const wantedStatus = q.get("status")
  if (wantedStatus) rows = rows.filter((r) => r.record.status === wantedStatus)
  // As the built API: name, code, category, stage_type or price, a leading "-" for descending; asc / desc (older) mean name.
  const sortRaw = q.get("sort") || ""
  const desc = sortRaw === "desc" || sortRaw.startsWith("-")
  const key = ["", "asc", "desc"].includes(sortRaw) ? "name" : sortRaw.replace(/^-/, "")
  const priceOf = (r) => Number(r.fields.find((f) => f.kind !== "required")?.value ?? 0)
  const byName = (a, b) => a.record.name.localeCompare(b.record.name, undefined, { numeric: true })
  const by = {
    name: byName,
    code: (a, b) => String(a.record.code ?? "").localeCompare(String(b.record.code ?? "")) || byName(a, b),
    category: (a, b) => String(a.record.category ?? "").localeCompare(String(b.record.category ?? "")) || byName(a, b),
    stage_type: (a, b) => String(a.record.stage_type ?? "").localeCompare(String(b.record.stage_type ?? "")) || byName(a, b),
    price: (a, b) => priceOf(a) - priceOf(b) || byName(a, b),
  }[key] ?? byName
  rows.sort((a, b) => by(a, b) * (desc ? -1 : 1))
  const per = Math.min(100, Math.max(1, Number(q.get("per_page") || 25)))
  const total = rows.length
  const last = Math.max(1, Math.ceil(total / per))
  const page = Math.min(Math.max(1, Number(q.get("page") || 1)), last)
  const slice = rows.slice((page - 1) * per, page * per)
  return {
    success: true,
    message: "ok",
    data: slice,
    pagination: { total, per_page: per, current_page: page, last_page: last, from: total ? (page - 1) * per + 1 : null, to: total ? Math.min(page * per, total) : null },
  }
}

// ---------- draft ----------
function ensureDraft() {
  if (!state.draft) state.draft = { id: state.nextDraftId++, version: 0, entries: new Map(), updated_at: new Date().toISOString() }
  return state.draft
}

function scopeName(scopeType, scopeId) {
  if (scopeType === "lab") return "Lab Default"
  if (scopeType === "group") return findGroup(scopeId)?.name ?? `Group ${scopeId}`
  return findOffice(scopeId)?.name ?? `Office ${scopeId}`
}

function draftSummary() {
  const d = state.draft
  if (!d || d.entries.size === 0) return null
  const scopes = new Map()
  for (const e of d.entries.values()) {
    const k = `${e.scope_type}:${e.scope_id}`
    scopes.set(k, { scope_type: e.scope_type, scope_id: e.scope_id, scope_name: scopeName(e.scope_type, e.scope_id), entries_count: (scopes.get(k)?.entries_count ?? 0) + 1 })
  }
  return { id: d.id, version: d.version, entries_count: d.entries.size, scopes: [...scopes.values()], updated_by: "Olivia Admin", updated_at: d.updated_at }
}

function putEntries(body) {
  const d = ensureDraft()
  const stale = []
  for (const e of body.entries ?? []) {
    const isMethod = String(e.field_key).startsWith("teeth_method:")
    const key = entryKey(e.scope_type, e.scope_type === "lab" ? 0 : e.scope_id, e.field_key)
    if (isMethod) {
      const productId = Number(e.field_key.split(":")[1])
      const tiers = e.payload?.tiers ?? []
      // Choosing the published method again (with no ranges) removes the entry: the switch is undone.
      if (e.mode === publishedMethod(productRec(productId)) && !tiers.length) d.entries.delete(key)
      else d.entries.set(key, { ...e, kind: "method", scope_id: 0, payload: tiers.length ? { tiers } : null })
      pruneProposed(productId)
      continue
    }
    d.entries.set(key, { ...e })
  }
  d.version += 1
  d.updated_at = new Date().toISOString()
  return { version: d.version, stale }
}

function removeEntries(body) {
  const d = ensureDraft()
  for (const k of body.keys ?? []) {
    d.entries.delete(entryKey(k.scope_type, k.scope_id, k.field_key))
    // Undoing a method switch also drops the prices of the ranges it proposed.
    if (k.scope_type === "lab" && String(k.field_key).startsWith("teeth_method:")) pruneProposed(Number(k.field_key.split(":")[1]))
  }
  d.version += 1
  d.updated_at = new Date().toISOString()
  return { version: d.version }
}

function bulkAdjust(body) {
  const { scope, selection, adjust } = body
  const scopeType = scope.type
  const scopeId = scope.id ?? 0
  const list = Object.values(seed.sections).flat()
  const ids = new Set(selection.record_ids)
  const comps = new Set(selection.components)
  const fields = []
  const skipped = []
  const seen = new Set()
  for (const rec of list) {
    if (!ids.has(rec.id)) continue
    for (const def of rec.fields) {
      if ((def.kind ?? "price") !== "price") continue
      if (comps.size && !comps.has(def.key.split(":")[0])) continue
      if (seen.has(def.key)) continue
      seen.add(def.key)
      if (def.applicable === false) {
        skipped.push({ field_key: def.key, label: def.label, reason: "inactive" })
        continue
      }
      const f = buildField(def, scopeType, scopeId)
      const current = f.draft?.op === "set" ? f.draft.value : f.value
      if (current === null || current === undefined) {
        skipped.push({ field_key: def.key, label: def.label, reason: "blank" })
        continue
      }
      const n = Number(current)
      const v = Number(adjust.value)
      const after = adjust.type === "percent" ? n * (1 + v / 100) : adjust.type === "amount" ? n + v : v
      fields.push({ field_key: def.key, label: def.label, record_name: rec.name, before: money(n), after: money(Math.max(0, Math.round((after + Number.EPSILON) * 100) / 100)) })
    }
  }
  if (!body.preview) {
    const d = ensureDraft()
    for (const f of fields) {
      d.entries.set(entryKey(scopeType, scopeType === "lab" ? 0 : scopeId, f.field_key), { kind: "price", scope_type: scopeType, scope_id: scopeType === "lab" ? 0 : scopeId, field_key: f.field_key, op: "set", value: f.after })
    }
    d.version += 1
    d.updated_at = new Date().toISOString()
  }
  return { fields, skipped }
}


// ---------- scopes, groups, membership (FE-2) ----------
const allDefs = () => Object.values(seed.sections).flat().flatMap((rec) => rec.fields.map((f) => ({ ...f, record: rec })))
const defByKey = (key) => allDefs().find((d) => d.key === key)
const ownCount = (officeId) => Object.values(state.officeOverrides[officeId] ?? {}).filter((v) => v !== null && v !== undefined).length
const memberCount = (groupId) => state.offices.filter((o) => o.group_id === groupId).length
const groupOut = (g) => ({ id: g.id, name: g.name, member_count: memberCount(g.id) })

function joinPreview(groupId, officeId) {
  const g = findGroup(groupId)
  const own = state.officeOverrides[officeId] ?? {}
  const replace = []
  let fill = 0
  for (const [key, gv] of Object.entries(g?.template ?? {})) {
    const d = defByKey(key)
    if (has(own, key) && own[key] !== null) {
      replace.push({ field_key: key, label: d?.label ?? key, office_value: Number(own[key]), office_mode: null, group_value: Number(gv), group_mode: null })
    } else fill += 1
  }
  const keep = Object.keys(own).filter((k) => own[k] !== null && !has(g?.template ?? {}, k)).length
  return { replace, fill_count: fill, keep_count: keep, refresh_count: 0 }
}

function leavePreview(groupId, officeId) {
  const g = findGroup(groupId)
  const own = state.officeOverrides[officeId] ?? {}
  return {
    delete: Object.entries(g?.template ?? {}).map(([key, gv]) => {
      const d = defByKey(key)
      return { field_key: key, label: d?.label ?? key, office_value: Number(gv), office_mode: null, fallback_value: state.lab[key] === null || state.lab[key] === undefined ? null : Number(state.lab[key]) }
    }),
    keep_count: Object.keys(own).filter((k) => !has(g?.template ?? {}, k)).length,
  }
}

/** Label and product of a proposed range's price (it is not in the seed). */
function proposedDef(key) {
  const m = /^teeth_tier:(\d+):(\d+):(\d+):(\d+)-(\d+|n)$/.exec(key)
  const rec = m ? productRec(m[1]) : null
  if (!rec) return null
  return { key, label: tierLabelOf(rec, { min_teeth: Number(m[4]), max_teeth: m[5] === "n" ? null : Number(m[5]) }), record: rec }
}

function reviewData() {
  const d = state.draft
  const entries = []
  let n = 0
  for (const e of d?.entries.values() ?? []) {
    n += 1
    const def = defByKey(e.field_key) ?? proposedDef(e.field_key)
    const sid = e.scope_type === "lab" ? 0 : e.scope_id
    const base = {
      entry_id: n,
      kind: e.kind ?? "price",
      scope_type: e.scope_type,
      scope_id: e.scope_id,
      scope_name: scopeName(e.scope_type, e.scope_id),
      field_key: e.field_key,
      op: e.op,
      label: def?.label ?? e.field_key,
      record_name: def?.record?.name ?? null,
      old: null,
      new: null,
      affected_offices: 0,
      skipped_offices: 0,
      stale: !!e.stale,
    }
    if (base.kind === "method") {
      const productId = Number(e.field_key.split(":")[1])
      const rec = productRec(productId)
      Object.assign(base, {
        label: "Teeth pricing method", record_name: rec?.name ?? null, product_id: productId,
        old_mode: publishedMethod(rec), new_mode: e.mode, payload: e.payload ?? null,
        old_method_price_offices: 1, blocking: methodBlocking(e),
      })
    } else if (base.kind === "membership") {
      const officeId = Number(e.field_key.replace("member:", ""))
      base.label = findOffice(officeId)?.name ?? `Office ${officeId}`
      base.record_name = null
      base.affected_offices = 1
    } else if (base.kind === "required") {
      base.old_flag = !!state.required[sid]?.[e.field_key]
      base.new_flag = !!e.flag
      base.affected_offices = 1
    } else if (base.kind === "repeat") {
      const r = resolveRepeat(e.scope_type, e.scope_type === "lab" ? 0 : e.scope_id, e.field_key).rule
      base.old = money(r.value); base.old_mode = r.mode
      base.new = e.op === "set" ? money(e.value) : null; base.new_mode = e.op === "set" ? (e.mode ?? "none") : null
      base.affected_offices = e.scope_type === "office" ? 1 : e.scope_type === "group" ? state.offices.filter((o) => o.group_id === e.scope_id).length : state.offices.length
    } else {
      base.old = money(resolve(e.scope_type, sid, e.field_key).value)
      base.new = e.op === "set" ? money(e.value) : money(resolve("lab", 0, e.field_key).value)
      if (e.scope_type === "lab") {
        const skipped = state.offices.filter((o) => has(state.officeOverrides[o.id], e.field_key)).length
        base.skipped_offices = skipped
        base.affected_offices = state.offices.length - skipped
      } else if (e.scope_type === "group") {
        const members = state.offices.filter((o) => o.group_id === e.scope_id)
        const skipped = members.filter((o) => has(state.officeOverrides[o.id], e.field_key)).length
        base.skipped_offices = skipped
        base.affected_offices = members.length - skipped
      } else base.affected_offices = 1
    }
    entries.push(base)
  }
  return { entries, totals: { entries: entries.length, affected_offices: entries.reduce((a, x) => a + x.affected_offices, 0), skipped_offices: entries.reduce((a, x) => a + x.skipped_offices, 0) } }
}

function routeMore({ res, url, sub, body, m }) {
  if (m === "GET" && sub === "/scopes") {
    const q = (url.searchParams.get("q") || "").toLowerCase()
    const connections = state.offices
      .filter((o) => !q || o.name.toLowerCase().includes(q))
      .map((o) => ({ office_id: o.id, name: o.name, type: "office", group_id: o.group_id, group_name: findGroup(o.group_id)?.name ?? null, has_office_prices: ownCount(o.id) > 0 }))
    ok(res, { groups: state.groups.map(groupOut), connections })
    return true
  }
  if (sub === "/groups" && m === "GET") { ok(res, state.groups.map(groupOut)); return true }
  if (sub === "/groups" && m === "POST") {
    const name = String(body?.name ?? "").trim()
    if (!name) { send(res, 422, { success: false, message: "The name field is required.", errors: { name: ["The name field is required."] } }); return true }
    if (state.groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) { send(res, 422, { success: false, message: "A group with this name already exists.", errors: { name: ["A group with this name already exists."] } }); return true }
    const g = { id: Math.max(0, ...state.groups.map((x) => x.id)) + 1, name, template: {} }
    state.groups.push(g)
    send(res, 201, { success: true, message: "created", data: groupOut(g) })
    return true
  }
  const one = /^\/groups\/(\d+)$/.exec(sub)
  if (one) {
    const g = findGroup(one[1])
    if (!g) { send(res, 404, { success: false, message: "Group not found" }); return true }
    if (m === "PUT") {
      const name = String(body?.name ?? "").trim()
      if (!name) { send(res, 422, { success: false, message: "The name field is required." }); return true }
      g.name = name
      ok(res, groupOut(g))
      return true
    }
    if (m === "DELETE") {
      if (memberCount(g.id) > 0) { send(res, 422, { success: false, message: "Only an empty group can be deleted. Remove its members first." }); return true }
      state.groups = state.groups.filter((x) => x.id !== g.id)
      ok(res, null)
      return true
    }
  }
  const members = /^\/groups\/(\d+)\/members$/.exec(sub)
  if (members && m === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase()
    ok(res, state.offices.filter((o) => o.group_id === Number(members[1]) && (!q || o.name.toLowerCase().includes(q))).map((o) => ({ office_id: o.id, name: o.name, type: "office", joined_at: "2026-11-01T10:00:00Z", office_price_count: ownCount(o.id) })))
    return true
  }
  // Membership applies at once (no draft): join (a move when the office is in another group) and leave.
  const mem = /^\/groups\/(\d+)\/members\/(join|leave)$/.exec(sub)
  if (mem && m === "POST") {
    const group = findGroup(mem[1])
    const office = findOffice(body.office_id)
    if (!group || !office) { send(res, 404, { success: false, message: "Not found.", error: "not_found" }); return true }
    if (mem[2] === "join") {
      if (office.group_id === group.id) { send(res, 422, { success: false, message: "This office is already in the group.", error: "office_already_in_group" }); return true }
      office.group_id = group.id
      const own = (state.officeOverrides[office.id] ??= {})
      for (const k of body.replace_keys ?? []) if (has(group.template, k)) own[k] = group.template[k]
    } else {
      if (office.group_id !== group.id) { send(res, 404, { success: false, message: "This office is not in the group.", error: "not_a_member" }); return true }
      office.group_id = null
    }
    ok(res, { ok: true })
    return true
  }
  const prev = /^\/groups\/(\d+)\/(join|leave)-preview$/.exec(sub)
  if (prev && m === "POST") {
    if (prev[2] === "join") {
      // As the built API: an office that is still in a group cannot be previewed for a join.
      if (findOffice(body.office_id)?.group_id) { send(res, 422, { success: false, message: "The office is already in a group.", error: "office_already_in_group" }); return true }
      ok(res, joinPreview(Number(prev[1]), Number(body.office_id)))
    } else ok(res, leavePreview(Number(prev[1]), Number(body.office_id)))
    return true
  }
  const req17 = /^\/offices\/(\d+)\/required-addons$/.exec(sub)
  if (req17 && m === "GET") {
    const flags = state.required[req17[1]] ?? {}
    ok(res, Object.entries(flags).filter(([, v]) => v).map(([k]) => { const [, pid, aid] = k.split(":"); return { product_id: Number(pid), addon_id: Number(aid), is_required: true } }))
    return true
  }
  if (m === "GET" && sub === "/draft/review") { ok(res, reviewData()); return true }
  return false
}

// ---------- publish, batches, change logs (FE-3) ----------
function applyEntry(e, batch) {
  const kind = e.kind ?? "price"
  if (kind === "method") {
    const productId = Number(e.field_key.split(":")[1])
    const rec = productRec(productId)
    if (e.payload?.tiers?.length && !ownTiers(rec).length) state.tiers[productId] = e.payload.tiers.map((t) => ({ ...t }))
    state.methods[productId] = e.mode
    return { applied: 0, skipped: 0 }
  }
  if (kind === "membership") {
    const officeId = Number(e.field_key.replace("member:", ""))
    const office = findOffice(officeId)
    if (!office) return { applied: 0, skipped: 0 }
    if (e.op === "join") {
      office.group_id = e.scope_id
      const g = findGroup(e.scope_id)
      const own = (state.officeOverrides[officeId] ??= {})
      for (const k of e.payload?.replace_keys ?? []) if (g && has(g.template, k)) own[k] = g.template[k]
    }
    if (e.op === "leave" && office.group_id === e.scope_id) office.group_id = null
    return { applied: 1, skipped: 0 }
  }
  if (kind === "required") {
    ;(state.required[e.scope_id] ??= {})[e.field_key] = !!e.flag
    return { applied: 1, skipped: 0 }
  }
  if (kind === "repeat") {
    const bucket = e.scope_type === "lab" ? state.repeat.lab : ((state.repeat[e.scope_type][e.scope_id] ??= {}))
    if (e.op === "set") bucket[e.field_key] = { mode: e.mode ?? "none", value: money(e.value) }
    else if (e.scope_type !== "lab") delete bucket[e.field_key]
    return { applied: 1, skipped: 0 }
  }
  if (e.scope_type === "lab") {
    if (e.op === "set") state.lab[e.field_key] = money(e.value)
    const skipped = state.offices.filter((o) => has(state.officeOverrides[o.id], e.field_key)).length
    return { applied: state.offices.length - skipped, skipped }
  }
  if (e.scope_type === "group") {
    const g = findGroup(e.scope_id)
    if (g) { if (e.op === "set") g.template[e.field_key] = money(e.value); else delete g.template[e.field_key] }
    const members = state.offices.filter((o) => o.group_id === e.scope_id)
    const skipped = members.filter((o) => has(state.officeOverrides[o.id], e.field_key)).length
    return { applied: members.length - skipped, skipped }
  }
  const own = (state.officeOverrides[e.scope_id] ??= {})
  if (e.op === "set") own[e.field_key] = money(e.value); else delete own[e.field_key]
  return { applied: 1, skipped: 0 }
}

function batchOut(b) {
  return {
    id: b.id, status: b.status, effective_at: b.effective_at, timezone: b.timezone, entries_count: b.entries.length,
    offices_total: b.offices_total, offices_done: b.offices_done, offices_failed: b.offices_failed, last_error: b.last_error ?? null,
    published_at: b.published_at, published_by: "Olivia Admin",
  }
}

function runBatch(b) {
  const review = b.review
  b.review = review
  for (const e of b.entries) {
    const r = applyEntry(e)
    const def = defByKey(e.field_key) ?? proposedDef(e.field_key)
    const rv = review.find((x) => x.field_key === e.field_key && x.scope_type === e.scope_type && x.scope_id === e.scope_id)
    state.logs.push({
      id: state.nextLogId++, published_at: b.published_at, effective_at: b.effective_at ?? b.published_at, author_id: 1, author_name: "Olivia Admin",
      scope_type: e.scope_type, scope_id: e.scope_id, scope_name: scopeName(e.scope_type, e.scope_id), field_key: e.field_key,
      field_label: (e.kind === "membership" ? `${e.op === "join" ? "Added to" : "Removed from"} group` : def?.label ?? e.field_key),
      product_id: def?.record?.id ?? null, product_name: def?.record?.name ?? null,
      old: rv?.old ?? null, new: e.op === "set" ? money(e.value) : rv?.new ?? null, applied_count: r.applied, skipped_count: r.skipped, status: "applied",
      change_type: e.kind ?? "price", old_json: null, new_json: null,
    })
    if (e.kind === "method") {
      const log = state.logs[state.logs.length - 1]
      const productId = Number(e.field_key.split(":")[1])
      Object.assign(log, {
        field_label: "Teeth pricing method", product_id: productId, product_name: productRec(productId)?.name ?? null, old: null, new: null,
        old_json: { strategy: rv?.old_mode ?? null }, new_json: { strategy: e.mode, ...(e.payload?.tiers ? { tiers: e.payload.tiers } : {}) },
      })
    }
  }
}

function tickBatch(b) {
  if (b.status === "queued") { b.status = "applying"; b.offices_done = Math.floor(b.offices_total / 2); return }
  if (b.status === "applying") {
    if (scenario.publish === "partial" && !b.retried) { b.status = "partial"; b.offices_done = b.offices_total - 1; b.offices_failed = 1; b.last_error = "Office 104: lock timeout"; runBatch(b); return }
    b.status = "applied"; b.offices_done = b.offices_total; runBatch(b)
  }
}

function routeFe3({ res, url, sub, body, m }) {
  if (m === "POST" && sub === "/draft/discard") { state.draft = null; ok(res, null); return true }
  if (m === "POST" && sub === "/draft/publish") {
    const d = state.draft
    if (scenario.publish === "fail") { send(res, 422, { success: false, message: "Publishing is blocked in this scenario.", error: "validation_failed", errors: { mode: ["Blocked"] } }); return true }
    const existing = state.batches.find((b) => b.idempotency_key && b.idempotency_key === body?.idempotency_key)
    if (existing) { send(res, 202, { success: true, message: "queued", data: { batch: batchOut(existing) } }); return true }
    if (!d || d.entries.size === 0) { send(res, 409, { success: false, message: "There is no draft to publish.", error: "batch_not_editable" }); return true }
    if (body?.mode === "schedule" && !(Date.parse(body.effective_at) > Date.now())) { send(res, 422, { success: false, message: "The effective time must be in the future.", error: "validation_failed", errors: { effective_at: ["The effective time must be in the future."] } }); return true }
    const entries = [...d.entries.values()]
    const review = reviewData().entries
    // RXN-178: a method switch whose new prices are not filled in blocks the publish; the draft is kept.
    const incomplete = review.filter((x) => x.kind === "method" && x.blocking.length)
    if (incomplete.length) {
      const errors = {}
      for (const x of incomplete) errors[`entries.${x.entry_id}.mode`] = [`${x.record_name}: ${STRATEGY_NAMES[x.new_mode]} needs ${x.blocking.map((b) => b.label).join(", ")}.`]
      send(res, 422, {
        success: false, message: "Fill in the prices of the new teeth pricing method before publishing.", error: "teeth_method_incomplete", errors,
        incomplete: incomplete.map((x) => ({ product_id: x.product_id, strategy: x.new_mode, missing: x.blocking.filter((b) => b.field_key).map((b) => b.field_key), no_tiers: x.blocking.some((b) => b.reason === "no_tiers") })),
      })
      return true
    }
    const officeIds = new Set()
    for (const e of entries) {
      if (e.scope_type === "office") officeIds.add(e.scope_id)
      if (e.scope_type === "group") state.offices.filter((o) => o.group_id === e.scope_id).forEach((o) => officeIds.add(o.id))
      if (e.scope_type === "lab") state.offices.forEach((o) => officeIds.add(o.id))
    }
    const b = {
      id: state.nextBatchId++, status: body.mode === "schedule" ? "scheduled" : "queued", effective_at: body.mode === "schedule" ? body.effective_at : null, timezone: body.timezone ?? null,
      entries, review, offices_total: officeIds.size, offices_done: 0, offices_failed: 0, published_at: new Date().toISOString(), idempotency_key: body.idempotency_key,
    }
    state.batches.push(b)
    state.draft = null // publishing removes the draft
    send(res, 202, { success: true, message: "queued", data: { batch: batchOut(b) } })
    return true
  }
  if (m === "GET" && sub === "/batches") {
    const wanted = url.searchParams.get("status")
    ok(res, state.batches.filter((b) => !wanted || wanted.split(",").includes(b.status)).map(batchOut).reverse())
    return true
  }
  const one = /^\/batches\/(\d+)(?:\/(cancel|reschedule|retry))?$/.exec(sub)
  if (one) {
    const b = state.batches.find((x) => x.id === Number(one[1]))
    if (!b) { send(res, 404, { success: false, message: "Batch not found" }); return true }
    if (m === "GET" && !one[2]) { tickBatch(b); ok(res, batchOut(b)); return true }
    if (m === "POST" && one[2] === "cancel") {
      if (b.status !== "scheduled") { send(res, 409, { success: false, message: "Only a scheduled batch can be cancelled.", error: "batch_not_editable" }); return true }
      // Entries go back into the open draft (a newer draft entry wins).
      const d = ensureDraft()
      for (const e of b.entries) if (!d.entries.has(entryKey(e.scope_type, e.scope_id, e.field_key))) d.entries.set(entryKey(e.scope_type, e.scope_id, e.field_key), e)
      d.version += 1
      b.status = "cancelled"
      ok(res, batchOut(b)); return true
    }
    if (m === "POST" && one[2] === "reschedule") {
      if (b.status !== "scheduled") { send(res, 409, { success: false, message: "Only a scheduled batch can be rescheduled.", error: "batch_not_editable" }); return true }
      if (!(Date.parse(body?.effective_at) > Date.now())) { send(res, 422, { success: false, message: "The effective time must be in the future.", error: "validation_failed", errors: { effective_at: ["The effective time must be in the future."] } }); return true }
      b.effective_at = body.effective_at
      ok(res, batchOut(b)); return true
    }
    if (m === "POST" && one[2] === "retry") {
      b.retried = true; b.status = "applying"; b.offices_failed = 0; b.last_error = null
      tickBatch(b); ok(res, batchOut(b)); return true
    }
  }
  if (m === "GET" && sub === "/change-logs") {
    const q = (k) => url.searchParams.get(k)
    let rows = [...state.logs]
    if (q("scope_type")) rows = rows.filter((r) => r.scope_type === q("scope_type") && (!q("scope_id") || r.scope_id === Number(q("scope_id"))))
    if (q("product_id")) rows = rows.filter((r) => r.product_id === Number(q("product_id")))
    if (q("author_id")) rows = rows.filter((r) => r.author_id === Number(q("author_id")))
    if (q("from")) rows = rows.filter((r) => r.published_at.slice(0, 10) >= q("from"))
    if (q("to")) rows = rows.filter((r) => r.published_at.slice(0, 10) <= q("to"))
    if (q("q")) rows = rows.filter((r) => `${r.field_label} ${r.product_name} ${r.scope_name} ${r.author_name}`.toLowerCase().includes(q("q").toLowerCase()))
    rows.sort((a, b) => b.published_at.localeCompare(a.published_at) || b.id - a.id)
    const per = 20, page = Number(q("page") || 1), total = rows.length, last = Math.max(1, Math.ceil(total / per))
    send(res, 200, { success: true, message: "ok", data: rows.slice((page - 1) * per, page * per), pagination: { total, per_page: per, current_page: page, last_page: last, from: total ? (page - 1) * per + 1 : null, to: Math.min(page * per, total) } })
    return true
  }
  const loc = /^\/change-logs\/(\d+)\/locate$/.exec(sub)
  if (loc && m === "GET") {
    const row = state.logs.find((r) => r.id === Number(loc[1]))
    if (!row) { send(res, 404, { success: false, message: "Log not found" }); return true }
    const found = Object.entries(seed.sections).flatMap(([section, list]) => list.map((rec) => ({ section, rec }))).find(({ rec }) => rec.fields.some((f) => f.key === row.field_key))
    if (!found || row.scope_type === "membership") { ok(res, { fallback: true, snapshot: row }); return true }
    const def = found.rec.fields.find((f) => f.key === row.field_key)
    const sorted = [...seed.sections[found.section]].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    const page = Math.floor(sorted.findIndex((r) => r.id === found.rec.id) / 25) + 1
    ok(res, { section: found.section, record_id: found.rec.id, tab: def.tab ?? null, page, scope_type: row.scope_type, scope_id: row.scope_id })
    return true
  }
  return false
}

// ---------- invoice surfaces (FE-4): read only price-lock fields on the existing billing screens ----------
const rxn90 = (name) => JSON.parse(fs.readFileSync(path.join(here, "../fixtures/rxn-90", `${name}.json`), "utf8"))
const LOCK = { price_locked: true, priced_at: "2026-11-18T12:00:00Z", price_lock_state: "locked" }
function invoiceRoutes(p, m, res) {
  if (m === "GET" && p === "/slip-settings/invoicing") { send(res, 200, rxn90(`invoicing-settings.${scenario.invoicing === "product" ? "product" : "stage"}`)); return true }
  if (m === "GET" && p === "/billing/product-invoices") {
    const list = rxn90("product-invoices.list")
    // 41 is locked, 42 is an older invoice without a lock, 40 is a frozen one.
    list.data.data = list.data.data.map((i) => (i.id === 41 ? { ...i, ...LOCK } : i.id === 40 ? { ...i, price_locked: true, price_lock_state: "frozen" } : i))
    send(res, 200, list)
    return true
  }
  const one = /^\/billing\/product-invoices\/(\d+)$/.exec(p)
  if (m === "GET" && one) {
    const d = rxn90("product-invoice.completed")
    d.data.id = Number(one[1])
    if (one[1] === "41") Object.assign(d.data, LOCK)
    send(res, 200, d)
    return true
  }
  if (m === "POST" && /^\/billing\/product-invoices\/\d+\/regenerate$/.test(p)) { requests.push({ method: m, path: p }); send(res, 200, { success: true, message: "regenerated", data: rxn90("product-invoice.completed").data }); return true }
  return false
}

// ---------- routing ----------
const PERMS = {
  edit: ["access_product_management", "view_product", "update_product", "view_users", "view_billing", "manage_billing"],
  view: ["access_product_management", "view_product", "view_users", "view_billing"],
  none: ["view_users"],
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    let raw = ""
    req.on("data", (c) => (raw += c))
    req.on("end", () => {
      if (req.method === "OPTIONS") return send(res, 204, {})
      let body = null
      try {
        body = raw ? JSON.parse(raw) : null
      } catch {
        body = null
      }
      const p = url.pathname
      const m = req.method

      if (p === "/__mock/reset") { reset(); return send(res, 200, {}) }
      if (p === "/__mock/scenario") { scenario = { ...scenario, ...body }; return send(res, 200, scenario) }
      if (p === "/__mock/requests") return send(res, 200, requests)
      if (p === "/__mock/mark-stale") {
        // Simulates another admin changing the price after this draft entry was made.
        for (const e of state.draft?.entries.values() ?? []) if (e.field_key === body?.field_key) e.stale = true
        return send(res, 200, {})
      }
      if (p === "/__mock/run-scheduled") {
        // Stands in for the per-minute scheduler: moves every scheduled batch to queued.
        for (const b of state.batches) if (b.status === "scheduled") b.status = "queued"
        return send(res, 200, state.batches.map(batchOut))
      }
      if (p === "/__mock/state") return send(res, 200, { ...state, draft: state.draft ? { ...state.draft, entries: [...state.draft.entries.values()] } : null })

      if (m === "GET" && p === "/entitlements") {
        return send(res, 200, { success: true, data: { features: ["billing.charge_management", "billing.statements"].map((key) => ({ key, value: true })) } })
      }
      if (invoiceRoutes(p, m, res)) return
      if (m === "POST" && p === "/set-customer-id") return ok(res, { customer_id: body?.customer_id })
      if (m === "GET" && p === "/users/permissions") {
        const permissions = PERMS[scenario.access] ?? PERMS.edit
        return ok(res, { customer_id: seed.lab.id, role: "lab_admin", permissions, role_permissions: permissions, override_permissions: [] })
      }

      if (p.startsWith(BASE)) {
        const sub = p.slice(BASE.length)
        requests.push({ method: m, path: sub, query: Object.fromEntries(url.searchParams), body })
        if (scenario.sections === "disabled") return send(res, 404, { success: false, message: "Pricing Manager is not enabled.", error: "pricing_manager_disabled" })
        if (scenario.sections === "forbidden") return send(res, 403, { success: false, message: "Forbidden" })
        if (scenario.sections === "error") return send(res, 500, { success: false, message: "Mock server error" })
        const writes = m !== "GET"
        if (writes && scenario.access !== "edit") return send(res, 403, { success: false, message: "You can only view prices." })

        const section = /^\/sections\/([a-z_]+)$/.exec(sub)
        if (m === "GET" && section) {
          const r = sectionResponse(section[1], url.searchParams)
          return r ? send(res, 200, r) : send(res, 404, { success: false, message: "Unknown section" })
        }
        if (m === "GET" && sub === "/draft") return ok(res, draftSummary())
        if (m === "PUT" && sub === "/draft/entries") {
          const refused = checkMethodEntries(body?.entries ?? [])
          return refused ? send(res, refused.status, refused.body) : ok(res, putEntries(body))
        }
        if (m === "POST" && sub === "/draft/entries/remove") return ok(res, removeEntries(body))
        if (m === "POST" && sub === "/draft/bulk-adjust") return ok(res, bulkAdjust(body))
        const routed = routeMore({ res, url, sub, body, m }) || routeFe3({ res, url, sub, body, m })
        if (routed) return
        return send(res, 404, { success: false, message: `No mock for ${m} ${sub}` })
      }

      // Anything else the app shell asks for: an empty success so unrelated widgets stay quiet.
      return send(res, 200, { success: true, message: "mock", data: [] })
    })
  })
  .listen(port, "127.0.0.1", () => console.log(`rxn-162 mock API on http://127.0.0.1:${port}`))
