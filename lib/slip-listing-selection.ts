import type { SlipListingProfile } from "./slip-listing-page"

/**
 * Ticked slips on the lab / office listing. Kept in sessionStorage so they
 * survive leaving the page or reloading, and end with the browser tab.
 */
const STORAGE_KEYS: Record<SlipListingProfile, string> = {
  lab: "rxn3d.slip-listing.lab.selected",
  office: "rxn3d.slip-listing.office.selected",
}

/** Ids saved for this customer profile; another profile's selection is ignored. */
export function loadSlipListingSelection(
  profile: SlipListingProfile,
  customerId: number | null,
): number[] {
  if (typeof window === "undefined" || !customerId) return []
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORAGE_KEYS[profile]) ?? "null")
    if (saved?.customerId !== customerId || !Array.isArray(saved.ids)) return []
    return saved.ids.filter((id: unknown): id is number => Number.isInteger(id))
  } catch {
    return []
  }
}

export function saveSlipListingSelection(
  profile: SlipListingProfile,
  customerId: number | null,
  ids: number[],
): void {
  if (typeof window === "undefined" || !customerId) return
  try {
    window.sessionStorage.setItem(STORAGE_KEYS[profile], JSON.stringify({ customerId, ids }))
  } catch {
    // ignore quota / private-mode failures
  }
}

/** Forget both listings' selections (sign-out, profile switch). */
export function clearSlipListingSelections(): void {
  if (typeof window === "undefined") return
  try {
    Object.values(STORAGE_KEYS).forEach((key) => window.sessionStorage.removeItem(key))
  } catch {
    // ignore blocked storage
  }
}
