import assert from "node:assert/strict"
import test from "node:test"

test("lists every lab library stage once regardless of slip or product selection", async (t) => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://lab.example/v1"
  const { fetchLabStageNames } = await import("./lab-stage-options.ts")
  t.mock.method(globalThis, "fetch", async (url) => {
    const request = new URL(url)
    assert.equal(request.pathname, "/v1/library/stages")
    assert.deepEqual(Object.fromEntries(request.searchParams), { customer_id: "12", lang: "en" })
    return Response.json({ data: [
      { name: "Try in with teeth" }, { name: "Finish" }, { name: "Finish" },
      { name: "Bite block with Metal Mesh", status: "Inactive" },
    ] })
  })
  assert.deepEqual(await fetchLabStageNames(12), ["Bite block with Metal Mesh", "Finish", "Try in with teeth"])
})
