// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/teeth-method.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import {
  buildMethodChange,
  buildRangeEntries,
  checkRanges,
  draftErrorTitle,
  hasOwnTiers,
  incompleteLines,
  needsRangeEditor,
  rangeOptions,
  rangeRowsFromDraft,
  readonlyReasonText,
  shownStrategy,
  strategyLabel,
  tierKey,
} from "./teeth-method.ts"
import { rowHasDetail, singleEditableField } from "./fields.ts"

const t = (_key, fallback, opts = {}) => fallback.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts[k] ?? ""))

function record(over = {}) {
  return { id: 7, name: "Partial", code: null, category: null, pm_link: null, teeth_strategy: "same_per_tooth", teeth_strategy_draft: null, teeth_method_editable: true, teeth_method_readonly_reason: null, ...over }
}
function field(key, over = {}) {
  return { field_key: key, label: key, tab: "Teeth", applicable: true, inactive_reason: null, value: null, own_override: true, lab_default_value: null, draft: null, charge_unit: null, readonly: false, ...over }
}
const row = (rec = {}, fields = []) => ({ record: record(rec), fields })
const range = (over = {}) => ({ stage_id: 0, grade_id: 0, min: "1", max: "2", price: "", ...over })

test("radios show the pending method, else the published one", () => {
  assert.equal(shownStrategy(record()), "same_per_tooth")
  assert.equal(shownStrategy(record({ teeth_strategy_draft: "first_tooth_more" })), "first_tooth_more")
})

test("choosing a method: new one is a method entry, the published one undoes, the shown one is a no-op", () => {
  assert.deepEqual(buildMethodChange(record(), "first_tooth_more"), {
    kind: "entry",
    entry: { kind: "method", scope_type: "lab", scope_id: 0, field_key: "teeth_method:7", op: "set", mode: "first_tooth_more", payload: null },
  })
  assert.deepEqual(buildMethodChange(record({ teeth_strategy_draft: "custom_per_count" }), "same_per_tooth"), {
    kind: "remove",
    key: { scope_type: "lab", scope_id: 0, field_key: "teeth_method:7" },
  })
  assert.deepEqual(buildMethodChange(record({ teeth_strategy_draft: "custom_per_count" }), "custom_per_count"), { kind: "noop" })
  assert.deepEqual(buildMethodChange(record(), "same_per_tooth"), { kind: "noop" })
})

test("tier keys follow the backend form, n for an open end", () => {
  assert.equal(tierKey(7, { stage_id: 0, grade_id: 0, min_teeth: 1, max_teeth: 2 }), "teeth_tier:7:0:0:1-2")
  assert.equal(tierKey(7, { stage_id: 3, grade_id: 4, min_teeth: 5, max_teeth: null }), "teeth_tier:7:3:4:5-n")
})

test("range editor only for a custom switch on an editable product without its own ranges", () => {
  assert.equal(needsRangeEditor(row({ teeth_strategy_draft: "custom_per_count" })), true)
  assert.equal(needsRangeEditor(row({ teeth_strategy_draft: "first_tooth_more" })), false)
  assert.equal(needsRangeEditor(row({ teeth_strategy_draft: "custom_per_count", teeth_method_editable: false })), false)
  const own = row({ teeth_strategy_draft: "custom_per_count" }, [field("teeth_tier:7:0:0:1-2")])
  assert.equal(hasOwnTiers(own), true)
  assert.equal(needsRangeEditor(own), false)
  // Proposed ranges are not the product's own.
  assert.equal(needsRangeEditor(row({ teeth_strategy_draft: "custom_per_count" }, [field("teeth_tier:7:0:0:1-2", { proposed: true })])), true)
})

test("ranges: min, max, price, overlap within one stage and grade, at most 50", () => {
  assert.deepEqual(checkRanges([range(), range({ min: "3", max: "" })]), { ok: true, rows: [null, null], general: null })
  assert.equal(checkRanges([]).general, "empty")
  assert.equal(checkRanges(Array.from({ length: 51 }, (_, i) => range({ min: String(i + 1), max: String(i + 1) }))).general, "too_many")
  assert.deepEqual(checkRanges([range({ min: "0" })]).rows, ["min"])
  assert.deepEqual(checkRanges([range({ min: "3", max: "2" })]).rows, ["max"])
  assert.deepEqual(checkRanges([range({ max: "x" })]).rows, ["max"])
  assert.deepEqual(checkRanges([range({ price: "-1" })]).rows, ["price"])
  assert.deepEqual(checkRanges([range({ max: "" }), range({ min: "5", max: "6" })]).rows, ["overlap", "overlap"])
  assert.deepEqual(checkRanges([range(), range({ min: "2", max: "3" })]).rows, ["overlap", "overlap"])
  // Same counts on another stage do not overlap.
  assert.equal(checkRanges([range(), range({ stage_id: 3 })]).ok, true)
})

test("saving ranges sends the method entry with payload.tiers first, then a price per typed range", () => {
  const entries = buildRangeEntries(7, [range({ price: "150" }), range({ min: "3", max: "", price: "" })])
  assert.deepEqual(entries, [
    {
      kind: "method",
      scope_type: "lab",
      scope_id: 0,
      field_key: "teeth_method:7",
      op: "set",
      mode: "custom_per_count",
      payload: { tiers: [{ stage_id: 0, grade_id: 0, min_teeth: 1, max_teeth: 2 }, { stage_id: 0, grade_id: 0, min_teeth: 3, max_teeth: null }] },
    },
    { kind: "price", scope_type: "lab", scope_id: 0, field_key: "teeth_tier:7:0:0:1-2", op: "set", value: "150.00" },
  ])
})

test("editor rows come back from the draft with their drafted prices", () => {
  const r = row(
    { teeth_strategy_draft: "custom_per_count", teeth_method_draft_tiers: [{ stage_id: 0, grade_id: 0, min_teeth: 1, max_teeth: 2 }, { stage_id: 0, grade_id: 0, min_teeth: 3, max_teeth: null }] },
    [field("teeth_tier:7:0:0:1-2", { proposed: true, draft: { op: "set", value: "150.00" } }), field("teeth_tier:7:0:0:3-n", { proposed: true })],
  )
  assert.deepEqual(rangeRowsFromDraft(r), [
    { stage_id: 0, grade_id: 0, min: "1", max: "2", price: "150.00" },
    { stage_id: 0, grade_id: 0, min: "3", max: "", price: "" },
  ])
})

test("stage and grade options come from the product's price fields", () => {
  const r = row({}, [
    field("stage_price:7:5", { label: "Stage price · Partial · Try in" }),
    field("stage_first:7:5", { label: "Stage first tooth · Partial · Try in" }),
    field("grade_price:7:2", { label: "Grade price · Partial · Premium" }),
    field("stage_grade_price:7:6:2", { label: "Stage grade price · Partial · Finish · Premium" }),
  ])
  assert.deepEqual(rangeOptions(r), { stages: [{ id: 5, name: "Try in" }, { id: 6, name: "Finish" }], grades: [{ id: 2, name: "Premium" }] })
})

test("texts: method labels, read-only reasons and error codes", () => {
  assert.equal(strategyLabel(t, "first_tooth_more"), "First tooth costs more")
  assert.equal(strategyLabel(t, null), "Not priced per tooth")
  assert.match(readonlyReasonText(t, "shared_product"), /shared with other labs/)
  assert.match(readonlyReasonText(t, "not_lab_scope"), /Lab Default/)
  assert.match(readonlyReasonText(t, "not_teeth_based"), /not priced per tooth/)
  assert.match(draftErrorTitle(t, "method_shared_product"), /shared with other labs/)
  assert.match(draftErrorTitle(t, "field_not_editable"), /cannot be changed here/)
  assert.equal(draftErrorTitle(t, "validation_failed"), null)
})

test("publish error lines name the product, the method and the missing boxes", () => {
  const review = [
    { kind: "method", field_key: "teeth_method:7", product_id: 7, record_name: "Partial", blocking: [{ field_key: "teeth_first:7", label: "First tooth · Partial", reason: "blank" }] },
  ]
  assert.deepEqual(incompleteLines(t, [{ product_id: 7, strategy: "first_tooth_more", missing: ["teeth_first:7", "teeth_addl:7"] }], review), [
    "Partial: First tooth costs more still needs First tooth · Partial, teeth_addl:7",
  ])
  assert.deepEqual(incompleteLines(t, [{ product_id: 9, strategy: "custom_per_count", missing: [], no_tiers: true }], []), [
    "Product 9: Custom price for each count still needs price ranges",
  ])
})

test("a teeth-based product always opens its detail (the radios live there)", () => {
  const one = row({ teeth_strategy: "custom_per_count", teeth_strategy_draft: null }, [field("product_base:7", { tab: "Product" })])
  assert.equal(rowHasDetail(one), true)
  assert.equal(singleEditableField(one), null)
  const plain = row({ teeth_strategy: null }, [field("product_base:7", { tab: "Product" })])
  assert.equal(rowHasDetail(plain), false)
  assert.equal(singleEditableField(plain)?.field_key, "product_base:7")
})
