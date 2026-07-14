import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  turbopack: {
    root: projectRoot,
  },
  // Type checking is run separately (`npm run typecheck` and in tests). Running it
  // again inside `next build` added a ~9 min phase that pushed the production build
  // past the deploy build-time limit and caused publishes to fail. Skip it here so
  // the production build stays fast and reliable. (Next 16 no longer runs ESLint
  // during `next build`, so no eslint config is needed.)
  typescript: {
    ignoreBuildErrors: true,
  },
  allowedDevOrigins: [
    "*.replit.dev",
    "*.janeway.replit.dev",
    "*.kirk.replit.dev",
    "*.picard.replit.dev",
    "*.repl.co",
    "127.0.0.1",
    "localhost",
  ],
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    const indexable = [
      "/",
      "/features",
      "/how-it-works",
      "/pricing",
      "/how-we-qualify",
      "/about",
      "/contact",
      "/security",
      "/privacy",
      "/terms",
      "/real-estate-inquiry",
    ];
    const headers = indexable.map((source) => ({
      source,
      headers: [
        {
          key: "X-Robots-Tag",
          value: "index, follow, max-image-preview:large, max-snippet:-1",
        },
      ],
    }));
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      ...headers,
      {
        source: "/sms-consent",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/app/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
