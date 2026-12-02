// Mock API for the Lab Pricing Manager (RXN-162). It plays the backend of design doc section E.
// Usage: node e2e/mock/rxn-162-mock-api.mjs <port>   (task port: 8100 + N mod 100 = 8162). Never 8080.
// Seed data: e2e/fixtures/rxn-162/catalog.json. State is in memory; the Lab Default / group / office
// resolution (office > group > Lab Default, blank inherits, 0.00 is a real price) is simulated here.
//
// Control endpoints (used by the Playwright specs):
//   POST /__mock/reset                reset all state
//   POST /__mock/scenario {...}       { access: "edit"|"view"|"none", sections: "ok"|"disabled"|"forbidden"|"error", publish: ... }
//   GET  /__mock/requests             recorded calls to /library/pricing-manager
//   GET  /__mock/state                the current Lab Default, group, office and draft state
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
  }
  for (const list of Object.values(seed.sections)) {
    for (const rec of list) for (const f of rec.fields) if (f.kind !== "required") state.lab[f.key] = f.value ?? null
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

function draftOverlay(scopeType, scopeId, key) {
  const e = state.draft?.entries.get(entryKey(scopeType, scopeId, key))
  if (!e) return null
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
    const r = state.repeat?.[def.key] ?? { mode: def.mode ?? "none", value: def.value ?? null }
    return { ...base, value: money(r.value), mode: r.mode, source: scopeType === "lab" ? null : { layer: "lab_default" }, own_override: scopeType === "lab", lab_default_value: money(r.value), draft: draftOverlay(scopeType, scopeIdWire, def.key) }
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
  return {
    record: { id: rec.id, name: rec.name, code: rec.code || null, category: null, subcategory_id: null, status: "Active", pm_link: { entity: ENTITY[section] ?? "product", id: rec.id } },
    fields: rec.fields.filter((f) => f.kind !== "required").map((f) => buildField(f, scopeType, scopeId)),
  }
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
  const desc = q.get("sort") === "desc"
  rows.sort((a, b) => a.record.name.localeCompare(b.record.name, undefined, { numeric: true }) * (desc ? -1 : 1))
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
    d.entries.set(entryKey(e.scope_type, e.scope_id, e.field_key), { ...e })
  }
  d.version += 1
  d.updated_at = new Date().toISOString()
  return { version: d.version, stale }
}

function removeEntries(body) {
  const d = ensureDraft()
  for (const k of body.keys ?? []) d.entries.delete(entryKey(k.scope_type, k.scope_id, k.field_key))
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
      if (comps.size && !comps.has(def.tab ?? "details") && def.tab !== null) continue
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

function reviewData() {
  const d = state.draft
  const entries = []
  let n = 0
  for (const e of d?.entries.values() ?? []) {
    n += 1
    const def = defByKey(e.field_key)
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
    if (base.kind === "membership") {
      const officeId = Number(e.field_key.replace("member:", ""))
      base.label = findOffice(officeId)?.name ?? `Office ${officeId}`
      base.record_name = null
      base.affected_offices = 1
    } else if (base.kind === "required") {
      base.old_flag = !!state.required[sid]?.[e.field_key]
      base.new_flag = !!e.flag
      base.affected_offices = 1
    } else if (base.kind === "repeat") {
      const r = state.repeat?.[e.field_key] ?? { mode: def?.mode ?? "none", value: def?.value ?? null }
      base.old = money(r.value); base.old_mode = r.mode
      base.new = e.op === "set" ? money(e.value) : null; base.new_mode = e.mode ?? null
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

// ---------- routing ----------
const PERMS = {
  edit: ["access_product_management", "view_product", "update_product", "view_users"],
  view: ["access_product_management", "view_product", "view_users"],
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
      if (p === "/__mock/state") return send(res, 200, { ...state, draft: state.draft ? { ...state.draft, entries: [...state.draft.entries.values()] } : null })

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
        if (m === "PUT" && sub === "/draft/entries") return ok(res, putEntries(body))
        if (m === "POST" && sub === "/draft/entries/remove") return ok(res, removeEntries(body))
        if (m === "POST" && sub === "/draft/bulk-adjust") return ok(res, bulkAdjust(body))
        const routed = routeMore({ res, url, sub, body, m })
        if (routed) return
        return send(res, 404, { success: false, message: `No mock for ${m} ${sub}` })
      }

      // Anything else the app shell asks for: an empty success so unrelated widgets stay quiet.
      return send(res, 200, { success: true, message: "mock", data: [] })
    })
  })
  .listen(port, "127.0.0.1", () => console.log(`rxn-162 mock API on http://127.0.0.1:${port}`))
