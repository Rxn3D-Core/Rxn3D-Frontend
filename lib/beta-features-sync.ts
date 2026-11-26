/**
 * RXN-136: keep the signed-in user's beta feature keys current without a new login.
 * The backend broadcasts `beta-features.changed` (no user data) on the private
 * `beta-features` channel; clients refetch their own keys from GET /beta-features/me.
 */

export const BETA_FEATURES_CHANNEL = "beta-features"
export const BETA_FEATURES_CHANGED_EVENT = ".beta-features.changed"
/** Window event fired in this tab after the superadmin changes a feature or the tester list. */
export const BETA_FEATURES_LOCAL_CHANGE_EVENT = "rxn3d:beta-features-changed"

export function notifyBetaFeaturesChangedLocally(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(BETA_FEATURES_LOCAL_CHANGE_EVENT))
}

/**
 * Fetches the caller's own enabled keys. Returns null on any failure (network, 401,
 * 404 from a backend without the endpoint, bad body) so callers keep the current keys.
 */
export async function fetchOwnBetaFeatureKeys(
  fetchImpl: typeof fetch,
  apiBaseUrl: string,
  token: string,
): Promise<string[] | null> {
  if (!apiBaseUrl || !token) return null
  try {
    const base = apiBaseUrl.endsWith("/") ? apiBaseUrl.slice(0, -1) : apiBaseUrl
    const response = await fetchImpl(`${base}/beta-features/me`, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    })
    if (!response.ok) return null
    const body = await response.json()
    const keys = body?.data?.beta_features
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) return null
    return keys
  } catch {
    return null
  }
}

export function sameKeys(a: readonly string[] | undefined, b: readonly string[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false
  const set = new Set(a)
  return b.every((k) => set.has(k))
}
