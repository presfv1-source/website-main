ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "rescue_status" varchar(20) DEFAULT 'not_rescued';
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "rescue_sent_at" timestamp;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "reactivated_at" timestamp;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "rescue_outcome" varchar(30);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "rescue_source" varchar(30);
CREATE INDEX IF NOT EXISTS "leads_rescue_status_idx" ON "leads" ("rescue_status");
