// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/access.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { pricingManagerAccess } from "./access.ts"

const has = (list) => (p) => list.includes(p)

test("no view permission means hidden", () => {
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has([]) }), "none")
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has(["access_product_management"]) }), "none")
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has(["view_product"]) }), "none")
})

test("view only is read-only, update is editable", () => {
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has(["access_product_management", "view_product"]) }), "view")
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has(["access_product_management", "update_product"]) }), "edit")
  assert.equal(pricingManagerAccess({ fullAccess: false, hasPermission: has(["access_product_management", "view_product", "update_product"]) }), "edit")
})

test("superadmin or acting lab admin is editable", () => {
  assert.equal(pricingManagerAccess({ fullAccess: true, hasPermission: has([]) }), "edit")
})
