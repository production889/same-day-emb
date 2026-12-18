import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const allowInsecureLocalPreview =
  process.env.ALLOW_INSECURE_LOCAL_PREVIEW === "true";

/**
 * Static security headers for every response. The Content Security Policy is
 * set per request in src/proxy.ts because it carries a nonce.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  // HSTS only makes sense over HTTPS. Add `preload` deliberately, later, once
  // every subdomain is confirmed HTTPS-only.
  ...(isProduction && !allowInsecureLocalPreview
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Pictures staff add to a text are posted with the form (src/app/admin/texts). The default is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Cache Components / partial prerendering are intentionally off: they are
  // incompatible with a nonce-based CSP. See docs/ARCHITECTURE.md (ADR-003).
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
