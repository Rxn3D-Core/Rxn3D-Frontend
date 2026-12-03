import { expect, type Page } from "@playwright/test"

// Shared helpers for the RXN-162 Pricing Manager specs. They talk to the mock API
// (e2e/mock/rxn-162-mock-api.mjs) only. Never point them at :8080.
export const PM_API = process.env.E2E_API_URL ?? "http://127.0.0.1:8162"

export type MockScenario = {
  access?: "edit" | "view" | "none"
  sections?: "ok" | "disabled" | "forbidden" | "error"
  /** The lab's invoicing setting; the Pricing Manager view follows it (default stage). */
  invoicing?: "stage" | "product"
  [key: string]: unknown
}

export async function resetMock(page: Page, scenario: MockScenario = {}) {
  await page.request.post(`${PM_API}/__mock/reset`)
  if (Object.keys(scenario).length) await page.request.post(`${PM_API}/__mock/scenario`, { data: scenario })
}

export async function mockRequests(page: Page) {
  return (await (await page.request.get(`${PM_API}/__mock/requests`)).json()) as Array<{
    method: string
    path: string
    query: Record<string, string>
    body?: any
  }>
}

export async function mockState(page: Page) {
  return (await (await page.request.get(`${PM_API}/__mock/state`)).json()) as any
}

/** Seeds a lab admin session in the browser. The permissions list must match the mock's scenario. */
export async function signInLabAdmin(page: Page, access: "edit" | "view" | "none" = "edit") {
  const perms = {
    edit: ["access_product_management", "view_product", "update_product", "view_users", "view_billing", "manage_billing"],
    view: ["access_product_management", "view_product", "view_users", "view_billing"],
    none: ["view_users"],
  }[access]
  await page.addInitScript(
    ({ perms }) => {
      localStorage.setItem("token", "mock-token")
      localStorage.setItem("role", "lab_admin")
      localStorage.setItem("customerId", "7")
      localStorage.setItem("customerType", "lab")
      localStorage.setItem("profilePermissions", JSON.stringify(perms))
      localStorage.setItem(
        "user",
        JSON.stringify({
          id: 1,
          first_name: "Olivia",
          last_name: "Admin",
          email: "olivia@example.test",
          roles: ["lab_admin"],
          customers: [{ id: 7, name: "Precision Lab", type: "lab", timezone: "America/Los_Angeles" }],
        }),
      )
      localStorage.setItem("i18nextLng", "en")
    },
    { perms },
  )
}

export async function openPricingManager(page: Page, query = "") {
  await page.goto(`/lab-tools/pricing-manager${query}`)
  await expect(page.getByTestId("pricing-manager-page")).toBeVisible({ timeout: 60_000 })
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** Visible text elements inside a container that render below `minPx` (default 16, the desktop minimum), as "tag.class: text (size)". */
export async function textSmallerThan(page: Page, selector: string, minPx = 16) {
  return page.evaluate(
    ({ sel, minPx }) => {
      const root = document.querySelector(sel)
      const out: string[] = []
      if (!root) return out
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (!node.textContent || !node.textContent.trim()) continue
        const el = node.parentElement
        if (!el || el.closest(".sr-only")) continue
        const style = getComputedStyle(el)
        if (style.visibility === "hidden" || style.display === "none") continue
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const size = parseFloat(style.fontSize)
        if (size < minPx) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}: "${node.textContent.trim().slice(0, 40)}" (${size}px)`)
      }
      return out
    },
    { sel: selector, minPx },
  )
}
