import type { PmEntityLink, PmSectionId } from "@/types/pricing-manager"
import { sectionDef } from "./sections"

/** Fallback text for ids the backend sends. The i18n key `pricingManager.tabs.<slug>` wins when present. */
export function humanizeId(id: string): string {
  const spaced = id.replace(/[_-]+/g, " ").trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Stable lower-case id for a tab, used in test ids and comparisons. The built API sends the tab as a label ("Add-ons"). */
export function tabSlug(tab: string): string {
  return tab.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
}

/** A tab that is already a readable label ("Stages", "Add-ons") is shown as sent; an id ("product_details") is humanized. */
export function tabFallbackLabel(tab: string): string {
  return /[A-Z\s]/.test(tab) ? tab : humanizeId(tab)
}

/**
 * Display text for the raw Product Management charge unit the API passes through
 * (`per_stage`, `per_case` for add-ons; the charge scope for abutments, implants and advance fields).
 */
export function chargeUnitLabel(raw: string | null | undefined): string {
  if (!raw) return ""
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_")
  const known: Record<string, string> = {
    per_stage: "Per stage/slip",
    per_slip: "Per slip",
    per_stage_slip: "Per stage/slip",
    per_case: "Per case",
    per_tooth: "Per tooth",
    per_item: "Per item",
    per_arch: "Per arch",
    once: "Once",
  }
  return known[key] ?? (/[A-Z\s]/.test(raw) ? raw : humanizeId(raw))
}

/** Product Management route for an entity reference, used by the eye action. Only products open a record directly (`?edit=`). */
const ENTITY_PATHS: Record<string, string> = {
  product: "/lab-product-library/products",
  addon: "/lab-product-library/add-ons",
  add_on: "/lab-product-library/add-ons",
  stage: "/lab-product-library/stages",
  material: "/lab-product-library/material",
  abutment: "/lab-product-library/abutment-library",
  abutment_type: "/lab-product-library/abutment-library",
  implant: "/lab-product-library/implant-library",
  advance_field: "/lab-product-library/advance-fields",
  advanced_field: "/lab-product-library/advance-fields",
}

export function pmLinkHref(link: string | PmEntityLink | null | undefined, section: PmSectionId, name?: string | null): string | null {
  if (!link) return null
  if (typeof link === "string") return link
  const entity = String(link.entity ?? "").toLowerCase().replace(/[\s-]+/g, "_")
  const path = ENTITY_PATHS[entity] ?? sectionDef(section)?.pmPath ?? null
  if (!path) return null
  // Every Product Management page opens `?edit=<id>`; the name goes into its search box so the record is on the page.
  const params = new URLSearchParams({ edit: String(link.id) })
  if (name) params.set("q", name)
  return `${path}?${params.toString()}`
}

/** The price type of a field key: `stage_price:310:2` is `stage_price`. */
export function priceTypeOf(fieldKey: string): string {
  return fieldKey.split(":")[0] ?? fieldKey
}
