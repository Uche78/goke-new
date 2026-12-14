import type { NextConfig } from "next";
import path from "path";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

// ─── Security headers (GQ-016) ──────────────────────────────────────────────

const isDev = process.env.NODE_ENV !== "production";

/** The Supabase project the browser talks to (auth, profile updates, storage images). */
function supabaseOrigins(): string[] {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return [url.origin, `wss://${url.host}`];
  } catch {
    return [];
  }
}

const [supabaseHttps, supabaseWss] = supabaseOrigins();

/**
 * Content-Security-Policy. Phase 1: sent as Report-Only, so browsers report what
 * it WOULD block (to /api/csp-report, logged on Vercel) without blocking
 * anything. Phase 2: after a week of clean reports, send the same policy as
 * "Content-Security-Policy" and add "upgrade-insecure-requests" (which
 * browsers ignore in report-only mode).
 *
 * 'unsafe-inline' scripts/styles: Next.js injects inline scripts and React
 * uses inline style attributes; removing it needs per-request nonces, which
 * would make every page dynamically rendered.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  ["img-src 'self' data: blob:", supabaseHttps].filter(Boolean).join(" "),
  "font-src 'self'",
  ["connect-src 'self'", supabaseHttps, supabaseWss, isDev ? "ws:" : ""].filter(Boolean).join(" "),
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
  "report-uri /api/csp-report",
  "report-to csp-endpoint",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // HTTPS for two years on this host only (no includeSubDomains, no preload)
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  // Stripe Checkout and LinkedIn sign-in are full-page redirects, not pop-ups
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Reporting-Endpoints", value: 'csp-endpoint="/api/csp-report"' },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy },
];

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
  serverExternalPackages: ["unpdf", "mammoth", "cheerio"],
  experimental: {
    // Org logos (1 MB) and client resumes (5 MB) are uploaded through server actions
    serverActions: { bodySizeLimit: "6mb" },
  },
  images: {
    // 75 is the default; 90 is used for the login/sign-up photo
    qualities: [75, 90],
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
    ],
  },
  async redirects() {
    return [
      {
        source: "/blog/resume-tips-for-immigrants",
        destination: "/blog/how-to-write-a-resume-that-gets-read",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // Next.js hashed static assets — cache forever. Production only: in dev the
      // chunk names aren't hashed, so this made browsers keep running old code
      // after changes or a restart.
      ...(process.env.NODE_ENV === "production"
        ? [
            {
              source: "/_next/static/(.*)",
              headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
            },
          ]
        : []),
      {
        // Public images, fonts, and other static files
        source: "/(.*\\.(?:jpg|jpeg|png|webp|svg|ico|woff|woff2|ttf|otf))",
        headers: [
          { key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

export default withBundleAnalyzer(nextConfig);
