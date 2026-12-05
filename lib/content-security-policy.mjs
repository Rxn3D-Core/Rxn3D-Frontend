/** Cloudflare Turnstile widget (registration OTP captcha). */
export const CSP_TURNSTILE_SCRIPT = "https://challenges.cloudflare.com"
export const CSP_CLOUDFLARE_INSIGHTS = "https://static.cloudflareinsights.com"

export const CSP_SCRIPT_SRC = `'self' 'unsafe-eval' 'unsafe-inline' blob: ${CSP_CLOUDFLARE_INSIGHTS} ${CSP_TURNSTILE_SCRIPT}`

export const CSP_CONNECT_SRC_EXTRA = `${CSP_TURNSTILE_SCRIPT}`

/**
 * RXN-136: the realtime (Reverb) WebSocket origin from lib/echo.ts settings. `https:` does not
 * let Chrome open ws:/wss: sockets, so without this Echo is blocked. Empty when no host is set.
 */
/** @param {{ NEXT_PUBLIC_REVERB_HOST?: string, NEXT_PUBLIC_REVERB_PORT?: string, NEXT_PUBLIC_REVERB_SCHEME?: string }} env */
export function cspRealtimeConnectExtra(env) {
  const host = (env.NEXT_PUBLIC_REVERB_HOST || "").trim()
  if (!host || !/^[A-Za-z0-9.-]+$/.test(host)) return ""
  const port = /^\d{1,5}$/.test(env.NEXT_PUBLIC_REVERB_PORT || "") ? env.NEXT_PUBLIC_REVERB_PORT : "6001"
  return env.NEXT_PUBLIC_REVERB_SCHEME === "https"
    ? ` wss://${host}:${port}`
    : ` ws://${host}:${port} wss://${host}:${port}`
}

export const CSP_FRAME_SRC = `'self' blob: ${CSP_TURNSTILE_SCRIPT}`

/**
 * Safari paints framed PDFs with the PDF plugin, and that plugin is gated by
 * object-src (Chrome is not). `none` leaves the iframe blank while download still works.
 */
export const CSP_OBJECT_SRC = `'self' blob:`
