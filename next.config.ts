import type { NextConfig } from 'next';

/**
 * Security headers (CLAUDE.md §10.5), applied to every route.
 *
 * CSP notes:
 * - No 'unsafe-eval' in production, ever. Development gets it only because
 *   Turbopack's dev runtime (fast refresh) needs eval; the flag is
 *   NODE_ENV-gated so production builds never carry it.
 * - script-src 'unsafe-inline' is required by Next.js App Router on
 *   static/ISR pages: hydration is bootstrapped through inline scripts, and
 *   per-request nonces are incompatible with cached (ISR) pages — a nonce
 *   must be unique per response. Documented tradeoff (see DECISIONS.md);
 *   the primary XSS defense remains React's escaping (the codebase has no
 *   dangerouslySetInnerHTML) plus strict input validation.
 * - style-src 'unsafe-inline' covers React style attributes and Next's
 *   inlined critical CSS (anticipated by the spec).
 * - Everything else is locked to 'self' or 'none': no external scripts,
 *   images, fonts, frames, or fetch targets exist in this app.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  // Browsers must not MIME-sniff responses into executable types.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Full URL only to same origin; cross-origin gets origin only over HTTPS.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Legacy clickjacking defense (frame-ancestors covers modern browsers).
  { key: 'X-Frame-Options', value: 'DENY' },
  // This site uses none of these capabilities; deny them outright.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  },
  // Two years of HTTPS-only (Vercel serves TLS; this pins it in browsers).
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
