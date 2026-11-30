import { clearPersistedQueryCache } from "@/lib/cache/frontend-list-cache"
import { clearDriverQrLocalSession } from "@/lib/driver-qr-scan"
import { clearSlipListingSelections } from "@/lib/slip-listing-selection"

/**
 * Utility function to clear all session-related localStorage items
 * This should be called when user logs out or is redirected to login
 */
export function clearSessionStorage(): void {
  if (typeof window === "undefined") return

  // List of session-related keys to remove
  const sessionKeys = [
    "token",
    "user",
    "tokenExpiresAt",
    "library_token",
    "customerId",
    "customerid", // lowercase variant
    "customerType",
    "customerLogo",
    "selectedLocation",
    "selectedLabId",
    "role",
    "labAdminHistory",
    "originalUser", // legacy impersonation keys
    "originalToken",
    "isImpersonating",
    "impersonator_token",
    "impersonator_user",
    "superadmin_lab_context",
    "superadmin_original_token",
  ]

  // Remove all session keys
  sessionKeys.forEach((key) => {
    localStorage.removeItem(key)
  })

  // Driver QR pickup/drop-off trip (localStorage + sessionStorage batch)
  clearDriverQrLocalSession()

  clearSlipListingSelections()

  // Clear all customer logo caches (customerLogo_*)
  try {
    const keys = Object.keys(localStorage)
    keys.forEach((key) => {
      if (key.startsWith("customerLogo_")) {
        localStorage.removeItem(key)
      }
    })
  } catch (error) {
    console.error("Error clearing customer logo caches:", error)
  }

  // Clear auth cookies (legacy names)
  try {
    document.cookie = "token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; samesite=lax"
    document.cookie = "auth_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; samesite=lax"
  } catch (error) {
    console.error("Error clearing auth cookie:", error)
  }

  clearPersistedQueryCache()
}
