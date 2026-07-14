-- Add top-level isTest boolean to leads table (Task #115).
-- Backfills rows that were historically flagged via metadata.testLead=true
-- or source IN ('test','qa-test') so the field is authoritative from day one.

ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE leads
   SET is_test = TRUE
 WHERE is_test = FALSE
   AND (
     metadata->>'testLead' = 'true'
     OR source IN ('test', 'qa-test', 'trust_center_simulator')
   );

CREATE INDEX IF NOT EXISTS leads_is_test_idx ON leads (is_test)
  WHERE is_test = TRUE;
