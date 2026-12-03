import { test, expect } from "@playwright/test"
import {
  expectNoHorizontalOverflow,
  mockRequests,
  mockState,
  openPricingManager,
  resetMock,
  signInLabAdmin,
  textSmallerThan,
} from "../pages/pricing-manager-helpers"

// Run with --workers=1: all specs share one mock API state.
// RXN-168 (FE-1): Pricing Manager shell and Lab Default grid, against the mock API (e2e/mock/rxn-162-mock-api.mjs).
// Start the mock on 8162 and the app copy on 3162 with NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8162.
test.describe.configure({ mode: "serial", timeout: 120_000 }) // one mock, one state; first test pays the compile

test.describe("Pricing Manager FE-1 @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("loads with all sections and Lab Default as the starting scope @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    for (const id of ["products", "addons", "stages", "materials", "abutments", "implants", "advanced_fields"]) {
      await expect(page.getByTestId(`pm-section-${id}`)).toBeVisible()
    }
    // FE-1 shipped Lab Default only; FE-2 adds the other two (see pricing-manager-fe2.spec.ts).
    // Lab Default is the starting scope: no scope picker, no scope in the URL.
    await expect(page.getByTestId("pm-scope-bar")).toHaveCount(0)
    // Lab Default has no Source column.
    await expect(page.getByTestId("pm-table")).toBeVisible()
    await expect(page.getByRole("columnheader", { name: "Source" })).toHaveCount(0)
    // The invoice view switch is hidden.
    await expect(page.getByTestId("pm-invoice-banner")).toHaveCount(0)
    // No CSV controls.
    await expect(page.getByText(/csv|import|export/i)).toHaveCount(0)
  })

  test("teeth pricing shows its method, and every section has a base price column @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    // Flipper is priced with custom tiers: the method radios show it and only the tiers are listed.
    await page.getByTestId("pm-expand-3").click()
    const panel = page.getByTestId("pm-detail-table-3")
    await expect(panel.getByRole("radio", { name: "Custom price for each count" })).toBeChecked()
    await expect(panel.getByRole("radio", { name: "Same price per tooth" })).not.toBeChecked()
    // The counts are compact price boxes in a wrapping grid (like the Product Management editor), not one table row each.
    await expect(panel.getByRole("table")).toHaveCount(0)
    await expect(page.getByTestId("pm-teeth-grid-3")).toBeVisible()
    await expect(page.getByTestId("pm-field-row-teeth_tier:3:S0:G0:1-2")).toContainText("1-2 teeth")
    const first = await page.getByTestId("pm-field-row-teeth_tier:3:S0:G0:1-2").boundingBox()
    const second = await page.getByTestId("pm-field-row-teeth_tier:3:S0:G0:3-5").boundingBox()
    expect(first && second && Math.abs(first.y - second.y) < 4).toBeTruthy() // side by side on one row
    expect(first && second && second.x > first.x).toBeTruthy() // in tooth-count order

    // Stages: base price column, plain Code header, no Category column.
    await page.getByTestId("pm-section-stages").click()
    await expect(page.getByRole("columnheader", { name: "Base price" })).toBeVisible()
    await expect(page.getByRole("columnheader", { name: "Code", exact: true })).toBeVisible()
    await expect(page.getByRole("columnheader", { name: /Category/ })).toHaveCount(0)
    await expect(page.getByTestId("pm-price-stage_base:1")).toBeVisible()

    for (const [id, key] of [["addons", "addon_base:13"], ["materials", "material_base:6"], ["advanced_fields", "adv_field:31"]]) {
      await page.getByTestId(`pm-section-${id}`).click()
      await expect(page.getByRole("columnheader", { name: "Base price" })).toBeVisible()
      await expect(page.getByTestId(`pm-price-${key}`)).toBeVisible()
    }
  })

  test("every column header sorts: ascending, descending, then back to the default order", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    const firstRow = () => page.locator('[data-testid="pm-table"] tbody tr[data-testid^="pm-row-"]').first().getAttribute("data-testid")

    const defaultFirst = await firstRow()
    for (const column of ["name", "code", "category", "stage_type", "price"]) {
      const head = page.getByTestId(`pm-sort-${column}`)
      await head.click()
      await expect(head.locator("xpath=..")).toHaveAttribute("aria-sort", "ascending")
      const asc = await firstRow()
      await head.click()
      await expect(head.locator("xpath=..")).toHaveAttribute("aria-sort", "descending")
      await expect.poll(firstRow).not.toBe(asc)
      await head.click()
      await expect(head.locator("xpath=..")).toHaveAttribute("aria-sort", "none")
      await expect.poll(firstRow).toBe(defaultFirst)
    }

    // The other sections sort too: add-ons by name and base price, stages by code.
    await page.getByTestId("pm-section-addons").click()
    await expect(page.getByTestId("pm-sort-name")).toBeVisible()
    await expect(page.getByTestId("pm-sort-price")).toBeVisible()
    await page.getByTestId("pm-section-stages").click()
    await expect(page.getByTestId("pm-sort-code")).toBeVisible()
    await page.getByTestId("pm-section-repeat_stages").click()
    await expect(page.getByTestId("pm-sort-name")).toBeVisible()
  })

  test("the entries per page selector sits under the table with the page count", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    const footer = page.getByTestId("pm-pagination")
    await expect(footer.getByTestId("pm-per-page")).toBeVisible()
    await expect(page.getByTestId("pm-filters").getByTestId("pm-per-page")).toHaveCount(0)
    await expect(footer).toContainText("Showing 1-")
  })

  test("blank and $0.00 look different", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    // Clear Aligners is blank, Single Crown is a real price.
    const blank = page.getByTestId("pm-price-product_base:9")
    await expect(blank).toHaveAttribute("data-money-state", "blank")
    await expect(blank).toHaveValue("")
    await expect(page.getByTestId("pm-price-product_base:9-blank")).toContainText("Not set")

    // Flipper wire clasp is an explicit $0.00.
    await page.getByTestId("pm-expand-3").click()
    await page.getByTestId("pm-detail-tab-3-add_ons").click()
    const zero = page.getByTestId("pm-price-addon_price:3:13")
    await expect(zero).toHaveAttribute("data-money-state", "zero")
    await expect(zero).toHaveValue("0.00")
    await expect(page.getByTestId("pm-price-addon_price:3:13-zero")).toContainText("Explicit $0.00")
    // The acrylic clasp next to it is blank, not zero.
    await expect(page.getByTestId("pm-price-addon_price:3:15")).toHaveAttribute("data-money-state", "blank")
  })

  test("master/detail shows only configured tabs and a Product Management link", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    // Single price rows edit directly; the denture expands into Grades / Stages / Add-ons only.
    await expect(page.getByTestId("pm-price-product_base:5")).toBeVisible()
    await expect(page.getByTestId("pm-expand-5")).toHaveCount(0)
    await page.getByTestId("pm-show-detail-2").click()
    await expect(page.getByTestId("pm-detail-tab-2-grades")).toBeVisible()
    await expect(page.getByTestId("pm-detail-tab-2-stages")).toBeVisible()
    await expect(page.getByTestId("pm-detail-tab-2-add_ons")).toBeVisible()
    await expect(page.getByTestId("pm-detail-tab-2-materials")).toHaveCount(0)
    await expect(page.getByTestId("pm-price-grade_price:2:1")).toHaveValue("250.00")
    await page.getByTestId("pm-detail-tab-2-stages").click()
    await expect(page.getByTestId("pm-price-stage_grade_price:2:5:2")).toHaveValue("145.00")
    // Flipper tiers are edited by range, not one cell per tooth count.
    await page.getByTestId("pm-expand-3").click()
    await expect(page.getByTestId("pm-field-row-teeth_tier:3:S0:G0:3-5")).toContainText("3-5 teeth")
    await expect(page.getByTestId("pm-field-row-teeth_tier:3:S0:G0:3-5").locator("input")).toHaveValue("130.00")
    // The eye opens the record in Product Management.
    await expect(page.getByTestId("pm-eye-5")).toHaveAttribute("href", "/lab-product-library/products?edit=5&q=Standard+Bridge")
    // One toggle: it offers Expand All until every row is open, then Collapse All.
    await page.getByTestId("pm-expand-all").click()
    await expect(page.getByTestId("pm-expanded-2")).toBeVisible()
    await expect(page.getByTestId("pm-expand-all")).toHaveCount(0)
    await page.getByTestId("pm-collapse-all").click()
    await expect(page.getByTestId("pm-expanded-2")).toHaveCount(0)
    await expect(page.getByTestId("pm-expand-all")).toBeVisible()
  })

  test("an edit is a server draft overlay that survives section, filter and reload", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    const input = page.getByTestId("pm-price-product_base:5")
    await input.fill("95")
    await input.press("Enter")
    await expect(page.getByTestId("pm-draft-chip").first()).toBeVisible()
    await expect(page.getByTestId("pm-draft-indicator")).toContainText("1")
    // Nothing is published: the Lab Default value is still 90.00 on the server, the draft holds 95.00.
    const state = await mockState(page)
    expect(state.lab["product_base:5"]).toBe("90.00")
    expect(state.draft.entries[0]).toMatchObject({ field_key: "product_base:5", scope_type: "lab", scope_id: 0, op: "set", value: "95.00" })

    // Section switch and back.
    await page.getByTestId("pm-section-addons").click()
    await expect(page.getByTestId("pm-price-addon_base:13")).toBeVisible()
    await page.getByTestId("pm-section-products").click()
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("95.00")
    // Filter change.
    await page.getByTestId("pm-search").fill("bridge")
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("95.00")
    // Reload: the draft comes back from the server.
    await page.reload()
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("95.00")
    await expect(page.getByTestId("pm-draft-indicator")).toContainText("1")
    // Undo drops the draft entry.
    await page.getByTestId("pm-price-product_base:5-undo").click()
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("90.00")
    await expect(page.getByTestId("pm-draft-indicator")).toHaveCount(0) // hidden when there is nothing to publish
  })

  test("explicit zero is saved as 0.00, a blank Lab Default is refused, bad input is refused", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    const input = page.getByTestId("pm-price-product_base:6")
    await input.fill("0")
    await input.press("Enter")
    await expect(input).toHaveValue("0.00")
    await expect(page.getByTestId("pm-price-product_base:6-zero")).toBeVisible()
    let draft = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "product_base:6")
    expect(draft.value).toBe("0.00")

    await input.fill("")
    await input.press("Enter")
    await expect(page.getByTestId("pm-price-product_base:6-error")).toContainText("cannot be blank")
    await input.fill("abc")
    await input.press("Enter")
    await expect(page.getByTestId("pm-price-product_base:6-error")).toContainText("Enter a price")
    await input.fill("-3")
    await input.press("Enter")
    await expect(page.getByTestId("pm-price-product_base:6-error")).toContainText("zero or more")
    draft = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "product_base:6")
    expect(draft.value).toBe("0.00")
  })

  test("bulk adjust previews before/after and adds to the draft", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    await page.getByTestId("pm-select-5").click()
    await page.getByTestId("pm-select-6").click()
    await page.getByTestId("pm-bulk-open").click()
    await expect(page.getByTestId("pm-bulk-modal")).toBeVisible()
    await page.getByTestId("pm-bulk-value").fill("10")
    await page.getByTestId("pm-bulk-preview").click()
    await expect(page.getByTestId("pm-bulk-field-product_base:5")).toContainText("$90.00")
    await expect(page.getByTestId("pm-bulk-field-product_base:5")).toContainText("$99.00")
    // Preview wrote nothing.
    expect((await mockState(page)).draft).toBeNull()
    // Maximize and restore work.
    await page.getByTestId("pm-bulk-modal-maximize").click()
    await expect
      .poll(async () => (await page.getByTestId("pm-bulk-modal").boundingBox())!.width)
      .toBeGreaterThan(1280 * 0.9)
    await page.getByTestId("pm-bulk-modal-maximize").click()
    await page.getByTestId("pm-bulk-apply").click()
    await expect(page.getByTestId("pm-bulk-modal")).toHaveCount(0)
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveValue("99.00")
    const requests = await mockRequests(page)
    const calls = requests.filter((r) => r.path === "/draft/bulk-adjust")
    expect(calls.map((c) => c.body.preview)).toEqual([true, false])
    // The built API needs the section and price types (not tab names).
    expect(calls[0].body.section).toBe("products")
    expect(calls[0].body.selection.components).toEqual(["product_base"])
  })

  test("text is at least 16px", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await page.getByTestId("pm-show-detail-2").click()
    expect(await textSmallerThan(page, '[data-testid="pricing-manager-page"]')).toEqual([])
  })

  test("the view follows the lab's invoicing mode: stage based shows stage sections, product based hides them", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await expect(page.getByTestId("pm-section-stages")).toBeVisible()
    await expect(page.getByTestId("pm-section-repeat_stages")).toBeVisible()
    await expect(page.getByTestId("pm-invoice-banner")).toHaveCount(0) // there is no switch

    await resetMock(page, { invoicing: "product" })
    await page.reload()
    await expect(page.getByTestId("pm-section-products")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId("pm-section-stages")).toHaveCount(0)
    await expect(page.getByTestId("pm-section-repeat_stages")).toHaveCount(0)
    await expect(page.getByTestId("pm-invoice-banner")).toHaveCount(0)
  })

  test("view-only permission is read-only; no permission is hidden", async ({ page }) => {
    await resetMock(page, { access: "view" })
    await signInLabAdmin(page, "view")
    await openPricingManager(page)
    await expect(page.getByTestId("pm-view-only")).toBeVisible()
    await expect(page.getByTestId("pm-price-product_base:5-readonly")).toBeVisible()
    await expect(page.getByTestId("pm-price-product_base:5")).toHaveCount(0)
    await expect(page.getByTestId("pm-bulk-open")).toHaveCount(0)
    await expect(page.getByTestId("pm-select-5")).toHaveCount(0)
  })

  test("no view permission shows access denied", async ({ page }) => {
    await resetMock(page, { access: "none" })
    await signInLabAdmin(page, "none")
    await page.goto("/lab-tools/pricing-manager")
    await expect(page.getByTestId("pm-access-denied")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId("pm-table")).toHaveCount(0)
  })

  test("disabled and error states", async ({ page }) => {
    await resetMock(page, { sections: "disabled" })
    await signInLabAdmin(page)
    await openPricingManager(page)
    await expect(page.getByTestId("pm-disabled")).toBeVisible()
    await resetMock(page, { sections: "error" })
    await page.reload()
    await expect(page.getByTestId("pm-error")).toBeVisible({ timeout: 20_000 })
  })
})

for (const [name, width, height] of [
  ["tablet", 768, 1024],
  ["laptop", 1280, 800],
] as const) {
  test.describe(`Pricing Manager FE-1 layout @ ${name}`, () => {
    test.use({ viewport: { width, height } })

    test(`no page overflow, keyboard search, section tabs @${name}`, async ({ page }, testInfo) => {
      await resetMock(page)
      await signInLabAdmin(page)
      await openPricingManager(page)
      await expectNoHorizontalOverflow(page)
      // Keyboard: focus the search box, type, the list narrows.
      await page.getByTestId("pm-search").focus()
      await page.keyboard.type("hawley")
      await expect(page.getByTestId("pm-row-7")).toBeVisible()
      await expect(page.getByTestId("pm-row-5")).toHaveCount(0)
      // Section tabs switch the section.
      await page.getByTestId("pm-section-addons").click()
      await expect(page.getByTestId("pm-section-addons")).toHaveAttribute("aria-current", "page")
      await page.screenshot({ path: testInfo.outputPath(`rxn-162-fe1-${name}.png`), fullPage: false })
      await expectNoHorizontalOverflow(page)
    })
  })
}
