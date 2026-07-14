-- Stabilization pass: per-task idempotency stamps for the post-commitment flow.
-- Lets runPostCommitmentFlow short-circuit when the side effect has already
-- run for this exact commitment task (lead-confirmation SMS, agent handoff,
-- calendar event), regardless of how many call paths converge on it.

ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "lead_confirmation_sent_at" timestamp;
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "agent_handoff_notified_at" timestamp;
ALTER TABLE "agent_tasks" ADD COLUMN IF NOT EXISTS "calendar_event_id" varchar(255);
