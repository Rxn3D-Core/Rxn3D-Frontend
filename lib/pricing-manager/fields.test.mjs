// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/fields.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import {
  buildClearOverride,
  buildPriceEdit,
  canClearOverride,
  fieldView,
  groupFieldsByTab,
  patchFieldDraft,
  requiredFieldFor,
  rowHasDetail,
  scopeIdForApi,
  singleEditableField,
  STAGE_ONLY_TABS,
} from "./fields.ts"
import { chargeUnitLabel, pmLinkHref, tabFallbackLabel, tabSlug } from "./labels.ts"

const LAB = { type: "lab", id: null }
const OFFICE = { type: "office", id: 7 }

function field(over = {}) {
  return {
    field_key: "product_base:1",
    label: "Price",
    tab: null,
    applicable: true,
    inactive_reason: null,
    value: "90.00",
    source: null,
    own_override: false,
    lab_default_value: "90.00",
    draft: null,
    charge_unit: null,
    readonly: false,
    ...over,
  }
}

test("Lab Default scope id is 0 on the wire", () => {
  assert.equal(scopeIdForApi(LAB), 0)
  assert.equal(scopeIdForApi(OFFICE), 7)
})

test("typing a price creates a set entry; 0 is a real price, not blank", () => {
  const out = buildPriceEdit(LAB, field(), "0")
  assert.equal(out.kind, "entry")
  assert.deepEqual(out.entry, { kind: "price", scope_type: "lab", scope_id: 0, field_key: "product_base:1", op: "set", value: "0.00" })
})

test("same number typed over the shown value does nothing", () => {
  assert.equal(buildPriceEdit(LAB, field(), "90").kind, "noop")
  assert.equal(buildPriceEdit(LAB, field({ value: null }), "").kind, "noop")
})

test("Lab Default cannot be blanked (nothing to inherit)", () => {
  assert.deepEqual(buildPriceEdit(LAB, field(), ""), { kind: "error", reason: "lab_blank" })
})

test("blank on an office with its own price clears the override; without one it does nothing", () => {
  const own = buildPriceEdit(OFFICE, field({ own_override: true, source: { layer: "office" } }), "")
  assert.equal(own.kind, "entry")
  assert.equal(own.entry.op, "clear")
  assert.equal(buildPriceEdit(OFFICE, field({ own_override: false }), "").kind, "noop")
})

test("invalid input is an error and creates nothing", () => {
  assert.deepEqual(buildPriceEdit(LAB, field(), "-5"), { kind: "error", reason: "negative" })
  assert.deepEqual(buildPriceEdit(LAB, field(), "x"), { kind: "error", reason: "invalid" })
})

test("typing the published value back removes the draft entry", () => {
  const f = field({ own_override: true, value: "10.00", draft: { op: "set", value: "12.00" } })
  const out = buildPriceEdit(OFFICE, f, "10")
  assert.equal(out.kind, "remove")
  assert.deepEqual(out.key, { scope_type: "office", scope_id: 7, field_key: "product_base:1" })
})

test("blank over a draft that only added an override undoes the draft", () => {
  const f = field({ own_override: false, draft: { op: "set", value: "5.00" } })
  assert.equal(buildPriceEdit(OFFICE, f, "").kind, "remove")
})

test("fieldView overlays the draft and keeps blank, zero and pending clear apart", () => {
  assert.equal(fieldView(field(), true).value, "90.00")
  const zero = fieldView(field({ draft: { op: "set", value: "0.00" } }), true)
  assert.equal(zero.value, "0.00")
  assert.equal(zero.state, "zero")
  assert.equal(zero.drafted, true)
  const clear = fieldView(field({ own_override: true, draft: { op: "clear", value: null } }), true)
  assert.equal(clear.pendingClear, true)
  assert.equal(clear.state, "blank")
  assert.equal(fieldView(field({ applicable: false }), true).editable, false)
  assert.equal(fieldView(field(), false).editable, false)
  assert.equal(fieldView(field({ readonly: true }), true).editable, false)
})

test("a clear draft shows the inherited value the server sends, else blank", () => {
  const withValue = fieldView(field({ own_override: true, draft: { op: "clear", value: "85.00" } }), true)
  assert.equal(withValue.pendingClear, true)
  assert.equal(withValue.value, "85.00")
  const without = fieldView(field({ own_override: true, draft: { op: "clear", value: null } }), true)
  assert.equal(without.value, null)
})

test("Clear Override only exists below Lab Default and only for an own value", () => {
  assert.equal(canClearOverride(LAB, field({ own_override: true })), false)
  assert.equal(canClearOverride(OFFICE, field({ own_override: true })), true)
  assert.equal(canClearOverride(OFFICE, field({ own_override: false })), false)
  assert.equal(canClearOverride(OFFICE, field({ own_override: true, draft: { op: "clear", value: null } })), false)
  assert.equal(buildClearOverride(LAB, field()), null)
  assert.equal(buildClearOverride(OFFICE, field({ own_override: true })).op, "clear")
})

test("rows with one price edit inline, rows with several expand, no empty tabs", () => {
  const single = { record: { id: 1 }, fields: [field()] }
  const multi = {
    record: { id: 2 },
    fields: [
      field({ field_key: "grade_price:2:1", tab: "grades" }),
      field({ field_key: "stage_price:2:3", tab: "stages" }),
      field({ field_key: "required_addon:2:9", kind: "required", tab: "addons" }),
    ],
  }
  assert.equal(singleEditableField(single).field_key, "product_base:1")
  assert.equal(rowHasDetail(single), false)
  assert.equal(singleEditableField(multi), null)
  assert.equal(rowHasDetail(multi), true)
  assert.deepEqual(groupFieldsByTab(multi.fields).map((g) => g.tab), ["grades", "stages"])
  // Product invoice view hides stage-only tabs (display only); one field is then left.
  assert.deepEqual(groupFieldsByTab(multi.fields, STAGE_ONLY_TABS).map((g) => g.tab), ["grades"])
  assert.equal(singleEditableField(multi, STAGE_ONLY_TABS).field_key, "grade_price:2:1")
})

test("required add-on flag pairs with its add-on price", () => {
  const price = field({ field_key: "addon_price:2:9" })
  const req = field({ field_key: "required_addon:2:9", kind: "required" })
  assert.equal(requiredFieldFor([price, req], price), req)
  assert.equal(requiredFieldFor([price], price), null)
})

test("patchFieldDraft touches only the matching field", () => {
  const rows = [{ record: { id: 1 }, fields: [field(), field({ field_key: "other" })] }]
  const next = patchFieldDraft(rows, "other", { op: "set", value: "1.00" })
  assert.equal(next[0].fields[1].draft.value, "1.00")
  assert.equal(next[0].fields[0].draft, null)
  assert.equal(rows[0].fields[1].draft, null)
})

test("tabs sent as labels hide by slug in the product view", () => {
  const fields = [field({ field_key: "a", tab: "Grades" }), field({ field_key: "b", tab: "Stages" }), field({ field_key: "c", tab: "Add-ons" })]
  assert.deepEqual(groupFieldsByTab(fields).map((g) => g.tab), ["Grades", "Stages", "Add-ons"])
  assert.deepEqual(groupFieldsByTab(fields, STAGE_ONLY_TABS).map((g) => g.tab), ["Grades", "Add-ons"])
  assert.equal(tabSlug("Add-ons"), "add_ons")
  assert.equal(tabFallbackLabel("Add-ons"), "Add-ons")
  assert.equal(tabFallbackLabel("product_details"), "Product details")
})

test("charge units from Product Management are shown as readable text", () => {
  assert.equal(chargeUnitLabel("per_stage"), "Per stage/slip")
  assert.equal(chargeUnitLabel("per_case"), "Per case")
  assert.equal(chargeUnitLabel("per_arch"), "Per arch")
  assert.equal(chargeUnitLabel("Per tooth"), "Per tooth")
  assert.equal(chargeUnitLabel(null), "")
})

test("pm_link entity references become Product Management routes", () => {
  assert.equal(pmLinkHref({ entity: "product", id: 310 }, "products"), "/lab-product-library/products?edit=310")
  assert.equal(pmLinkHref({ entity: "addon", id: 4 }, "addons"), "/lab-product-library/add-ons?edit=4")
  assert.equal(pmLinkHref({ entity: "stage", id: 9 }, "stages", "Try in"), "/lab-product-library/stages?edit=9&q=Try+in")
  assert.equal(pmLinkHref({ entity: "something_new", id: 4 }, "stages"), "/lab-product-library/stages?edit=4")
  assert.equal(pmLinkHref("/custom/path", "products"), "/custom/path")
  assert.equal(pmLinkHref(null, "products"), null)
})
