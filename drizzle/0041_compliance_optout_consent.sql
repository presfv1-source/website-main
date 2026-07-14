-- Task #95: Compliance — consent capture, tenant-scoped opt-outs, status webhook hardening

-- 1) Per-lead consent capture columns
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "consent_source_url" varchar(500);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "consent_text_version" varchar(50);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "consent_captured_by" varchar(100);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "sending_phone_number" varchar(20);

-- 2) Brokerage import-consent attestation (replaces ad-hoc assumeConsentForCrmImports)
ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "import_consent_source" varchar(50);
ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "import_consent_override" boolean DEFAULT false NOT NULL;

-- Backfill override from legacy assume flag so existing tenants don't lose behavior
UPDATE "brokerages"
   SET "import_consent_override" = true
 WHERE "assume_consent_for_crm_imports" = true
   AND "import_consent_override" = false;

-- 3) Tenant-scoped opt-outs (brokerage + lead phone + sending number + channel)
CREATE TABLE IF NOT EXISTS "opt_outs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brokerage_id" uuid NOT NULL,
  "lead_phone" varchar(20) NOT NULL,
  "sending_number" varchar(20),
  "channel" varchar(10) NOT NULL DEFAULT 'sms',
  "source" varchar(50) NOT NULL DEFAULT 'stop_keyword',
  "created_at" timestamp DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "opt_outs" ADD CONSTRAINT "opt_outs_brokerage_id_brokerages_id_fk"
    FOREIGN KEY ("brokerage_id") REFERENCES "brokerages"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "opt_outs_brokerage_phone_sender_channel_uq"
  ON "opt_outs" ("brokerage_id", "lead_phone", COALESCE("sending_number", ''), "channel");

CREATE INDEX IF NOT EXISTS "opt_outs_brokerage_phone_idx"
  ON "opt_outs" ("brokerage_id", "lead_phone");
