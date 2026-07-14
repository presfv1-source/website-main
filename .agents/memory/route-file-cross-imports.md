---
name: Route-file cross-imports break Turbopack build
description: Why importing helpers from app/**/route.ts into pages/components fails the production build, and the fix pattern.
---

# Route-file cross-imports break the Turbopack production build

Importing a **non-route export** (a pure helper, constant, etc.) from an App
Router `route.ts` file into a server component / page breaks `next build`
(Turbopack, Next 16). It surfaces as:

```
Module not found: Can't resolve '@/app/api/.../route'
reading dir ".../src/app/api/.../<seg>"
Caused by: Permission denied (os error 13)
```

The `Permission denied (os error 13)` is a misleading internal Turbopack
resolver error — it is NOT an actual filesystem permission problem (the dir has
normal 755 perms in the dev container). Dev mode and `tsc` and vitest all pass;
only the production `next build` fails, so typecheck won't catch it.

**Why:** `route.ts` files are special App Router entry modules. The production
build's module resolver chokes when a page/component reaches into the api route
tree to pull out arbitrary exports.

**How to apply:** Keep any helper that must be shared between a route handler and
a page/component in a plain module under `src/lib/**`, and import it from there
in both places. Only import actual route handlers (`GET`/`POST`/`DELETE`) from a
`route.ts`, and only from tests/handlers — never a non-handler symbol into a
page. Verify fixes with a real `next build`, not just typecheck.
