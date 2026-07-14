---
name: Agent removal vs. availability toggle
description: Why "remove agent" needs a deletedAt soft-delete separate from the isActive availability toggle, and how wipe-brokerage relates.
---

# Agent lifecycle: removed vs. inactive

Users have TWO independent "off" states, and conflating them is the trap:

- **Inactive / toggled-off** = `isActive=false`, `deletedAt=null`. Still shown
  in the agents list (the availability toggle depends on this) and frees its
  seat, but it is NOT removed.
- **Removed** = `deletedAt` set (also `isActive=false`). Hidden from the agents
  list and frees its seat.

**Rule:** the agents-list query must filter `isNull(deletedAt)` but must NOT
filter on `isActive` — otherwise toggled-off agents vanish too. "Remove agent"
must set `deletedAt`, not merely flip `isActive`.

**Why:** removal previously only set `isActive=false`, but the list returned all
brokerage users regardless of `isActive`, so a "removed" agent reappeared on
refresh — indistinguishable from a merely-inactive one. Users reported "I can't
remove agents."

**How to apply:**
- Any query that powers the agents LIST (or offers agents as assignable) should
  exclude `deletedAt` rows. Routing/seat-count selectors already filter
  `isActive=true`, which also excludes removed agents — but adding
  `isNull(deletedAt)` there is a cheap invariant guard against future drift.
- Re-inviting a removed teammate by the same email should REACTIVATE the
  soft-deleted row (clear `deletedAt`, re-activate, update profile/role) rather
  than 409 EMAIL_TAKEN. Reactivating an agent re-consumes a seat, so route it
  through the atomic seat reservation. Only reactivate when the existing row is
  soft-deleted AND in the same brokerage; an active email or another
  brokerage's email is still a real conflict.

# wipe-brokerage does NOT touch users

`/api/owner/wipe-brokerage` intentionally deletes only lead-derived data
(leads, messages, tasks, logs, etc.) and PRESERVES users/agents, playbooks,
billing, twilio config. So "wipe the brokerage" will never remove agents —
that's product semantics, not a bug. Manage team members via Remove Agent.
