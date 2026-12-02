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
let handlers = []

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
  return { op: e.op, value: e.op === "set" ? money(e.value) : null, mode: e.mode ?? null, flag: e.flag ?? null }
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

function rowFor(section, rec, scopeType, scopeId) {
  return {
    record: { id: rec.id, name: rec.name, code: rec.code || null, category: rec.category || null, subcategory: rec.subcategory || null, status: "Active", pm_link: rec.pm ?? null },
    fields: rec.fields.map((f) => buildField(f, scopeType, scopeId)),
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
  const category = q.get("category")
  if (category) rows = rows.filter((r) => r.record.category === category)
  const sort = q.get("sort") || "name"
  const desc = sort.startsWith("-")
  const col = sort.replace(/^-/, "")
  rows.sort((a, b) => String(a.record[col] ?? "").localeCompare(String(b.record[col] ?? ""), undefined, { numeric: true }) * (desc ? -1 : 1))
  const per = Math.max(1, Number(q.get("per_page") || 25))
  const total = rows.length
  const last = Math.max(1, Math.ceil(total / per))
  const page = Math.min(Math.max(1, Number(q.get("page") || 1)), last)
  const slice = rows.slice((page - 1) * per, page * per)
  return {
    success: true,
    message: "ok",
    data: slice,
    pagination: { total, per_page: per, current_page: page, last_page: last, from: total ? (page - 1) * per + 1 : null, to: total ? Math.min(page * per, total) : null },
    meta: { categories: [...new Set(list.map((r) => r.category).filter(Boolean))].sort() },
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

// ---------- routing ----------
const PERMS = {
  edit: ["access_product_management", "view_product", "update_product", "view_users"],
  view: ["access_product_management", "view_product", "view_users"],
  none: ["view_users"],
}

export function addHandler(fn) {
  handlers.push(fn)
}

const ctx = () => ({ state, scenario, seed, send, ok, money, round2, findGroup, findOffice, resolve, buildField, rowFor, draftSummary, scopeName, ensureDraft, entryKey, has, requests })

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
        for (const h of handlers) {
          if (h(ctx(), { req, res, url, sub, body, m })) return
        }
        return send(res, 404, { success: false, message: `No mock for ${m} ${sub}` })
      }

      // Anything else the app shell asks for: an empty success so unrelated widgets stay quiet.
      return send(res, 200, { success: true, message: "mock", data: [] })
    })
  })
  .listen(port, "127.0.0.1", () => console.log(`rxn-162 mock API on http://127.0.0.1:${port}`))
