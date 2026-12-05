// Run: node --import ./test-alias-loader.mjs --test services/pricing-manager-service.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import {
  buildSectionQueryString,
  getDraft,
  getSection,
  isDraftConflict,
  isPricingManagerDisabled,
  normalizeJoinPreview,
  normalizeLeavePreview,
  PricingManagerApiError,
  removeDraftEntries,
  saveDraftEntries,
} from "./pricing-manager-service.ts"

const realFetch = globalThis.fetch

function stubFetch(status, body) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  }
  return calls
}

test.afterEach(() => {
  globalThis.fetch = realFetch
})

test("section query carries scope, filters, sort and paging", () => {
  const qs = new URLSearchParams(
    buildSectionQueryString({ scope: { type: "office", id: 12 }, search: "crown", category: "Fixed", sort: "-name", page: 2, per_page: 50 }),
  )
  assert.equal(qs.get("scope_type"), "office")
  assert.equal(qs.get("scope_id"), "12")
  assert.equal(qs.get("search"), "crown")
  assert.equal(qs.get("category"), "Fixed")
  assert.equal(qs.get("sort"), "-name") // a column, with a leading "-" for descending
  assert.equal(qs.get("page"), "2")
  assert.equal(qs.get("per_page"), "50")
  const lab = new URLSearchParams(buildSectionQueryString({ scope: { type: "lab", id: null } }))
  assert.equal(lab.get("scope_type"), "lab")
  assert.equal(lab.has("scope_id"), false)
  assert.equal(lab.has("search"), false)
})

test("getSection hits /library/pricing-manager/sections/{section}", async () => {
  const calls = stubFetch(200, { success: true, data: [], pagination: { total: 0 } })
  const res = await getSection("addons", { scope: { type: "lab", id: null } })
  assert.match(calls[0].url, /\/library\/pricing-manager\/sections\/addons\?scope_type=lab/)
  assert.equal(calls[0].init.method ?? "GET", "GET")
  assert.deepEqual(res.data, [])
})

test("getDraft returns null when there is no draft", async () => {
  stubFetch(200, { success: true, data: null })
  assert.equal(await getDraft(), null)
})

test("saveDraftEntries sends entries and optional if_version with PUT", async () => {
  const calls = stubFetch(200, { success: true, data: { version: 3, stale: [] } })
  const entry = { kind: "price", scope_type: "lab", scope_id: 0, field_key: "product_base:1", op: "set", value: "0.00" }
  const out = await saveDraftEntries([entry], 2)
  assert.equal(out.version, 3)
  assert.match(calls[0].url, /\/library\/pricing-manager\/draft\/entries/)
  assert.equal(calls[0].init.method, "PUT")
  assert.deepEqual(JSON.parse(calls[0].init.body), { if_version: 2, entries: [entry] })
  await saveDraftEntries([entry])
  assert.equal("if_version" in JSON.parse(calls[1].init.body), false)
})

test("removeDraftEntries posts keys", async () => {
  const calls = stubFetch(200, { success: true, data: { version: 4 } })
  const key = { scope_type: "office", scope_id: 5, field_key: "x" }
  await removeDraftEntries([key])
  assert.match(calls[0].url, /\/draft\/entries\/remove/)
  assert.deepEqual(JSON.parse(calls[0].init.body), { keys: [key] })
})

test("404 pricing_manager_disabled and 409 draft_conflict become typed errors", async () => {
  stubFetch(404, { success: false, message: "Pricing Manager is off", error: "pricing_manager_disabled" })
  await assert.rejects(getDraft(), (e) => {
    assert.ok(e instanceof PricingManagerApiError)
    assert.equal(isPricingManagerDisabled(e), true)
    return true
  })
  stubFetch(409, { success: false, message: "changed", error: "draft_conflict" })
  await assert.rejects(saveDraftEntries([], 1), (e) => isDraftConflict(e))
})

test("sort keeps a known column (leading - is descending), maps asc/desc to name, and drops anything else", () => {
  const sortOf = (sort) => new URLSearchParams(buildSectionQueryString({ scope: { type: "lab", id: null }, sort }))
  assert.equal(sortOf("name").get("sort"), "name")
  assert.equal(sortOf("-price").get("sort"), "-price")
  assert.equal(sortOf("category").get("sort"), "category")
  assert.equal(sortOf("asc").get("sort"), "name")
  assert.equal(sortOf("desc").get("sort"), "-name")
  assert.equal(sortOf("password").has("sort"), false)
})

test("preview amounts sent as numbers become two-decimal strings, blank stays null", () => {
  const join = normalizeJoinPreview({
    replace: [{ field_key: "x", label: "X", office_value: 99, office_mode: null, group_value: 20.5, group_mode: null }],
    fill_count: 4,
    keep_count: 1,
    refresh_count: 0,
  })
  assert.equal(join.replace[0].office_value, "99.00")
  assert.equal(join.replace[0].group_value, "20.50")
  const leave = normalizeLeavePreview({ delete: [{ field_key: "x", label: "X", office_value: 0, fallback_value: null }], keep_count: 2 })
  assert.equal(leave.delete[0].office_value, "0.00")
  assert.equal(leave.delete[0].fallback_value, null)
  assert.equal(leave.keep_count, 2)
})
