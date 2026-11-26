import withBundleAnalyzer from '@next/bundle-analyzer';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { CSP_CONNECT_SRC_EXTRA, CSP_FRAME_SRC, CSP_OBJECT_SRC, CSP_SCRIPT_SRC, cspRealtimeConnectExtra } from './lib/content-security-policy.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Extra connect-src tokens when the API is plain HTTP (e.g. local backend). CSP allows https: but not all http: by default. */
function cspHttpApiConnectExtra() {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!raw) return '';
  try {
    const o = new URL(raw);
    return o.protocol === 'http:' ? ` ${o.origin}` : '';
  } catch {
    return '';
  }
}

/** upgrade-insecure-requests breaks http:// API calls (browser may try https). Omit when API is HTTP. */
function cspUpgradeInsecureRequests() {
  // WebKit/Safari upgrades even localhost assets to https under this directive,
  // blank-screening the app in iOS Safari / simulators during http dev.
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

const _cspHttpConnect = cspHttpApiConnectExtra();
const _cspUpgrade = cspUpgradeInsecureRequests();

/**
 * Avoid browser CORS in local dev when the Laravel API runs on another port (e.g. :8080).
 * Set in `.env.local`:
 *   NEXT_PUBLIC_API_BASE_URL=http://localhost:3000/api-proxy/v1
 *   API_PROXY_BACKEND_URL=http://localhost:8080
 * Then `fetch(`${NEXT_PUBLIC_API_BASE_URL}/labs/…`)` is same-origin to Next (3000); Next proxies to Laravel.
 */
function apiDevProxyRewrites() {
  const backend =
    typeof process.env.API_PROXY_BACKEND_URL === 'string'
      ? process.env.API_PROXY_BACKEND_URL.replace(/\/$/, '')
      : '';
  if (!backend) return [];
  return [
    {
      source: '/api-proxy/v1/:path*',
      destination: `${backend}/v1/:path*`,
    },
  ];
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker deployments
  output: process.env.NEXT_STANDALONE_BUILD === 'true' ? 'standalone' : undefined,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  // This prevents build failures from error page pre-rendering
  onDemandEntries: {
    maxInactiveAge: 25 * 1000,
    pagesBufferLength: 2,
  },
  images: {
    unoptimized: false,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'rxn3d-media-files.s3.us-west-2.amazonaws.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.amazonaws.com',
        pathname: '/**',
      },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  // Skip error page generation to avoid SSR issues with @react-three/drei
  experimental: {
    turbo: {
      rules: {
        // Configure any custom rules here
      },
    },
  },
  // Enable React Fast Refresh
  reactStrictMode: true,
  // Enable page optimization
  swcMinify: true,
  // Enable compression
  compress: true,
  // Disable source maps in production for better performance
  productionBrowserSourceMaps: false,
  // Optimize fonts
  optimizeFonts: true,
  async rewrites() {
    return [...apiDevProxyRewrites()];
  },
  // Security headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          ...(process.env.NODE_ENV === 'production'
            ? [{
                key: 'Strict-Transport-Security',
                value: 'max-age=31536000; includeSubDomains; preload',
              }]
            : []),
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=(), interest-cohort=()',
          },
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; script-src ${CSP_SCRIPT_SRC}; style-src 'self' 'unsafe-inline' https:; img-src 'self' blob: data: https:; font-src 'self' data: https:; connect-src 'self' blob: https: ${CSP_CONNECT_SRC_EXTRA}${_cspHttpConnect}${cspRealtimeConnectExtra({ NEXT_PUBLIC_REVERB_HOST: process.env.NEXT_PUBLIC_REVERB_HOST, NEXT_PUBLIC_REVERB_PORT: process.env.NEXT_PUBLIC_REVERB_PORT, NEXT_PUBLIC_REVERB_SCHEME: process.env.NEXT_PUBLIC_REVERB_SCHEME })}; media-src 'self' blob: https:; worker-src 'self' blob:; object-src ${CSP_OBJECT_SRC}; frame-src ${CSP_FRAME_SRC}; base-uri 'self'; form-action 'self'; frame-ancestors 'none'${_cspUpgrade}`,
          },
        ],
      },
    ];
  },
  // Enable webpack persistent caching
  webpack: (config, { dev, isServer }) => {
    // Enable persistent caching with memory-friendly settings
    config.cache = {
      type: 'filesystem',
      buildDependencies: {
        config: [__filename],
      },
      // Reduce memory usage by limiting cache size
      maxMemoryGenerations: 1,
    };
    
    // Apply optimizations for both dev and production
    if (!isServer) {
      // In dev mode, use lighter splitting to reduce memory usage
      const isDevMode = dev;
      config.optimization = {
        ...config.optimization,
        runtimeChunk: isDevMode ? false : 'single', // Disable in dev to save memory
        splitChunks: {
          chunks: 'all',
          maxInitialRequests: isDevMode ? 15 : 25, // Fewer chunks in dev
          minSize: isDevMode ? 10000 : 20000, // Smaller min size in dev
          maxSize: isDevMode ? 150000 : 244000, // Smaller max size in dev (150KB vs 244KB)
          cacheGroups: {
            // Core React libraries
            react: {
              test: /[\\/]node_modules[\\/](react|react-dom)[\\/]/,
              name: 'react',
              chunks: 'all',
              priority: 20,
              enforce: true,
            },
            // Three.js and 3D libraries - separate chunk to lazy load
            three: {
              test: /[\\/]node_modules[\\/](three|@react-three)[\\/]/,
              name: 'three',
              chunks: 'async', // Only load when needed (async chunks)
              priority: 15,
              enforce: true,
            },
            // UI component libraries
            ui: {
              test: /[\\/]node_modules[\\/](@radix-ui|lucide-react|framer-motion)[\\/]/,
              name: 'ui',
              chunks: 'all',
              priority: 10,
            },
            // Form libraries
            forms: {
              test: /[\\/]node_modules[\\/](react-hook-form|@hookform|zod)[\\/]/,
              name: 'forms',
              chunks: 'all',
              priority: 10,
            },
            // Data fetching libraries
            data: {
              test: /[\\/]node_modules[\\/](@tanstack|zustand)[\\/]/,
              name: 'data',
              chunks: 'all',
              priority: 10,
            },
            // Chart and visualization libraries - lazy load
            charts: {
              test: /[\\/]node_modules[\\/](recharts|d3)[\\/]/,
              name: 'charts',
              chunks: 'async', // Only load when needed
              priority: 8,
            },
            // Other vendor libraries
            vendor: {
              test: /[\\/]node_modules[\\/]/,
              name: 'vendors',
              chunks: 'all',
              priority: 5,
              minChunks: 2, // Only split if used in 2+ places
            },
            // Common components - only in production
            ...(isDevMode ? {} : {
              common: {
                name: 'common',
                minChunks: 2,
                chunks: 'all',
                enforce: true,
                priority: 1,
              },
            }),
          },
        },
      };
    }
    
    // Optimize imports - alias is already configured in tsconfig.json
    
    return config;
  },
}

const config = withBundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
})(nextConfig);

export default config;
