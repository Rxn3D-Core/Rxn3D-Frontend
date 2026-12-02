// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/money.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { formatMoney, moneyInputText, moneyState, normalizeMoney, parseMoneyInput, roundHalfUp, sameMoney } from "./money.ts"

test("blank and 0.00 are different values", () => {
  assert.equal(sameMoney(null, "0.00"), false)
  assert.equal(sameMoney("0.00", "0"), true)
  assert.equal(moneyState(null), "blank")
  assert.equal(moneyState(""), "blank")
  assert.equal(moneyState("0.00"), "zero")
  assert.equal(moneyState("0.01"), "value")
  assert.equal(formatMoney(null), "")
  assert.equal(formatMoney("0.00"), "$0.00")
  assert.equal(moneyInputText(null), "")
  assert.equal(moneyInputText("0"), "0.00")
})

test("parseMoneyInput: empty is a valid blank, zero is a real price", () => {
  assert.deepEqual(parseMoneyInput(""), { ok: true, value: null })
  assert.deepEqual(parseMoneyInput("   "), { ok: true, value: null })
  assert.deepEqual(parseMoneyInput("0"), { ok: true, value: "0.00" })
  assert.deepEqual(parseMoneyInput("$1,250.5"), { ok: true, value: "1250.50" })
  assert.deepEqual(parseMoneyInput("10.005"), { ok: true, value: "10.01" })
})

test("parseMoneyInput rejects negatives, text and huge values", () => {
  assert.deepEqual(parseMoneyInput("-1"), { ok: false, reason: "negative" })
  assert.deepEqual(parseMoneyInput("abc"), { ok: false, reason: "invalid" })
  assert.deepEqual(parseMoneyInput("1.2.3"), { ok: false, reason: "invalid" })
  assert.deepEqual(parseMoneyInput("-"), { ok: false, reason: "invalid" })
  assert.deepEqual(parseMoneyInput("1000000000"), { ok: false, reason: "too_large" })
})

test("rounding is half up", () => {
  assert.equal(roundHalfUp(1.005), 1.01)
  assert.equal(roundHalfUp(2.675), 2.68)
  assert.equal(normalizeMoney(12), "12.00")
  assert.equal(normalizeMoney(""), null)
  assert.equal(normalizeMoney(undefined), null)
})
