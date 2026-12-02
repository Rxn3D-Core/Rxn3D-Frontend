import { test, expect, type Page } from "@playwright/test"
import {
  expectNoHorizontalOverflow,
  mockRequests,
  mockState,
  openPricingManager,
  PM_API,
  resetMock,
  signInLabAdmin,
  textSmallerThan,
} from "../pages/pricing-manager-helpers"

// RXN-171 (FE-3): review, publish, schedule, publications and price change logs, against the mock API.
// Run with --workers=1: all specs share one mock API state.
test.describe.configure({ mode: "serial", timeout: 120_000 })

const futureDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

async function editLabPrice(page: Page, recordId: number, key: string, value: string) {
  const input = page.getByTestId(`pm-price-${key}`)
  await input.fill(value)
  await input.press("Enter")
  await expect(page.getByTestId(`pm-price-${key}-undo`)).toBeVisible()
}

async function openReview(page: Page) {
  await page.getByTestId("pm-apply-changes").click()
  await expect(page.getByTestId("pm-review-modal")).toBeVisible()
  await expect(page.getByTestId("pm-review-totals")).toBeVisible()
}

test.describe("Pricing Manager FE-3 @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("floating Apply changes appears with a draft and the draft survives switches and reload @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await expect(page.getByTestId("pm-apply-changes")).toHaveCount(0)
    await editLabPrice(page, 5, "product_base:5", "95")
    await expect(page.getByTestId("pm-apply-changes")).toBeVisible()
    await expect(page.getByTestId("pm-apply-count")).toHaveText("1")
    // Section, scope and filter switches keep it.
    await page.getByTestId("pm-section-addons").click()
    await expect(page.getByTestId("pm-apply-changes")).toBeVisible()
    await page.goto("/lab-tools/pricing-manager?scope=group")
    await expect(page.getByTestId("pm-apply-changes")).toBeVisible()
    await page.goto("/lab-tools/pricing-manager")
    await page.getByTestId("pm-search").fill("zzz")
    await expect(page.getByTestId("pm-apply-count")).toHaveText("1")
    await page.reload()
    await expect(page.getByTestId("pm-apply-count")).toHaveText("1")
  })

  test("review lists changes from several scopes with old, new, affected, skipped and stale", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    // Lab Default change on a price two offices override (Summerlin and North Las Vegas have their own $0.00).
    await page.getByTestId("pm-expand-1").click()
    await editLabPrice(page, 1, "teeth_per_tooth:1", "92")
    // A group change and an office change, made from another scope.
    await page.goto("/lab-tools/pricing-manager?scope=group&scope_id=1")
    await page.getByTestId("pm-expand-1").click()
    await editLabPrice(page, 1, "teeth_per_tooth:1", "84")
    await page.goto("/lab-tools/pricing-manager?scope=office&scope_id=105")
    await page.getByTestId("pm-expand-1").click()
    await editLabPrice(page, 1, "teeth_per_tooth:1", "88")
    await page.request.post(`${PM_API}/__mock/mark-stale`, { data: { field_key: "teeth_per_tooth:1" } })
    await page.reload()
    await openReview(page)

    const lab = page.getByTestId("pm-review-row-lab-0-teeth_per_tooth:1")
    await expect(lab).toContainText("Single Crown")
    await expect(lab).toContainText("$90.00")
    await expect(lab).toContainText("$92.00")
    const labCells = lab.locator("td")
    await expect(labCells.nth(3)).toHaveText("4") // affected offices
    await expect(labCells.nth(4)).toHaveText("2") // skipped: offices with their own price
    await expect(page.getByTestId("pm-review-scope-group-1")).toContainText("Preferred Partners")
    await expect(page.getByTestId("pm-review-scope-office-105")).toContainText("Henderson Dental Care")
    await expect(page.getByTestId("pm-review-stale-note")).toBeVisible()
    await expect(page.getByTestId("pm-review-stale-teeth_per_tooth:1").first()).toContainText("Changed since you edited it")
    await expect(page.getByTestId("pm-review-totals")).toContainText("3 changes")
    // The note says about 1 to 2 minutes, not to the second.
    await expect(page.getByTestId("pm-publish-note")).toContainText("1 to 2 minutes")
    await expect(page.getByTestId("pm-review-modal")).not.toContainText(/csv|export|import/i)
  })

  test("publish now: one batch on a double click, progress, draft removed", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    await page.getByTestId("pm-publish").dblclick()
    await expect(page.getByTestId("pm-batch-1")).toBeVisible()
    await expect(page.getByTestId("pm-batch-1")).toContainText("1 to 2 minutes")
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    await expect(page.getByTestId("pm-batch-1-offices")).toContainText("of")
    const state = await mockState(page)
    expect(state.batches).toHaveLength(1)
    expect(state.lab["product_base:5"]).toBe("95.00")
    expect(state.draft).toBeNull()
    const publishes = (await mockRequests(page)).filter((r) => r.method === "POST" && r.path === "/draft/publish")
    expect(publishes).toHaveLength(1)
    expect(publishes[0].body.idempotency_key).toBeTruthy()
    expect(publishes[0].body.mode).toBe("now")
    await page.getByTestId("pm-review-done").click()
    await expect(page.getByTestId("pm-apply-changes")).toHaveCount(0)
    await expect(page.getByTestId("pm-draft-indicator")).toContainText("No draft changes")
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("95.00")
  })

  test("schedule in the lab time zone, then reschedule and cancel (entries return to the draft)", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "96")
    await openReview(page)
    await page.getByTestId("pm-mode-schedule").check()
    await expect(page.getByTestId("pm-schedule-zone")).toContainText("Pacific")
    // A time in the past is refused in the form.
    await page.getByTestId("pm-schedule-date").fill("2020-01-01")
    await page.getByTestId("pm-schedule-time").fill("09:00")
    await expect(page.getByTestId("pm-schedule-error")).toContainText("future")
    await expect(page.getByTestId("pm-publish")).toBeDisabled()
    await page.getByTestId("pm-schedule-date").fill(futureDay(3))
    await page.getByTestId("pm-schedule-time").fill("09:30")
    await expect(page.getByTestId("pm-publish")).toBeEnabled()
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "scheduled")
    await expect(page.getByTestId("pm-batch-1-when")).toContainText("9:30")
    const body = (await mockRequests(page)).find((r) => r.path === "/draft/publish")!.body
    expect(body.mode).toBe("schedule")
    expect(body.timezone).toBe("America/Los_Angeles")
    expect(body.effective_at).toMatch(/T09:30:00-0[78]:00$/)
    // Nothing applied yet.
    expect((await mockState(page)).lab["product_base:5"]).toBe("90.00")
    await page.getByTestId("pm-review-done").click()

    // Publications panel: reschedule, then cancel with a confirm step.
    await page.getByTestId("pm-publications-open").click()
    await page.getByTestId("pm-batch-1-resched").click()
    await page.getByTestId("pm-batch-1-resched-date").fill(futureDay(4))
    await page.getByTestId("pm-batch-1-resched-time").fill("10:15")
    await page.getByTestId("pm-batch-1-resched-save").click()
    await expect(page.getByTestId("pm-batch-1-when")).toContainText("10:15")
    await page.getByTestId("pm-batch-1-cancel").click()
    await expect(page.getByTestId("pm-batch-1-cancel-confirm")).toBeVisible()
    await page.getByTestId("pm-batch-1-cancel-yes").click()
    await expect(page.getByTestId("pm-publications-empty")).toBeVisible()
    await page.getByTestId("pm-publications-modal-close").click()
    // The scheduled change is back in the draft.
    await expect(page.getByTestId("pm-apply-count")).toHaveText("1")
    expect((await mockState(page)).lab["product_base:5"]).toBe("90.00")
  })

  test("a scheduled batch goes live when its time comes", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "97")
    await openReview(page)
    await page.getByTestId("pm-mode-schedule").check()
    await page.getByTestId("pm-schedule-date").fill(futureDay(2))
    await page.getByTestId("pm-schedule-time").fill("08:00")
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "scheduled")
    await page.getByTestId("pm-review-done").click()
    // The mock stands in for the per-minute scheduler.
    await page.request.post(`${PM_API}/__mock/run-scheduled`)
    await page.reload()
    await page.getByTestId("pm-publications-open").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "queued")
  })

  test("a partial batch shows the failed office and can be retried", async ({ page }) => {
    await resetMock(page, { publish: "partial" })
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "98")
    await openReview(page)
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "partial", { timeout: 20_000 })
    await expect(page.getByTestId("pm-batch-1-error")).toContainText("lock timeout")
    await expect(page.getByTestId("pm-batch-1-offices")).toContainText("Failed: 1")
    await page.getByTestId("pm-batch-1-retry").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    expect((await mockRequests(page)).some((r) => r.path === "/batches/1/retry")).toBe(true)
  })

  test("discard asks first; keep draft keeps it, discard deletes it", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    await page.getByTestId("pm-discard").click()
    await expect(page.getByTestId("pm-discard-confirm")).toBeVisible()
    expect((await mockState(page)).draft).not.toBeNull()
    await page.getByTestId("pm-discard-no").click()
    await expect(page.getByTestId("pm-discard")).toBeVisible()
    expect((await mockState(page)).draft).not.toBeNull()
    await page.getByTestId("pm-discard").click()
    await page.getByTestId("pm-discard-yes").click()
    await expect(page.getByTestId("pm-review-modal")).toHaveCount(0)
    await expect(page.getByTestId("pm-apply-changes")).toHaveCount(0)
    expect((await mockState(page)).draft).toBeNull()
  })

  test("a server refusal is shown and nothing is lost", async ({ page }) => {
    await resetMock(page, { publish: "fail" })
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-publish-error")).toContainText("blocked")
    await expect(page.getByTestId("pm-publish")).toBeEnabled()
    expect((await mockState(page)).draft).not.toBeNull()
  })

  test("view-only users get no Apply button and no publish controls", async ({ page }) => {
    await resetMock(page, { access: "view" })
    await signInLabAdmin(page, "view")
    await openPricingManager(page)
    await expect(page.getByTestId("pm-apply-changes")).toHaveCount(0)
    await expect(page.getByTestId("pm-change-logs-link")).toBeVisible()
  })

  test("text is at least 16px in the review modal", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    await page.getByTestId("pm-mode-schedule").check()
    expect(await textSmallerThan(page, '[data-testid="pm-review-modal"]')).toEqual([])
  })
})

test.describe("Price Change Logs @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("lists the log, filters by text, scope, product, author and dates, and has no export @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId("pm-log-row-2")).toContainText("Single Crown")
    await expect(page.getByTestId("pm-log-row-2")).toContainText("Preferred Partners")
    await expect(page.getByTestId("pm-log-row-2")).toContainText("$90.00")
    await expect(page.getByTestId("pm-log-row-2")).toContainText("$85.00")
    await expect(page.getByTestId("pm-log-row-2")).toContainText("Applied 2, skipped 0")
    await expect(page.getByTestId("pm-log-row-1")).toBeVisible()
    await expect(page.getByText(/csv|export|import/i)).toHaveCount(0)

    await page.getByTestId("pm-logs-text").fill("retired")
    await expect(page.getByTestId("pm-log-row-1")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-2")).toHaveCount(0)
    await page.getByTestId("pm-logs-clear").click()

    await page.getByTestId("pm-logs-scope").click()
    await page.getByRole("option", { name: "Group: Preferred Partners" }).click()
    await expect(page.getByTestId("pm-log-row-2")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-1")).toHaveCount(0)
    await page.getByTestId("pm-logs-clear").click()

    await page.getByTestId("pm-logs-product").click()
    await page.getByRole("option", { name: "Single Crown" }).click()
    await expect(page.getByTestId("pm-log-row-2")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-1")).toHaveCount(0)
    await page.getByTestId("pm-logs-clear").click()

    await page.getByTestId("pm-logs-author").click()
    await page.getByRole("option", { name: "Sam Manager" }).click()
    await expect(page.getByTestId("pm-log-row-2")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-1")).toHaveCount(0)
    await page.getByTestId("pm-logs-clear").click()

    await page.getByTestId("pm-logs-from").fill("2026-11-24")
    await page.getByTestId("pm-logs-to").fill("2026-11-30")
    await expect(page.getByTestId("pm-log-row-2")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-1")).toHaveCount(0)
    await page.getByTestId("pm-logs-text").fill("nothing matches this")
    await expect(page.getByTestId("pm-logs-empty")).toContainText("No changes match")
  })

  test("a publish shows up in the log", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    await page.getByTestId("pm-review-done").click()
    await page.getByTestId("pm-change-logs-link").click()
    await expect(page.getByTestId("pm-logs-table")).toBeVisible()
    await expect(page.getByTestId("pm-log-row-3")).toContainText("Standard Bridge")
    await expect(page.getByTestId("pm-log-row-3")).toContainText("$90.00")
    await expect(page.getByTestId("pm-log-row-3")).toContainText("$95.00")
    await expect(page.getByTestId("pm-log-row-3")).toContainText("Olivia Admin")
  })

  test("Jump to change opens and highlights the row; clicking away clears it", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    await page.getByTestId("pm-log-jump-2").click()
    await expect(page).toHaveURL(/section=products/)
    await expect(page).toHaveURL(/scope=group&scope_id=1/)
    const row = page.getByTestId("pm-row-1")
    await expect(row).toHaveAttribute("data-highlight", "true")
    await expect(row).toHaveCSS("background-color", "rgb(255, 251, 204)")
    // The price detail is open on the right tab.
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1")).toBeVisible()
    // The jump params are not sticky.
    await expect(page).not.toHaveURL(/highlight=/)
    await page.getByTestId("pm-title").click()
    await expect(row).not.toHaveAttribute("data-highlight", "true")
  })

  test("Jump to change on a removed row shows the saved snapshot", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    await page.getByTestId("pm-log-jump-1").click()
    await expect(page.getByTestId("pm-log-snapshot")).toBeVisible()
    const body = page.getByTestId("pm-log-snapshot-body")
    await expect(body).toContainText("Retired Bridge")
    await expect(body).toContainText("$80.00")
    await expect(body).toContainText("$85.00")
    await expect(body).toContainText("Olivia Admin")
    expect(await textSmallerThan(page, '[data-testid="pm-log-snapshot"]')).toEqual([])
  })

  test("text is at least 16px on the log page", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    expect(await textSmallerThan(page, '[data-testid="pm-change-logs-page"]')).toEqual([])
  })
})

test.describe("FE-3 on a phone @ 375", () => {
  test.use({ viewport: { width: 375, height: 800 } })

  test("review and the change log can be read without sideways page scroll", async ({ page }, testInfo) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    const box = await page.getByTestId("pm-review-modal").boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(375.5)
    await page.screenshot({ path: testInfo.outputPath("rxn-162-fe3-review-375.png") })
    await page.getByTestId("pm-review-close").click()
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: testInfo.outputPath("rxn-162-fe3-logs-375.png") })
  })
})

test.describe("FE-3 on a tablet @ 768", () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  test("review modal and change log fit", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await editLabPrice(page, 5, "product_base:5", "95")
    await openReview(page)
    const box = await page.getByTestId("pm-review-modal").boundingBox()
    expect(box!.x + box!.width).toBeLessThanOrEqual(768.5)
    await page.getByTestId("pm-review-close").click()
    await page.goto("/lab-tools/pricing-manager/change-logs")
    await expect(page.getByTestId("pm-logs-table")).toBeVisible({ timeout: 60_000 })
    await expectNoHorizontalOverflow(page)
  })
})
