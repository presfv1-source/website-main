---
name: Platform-admin denylist + demotion durability
description: How to keep a demoted account (e.g. presfv1) from silently re-elevating to super_admin
---

There are three independent paths that can grant `platformRole: "super_admin"` in
`src/lib/auth.ts`: a matching `DEV_ADMIN_EMAIL`, stale Clerk `publicMetadata.platform_role`,
and the auto-stamp that writes metadata back for `DEV_ADMIN_EMAIL`. Demoting an account
in only one of them is not durable — the others re-elevate it on next sign-in.

**Rule:** the `PLATFORM_ADMIN_DENYLIST` env (comma-separated emails, wired in `env.mjs`
+ `auth.ts`) is the single durable kill-switch. A denylisted email is clamped to
`platformRole=null` and skips the auto-stamp/owner-grant, overriding ALL three paths.
It must never contain the real super_admin's email (a different address than presfv1).

**Why:** presfv1@gmail.com was mis-created as a platform admin and also happens to equal
`DEV_ADMIN_EMAIL` in dev, so it kept auto-elevating. The denylist is the only fix that
survives re-login without touching the real admin.

**How to apply:** to permanently demote an account, add it to `PLATFORM_ADMIN_DENYLIST`
(shared env). Don't reintroduce a per-path demotion and expect it to stick.

## One-off repair endpoints (super_admin ops)
Pattern used by `src/app/api/owner/repair-agent-account/route.ts`:
- `requireSuperAdmin`, DRY-RUN by default, execute only on `{ confirm: true }`.
- Refuse to touch the caller's own row or any `super_admin` row.
- **Deterministic targeting, not fuzzy discovery:** a name/`ilike` filter is a discovery
  aid, never authorization. If a fuzzy match can return >1 row, hard-fail (409) unless the
  operator passes an explicit `expectedDuplicateIds` list that exactly equals the freshly
  discovered set. This prevents a one-off from sweeping in unrelated look-alike accounts.
- Dedupe by soft-deactivating the loser (`isActive=false`) and reassigning FK-owned rows
  (`leads.assignedAgentId`, `agentTasks.agentId`) to the keeper — preserves history FKs.
- Log concrete record IDs in the returned `actions[]`, not just counts, so it's auditable.
- Clerk instance is shared dev+prod: never run `confirm:true` in dev (mutates prod Clerk).
