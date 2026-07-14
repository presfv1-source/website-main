---
name: Agent-SMS dedupe claim NULL-safety
description: Why the atomic agent-SMS dedupe claim must use NULL-safe SQL, or it silently disables all agent SMS.
---

# Agent-SMS dedupe claim must be NULL-safe

The atomic "claim" that dedupes agent SMS is a single `UPDATE leads SET last_agent_sms_* ... WHERE <not-a-recent-dupe> RETURNING id`. The dedupe predicate compares the `last_agent_sms_template/at/recipient_id` columns.

**Rule:** never write the dedupe predicate as `NOT (col = x AND col = y AND col > t)`. On a fresh lead those columns are NULL, so the predicate is `NOT(NULL)` = NULL, which is NOT TRUE under SQL three-valued logic → the UPDATE matches **zero rows** → the claim fails → the caller reports `duplicate_window` → the stamp is never written → it stays broken for that lead forever. This silently disabled ALL agent SMS in production (0 ever sent).

**Why:** SQL WHERE includes a row only when the condition is TRUE; NULL is excluded. A naive `NOT(...)` over nullable columns evaluates to NULL on the first-ever send.

**How to apply:** use `col IS NOT DISTINCT FROM value` for the column equality checks, and guard timestamps with an explicit `col IS NOT NULL AND col > cutoff`. Bind a Date object (not an ISO string) for the cutoff since `last_agent_sms_at` is `timestamp` without tz. Verify with a `WITH cases(...) VALUES` SELECT covering: fresh(NULL)→succeeds, genuine-recent-dupe→blocked, expired-window→allowed, different-template→allowed, different-agent→allowed. Unit tests with mocked in-memory DBs will NOT catch this — only real Postgres three-valued logic exposes it.
