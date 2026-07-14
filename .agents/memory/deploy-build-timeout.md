---
name: Production build time limit (publish failures)
description: Why `next build` started failing to publish, and how the in-build TypeScript phase is the lever.
---

Autoscale (cloud_run) publishes have a build-time limit. When `next build`
wall time crept toward ~15 min, publishes started failing at the
promote/health-check phase even though `next build` itself printed a full
route table (i.e. it was NOT a compile error and NOT a code regression — a
diff against the last successful build can be completely inert).

**Why:** `next build` runs a full TypeScript type-check as its own phase. On
this app that phase grew to ~8.7 min (it dominates the build). Earlier good
builds were ~7–12 min; the slow type-check pushed total build time over the
limit. The build logs show `Running TypeScript ... Finished TypeScript in
8.7min` right before the slowdown.

**How to apply:** Type safety is enforced separately via `npm run typecheck`
and the test suite, so the in-build check is redundant. `next.config.ts` sets
`typescript.ignoreBuildErrors: true` to skip it, cutting the production build
to ~1–2 min. Do NOT add an `eslint` key to next.config in Next 16 — it logs
"Unrecognized key(s) in object: 'eslint'"; `next build` no longer runs ESLint
anyway. If publishes fail again, first check build duration via
`listDeploymentBuilds` / `getDeploymentBuild` (compare a known-good build's
wall time) before suspecting code.

**Prod runtime note:** production serves via a custom server
(`npm start` -> `tsx server.ts`), not `next start`; the deploy health check
probes `GET /` against it.
