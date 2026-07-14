-- Backfill routing_rules.conditions: replace any NULL values with an empty JSON array
-- so legacy rows do not crash the rules UI.
UPDATE "routing_rules"
SET "conditions" = '[]'::jsonb
WHERE "conditions" IS NULL;
