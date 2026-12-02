import { test, expect, type Page } from "@playwright/test"
import { mockRequests, mockState, openPricingManager, resetMock, signInLabAdmin, textSmallerThan } from "../pages/pricing-manager-helpers"

// RXN-172 (FE-4): repeat-stage rules (storage only) and the price-lock indicator on invoices, against the mock API.
// Run with --workers=1: all specs share one mock API state.
test.describe.configure({ mode: "serial", timeout: 120_000 })

async function openRepeat(page: Page, query = "") {
  await openPricingManager(page, `?section=repeat_stages${query}`)
  await expect(page.getByTestId("pm-repeat-table")).toBeVisible()
}

test.describe("Repeat Stages @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("section lists stages with first and later rules and says billing is not affected yet @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await page.getByTestId("pm-section-repeat_stages").click()
    await expect(page.getByTestId("pm-repeat-table")).toBeVisible()
    await expect(page.getByTestId("pm-repeat-note")).toContainText("do not change how invoices are calculated yet")
    // Seeded rules: Try in with teeth = 50% then $20.00; Custom Trays = No charge twice.
    await expect(page.getByTestId("pm-repeat-repeat:5:first-mode")).toHaveValue("percent")
    await expect(page.getByTestId("pm-repeat-repeat:5:first-value")).toHaveValue("50")
    await expect(page.getByTestId("pm-repeat-repeat:5:later-mode")).toHaveValue("fixed")
    await expect(page.getByTestId("pm-repeat-repeat:5:later-value")).toHaveValue("20")
    await expect(page.getByTestId("pm-repeat-repeat:1:first-mode")).toHaveValue("none")
    // Lab Default has no Source column and no Inherit choice.
    await expect(page.getByRole("columnheader", { name: "Source" })).toHaveCount(0)
    await expect(page.getByTestId("pm-repeat-repeat:1:first-mode").locator("option[value=inherit]")).toHaveCount(0)
    // No full-price choice is offered (undecided), no reprice anywhere, no bulk adjust here.
    await expect(page.getByTestId("pm-repeat-repeat:1:first-mode").locator("option[value=full]")).toHaveCount(0)
    await expect(page.getByText(/reprice/i)).toHaveCount(0)
    await expect(page.getByTestId("pm-bulk-open")).toHaveCount(0)
  })

  test("rules are edited as draft entries: none, percent, fixed, with validation and undo", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openRepeat(page)

    const mode = page.getByTestId("pm-repeat-repeat:1:first-mode")
    await mode.selectOption("percent")
    // Choosing percent only reveals the number box; nothing is saved until a number is typed.
    await expect(page.getByTestId("pm-repeat-repeat:1:first-value")).toBeVisible()
    expect((await mockState(page)).draft).toBeNull()
    const value = page.getByTestId("pm-repeat-repeat:1:first-value")
    await value.fill("150")
    await value.press("Enter")
    await expect(page.getByTestId("pm-repeat-repeat:1:first-error")).toContainText("0 to 100")
    expect((await mockState(page)).draft).toBeNull()
    await value.fill("30")
    await value.press("Enter")
    await expect(page.getByTestId("pm-draft-chip").first()).toBeVisible()
    let entry = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "repeat:1:first")
    expect(entry).toMatchObject({ kind: "repeat", scope_type: "lab", scope_id: 0, op: "set", mode: "percent", value: "30.00" })

    await page.getByTestId("pm-repeat-repeat:1:later-mode").selectOption("fixed")
    await page.getByTestId("pm-repeat-repeat:1:later-value").fill("-4")
    await page.getByTestId("pm-repeat-repeat:1:later-value").press("Enter")
    await expect(page.getByTestId("pm-repeat-repeat:1:later-error")).toContainText("zero or more")
    await page.getByTestId("pm-repeat-repeat:1:later-value").fill("12.5")
    await page.getByTestId("pm-repeat-repeat:1:later-value").press("Enter")
    entry = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "repeat:1:later")
    expect(entry).toMatchObject({ mode: "fixed", value: "12.50" })

    await page.getByTestId("pm-repeat-repeat:5:first-mode").selectOption("none")
    entry = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "repeat:5:first")
    expect(entry).toMatchObject({ mode: "none", value: null })

    // Nothing is published: the stored rules are unchanged and the review lists all three.
    expect((await mockState(page)).repeat.lab["repeat:1:first"]).toMatchObject({ mode: "none" })
    await expect(page.getByTestId("pm-apply-count")).toHaveText("3")
    // Undo drops a draft entry.
    await page.getByTestId("pm-repeat-repeat:5:first-undo").click()
    await expect(page.getByTestId("pm-apply-count")).toHaveText("2")
    await expect(page.getByTestId("pm-repeat-repeat:5:first-mode")).toHaveValue("percent")
  })

  test("the draft survives a section switch and a reload, and publishing stores the rule", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openRepeat(page)
    await page.getByTestId("pm-repeat-repeat:1:first-mode").selectOption("fixed")
    await page.getByTestId("pm-repeat-repeat:1:first-value").fill("8")
    await page.getByTestId("pm-repeat-repeat:1:first-value").press("Enter")
    await expect(page.getByTestId("pm-apply-count")).toHaveText("1")
    await page.getByTestId("pm-section-products").click()
    await page.getByTestId("pm-section-repeat_stages").click()
    await expect(page.getByTestId("pm-repeat-repeat:1:first-mode")).toHaveValue("fixed")
    await page.reload()
    await expect(page.getByTestId("pm-repeat-repeat:1:first-value")).toHaveValue("8")
    // Review shows the rule text, then publish.
    await page.getByTestId("pm-apply-changes").click()
    await expect(page.getByTestId("pm-review-row-lab-0-repeat:1:first")).toContainText("No charge")
    await expect(page.getByTestId("pm-review-row-lab-0-repeat:1:first")).toContainText("$8.00")
    await page.getByTestId("pm-publish").click()
    await expect(page.getByTestId("pm-batch-1")).toHaveAttribute("data-status", "applied", { timeout: 20_000 })
    expect((await mockState(page)).repeat.lab["repeat:1:first"]).toMatchObject({ mode: "fixed", value: "8.00" })
  })

  test("office and group scopes: Inherit is the default, own rules show Clear Override", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openRepeat(page, "&scope=office&scope_id=105")
    await expect(page.getByRole("columnheader", { name: "Source" })).toBeVisible()
    await expect(page.getByTestId("pm-repeat-repeat:5:first-mode")).toHaveValue("inherit")
    await expect(page.getByTestId("pm-repeat-source-5")).toContainText("Lab Default")
    await page.getByTestId("pm-repeat-repeat:5:first-mode").selectOption("fixed")
    await page.getByTestId("pm-repeat-repeat:5:first-value").fill("5")
    await page.getByTestId("pm-repeat-repeat:5:first-value").press("Enter")
    let entry = (await mockState(page)).draft.entries.find((e: any) => e.scope_type === "office")
    expect(entry).toMatchObject({ scope_id: 105, field_key: "repeat:5:first", mode: "fixed", value: "5.00" })
    // Back to inherit removes the pointless draft.
    await page.getByTestId("pm-repeat-repeat:5:first-mode").selectOption("inherit")
    await expect(page.getByTestId("pm-draft-indicator")).toContainText("No draft changes")

    // Group scope, Preferred Partners.
    await openRepeat(page, "&scope=group&scope_id=1")
    await page.getByTestId("pm-repeat-repeat:1:later-mode").selectOption("none")
    entry = (await mockState(page)).draft.entries.find((e: any) => e.scope_type === "group")
    expect(entry).toMatchObject({ scope_id: 1, field_key: "repeat:1:later", mode: "none" })
  })

  test("hidden in the product invoice view; view-only users cannot edit", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await expect(page.getByTestId("pm-section-repeat_stages")).toBeVisible()
    await page.getByTestId("pm-invoice-mode-product").click()
    await expect(page.getByTestId("pm-section-repeat_stages")).toHaveCount(0)
    await page.getByTestId("pm-invoice-mode-stage").click() // the choice is remembered in the browser

    await resetMock(page, { access: "view" })
    await signInLabAdmin(page, "view")
    await openRepeat(page)
    await expect(page.getByTestId("pm-repeat-repeat:5:first-readonly")).toContainText("50% of stage price")
    await expect(page.getByTestId("pm-repeat-repeat:5:first-mode")).toHaveCount(0)
  })

  test("text is at least 16px", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openRepeat(page)
    expect(await textSmallerThan(page, '[data-testid="pm-repeat-stages"]')).toEqual([])
  })
})

test.describe("Invoice price lock @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  // The panel renders a table and phone cards at once; only one is visible at a width.
  const rowItem = (page: Page, id: number, what: string) => page.locator(`[data-testid="product-invoices-row-${id}-${what}"]:visible`).first()

  async function openInvoices(page: Page) {
    await resetMock(page)
    await signInLabAdmin(page)
    await page.goto("/billing/charge-management")
    await expect(rowItem(page, 41, "regenerate")).toBeVisible({ timeout: 90_000 })
  }

  test("a locked invoice shows a lock in the list and Price locked with its date in the detail", async ({ page }) => {
    await openInvoices(page)
    await expect(rowItem(page, 41, "price-lock")).toBeVisible()
    await expect(rowItem(page, 42, "price-lock")).toHaveCount(0)
    await expect(rowItem(page, 41, "regenerate")).toHaveAttribute("title", /keeps the locked prices/)
    await expect(rowItem(page, 42, "regenerate")).not.toHaveAttribute("title", /keeps the locked prices/)

    // The pencil opens the invoice detail.
    await rowItem(page, 41, "edit").click()
    const detail = page.getByTestId("product-invoice-detail-price-lock")
    await expect(detail).toBeVisible({ timeout: 20_000 })
    await expect(detail).toContainText("Price locked")
    await expect(detail).toContainText("priced")
    await expect(page.getByTestId("product-invoice-detail-price-lock-note")).toContainText("Regenerate keeps the locked prices")
    await expect(page.getByText(/reprice/i)).toHaveCount(0)
  })

  test("Regenerate on a locked invoice explains that prices do not change", async ({ page }) => {
    await openInvoices(page)
    let message = ""
    page.on("dialog", async (d) => {
      message = d.message()
      await d.dismiss()
    })
    await rowItem(page, 41, "regenerate").click()
    await expect.poll(() => message).toContain("locked on this invoice stay as they are")
    expect(message).not.toMatch(/current catalog prices/)
    // An invoice without a lock keeps today's text.
    message = ""
    await rowItem(page, 42, "regenerate").click()
    await expect.poll(() => message).toContain("current catalog prices")
    expect((await mockRequests(page)).some((r) => r.path.endsWith("/regenerate"))).toBe(false)
  })
})
