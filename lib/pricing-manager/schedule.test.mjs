// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/schedule.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { checkSchedule, minScheduleDate, newIdempotencyKey } from "./schedule.ts"

const LA = "America/Los_Angeles"
const NOW = new Date("2026-12-02T12:00:00Z")

test("a future wall time in the lab zone becomes ISO with that zone's offset", () => {
  const r = checkSchedule({ date: "2026-12-10", time: "09:30" }, LA, NOW)
  assert.deepEqual(r, { ok: true, iso: "2026-12-10T09:30:00-08:00" })
  const summer = checkSchedule({ date: "2027-07-01", time: "00:00" }, LA, NOW)
  assert.equal(summer.ok && summer.iso, "2027-07-01T00:00:00-07:00")
})

test("the same wall time means a different instant in another zone", () => {
  const ny = checkSchedule({ date: "2026-12-10", time: "09:30" }, "America/New_York", NOW)
  assert.equal(ny.ok && ny.iso, "2026-12-10T09:30:00-05:00")
})

test("past, incomplete and invalid inputs are refused", () => {
  assert.deepEqual(checkSchedule({ date: "2026-12-01", time: "09:00" }, LA, NOW), { ok: false, reason: "past" })
  assert.deepEqual(checkSchedule({ date: "", time: "09:00" }, LA, NOW), { ok: false, reason: "incomplete" })
  assert.deepEqual(checkSchedule({ date: "2026-02-31", time: "09:00" }, LA, NOW), { ok: false, reason: "invalid" })
})

test("the earliest date is today in the lab zone", () => {
  assert.equal(minScheduleDate(LA, new Date("2026-12-02T03:00:00Z")), "2026-12-01")
})

test("idempotency keys are unique", () => {
  assert.notEqual(newIdempotencyKey(), newIdempotencyKey())
})
