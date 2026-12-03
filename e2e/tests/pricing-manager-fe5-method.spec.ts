import { test, expect, type Page } from "@playwright/test"
import { expectNoHorizontalOverflow, mockState, openPricingManager, resetMock, signInLabAdmin } from "../pages/pricing-manager-helpers"

// RXN-178: change a product's teeth pricing method through the draft, against the mock API.
// Product 11 "Flexible Partial" is lab-owned (editable); product 1 "Single Crown" is a shared product (read-only).
// Run with --workers=1: all specs share one mock API state.
test.describe.configure({ mode: "serial", timeout: 120_000 })

const SHOTS = process.env.E2E_SHOTS_DIR

async function openTeeth(page: Page, id: number) {
  await page.getByTestId("pm-search").fill(id === 11 ? "flexible" : "single crown")
  await expect(page.getByTestId(`pm-row-${id}`)).toBeVisible()
  await page.getByTestId(`pm-expand-${id}`).click()
  const tab = page.getByTestId(`pm-detail-tab-${id}-teeth`)
  if (await tab.count()) await tab.click()
  await expect(page.getByTestId(`pm-teeth-method-${id}`)).toBeVisible()
}

async function setPrice(page: Page, key: string, value: string) {
  const input = page.getByTestId(`pm-price-${key}`)
  await input.fill(value)
  await input.press("Enter")
  await expect(page.getByTestId(`pm-price-${key}-undo`)).toBeVisible()
}

const methodEntry = async (page: Page, id: number) =>
  ((await mockState(page)).draft?.entries ?? []).find((e: any) => e.field_key === `teeth_method:${id}`)

test.describe("Teeth pricing method @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("switch method -> review blocks -> fill prices -> publish -> change log @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await openTeeth(page, 11)
    await expect(page.getByTestId("pm-teeth-method-11-same_per_tooth")).toBeChecked()
    await expect(page.getByTestId("pm-teeth-method-11-first_tooth_more")).toBeEnabled()
    await expect(page.getByTestId("pm-teeth-method-hint-11")).toBeVisible()

    await page.getByTestId("pm-teeth-method-11-first_tooth_more").check()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toContainText("Pending change")
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toContainText("Same price per tooth")
    expect(await methodEntry(page, 11)).toMatchObject({ kind: "method", scope_type: "lab", scope_id: 0, op: "set", mode: "first_tooth_more" })
    // The boxes follow the pending method: first and additional tooth, no per-tooth price.
    await expect(page.getByTestId("pm-price-teeth_first:11")).toBeVisible()
    await expect(page.getByTestId("pm-price-teeth_per_tooth:11")).toHaveCount(0)
    if (SHOTS) await page.getByTestId("pm-expanded-11").screenshot({ path: `${SHOTS}/method-pending-1280.png` })

    // Review lists the method row with its blockers; publishing is refused with a clear message and the draft is kept.
    await page.getByTestId("pm-apply-changes").click()
    const row = page.getByTestId("pm-review-row-lab-0-teeth_method:11")
    await expect(row).toContainText("Flexible Partial · Teeth pricing method")
    await expect(row).toContainText("Same price per tooth")
    await expect(row).toContainText("First tooth costs more")
    await expect(page.getByTestId("pm-review-method-offices-teeth_method:11")).toContainText("old method: 1")
    await expect(page.getByTestId("pm-review-blocking-teeth_method:11")).toContainText("First tooth · Flexible Partial (not set)")
    await page.getByTestId("pm-publish").click()
    const err = page.getByTestId("pm-publish-method-incomplete")
    await expect(err).toContainText("Fill in the prices of the new teeth pricing method")
    await expect(err).toContainText("Flexible Partial: First tooth costs more still needs First tooth · Flexible Partial, Additional tooth · Flexible Partial")
    if (SHOTS) await page.getByTestId("pm-review-modal").screenshot({ path: `${SHOTS}/method-review-blocked-1280.png` })
    expect(await methodEntry(page, 11)).toBeTruthy()
    await page.getByTestId("pm-review-close").click()

    // Fill in the new prices; a zero still blocks.
    await setPrice(page, "teeth_first:11", "80")
    await setPrice(page, "teeth_addl:11", "0")
    await page.getByTestId("pm-apply-changes").click()
    await expect(page.getByTestId("pm-review-blocking-teeth_method:11")).toContainText("Additional tooth · Flexible Partial (price is 0.00)")
    await page.getByTestId("pm-review-close").click()
    await setPrice(page, "teeth_addl:11", "25")

    await page.getByTestId("pm-apply-changes").click()
    await expect(page.getByTestId("pm-review-row-lab-0-teeth_method:11")).toBeVisible()
    await expect(page.getByTestId("pm-review-blocking-teeth_method:11")).toHaveCount(0)
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    await page.getByTestId("pm-review-done").click()

    // Published: the radio is the new method and nothing is pending.
    await expect(page.getByTestId("pm-teeth-method-11-first_tooth_more")).toBeChecked()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toHaveCount(0)

    await page.goto("/lab-tools/pricing-manager/change-logs")
    const log = page.locator('[data-testid^="pm-log-change-"]', { hasText: "First tooth costs more" })
    await expect(log).toContainText("Same price per tooth")
    await expect(log).toContainText("First tooth costs more")
    await expect(page.getByTestId("pm-logs-table")).toContainText("Flexible Partial · Teeth pricing method")
    if (SHOTS) await page.getByTestId("pm-logs-table").screenshot({ path: `${SHOTS}/method-change-log-1280.png` })
  })

  test("choosing the published method again undoes the switch; Undo does the same", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await openTeeth(page, 11)
    await page.getByTestId("pm-teeth-method-11-first_tooth_more").check()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toBeVisible()
    await expect(page.getByTestId("pm-detail-tab-11-teeth").locator("span")).toHaveCount(1) // draft dot
    await page.getByTestId("pm-teeth-method-11-same_per_tooth").check()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toHaveCount(0)
    expect(await methodEntry(page, 11)).toBeUndefined()

    await page.getByTestId("pm-teeth-method-11-first_tooth_more").check()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toBeVisible()
    await page.getByTestId("pm-teeth-method-undo-11").click()
    await expect(page.getByTestId("pm-teeth-method-11-same_per_tooth")).toBeChecked()
    await expect(page.getByTestId("pm-teeth-method-pending-11")).toHaveCount(0)
    expect(await methodEntry(page, 11)).toBeUndefined()
  })

  test("custom prices with no ranges: define ranges, validate, price them, publish creates them", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await openTeeth(page, 11)
    await page.getByTestId("pm-teeth-method-11-custom_per_count").check()
    const editor = page.getByTestId("pm-teeth-range-editor-11")
    await expect(editor).toBeVisible()
    expect(await methodEntry(page, 11)).toMatchObject({ mode: "custom_per_count", payload: null })

    // Overlap is refused before anything is sent.
    await page.getByTestId("pm-teeth-range-0-max").fill("3")
    await page.getByTestId("pm-teeth-range-add").click()
    await expect(page.getByTestId("pm-teeth-range-1-min")).toHaveValue("4")
    await page.getByTestId("pm-teeth-range-1-min").fill("2")
    await page.getByTestId("pm-teeth-range-save").click()
    await expect(page.getByTestId("pm-teeth-range-error-1")).toContainText("overlaps")
    expect((await methodEntry(page, 11)).payload).toBeNull()

    await page.getByTestId("pm-teeth-range-1-min").fill("4")
    await page.getByTestId("pm-teeth-range-0-price").fill("150")
    if (SHOTS) await editor.screenshot({ path: `${SHOTS}/method-range-editor-1280.png` })
    await page.getByTestId("pm-teeth-range-save").click()

    // The proposed ranges show in the compact grid, priced from the editor where a price was typed.
    await expect(page.getByTestId("pm-teeth-proposed-teeth_tier:11:0:0:1-3")).toBeVisible()
    await expect(page.getByTestId("pm-teeth-proposed-teeth_tier:11:0:0:4-n")).toBeVisible()
    await expect(page.getByTestId("pm-price-teeth_tier:11:0:0:1-3")).toHaveValue("150.00")
    const entries = (await mockState(page)).draft.entries
    expect(entries.find((e: any) => e.field_key === "teeth_method:11").payload.tiers).toEqual([
      { stage_id: 0, grade_id: 0, min_teeth: 1, max_teeth: 3 },
      { stage_id: 0, grade_id: 0, min_teeth: 4, max_teeth: null },
    ])

    // The open range still needs a price; then it can be published and the ranges become real.
    await page.getByTestId("pm-apply-changes").click()
    await expect(page.getByTestId("pm-review-blocking-teeth_method:11")).toContainText("4+ teeth")
    await page.getByTestId("pm-review-close").click()
    await setPrice(page, "teeth_tier:11:0:0:4-n", "300")
    await page.getByTestId("pm-apply-changes").click()
    await expect(page.getByTestId("pm-review-blocking-teeth_method:11")).toHaveCount(0)
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    await page.getByTestId("pm-review-done").click()
    await expect(page.getByTestId("pm-teeth-method-11-custom_per_count")).toBeChecked()
    await expect(page.getByTestId("pm-teeth-range-editor-11")).toHaveCount(0)
    await expect(page.getByTestId("pm-price-teeth_tier:11:0:0:4-n")).toHaveValue("300.00")
    expect((await mockState(page)).tiers["11"]).toHaveLength(2)
  })

  test("read-only: a shared product and other scopes show the reason", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await openTeeth(page, 1)
    await expect(page.getByTestId("pm-teeth-method-1-first_tooth_more")).toBeDisabled()
    await expect(page.getByTestId("pm-teeth-method-reason-1")).toContainText("shared with other labs")

    await page.goto("/lab-tools/pricing-manager?scope=group&scope_id=1")
    await expect(page.getByTestId("pricing-manager-page")).toBeVisible({ timeout: 60_000 })
    await openTeeth(page, 11)
    await expect(page.getByTestId("pm-teeth-method-11-first_tooth_more")).toBeDisabled()
    await expect(page.getByTestId("pm-teeth-method-reason-11")).toContainText("Switch to Lab Default")
  })

  test("a refused switch shows a readable toast and keeps the published method", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    // The section says editable, but the server refuses (as when Product Management shared the row meanwhile).
    await page.route("**/library/pricing-manager/draft/entries*", (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ success: false, message: "x", error: "method_shared_product", errors: {} }) })
        : route.continue(),
    )
    await openPricingManager(page)
    await openTeeth(page, 11)
    await page.getByTestId("pm-teeth-method-11-first_tooth_more").check()
    await expect(page.getByText("This product is shared with other labs, so its teeth pricing method can only be changed in Product Management.")).toBeVisible()
    await expect(page.getByTestId("pm-teeth-method-11-same_per_tooth")).toBeChecked()
  })
})

for (const [name, width, height] of [["tablet", 768, 1024], ["phone", 375, 812]] as const) {
  test.describe(`Teeth pricing method @ ${name}`, () => {
    test.use({ viewport: { width, height } })

    test(`radios and range editor fit without page overflow @${name}`, async ({ page }) => {
      await resetMock(page)
      await signInLabAdmin(page)
      await openPricingManager(page)
      await openTeeth(page, 11)
      await page.getByTestId("pm-teeth-method-11-custom_per_count").check()
      await expect(page.getByTestId("pm-teeth-range-editor-11")).toBeVisible()
      await expectNoHorizontalOverflow(page)
      if (SHOTS) await page.getByTestId("pm-expanded-11").screenshot({ path: `${SHOTS}/method-range-editor-${width}.png` })
    })
  })
}
