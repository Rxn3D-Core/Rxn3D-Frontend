// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/repeat.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { buildRepeatEdit, repeatSummary, repeatView } from "./repeat.ts"

const LAB = { type: "lab", id: null }
const OFFICE = { type: "office", id: 7 }
const t = (_k, fallback, o = {}) => fallback.replace(/\{\{(\w+)\}\}/g, (_m, k) => String(o[k]))

function field(over = {}) {
  return {
    field_key: "repeat:5:first",
    label: "First repeat",
    tab: null,
    applicable: true,
    inactive_reason: null,
    kind: "repeat",
    mode: "percent",
    value: "50.00",
    source: null,
    own_override: true,
    lab_default_value: "50.00",
    draft: null,
    charge_unit: null,
    readonly: false,
    ...over,
  }
}

test("none, percent and fixed become repeat draft entries with the stage slot key", () => {
  assert.deepEqual(buildRepeatEdit(LAB, field(), "none", "").entry, {
    kind: "repeat",
    scope_type: "lab",
    scope_id: 0,
    field_key: "repeat:5:first",
    op: "set",
    mode: "none",
    value: null,
  })
  assert.equal(buildRepeatEdit(LAB, field(), "percent", "25").entry.value, "25.00")
  assert.equal(buildRepeatEdit(LAB, field(), "fixed", "$12.5").entry.value, "12.50")
})

test("percent must be 0 to 100 and a fixed amount must be a valid price; a missing number is not saved", () => {
  assert.deepEqual(buildRepeatEdit(LAB, field(), "percent", "101"), { kind: "error", reason: "percent_range" })
  assert.deepEqual(buildRepeatEdit(LAB, field(), "percent", "-1"), { kind: "error", reason: "percent_range" })
  assert.deepEqual(buildRepeatEdit(LAB, field(), "percent", ""), { kind: "error", reason: "value_required" })
  assert.deepEqual(buildRepeatEdit(LAB, field(), "fixed", "abc"), { kind: "error", reason: "amount_invalid" })
  assert.deepEqual(buildRepeatEdit(LAB, field(), "fixed", "-2"), { kind: "error", reason: "amount_invalid" })
  assert.equal(buildRepeatEdit(LAB, field(), "fixed", "0").entry.value, "0.00")
})

test("an unchanged rule is a no-op and Lab Default cannot inherit", () => {
  assert.equal(buildRepeatEdit(LAB, field(), "percent", "50").kind, "noop")
  assert.deepEqual(buildRepeatEdit(LAB, field(), "inherit", ""), { kind: "error", reason: "lab_inherit" })
})

test("inherit clears an own rule at office scope; with nothing own it does nothing", () => {
  assert.equal(buildRepeatEdit(OFFICE, field({ own_override: true }), "inherit", "").entry.op, "clear")
  assert.equal(buildRepeatEdit(OFFICE, field({ own_override: false }), "inherit", "").kind, "noop")
})

test("typing the published rule back removes the draft", () => {
  const f = field({ draft: { op: "set", mode: "fixed", value: "9.00" } })
  assert.equal(buildRepeatEdit(OFFICE, f, "percent", "50").kind, "remove")
})

test("repeatView shows the draft, a pending clear as inherit, and no own rule as inherit", () => {
  assert.equal(repeatView(OFFICE, field({ own_override: false })).choice, "inherit")
  assert.equal(repeatView(OFFICE, field()).choice, "percent")
  const d = repeatView(OFFICE, field({ draft: { op: "set", mode: "fixed", value: "9.00" } }))
  assert.deepEqual([d.choice, d.value, d.drafted], ["fixed", "9.00", true])
  const c = repeatView(OFFICE, field({ draft: { op: "clear", mode: "none", value: null } }))
  assert.deepEqual([c.choice, c.pendingClear], ["inherit", true])
  assert.equal(repeatView(LAB, field({ own_override: false })).choice, "percent")
})

test("summary text", () => {
  assert.equal(repeatSummary(t, "none", null), "No charge")
  assert.equal(repeatSummary(t, "percent", "50.00"), "50% of stage price")
  assert.equal(repeatSummary(t, "fixed", "20.00"), "$20.00")
  assert.equal(repeatSummary(t, "full", null), "Full stage price")
  assert.equal(repeatSummary(t, "percent", null), "Set percentage")
})
