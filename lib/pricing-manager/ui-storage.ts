/** Per-viewer conveniences (sidebar width, invoice view). Never state that must be shared or reliable; every access can fail. */

export function readUiValue(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(`pricing-manager:${key}`)
  } catch {
    return null
  }
}

export function writeUiValue(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(`pricing-manager:${key}`, value)
  } catch {
    // Storage blocked or full: the page works without it.
  }
}
