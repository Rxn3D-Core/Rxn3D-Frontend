import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

test("the lab listing delegates stage matching and pagination to the API", () => {
  const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8")
  const context = readFileSync(new URL("./SlipContext.tsx", import.meta.url), "utf8")
  assert.match(page, /stage_name: stageFilter !== "All" \? stageFilter : undefined/)
  assert.match(context, /if \(requestQuery.stage_name\) params.set\("stage_name", requestQuery.stage_name\)/)
  const displayedRows = page.slice(page.indexOf("const slipsPage ="), page.indexOf("const handleLocationFilterChange"))
  assert.match(displayedRows, /labListingPagination\?\.last_page/)
  assert.doesNotMatch(displayedRows, /stageFilter|stageNames/)
})
