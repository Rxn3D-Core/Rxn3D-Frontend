import type { PmSectionId } from "@/types/pricing-manager"

export interface PmSectionDef {
  id: PmSectionId
  /** i18n key suffix under `pricingManager.sections`. */
  labelKey: string
  defaultLabel: string
  /** Product Management route that owns this section's records (the "open in Product Management" entry point). */
  pmPath: string
  /** Shown only in the stage-based invoice view (display only, never a billing setting). */
  stageOnly?: boolean
}

export const PM_SECTIONS: readonly PmSectionDef[] = [
  { id: "products", labelKey: "products", defaultLabel: "Products", pmPath: "/lab-product-library/products" },
  { id: "addons", labelKey: "addons", defaultLabel: "Add-ons", pmPath: "/lab-product-library/add-ons" },
  { id: "stages", labelKey: "stages", defaultLabel: "Stages", pmPath: "/lab-product-library/stages", stageOnly: true },
  {
    id: "repeat_stages",
    labelKey: "repeat_stages",
    defaultLabel: "Repeat Stages",
    pmPath: "/lab-product-library/stages",
    stageOnly: true,
  },
  { id: "materials", labelKey: "materials", defaultLabel: "Materials", pmPath: "/lab-product-library/material" },
  { id: "abutments", labelKey: "abutments", defaultLabel: "Abutments", pmPath: "/lab-product-library/abutment-library" },
  { id: "implants", labelKey: "implants", defaultLabel: "Implant Library", pmPath: "/lab-product-library/implant-library" },
  {
    id: "advanced_fields",
    labelKey: "advanced_fields",
    defaultLabel: "Advanced Fields",
    pmPath: "/lab-product-library/advance-fields",
  },
]

export function isSectionId(value: string | null | undefined): value is PmSectionId {
  return PM_SECTIONS.some((s) => s.id === value)
}

export function sectionDef(id: PmSectionId): PmSectionDef | undefined {
  return PM_SECTIONS.find((s) => s.id === id)
}

/** Reads `?section=` defensively; unknown values fall back to Products. */
export function parseSection(value: string | null | undefined): PmSectionId {
  return isSectionId(value) ? value : "products"
}

export type InvoiceView = "stage" | "product"

/** Sections visible in a given invoice view. Display only. */
export function sectionsForView(view: InvoiceView): readonly PmSectionDef[] {
  return view === "product" ? PM_SECTIONS.filter((s) => !s.stageOnly) : PM_SECTIONS
}

/** Maps a Product Management pathname to the Pricing Manager section that prices it, or null. */
export function sectionForProductManagementPath(pathname: string | null | undefined): PmSectionId | null {
  if (!pathname) return null
  const path = pathname.replace(/\/+$/, "")
  const match = PM_SECTIONS.find((s) => path === s.pmPath || path.startsWith(`${s.pmPath}/`))
  return match ? match.id : null
}

export const PRICING_MANAGER_PATH = "/lab-tools/pricing-manager"

export function pricingManagerHref(
  section: PmSectionId,
  extra?: Record<string, string | number | null | undefined>,
): string {
  const params = new URLSearchParams({ section })
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value))
  }
  return `${PRICING_MANAGER_PATH}?${params.toString()}`
}
