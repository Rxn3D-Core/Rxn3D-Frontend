import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"

const store = new Map()
globalThis.window = {
  sessionStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
}

const { loadSlipListingSelection, saveSlipListingSelection, clearSlipListingSelections } =
  await import("./slip-listing-selection.ts")

beforeEach(() => store.clear())

test("a saved selection is restored for the same profile", () => {
  saveSlipListingSelection("lab", 7, [1, 2])
  assert.deepEqual(loadSlipListingSelection("lab", 7), [1, 2])
})

test("lab and office selections are separate", () => {
  saveSlipListingSelection("lab", 7, [1])
  assert.deepEqual(loadSlipListingSelection("office", 7), [])
})

test("another customer's selection is not carried over", () => {
  saveSlipListingSelection("lab", 7, [1])
  assert.deepEqual(loadSlipListingSelection("lab", 8), [])
  assert.deepEqual(loadSlipListingSelection("lab", null), [])
})

test("clearing forgets both listings", () => {
  saveSlipListingSelection("lab", 7, [1])
  saveSlipListingSelection("office", 7, [2])
  clearSlipListingSelections()
  assert.deepEqual(loadSlipListingSelection("lab", 7), [])
  assert.deepEqual(loadSlipListingSelection("office", 7), [])
})

test("bad stored data is ignored", () => {
  store.set("rxn3d.slip-listing.lab.selected", "{oops")
  assert.deepEqual(loadSlipListingSelection("lab", 7), [])
  store.set("rxn3d.slip-listing.lab.selected", JSON.stringify({ customerId: 7, ids: [3, "4", null] }))
  assert.deepEqual(loadSlipListingSelection("lab", 7), [3])
})
