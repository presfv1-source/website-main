---
name: Agent management role-assignment escalation
description: Lowering the role gate on /api/v2/agents create/update must be paired with a role-transition clamp, or it becomes privilege escalation.
---

The `/api/v2/agents` (POST) and `/api/v2/agents/[id]` (PATCH) routes accept an
arbitrary `body.role` and persist it via `createUser` / `updateUser`. These routes
are gated by `requireRole(session, ...)`, which only checks the *caller's* minimum
level — it does NOT bound the role being *assigned*.

**Rule:** Any time the access gate on these routes is lowered (e.g. owner -> broker
so brokers can manage agents), you MUST also clamp the assignable role:
- A caller may never assign a role with a higher `ROLE_HIERARCHY` rank than their own.
- Only an owner / super_admin may edit an existing owner account.
- `normalizeRole()` already collapses unknown/elevated strings (e.g. "super_admin")
  to "agent", so platform-role escalation via `body.role` is not possible — but
  broker -> owner is, unless the rank clamp is present.

**Why:** Without the clamp, a broker can create or PATCH a user to `role: "owner"`.
Auth role comes from Clerk metadata, and `syncRoleToClerk()` hydrates a new user's
metadata from their DB role on first sign-in — so the minted owner gains real owner
access, including destructive owner-only endpoints like `/api/owner/wipe-brokerage`.

**How to apply:** When touching agent create/update authorization, keep the
`ROLE_HIERARCHY[requestedRole] > ROLE_HIERARCHY[callerRole]` guard (skipped only for
super_admin) and the owner-account protection in place. `createUser` accepts only
`"owner" | "broker" | "agent"`, so cast the normalized role at that call site.
