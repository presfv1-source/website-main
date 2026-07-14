---
name: Lead status dropdown server contract
description: STATUS_SELECT_OPTIONS must stay a subset of the /api/leads/[id] PATCH allowlist or the dropdown 400s at runtime.
---

# Lead status dropdown ↔ server allowlist

`STATUS_SELECT_OPTIONS` in `src/lib/ui/labels.ts` drives the manual lead status
dropdown (`LeadStatusSelect`), which PATCHes `/api/leads/[id]`. That route only
accepts statuses in its allowlist: `new, contacted, qualified, assigned,
needs_action, converted, dead` (plus legacy `appointment, closed, lost`). Notably
it **rejects `qualifying`** — it returns 400 "No valid fields to update".

**Rule:** every `value` in `STATUS_SELECT_OPTIONS` must be in the PATCH allowlist.

**Why:** TypeScript only checks that the value is a valid `LeadStatus`, not that
the server accepts it. A stale/bundle copy of labels.ts re-added `qualifying` as a
dropdown option; it typechecked fine but would have 400'd at runtime when a user
picked it. `qualifying` is a transient AI-driven state, not a valid manual target.

**How to apply:** when editing `STATUS_SELECT_OPTIONS` or the route allowlist,
diff the two lists. If you add an option, add it server-side too (or vice versa).
