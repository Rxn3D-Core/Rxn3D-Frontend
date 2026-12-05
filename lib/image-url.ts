/**
 * Add a cache-buster (`t=<timestamp>`) to an image URL so a replaced image
 * shows at once.
 *
 * Only plain http(s) URLs without a query string get the buster. Presigned S3
 * URLs (RXN-193) are valid only for exactly the query they were signed with,
 * so any extra query value breaks them. They also change on every API
 * response, so they do not need a buster. Anything else (data:, blob:,
 * relative paths, empty) is returned unchanged.
 */
export function withCacheBuster(url: string | null | undefined, token: number | string = Date.now()): string {
  if (!url) return ""
  if (!/^https?:\/\//i.test(url)) return url
  if (url.includes("?") || url.includes("X-Amz-Signature")) return url
  return `${url}?t=${token}`
}
