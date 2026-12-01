import test from "node:test";
import assert from "node:assert/strict";

import { findProductsUsingItem, findProductsUsingItems, turnedOffShades, productDetailUsesItem, toUsingProducts, PAGE_SIZE } from "./item-usage.ts";

const isFirstPage = (path) => /[?&]page=1(&|$)/.test(path);
const page = (rows, lastPage = 1) => ({ status: true, data: { data: rows, pagination: { last_page: lastPage } } });

test("toUsingProducts dedupes, keeps names and skips inactive links", () => {
  const rows = [
    { id: 1, name: "Crown" },
    { id: 1, name: "Crown again" },
    { id: 2, name: "Bridge", lab_impression_status: "Inactive", status: "Active" },
    { id: 3, name: "Denture", status: "Inactive" },
    { id: "4", name: "Night guard" },
    null,
  ];
  assert.deepEqual(toUsingProducts(rows), [
    { id: 1, name: "Crown" },
    { id: 4, name: "Night guard" },
  ]);
  assert.deepEqual(toUsingProducts(undefined), []);
});

test("productDetailUsesItem matches by brand / material id and ignores inactive links", () => {
  const detail = {
    teeth_shades: [{ id: 11, status: "Active", brand: { id: 5 } }],
    gum_shades: [{ id: 21, status: "Inactive", brand: { id: 7 } }],
    materials: [{ id: 31, material_id: 31, status: "Active" }],
  };
  assert.equal(productDetailUsesItem(detail, "teeth-shade", 5), true);
  assert.equal(productDetailUsesItem(detail, "teeth-shade", 6), false);
  assert.equal(productDetailUsesItem(detail, "gum-shade", 7), false, "inactive link on product");
  assert.equal(productDetailUsesItem(detail, "material", 31), true);
  assert.equal(productDetailUsesItem(detail, "material", 32), false);
  assert.equal(productDetailUsesItem(null, "material", 31), false);
});

test("impression: reads products from the impression detail", async () => {
  const calls = [];
  const fetchJson = async (path) => {
    calls.push(path);
    return { data: { id: 9, products: [{ id: 1, name: "Crown", lab_impression_status: "Active" }] } };
  };
  const result = await findProductsUsingItem({ type: "impression", itemId: 9, customerId: 42, fetchJson });
  assert.deepEqual(result, [{ id: 1, name: "Crown" }]);
  assert.deepEqual(calls, ["/library/impressions/9?customer_id=42"]);
});

test("retention-option: pages through with-products-categories and finds the option", async () => {
  const calls = [];
  const fetchJson = async (path) => {
    calls.push(path);
    if (isFirstPage(path)) return page([{ id: 1, products: [] }], 2);
    return page([{ id: 2, products: [{ id: 8, name: "Implant crown", status: "Active" }] }], 2);
  };
  const result = await findProductsUsingItem({ type: "retention-option", itemId: 2, customerId: 42, fetchJson });
  assert.deepEqual(result, [{ id: 8, name: "Implant crown" }]);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].startsWith(`/library/retention-options/with-products-categories?per_page=${PAGE_SIZE}&page=1`));
  assert.ok(calls.every((c) => c.endsWith("customer_id=42")));
});

test("material/shades: lists every product page and checks each detail", async () => {
  const details = {
    1: { materials: [{ material_id: 31, status: "Active" }] },
    2: { materials: [{ material_id: 99, status: "Active" }] },
    3: { materials: [{ material_id: 31, status: "Active" }], teeth_shades: [{ brand: { id: 5 }, status: "Active" }] },
  };
  const calls = [];
  const fetchJson = async (path) => {
    calls.push(path);
    if (path.startsWith("/library/products?")) {
      return isFirstPage(path) ? page([{ id: 1, name: "A" }, { id: 2, name: "B" }], 2) : page([{ id: 3, name: "C", status: "Inactive" }], 2);
    }
    const id = Number(path.match(/\/library\/products\/(\d+)/)[1]);
    return { data: details[id] };
  };
  const materials = await findProductsUsingItem({ type: "material", itemId: 31, customerId: null, fetchJson });
  assert.deepEqual(materials, [{ id: 1, name: "A" }, { id: 3, name: "C" }], "inactive products still count; second page is read");
  assert.equal(calls.filter((c) => c.startsWith("/library/products?")).length, 2);
  assert.ok(!calls.some((c) => c.includes("customer_id")), "no customer_id when none is known");

  const shades = await findProductsUsingItem({ type: "teeth-shade", itemId: 5, fetchJson });
  assert.deepEqual(shades, [{ id: 3, name: "C" }]);

  const unused = await findProductsUsingItem({ type: "gum-shade", itemId: 5, fetchJson });
  assert.deepEqual(unused, []);
});

test("a failed request rejects so the caller can fall back", async () => {
  const fetchJson = async () => {
    throw new Error("500");
  };
  await assert.rejects(findProductsUsingItem({ type: "material", itemId: 1, fetchJson }));
});

test("grades (RXN-156): matches the product grade link by grade id and ignores inactive links", async () => {
  const details = {
    1: { grades: [{ id: 3, grade_id: 3, status: "Active" }] },
    2: { grades: [{ id: 3, grade_id: 3, status: "Inactive" }] },
    3: { grades: [{ id: 4, grade_id: 4, status: "Active" }] },
  };
  const fetchJson = async (path) => {
    if (path.startsWith("/library/products?")) return page([{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }]);
    return { data: details[Number(path.match(/\/library\/products\/(\d+)/)[1])] };
  };
  assert.deepEqual(await findProductsUsingItem({ type: "grades", itemId: 3, fetchJson }), [{ id: 1, name: "A" }]);
  assert.deepEqual(await findProductsUsingItem({ type: "grades", itemId: 9, fetchJson }), []);
});

test("bulk (RXN-157): lists each product once and reads each product only once", async () => {
  const details = {
    1: { materials: [{ material_id: 31, status: "Active" }, { material_id: 32, status: "Active" }] },
    2: { materials: [{ material_id: 32, status: "Active" }] },
    3: { materials: [{ material_id: 99, status: "Active" }] },
  };
  const calls = [];
  const fetchJson = async (path) => {
    calls.push(path);
    if (path.startsWith("/library/products?")) return page([{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }]);
    return { data: details[Number(path.match(/\/library\/products\/(\d+)/)[1])] };
  };
  const result = await findProductsUsingItems({ type: "material", itemIds: [31, 32], fetchJson });
  assert.deepEqual(result, [{ id: 1, name: "A" }, { id: 2, name: "B" }]);
  assert.equal(calls.length, 4, "one list page and one request per product");
});

test("bulk (RXN-157): impression and retention option merge products across items", async () => {
  const impressions = async (path) => ({
    data: { products: path.includes("/9") ? [{ id: 1, name: "Crown" }] : [{ id: 1, name: "Crown" }, { id: 2, name: "Bridge" }] },
  });
  assert.deepEqual(await findProductsUsingItems({ type: "impression", itemIds: [9, 10], fetchJson: impressions }), [
    { id: 1, name: "Crown" },
    { id: 2, name: "Bridge" },
  ]);
  const retention = async () =>
    page([
      { id: 1, products: [{ id: 5, name: "X", status: "Inactive" }] },
      { id: 2, products: [{ id: 5, name: "X" }] },
    ]);
  assert.deepEqual(await findProductsUsingItems({ type: "retention-option", itemIds: [1, 2], fetchJson: retention }), [
    { id: 5, name: "X" },
  ]);
});

test("retention type (RXN-158): matches the product retention link and ignores inactive links", async () => {
  const details = {
    1: { retentions: [{ id: 6, retention_id: 6, status: "Active" }] },
    2: { retentions: [{ id: 6, retention_id: 6, status: "Inactive" }] },
    3: { retentions: [{ id: 7, retention_id: 7, status: "Active" }], retention_options: [{ id: 6, status: "Active" }] },
  };
  const fetchJson = async (path) => {
    if (path.startsWith("/library/products?")) return page([{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }]);
    return { data: details[Number(path.match(/\/library\/products\/(\d+)/)[1])] };
  };
  assert.deepEqual(await findProductsUsingItem({ type: "retention-type", itemId: 6, fetchJson }), [{ id: 1, name: "A" }]);
  assert.deepEqual(await findProductsUsingItems({ type: "retention-type", itemIds: [6, 7], fetchJson }), [
    { id: 1, name: "A" },
    { id: 3, name: "C" },
  ]);
});

test("single shade (RXN-160): lists shades turned off or removed", () => {
  const before = [
    { id: 1, name: "A1", enabled: true },
    { id: 2, name: "A2", enabled: true },
    { id: 3, name: "A3", enabled: false },
    { id: 4, name: "A4", enabled: true },
    { name: "unsaved", enabled: true },
  ];
  const after = [{ id: 1, name: "A1", enabled: false }, { id: 3, name: "A3", enabled: false }, { id: 4, name: "A4", enabled: true }];
  assert.deepEqual(turnedOffShades(before, after), [{ id: 1, name: "A1" }, { id: 2, name: "A2" }]);
  assert.deepEqual(turnedOffShades(before.slice(3, 4), after), []);
});

test("single shade (RXN-160): matches the product shade link, not the brand", async () => {
  const detail = {
    teeth_shades: [{ id: 11, teeth_shade_id: 11, status: "Active", brand: { id: 5 } }],
    gum_shades: [{ id: 21, gum_shade_id: 21, status: "Inactive", brand: { id: 7 } }],
  };
  assert.equal(productDetailUsesItem(detail, "teeth-shade-variant", 11), true);
  assert.equal(productDetailUsesItem(detail, "teeth-shade-variant", 5), false);
  assert.equal(productDetailUsesItem(detail, "gum-shade-variant", 21), false, "inactive link on product");
});
