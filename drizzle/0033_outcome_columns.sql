-- Add structured outcome fields to leads and agent_tasks (Task #45)

ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "outcome_type" varchar(30),
  ADD COLUMN IF NOT EXISTS "outcome_note" text;

ALTER TABLE "agent_tasks"
  ADD COLUMN IF NOT EXISTS "outcome_type" varchar(30),
  ADD COLUMN IF NOT EXISTS "outcome_note" text;

-- Enforce allowed outcome type values at DB level
ALTER TABLE "leads"
  DROP CONSTRAINT IF EXISTS "leads_outcome_type_check";
ALTER TABLE "leads"
  ADD CONSTRAINT "leads_outcome_type_check"
    CHECK (outcome_type IS NULL OR outcome_type IN ('converted','lost','no_show','wrong_number','rescheduled','referred_out'));

ALTER TABLE "agent_tasks"
  DROP CONSTRAINT IF EXISTS "agent_tasks_outcome_type_check";
ALTER TABLE "agent_tasks"
  ADD CONSTRAINT "agent_tasks_outcome_type_check"
    CHECK (outcome_type IS NULL OR outcome_type IN ('converted','lost','no_show','wrong_number','rescheduled','referred_out'));
