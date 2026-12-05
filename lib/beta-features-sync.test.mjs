import test from "node:test";
import assert from "node:assert/strict";

import { fetchOwnBetaFeatureKeys, sameKeys } from "./beta-features-sync.ts";

const BASE = "https://api.example.test/v1";

function fakeFetch(respond) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { impl, calls };
}

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("fetchOwnBetaFeatureKeys reads data.beta_features with the bearer token", async () => {
  const { impl, calls } = fakeFetch(() => json(200, { success: true, data: { beta_features: ["a", "b"] } }));

  assert.deepEqual(await fetchOwnBetaFeatureKeys(impl, `${BASE}/`, "tok"), ["a", "b"]);
  assert.equal(calls[0].url, `${BASE}/beta-features/me`);
  assert.equal(calls[0].init.headers.Authorization, "Bearer tok");
});

test("fetchOwnBetaFeatureKeys returns an empty list when the user has none", async () => {
  const { impl } = fakeFetch(() => json(200, { success: true, data: { beta_features: [] } }));
  assert.deepEqual(await fetchOwnBetaFeatureKeys(impl, BASE, "tok"), []);
});

test("fetchOwnBetaFeatureKeys returns null so callers keep current keys", async () => {
  const cases = [
    { name: "backend without the endpoint", respond: () => json(404, { message: "Not Found" }) },
    { name: "unauthorized", respond: () => json(401, { message: "Unauthenticated." }) },
    { name: "server error", respond: () => json(500, null) },
    { name: "network error", respond: () => { throw new TypeError("Failed to fetch"); } },
    { name: "body is not JSON", respond: () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad"); } }) },
    { name: "missing keys", respond: () => json(200, { success: true, data: {} }) },
    { name: "keys not strings", respond: () => json(200, { success: true, data: { beta_features: [1] } }) },
  ];
  for (const c of cases) {
    const { impl } = fakeFetch(c.respond);
    assert.equal(await fetchOwnBetaFeatureKeys(impl, BASE, "tok"), null, c.name);
  }
});

test("fetchOwnBetaFeatureKeys does not call the API without a base URL or token", async () => {
  const { impl, calls } = fakeFetch(() => json(200, { data: { beta_features: ["a"] } }));
  assert.equal(await fetchOwnBetaFeatureKeys(impl, "", "tok"), null);
  assert.equal(await fetchOwnBetaFeatureKeys(impl, BASE, ""), null);
  assert.equal(calls.length, 0);
});

test("sameKeys ignores order and detects additions, removals and missing lists", () => {
  assert.equal(sameKeys(["a", "b"], ["b", "a"]), true);
  assert.equal(sameKeys([], []), true);
  assert.equal(sameKeys(["a"], ["a", "b"]), false);
  assert.equal(sameKeys(["a", "b"], ["a"]), false);
  assert.equal(sameKeys(["a"], ["b"]), false);
  assert.equal(sameKeys(undefined, []), false);
});
