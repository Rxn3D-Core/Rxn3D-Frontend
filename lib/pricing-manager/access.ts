/**
 * Pricing Manager access (RXN-162). No new permission keys: it reuses Product Management.
 *   no view  -> hidden
 *   view     -> read-only
 *   edit     -> editable
 * `access_product_management` stays the gate to the Product Management area itself.
 * The backend (`library.permission`: GET = view_product, writes = update_product) is the real control.
 */

export type PricingAccess = "none" | "view" | "edit"

export interface PricingAccessInput {
  /** Superadmin, or a superadmin acting as lab admin: same as Product Management, full access. */
  fullAccess: boolean
  hasPermission: (permission: string) => boolean
}

export function pricingManagerAccess({ fullAccess, hasPermission }: PricingAccessInput): PricingAccess {
  if (fullAccess) return "edit"
  if (!hasPermission("access_product_management")) return "none"
  if (hasPermission("update_product")) return "edit"
  if (hasPermission("view_product")) return "view"
  return "none"
}

/** Permission names that show the menu item (any of); the page applies the stricter rule above. */
export const PRICING_MANAGER_MENU_PERMISSIONS = ["view_product", "update_product"]
