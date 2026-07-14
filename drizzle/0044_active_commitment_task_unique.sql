-- T104: At most one *active* commitment task per lead.
--
-- Predicate matches the in-code reconciliation in
-- `src/lib/commitment/ensure-accountability.ts`:
--   status   IN ('pending','overdue')
--   AND task_type IN ('callback','consult','assignment_required','claim_required')
--
-- The DB-level partial unique index is the backstop for the in-code
-- reconciliation: even if two converging callers race past the
-- ensure-accountability SELECT window, the INSERT for the loser fails and
-- both converge on a single owner-of-record. Other task types
-- (handoff_followup, manual, etc.) and closed/canceled rows are
-- intentionally NOT included so historical and ad-hoc tasks don't conflict.
--
-- Pre-step: reconcile any existing duplicates so the unique index can be
-- created without error. We keep the most recent active commitment task
-- per lead and cancel older duplicates. This mirrors the runtime
-- reconciliation already in ensure-accountability so existing rows are
-- safe to land on.

WITH ranked AS (
  SELECT
    id,
    lead_id,
    ROW_NUMBER() OVER (
      PARTITION BY lead_id
      ORDER BY created_at DESC, id DESC
    ) AS rn
  FROM agent_tasks
  WHERE status IN ('pending', 'overdue')
    AND task_type IN ('callback', 'consult', 'assignment_required', 'claim_required')
)
UPDATE agent_tasks
SET status = 'canceled',
    updated_at = now()
FROM ranked
WHERE agent_tasks.id = ranked.id
  AND ranked.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "agent_tasks_active_commitment_per_lead_uniq"
  ON "agent_tasks" ("lead_id")
  WHERE status IN ('pending','overdue')
    AND task_type IN ('callback','consult','assignment_required','claim_required');
