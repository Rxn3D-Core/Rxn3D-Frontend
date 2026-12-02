// Run: node --import ./test-alias-loader.mjs --test lib/pricing-manager/sections.test.mjs
import assert from "node:assert/strict"
import test from "node:test"
import { parseSection, pricingManagerHref, sectionForProductManagementPath, sectionsForView } from "./sections.ts"

test("sections match the handoff and drop stage-only ones in the product view", () => {
  assert.deepEqual(
    sectionsForView("stage").map((s) => s.id),
    ["products", "addons", "stages", "repeat_stages", "materials", "abutments", "implants", "advanced_fields"],
  )
  assert.equal(sectionsForView("product").some((s) => s.id === "stages"), false)
  assert.equal(sectionsForView("product").some((s) => s.id === "repeat_stages"), false)
})

test("unknown section falls back to products", () => {
  assert.equal(parseSection("nope"), "products")
  assert.equal(parseSection(null), "products")
  assert.equal(parseSection("materials"), "materials")
})

test("Product Management paths map to their pricing section", () => {
  assert.equal(sectionForProductManagementPath("/lab-product-library/products"), "products")
  assert.equal(sectionForProductManagementPath("/lab-product-library/products/"), "products")
  assert.equal(sectionForProductManagementPath("/lab-product-library/add-ons"), "addons")
  assert.equal(sectionForProductManagementPath("/lab-product-library/add-ons-category"), null)
  assert.equal(sectionForProductManagementPath("/lab-product-library/material"), "materials")
  assert.equal(sectionForProductManagementPath("/lab-product-library/implant-library"), "implants")
  assert.equal(sectionForProductManagementPath("/lab-product-library/abutment-library"), "abutments")
  assert.equal(sectionForProductManagementPath("/lab-product-library/advance-fields"), "advanced_fields")
  assert.equal(sectionForProductManagementPath("/lab-product-library/grades"), null)
  assert.equal(sectionForProductManagementPath(null), null)
})

test("pricingManagerHref builds a query string", () => {
  assert.equal(pricingManagerHref("addons"), "/lab-tools/pricing-manager?section=addons")
  assert.equal(pricingManagerHref("products", { scope: "office", scope_id: 4, x: null }), "/lab-tools/pricing-manager?section=products&scope=office&scope_id=4")
})
