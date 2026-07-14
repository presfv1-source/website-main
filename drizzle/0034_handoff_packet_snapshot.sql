ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "handoff_packet_snapshot" jsonb;
