import { test, expect } from "@playwright/test"
import { expectNoHorizontalOverflow, mockState, openPricingManager, resetMock, signInLabAdmin, textSmallerThan } from "../pages/pricing-manager-helpers"

// Run with --workers=1: all specs share one mock API state.
// RXN-170 (FE-2): individual offices and groups, against the mock API (e2e/mock/rxn-162-mock-api.mjs).
test.describe.configure({ mode: "serial", timeout: 120_000 })

async function pickOffice(page: import("@playwright/test").Page, search: string, optionId: number) {
  await page.goto("/lab-tools/pricing-manager?scope=office")
  await expect(page.getByTestId("pm-choose-scope")).toBeVisible()
  const input = page.getByTestId("pm-connection-input")
  await input.click()
  await input.fill(search)
  // Keyboard selection: ArrowDown to the first match, Enter to pick.
  await expect(page.getByTestId(`pm-connection-option-${optionId}`)).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("pm-table")).toBeVisible()
}

/** Types into the "add an office" box, waits for the option, picks it with the keyboard. */
/** Search the available connections of the open group and press + on the office. */
async function addOfficeToGroup(page: import("@playwright/test").Page, search: string, officeId: number) {
  await page.getByTestId("pm-group-add").fill(search)
  await expect(page.getByTestId(`pm-group-available-${officeId}`)).toBeVisible()
  await page.getByTestId(`pm-group-add-${officeId}`).click()
}

/** Manage Groups is a button of the Individual Connections and Groups scopes (not of Lab Default). */
async function openManageGroups(page: import("@playwright/test").Page) {
  await page.goto("/lab-tools/pricing-manager?scope=group")
  await page.getByTestId("pm-manage-groups").click()
}

test.describe("Pricing Manager FE-2 @ laptop", () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test("connection search is case-insensitive, keyboard selectable and shows Source @smoke", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    await page.goto("/lab-tools/pricing-manager?scope=office")
    const input = page.getByTestId("pm-connection-input")
    await input.click()
    await input.fill("SUMMER")
    await expect(page.getByTestId("pm-connection-option-102")).toContainText("Summerlin Smiles")
    await expect(page.getByTestId("pm-connection-option-102")).toContainText("Preferred Partners")
    await input.press("ArrowDown")
    await input.press("ArrowUp")
    await input.press("Enter")
    // Source column appears, URL carries the scope, group is shown beside the selector.
    await expect(page.getByRole("columnheader", { name: "Source" })).toBeVisible()
    await expect(page).toHaveURL(/scope=office&scope_id=102/)
    await expect(page.getByTestId("pm-connection-group")).toContainText("Pricing group: Preferred Partners")
    await expect(page.getByTestId("pm-connection-input")).toHaveValue("Summerlin Smiles")
    // No-results message.
    await input.click()
    await input.fill("zzzz")
    await expect(page.getByTestId("pm-connection-empty")).toContainText("No offices match")
  })

  test("office $0.00 beats the group price and is shown as the effective price", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await pickOffice(page, "summer", 102)

    // Single Crown: Preferred Partners template is $85, Summerlin has an explicit $0.00.
    await page.getByTestId("pm-expand-1").click()
    const crown = page.getByTestId("pm-price-teeth_per_tooth:1")
    await expect(crown).toHaveValue("0.00")
    await expect(crown).toHaveAttribute("data-money-state", "zero")
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1-zero")).toContainText("Explicit $0.00")
    await expect(page.getByTestId("pm-field-source-teeth_per_tooth:1")).toContainText("Office override")
    // The zirconia material falls through to Lab Default.
    await page.getByTestId("pm-detail-tab-1-materials").click()
    await expect(page.getByTestId("pm-field-source-material_price:1:6")).toContainText("Lab Default")
  })

  test("Clear Override drafts a clear and shows the inherited value; an office with no group shows Lab Default", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await pickOffice(page, "summer", 102)

    await page.getByTestId("pm-expand-1").click()
    await page.getByTestId("pm-price-teeth_per_tooth:1-clear-override").click()
    // The draft is a clear; the row shows the group price it will fall back to.
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1-pending-clear")).toBeVisible()
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1")).toHaveValue("85.00")
    const entry = (await mockState(page)).draft.entries.find((e: any) => e.field_key === "teeth_per_tooth:1")
    expect(entry).toMatchObject({ scope_type: "office", scope_id: 102, op: "clear" })
    // Nothing published: the office override is still there on the server.
    expect((await mockState(page)).officeOverrides["102"]["teeth_per_tooth:1"]).toBe("0.00")

    // An office without a group inherits Lab Default.
    await page.getByTestId("pm-connection-input").click()
    await page.getByTestId("pm-connection-input").fill("henderson")
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("pm-connection-group")).toContainText("No group assigned")
    await page.getByTestId("pm-expand-1").click()
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1")).toHaveValue("90.00")
    await expect(page.getByTestId("pm-field-source-teeth_per_tooth:1")).toContainText("Lab Default")
    // Typing a price makes an office override draft at this scope only.
    await page.getByTestId("pm-price-teeth_per_tooth:1").fill("88")
    await page.getByTestId("pm-price-teeth_per_tooth:1").press("Enter")
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1-undo")).toBeVisible()
    const e2 = (await mockState(page)).draft.entries.find((e: any) => e.scope_id === 105)
    expect(e2).toMatchObject({ scope_type: "office", op: "set", value: "88.00" })
  })

  test("group scope shows the group's prices as drafts at group level", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)

    await page.goto("/lab-tools/pricing-manager?scope=group")
    await expect(page.getByTestId("pm-choose-scope")).toContainText("Choose a group")
    await page.getByTestId("pm-group-select").click()
    await page.getByTestId("pm-group-option-1").click()
    await expect(page.getByRole("columnheader", { name: "Source" })).toBeVisible()
    await page.getByTestId("pm-expand-1").click()
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1")).toHaveValue("85.00")
    await expect(page.getByTestId("pm-field-source-teeth_per_tooth:1")).toContainText("Group: Preferred Partners")
    await page.getByTestId("pm-price-teeth_per_tooth:1").fill("84")
    await page.getByTestId("pm-price-teeth_per_tooth:1").press("Enter")
    const entry = (await mockState(page)).draft.entries.find((e: any) => e.scope_type === "group")
    expect(entry).toMatchObject({ scope_id: 1, field_key: "teeth_per_tooth:1", op: "set", value: "84.00" })
  })

  test("manage groups: create, rename, delete only when empty, members list", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openManageGroups(page)
    await expect(page.getByTestId("pm-groups-modal")).toBeVisible()
    await expect(page.getByTestId("pm-group-item-1")).toContainText("Preferred Partners")

    // Members of the chosen group.
    await page.getByTestId("pm-group-item-1").click()
    await expect(page.getByTestId("pm-group-member-101")).toContainText("Desert Dental Arts")
    await expect(page.getByTestId("pm-group-member-102")).toContainText("Summerlin Smiles")
    // Offices already in the group are not offered again.
    await expect(page.getByTestId("pm-group-available-101")).toHaveCount(0)

    // A group with members cannot be deleted.
    await expect(page.getByTestId("pm-group-delete")).toBeDisabled()

    // Create, rename, delete an empty group. All of it is immediate: no draft.
    await page.getByTestId("pm-group-new").click()
    await page.getByTestId("pm-group-new-name").fill("Test group")
    await page.getByTestId("pm-group-create").click()
    await expect(page.getByTestId("pm-group-rename")).toHaveValue("Test group")
    await page.getByTestId("pm-group-rename").fill("Renamed group")
    await page.getByTestId("pm-group-rename").press("Enter")
    await expect(page.getByText("Renamed group").first()).toBeVisible()
    expect((await mockState(page)).groups.some((g: any) => g.name === "Renamed group")).toBe(true)
    await expect(page.getByTestId("pm-group-delete")).toBeEnabled()
    await page.getByTestId("pm-group-delete").click()
    await page.getByTestId("pm-group-delete-yes").click()
    await expect.poll(async () => (await mockState(page)).groups.some((g: any) => g.name === "Renamed group")).toBe(false)

    // Maximize and restore work, Done closes.
    await page.getByTestId("pm-groups-modal-maximize").click()
    await expect.poll(async () => (await page.getByTestId("pm-groups-modal").boundingBox())!.width).toBeGreaterThan(1280 * 0.9)
    await page.getByTestId("pm-groups-modal-maximize").click()
    await page.getByTestId("pm-groups-done").click()
    await expect(page.getByTestId("pm-groups-modal")).toHaveCount(0)
  })

  test("join preview: keep my office prices is the default; confirming adds the office at once", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openManageGroups(page)
    // Standard Accounts template: crown $80. North Las Vegas Dental has its own crown $0.00.
    await page.getByTestId("pm-group-item-2").click()
    await addOfficeToGroup(page, "north", 104)
    await expect(page.getByTestId("pm-join-preview")).toBeVisible()
    await expect(page.getByTestId("pm-join-summary")).toContainText("1 office prices would be replaced by group prices, 0 blank prices would be filled")
    await expect(page.getByTestId("pm-join-keep")).toBeChecked()
    const row = page.getByTestId("pm-join-row-teeth_per_tooth:1")
    await expect(row).toContainText("$0.00")
    await expect(row).toContainText("$80.00")
    await page.getByTestId("pm-join-confirm").click()
    await expect(page.getByTestId("pm-join-preview")).toHaveCount(0)

    // Applied now: the office is in the group, nothing sits in a draft, and its own price was kept.
    const state = await mockState(page)
    expect(state.offices.find((o: any) => o.id === 104).group_id).toBe(2)
    expect(state.draft?.entries?.some((e: any) => e.kind === "membership") ?? false).toBe(false)
    expect(state.officeOverrides["104"]["teeth_per_tooth:1"]).toBe("0.00")
    await expect(page.getByTestId("pm-group-member-104")).toBeVisible()

    // Remove it, add it again and choose to replace: the group's price replaces the office's own.
    await page.getByTestId("pm-group-remove-104").click()
    await page.getByTestId("pm-leave-confirm").click()
    await expect(page.getByTestId("pm-group-member-104")).toHaveCount(0)
    await addOfficeToGroup(page, "north", 104)
    await page.getByTestId("pm-join-replace").check()
    await page.getByTestId("pm-join-confirm").click()
    await expect(page.getByTestId("pm-group-member-104")).toBeVisible()
    expect((await mockState(page)).officeOverrides["104"]["teeth_per_tooth:1"]).toBe("80.00")
  })

  test("moving an office from another group leaves the old group and joins the new one", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openManageGroups(page)
    await page.getByTestId("pm-group-item-2").click()
    await addOfficeToGroup(page, "summer", 102)
    await expect(page.getByTestId("pm-join-move-note")).toContainText("Preferred Partners")
    await page.getByTestId("pm-join-confirm").click()
    await expect(page.getByTestId("pm-group-member-102")).toBeVisible()
    expect((await mockState(page)).offices.find((o: any) => o.id === 102).group_id).toBe(2)
  })

  test("leave preview lists the rows that would be deleted and the Lab Default fallback", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openManageGroups(page)
    await page.getByTestId("pm-group-item-1").click()
    await page.getByTestId("pm-group-remove-101").click()
    await expect(page.getByTestId("pm-leave-preview")).toBeVisible()
    const row = page.getByTestId("pm-leave-row-teeth_per_tooth:1")
    await expect(row).toContainText("$85.00")
    await expect(row).toContainText("$90.00")
    await page.getByTestId("pm-leave-confirm").click()
    await expect(page.getByTestId("pm-group-member-101")).toHaveCount(0)
    expect((await mockState(page)).offices.find((o: any) => o.id === 101).group_id).toBeNull()
  })

  test("required add-on checkbox appears only for an office", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    // Lab Default and group scope: none.
    await openPricingManager(page)
    await page.getByTestId("pm-expand-2").click()
    await page.getByTestId("pm-detail-tab-2-add_ons").click()
    await expect(page.getByTestId("pm-field-row-addon_price:2:10")).toBeVisible()
    await expect(page.getByTestId("pm-required-check-required_addon:2:10")).toHaveCount(0)
    await page.goto("/lab-tools/pricing-manager?scope=group")
    await page.getByTestId("pm-group-select").click()
    await page.getByTestId("pm-group-option-1").click()
    await page.getByTestId("pm-expand-2").click()
    await page.getByTestId("pm-detail-tab-2-add_ons").click()
    await expect(page.getByTestId("pm-required-check-required_addon:2:10")).toHaveCount(0)
    // Office scope: Desert Dental Arts requires the ID add-on and has its own $10.
    await pickOffice(page, "desert", 101)
    await page.getByTestId("pm-expand-2").click()
    await page.getByTestId("pm-detail-tab-2-add_ons").click()
    await expect(page.getByTestId("pm-price-addon_price:2:10")).toHaveValue("10.00")
    const box = page.getByTestId("pm-required-check-required_addon:2:10")
    await expect(box).toBeChecked()
    // Unchecking is a draft entry; the price field is separate.
    await box.click()
    await expect(box).not.toBeChecked()
    const entry = (await mockState(page)).draft.entries.find((e: any) => e.kind === "required")
    expect(entry).toMatchObject({ scope_type: "office", scope_id: 101, field_key: "required_addon:2:10", op: "set", flag: false })
    expect((await mockState(page)).required["101"]["required_addon:2:10"]).toBe(true)
    await expect(page.getByTestId("pm-price-addon_price:2:10")).toHaveValue("10.00")
  })

  test("view-only users see offices read-only with no group editing", async ({ page }) => {
    await resetMock(page, { access: "view" })
    await signInLabAdmin(page, "view")
    await openPricingManager(page)
    await pickOffice(page, "summer", 102)
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1-readonly")).toHaveCount(0) // collapsed
    await page.getByTestId("pm-expand-1").click()
    await expect(page.getByTestId("pm-price-teeth_per_tooth:1-readonly")).toBeVisible()
    await page.getByTestId("pm-manage-groups").click()
    await expect(page.getByTestId("pm-group-new")).toHaveCount(0)
    await expect(page.getByTestId("pm-group-delete")).toHaveCount(0)
  })

  test("text is at least 16px with the groups modal open", async ({ page }) => {
    await resetMock(page)
    await signInLabAdmin(page)
    await openPricingManager(page)
    await pickOffice(page, "summer", 102)
    await page.getByTestId("pm-expand-1").click()
    expect(await textSmallerThan(page, '[data-testid="pricing-manager-page"]')).toEqual([])
    await page.getByTestId("pm-manage-groups").click()
    await page.getByTestId("pm-group-item-1").click()
    expect(await textSmallerThan(page, '[data-testid="pm-groups-modal"]')).toEqual([])
  })
})

for (const [name, width, height] of [
  ["tablet", 768, 1024],
  ["laptop", 1280, 800],
] as const) {
  test.describe(`Pricing Manager FE-2 layout @ ${name}`, () => {
    test.use({ viewport: { width, height } })
    test(`office scope and groups modal fit @${name}`, async ({ page }, testInfo) => {
      await resetMock(page)
      await signInLabAdmin(page)
      await openPricingManager(page)
      await pickOffice(page, "summer", 102)
      await expectNoHorizontalOverflow(page)
      await page.getByTestId("pm-manage-groups").click()
      await page.getByTestId("pm-group-item-1").click()
      await page.screenshot({ path: testInfo.outputPath(`rxn-162-fe2-groups-${name}.png`) })
      const box = await page.getByTestId("pm-groups-modal").boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5)
    })
  })
}
