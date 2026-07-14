---
name: One-click lead claim flow
description: How the owner-notification "claim this lead" link assigns a lead to the tapper
---

The owner "Needs attention"/"Qualified" summary SMS (`notifyOwnerNewLeadSummary`
in pipeline/notify.ts) includes a claim link `${APP_URL}/app/claim?id=<leadId>`
when `opts.leadId` is present. All callers pass leadId.

Flow: SMS link → `/app/claim` page (client, under the Clerk-protected `/app`
tree, light-mode only) → `POST /api/leads/[id]/claim` → then redirect to
`/app/lead-link?id=<id>`.

**Claim endpoint rules (`/api/leads/[id]/claim`):**
- Auth via `getSession().dbUserId`; assign the lead to that user (the tapper).
- Scope check: `lead.brokerageId === session.brokerageId` (else 403).
- First-clicker-wins: atomic `UPDATE ... WHERE id = ? AND assignedAgentId IS NULL`;
  0 rows + not already mine ⇒ 409 `already_claimed`.
- Idempotent: `assignedAgentId === me` short-circuits to success.
- On success: `ownershipState = "human_owned"`, clear `needsActionReason`, and
  stamp `metadata.claimedBy`/`claimedAt` **DB-side** via
  `COALESCE(metadata,'{}'::jsonb) || <patch>::jsonb` (NOT a JS read-modify-write —
  that clobbers concurrent metadata writers).
- `metadata.claimedBy` matters so the claim-timeout cron doesn't reroute.
- Then `await ensureLeadCalendarForAgent` (best-effort) to book the calendar hold.

**Why a dedicated endpoint:** the v2 leads PATCH blocks agents from setting
`assignedAgentId`; claim-to-self needs its own guarded route. Living under `/app`
also means a link-preview bot (no session) can't claim.
