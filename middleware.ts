import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { CSP_CONNECT_SRC_EXTRA, CSP_FRAME_SRC, CSP_OBJECT_SRC, CSP_SCRIPT_SRC, cspRealtimeConnectExtra } from '@/lib/content-security-policy.mjs';

function cspHttpApiConnectExtra(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!raw) return '';
  try {
    const o = new URL(raw);
    return o.protocol === 'http:' ? ` ${o.origin}` : '';
  } catch {
    return '';
  }
}

function cspUpgradeInsecureRequests(): string {
  // Dev serves plain http://localhost — WebKit/Safari honors this directive even
  // for localhost (Chrome exempts it) and upgrades every asset to https://,
  // which fails TLS and blank-screens the page in iOS Safari / simulators.
  if (process.env.NODE_ENV === 'development') return '';
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!raw) return '; upgrade-insecure-requests';
  try {
    if (new URL(raw).protocol === 'http:') return '';
  } catch {
    /* ignore */
  }
  return '; upgrade-insecure-requests';
}

export function middleware(request: NextRequest) {
  // Clone the request headers
  const requestHeaders = new Headers(request.headers);

  // Create the response
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Set security headers

  // Prevent MIME type sniffing
  response.headers.set('X-Content-Type-Options', 'nosniff');

  // Prevent clickjacking attacks
  response.headers.set('X-Frame-Options', 'DENY');

  // Enable XSS protection (legacy but still useful)
  response.headers.set('X-XSS-Protection', '1; mode=block');

  // Production only. HSTS on http://localhost makes the browser refuse local HTTP.
  if (process.env.NODE_ENV === 'production') {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload'
    );
  }

  // Control referrer information
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Restrict browser features and APIs
  // Allow camera for same origin to support QR code scanning
  response.headers.set(
    'Permissions-Policy',
    'camera=(self), microphone=(), geolocation=(), interest-cohort=()'
  );

  // Content Security Policy
  // Adjusted for Next.js, 3D rendering (Three.js), and Vercel deployment
  // Allows HTTPS sources for styles, images, fonts, and connections to support CDN deployments
  // frame-src blob: — billing invoice PDF in <iframe> (blob URL from base64)
  const httpConnect = cspHttpApiConnectExtra();
  const upgrade = cspUpgradeInsecureRequests();
  const cspHeader = `
    default-src 'self';
    script-src ${CSP_SCRIPT_SRC};
    style-src 'self' 'unsafe-inline' https:;
    img-src 'self' blob: data: https:;
    font-src 'self' data: https:;
    connect-src 'self' blob: https: ${CSP_CONNECT_SRC_EXTRA}${httpConnect}${cspRealtimeConnectExtra({ NEXT_PUBLIC_REVERB_HOST: process.env.NEXT_PUBLIC_REVERB_HOST, NEXT_PUBLIC_REVERB_PORT: process.env.NEXT_PUBLIC_REVERB_PORT, NEXT_PUBLIC_REVERB_SCHEME: process.env.NEXT_PUBLIC_REVERB_SCHEME })};
    media-src 'self' blob: https:;
    worker-src 'self' blob:;
    object-src ${CSP_OBJECT_SRC};
    frame-src ${CSP_FRAME_SRC};
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none'${upgrade};
  `.replace(/\s{2,}/g, ' ').trim();

  response.headers.set('Content-Security-Policy', cspHeader);

  // Add caching headers for static assets and API responses
  const pathname = request.nextUrl.pathname;
  
  // Cache static assets for longer
  if (pathname.match(/\.(jpg|jpeg|png|gif|ico|svg|webp|avif|woff|woff2|ttf|eot)$/)) {
    response.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  }
  // Cache API responses with stale-while-revalidate
  else if (pathname.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  }
  // Cache HTML pages with shorter TTL
  else if (!pathname.startsWith('/_next/')) {
    response.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  }

  return response;
}

// Configure which routes to apply middleware to
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
