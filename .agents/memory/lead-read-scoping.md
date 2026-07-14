---
name: Lead read scoping (agent vs brokerage)
description: Role scoping for lead reads must be applied at EVERY read surface, and agent uuid filters must fail closed with a nil UUID.
---

# Lead read scoping

Leads are read on several independent surfaces, and role scoping must be applied
at **each** one — scoping only the API routes is not enough:

- Leads LIST is a **server component** (`src/app/app/leads/page.tsx`) that queries
  the DB directly at render time. It is a separate surface from `/api/leads` and
  `/api/v2/leads`; a filter added only to the API routes leaves the SSR list
  fully open.
- Lead DETAIL (`src/app/app/leads/[id]/page.tsx`) fetches by id with no implicit
  scope — needs its own explicit agent-ownership guard or an agent can open any
  lead by direct URL.
- Dashboard has TWO endpoints: `/api/v2/dashboard/agent` (already agent-scoped,
  400 without an agent id) is what the agent UI uses; the plain
  `/api/v2/dashboard` is the owner/broker one and must still scope agents (defends
  direct calls + owner "view as agent"). Its `getLeadsByDay` / `getRecentActivity`
  are brokerage-wide unless you pass `opts.agentId`.

**Rule:** the restricted role is `agent` (brokers/owners/super_admin see the whole
brokerage). Compute scope from `session.effectiveRole` (honors owner "view as").

**Fail closed with a nil UUID, not a string.** `leads.assignedAgentId` is a
`uuid` column. When an agent's id can't be resolved (`dbUserId ?? agentId` both
absent), filter by `NO_MATCH_AGENT_ID` (`00000000-0000-0000-0000-000000000000`,
exported from `src/lib/db/queries.ts`) — a valid UUID that matches zero rows.

**Why:** a non-UUID sentinel string (e.g. `"__no_agent__"`) raises a Postgres
`invalid input syntax for type uuid` error (500) instead of returning zero rows;
and leaving the filter `undefined` falls **open** to the whole brokerage.

**How to apply:** any new lead-read path (list, detail, dashboard, export,
search) must derive the agent scope the same way and fail closed. Consider a
shared "resolve effective agent scope" helper to prevent drift.
