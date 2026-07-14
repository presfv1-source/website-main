---
name: Next 16 middleware -> proxy migration
description: Next.js 16 renamed middleware.ts to proxy.ts; route segment config (runtime) is disallowed in proxy files
---

# Next.js 16: middleware.ts -> proxy.ts

Next 16 renamed the edge-entry file from `middleware.ts` to `proxy.ts`. Both filenames are still
recognized by the build (`isMiddlewareFilename` matches `middleware`, `src/middleware`, `proxy`,
`src/proxy`), so a leftover `middleware.ts` does NOT fail the build — it just isn't the new
convention. The default export (e.g. `export default clerkMiddleware(...)`) and `export const
config = { matcher }` carry over unchanged.

**Gotcha that DOES break the build:** a `runtime` route segment in the proxy `config`
(`runtime: "nodejs"`) throws `Route segment config is not allowed in Proxy file ... Proxy always
runs on Node.js runtime`. Remove the `runtime` key when migrating — proxy is Node.js by default,
so node:crypto etc. remain available.

**How to apply:** when migrating, copy content into `src/proxy.ts`, delete `src/middleware.ts`,
and strip any `runtime` from the exported `config`. Verify with `npm run build` — the route table
prints `Proxy (Middleware)` when it's wired correctly.
