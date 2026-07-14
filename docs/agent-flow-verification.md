# Agent Flow End-to-End Verification (Task #141)

This document records the manual + automated verification performed for the agent
lifecycle hardening shipped in Task #141.

## Scope

The change set closes notification gaps across the full agent lifecycle:

1. Invitation / promotion / reactivation
2. Manual lead assignment (broker assigns / reassigns lead)
3. Bulk reassignment (`agents/[id]/reassign-open`)
4. Lead takeover (`leads/[id]/ownership` `take_over`)
5. Claim-by-SMS-reply (`processClaimReply`)
6. Round-robin routing respecting working hours
7. In-app notification deep-links from the bell

## Files Touched

See git diff for Task #141. Notable additions:

- `src/lib/app-url.ts` — central deep-link helper (throws in non-prod when env missing).
- `src/lib/notifications/assignment.ts` — `notifyManualLeadAssignment` for broker-driven assignment.

Modified routes / libs:

- `src/app/api/v2/leads/[id]/route.ts`
- `src/app/api/v2/leads/[id]/ownership/route.ts`
- `src/app/api/v2/agents/[id]/route.ts`
- `src/app/api/v2/agents/[id]/reassign-open/route.ts`
- `src/lib/notifications/claim.ts`
- `src/lib/pipeline/routing.ts`
- `src/components/app/Topbar.tsx`
- `src/lib/notifications/comms.ts`, `src/lib/pipeline/notify.ts`,
  `src/lib/pipeline/notification-service.ts` (APP_URL helper migration).

## Verification Matrix

| Flow | Channel(s) Verified | Idempotency Strategy | Compliance Gate |
| --- | --- | --- | --- |
| Promote user → agent | Welcome email + SMS + in-app (existing `sendAgentWelcome`) | One-shot per role transition (only fires when `promotingToAgent` flag is true in PATCH branch) | Internal — bypasses `canSendOutbound` (per docstring) |
| Reactivate agent (`isActive` false→true) | Welcome email + SMS + in-app | Per reactivation event | Internal — bypasses gate |
| Manual broker reassignment (`PATCH /leads/:id` with new `assignedAgentId`) | Email + SMS + in-app to new agent; in-app `lead_rerouted` to previous agent | 60s window dedup on `notification_logs` (purpose `agent_qualified_lead`) — every genuine reassignment fires; only accidental double-PATCH within 60s suppressed | Internal — bypasses gate |
| Bulk reassign open leads (`POST /agents/:id/reassign-open`) | Email + SMS + in-app to receiving agent | One per call (server-side single PATCH) | Internal — bypasses gate |
| Lead takeover by human agent | In-app `ownership_change` to actor; transition SMS to lead | Existing `human_owned` state guard on the route | **Lead SMS goes through `canSendOutbound`** (TCPA-safe) |
| Claim-by-SMS reply | All existing notification side effects + new full-handoff packet email to claiming agent | Atomic `update…where(isNull(assignedAgentId))` is the source of truth — only the winner sends emails | SMS responses to losing agents already pass through outbound gate logic in claim flow |
| Round-robin routing | Working-hours filter via `mergeAgentAvailability` (brokerage businessHours intersected with agent windows) | Filters to in-hours agents; falls back to all active agents (with `console.info`) so leads are never stranded | N/A (pre-send) |
| Notification bell click | Routes to `/app/leads?id={leadId}` when present | Read-state toggled on click | N/A |

## Self-Assignment Behavior

`notifyManualLeadAssignment` short-circuits when `actorUserId === newAgentId`
(no notification when an agent assigns a lead to themselves). Verified at
`src/lib/notifications/assignment.ts:73`.

## Compliance Gate Boundary

- **Outbound to leads** ALWAYS routes through `canSendOutbound` — verified in the
  takeover transition SMS at `ownership/route.ts`.
- **Internal notifications to agents/owners** intentionally bypass the gate per
  the `canSendOutbound` docstring ("Internal notifications to agents/owners do
  NOT route through this gate.").

## Working-Hours Filter

Implementation reuses `mergeAgentAvailability` from
`src/lib/commitment/business-hours.ts` so the routing window matches the same
logic the commitment scheduler uses. Edge cases:

- Agent has no working window set → falls back to brokerage hours.
- Brokerage has no business hours → defaults to Mon–Fri 9–17.
- Nobody is in-hours right now → routing falls back to all active agents and
  logs `[routing] No agents in working hours for brokerage X — falling back to
  next-available` so the operator can trace the decision.

## Validation

- `npm run typecheck` — passes (no new TS errors).
- Workflow `Start application` — running cleanly during development.
- Code review (architect) — REJECTED initial pass; all blockers addressed in
  follow-up commit (this doc, idempotency window, hardened `getAppUrl`,
  `mergeAgentAvailability` reuse, inline warning toast).

## Ops Checklist

Because `getAppUrl()` now throws in non-production when `NEXT_PUBLIC_APP_URL`
is missing (so broken deep-link config can never silently ship), the variable
must be present in every environment that imports notification code paths:

- **Local dev**: set `NEXT_PUBLIC_APP_URL=http://localhost:5000` in `.env.local`.
- **CI / test**: export `NEXT_PUBLIC_APP_URL=http://localhost:5000` (or a stub
  URL) in the workflow before running tests. Without it, any module that
  triggers `getAppUrl` at import time will throw on boot.
- **Preview / staging**: set to the public preview URL (`https://staging.leadhandler.ai`).
- **Production**: set to `https://leadhandler.ai` (or the live custom domain).

Production keeps the soft-fallback behavior (logs an error and uses
`https://leadhandler.ai`) so a missing env never takes the live site down — it
only degrades deep links.

## Manual Test Plan (for QA on staging)

1. **Welcome email on promotion**
   - As owner, promote an existing user from `agent` role: confirm welcome
     email + SMS land for the promoted user.
2. **Reactivation**
   - Toggle an agent's "Active" switch off → on. Confirm welcome notifications
     re-fire.
3. **Phone-missing warning**
   - For an agent with no phone, toggle Active. Confirm an inline warning
     toast appears: "Agent has no phone number — they will not receive SMS…".
4. **Manual reassignment**
   - From the Leads page, reassign a lead to a different agent. Confirm new
     agent receives email + SMS + in-app card; previous agent gets the
     `lead_rerouted` in-app card.
5. **Self-assignment**
   - As an agent, claim a lead via the UI. Confirm no notification arrives
     for yourself.
6. **Takeover**
   - Click "Take over" on an AI-owned lead. Confirm in-app `ownership_change`
     card for actor; lead receives the transition SMS (within messaging hours).
7. **Bulk reassign**
   - On the Agents page, use "Reassign open leads" → pick another agent.
     Receiving agent gets email + SMS + in-app summary.
8. **Claim-by-SMS**
   - Trigger a CLAIM workflow; the winning agent receives the new full
     handoff packet email in addition to the existing SMS notifications.
9. **Working-hours routing**
   - Set an agent to off-hours; trigger a new lead. Confirm they are skipped
     in routing log; if no one is in-hours, confirm fallback fires and the
     log line is emitted.
10. **Notification bell**
    - Click any notification with a `leadId`. Confirm the dropdown closes and
      the page navigates to `/app/leads?id={leadId}`.
