// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/price-lock.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { readPriceLock } from "./price-lock.ts"

test("missing fields mean not locked", () => {
  assert.deepEqual(readPriceLock(undefined), { locked: false, pricedAt: null, state: null })
  assert.deepEqual(readPriceLock({}), { locked: false, pricedAt: null, state: null })
  assert.equal(readPriceLock({ price_locked: false }).locked, false)
})

test("price_locked or a lock state marks the invoice locked, with the priced date", () => {
  assert.deepEqual(readPriceLock({ price_locked: true, priced_at: "2026-12-01T10:00:00Z" }), { locked: true, pricedAt: "2026-12-01T10:00:00Z", state: "locked" })
  assert.equal(readPriceLock({ price_lock_state: "frozen" }).state, "frozen")
  assert.equal(readPriceLock({ price_lock_state: "frozen" }).locked, true)
  assert.equal(readPriceLock({ price_lock_state: "bogus" }).locked, false)
})
