-- Add ingest_warnings column to leads table for structured missing-data tracking.
-- The unified ingest layer (src/lib/pipeline/ingest.ts) persists a structured
-- array of warning objects here whenever a required field is missing instead of
-- silently defaulting. Callers can surface these on the lead detail view so brokers
-- know what data to gather before triggering AI outreach.
ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS ingest_warnings jsonb DEFAULT '[]'::jsonb;
