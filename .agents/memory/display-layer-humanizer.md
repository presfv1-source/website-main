---
name: Display-layer humanizer for internal codes
description: Where and how human-facing surfaces scrub internal status codes / bracket tags / raw provider errors
---

Internal status codes (snake_case like `conversation_loop_detected`,
`policy_reengaged`, `no_assigned_agent`), bracket tags (`[AGENT Q PENDING]`), and
raw Twilio/provider error dumps originate in pipeline/engine files that are often
off-limits to edit (e.g. `src/lib/pipeline/index.ts`, conversation-engine, llm).
They MUST NOT reach broker/agent UI or notification/report emails.

**Rule:** never fix these at the source pipeline files — scrub at the render / email
layer through `src/lib/humanize-status.ts` (dependency-free, safe for both server and
`"use client"`). Helpers: `humanizeText`/`humanizeSummary` (free-form, strips codes),
`humanizeCode` (single code), `containsTechnicalCode`, `humanizeForAdmin`
(human sentence + trailing `Ref:` raw, for internal founder alerts only).

**Why:** the source strings are needed as machine state; only the *display* must be
human. Editing pipeline files is both risky and frequently forbidden.

**Duplicate fallback trap:** `humanizeText` replaces EACH bare snake_case token
with `UNMAPPED_STATUS_COPY`. A summary carrying two+ unknown codes in a row
therefore renders the same "Something here needs a quick look…" sentence
back-to-back (seen doubled in owner "Needs attention" SMS). `humanizeText`
collapses consecutive duplicate fallback runs via an escaped-literal regex after
the BARE_CODE_RE replace — keep that dedupe when touching the replace loop.

**How to apply:** when adding a new internal code, add it to `CODE_MAP` in
humanize-status.ts. Human-facing sinks that render `aiSummary`, `nbaReason`,
`reason`, dead-lead reasons, system-message `metadata.reason`, or provider errors
must wrap the value in a humanize helper. Trust Center degraded-provider copy shows
`PROVIDER_ERROR_COPY` and logs the raw reason server-side only. The lead-detail
Technical Details + Dev Tools section is gated to `platformRole === "super_admin"`
(not owner) so raw state stays visible only to super admins.
