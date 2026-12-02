/** Fallback text for ids the backend sends (detail tabs). The i18n key `pricingManager.tabs.<id>` wins when present. */
export function humanizeId(id: string): string {
  const spaced = id.replace(/[_-]+/g, " ").trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
