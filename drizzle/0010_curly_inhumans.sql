CREATE TABLE IF NOT EXISTS "claim_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"token" varchar(24) NOT NULL,
	"expires_at" timestamp DEFAULT now() + interval '24 hours' NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "brokerages" ADD COLUMN IF NOT EXISTS "crm_auto_writeback" boolean DEFAULT true;--> statement-breakpoint
UPDATE "brokerages" SET "crm_auto_writeback" = true WHERE "crm_auto_writeback" IS NULL;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "crm_auto_writeback" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "brokerages" ALTER COLUMN "crm_auto_writeback" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "short_id" varchar(12);--> statement-breakpoint
UPDATE "leads"
SET "short_id" = upper(substr(md5("id"::text), 1, 8))
WHERE "short_id" IS NULL;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_tokens_token_unique') THEN
    ALTER TABLE "claim_tokens" ADD CONSTRAINT "claim_tokens_token_unique" UNIQUE("token");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_tokens_lead_id_leads_id_fk') THEN
    ALTER TABLE "claim_tokens" ADD CONSTRAINT "claim_tokens_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_tokens_agent_id_users_id_fk') THEN
    ALTER TABLE "claim_tokens" ADD CONSTRAINT "claim_tokens_agent_id_users_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leads_short_id_unique') THEN
    ALTER TABLE "leads" ADD CONSTRAINT "leads_short_id_unique" UNIQUE("short_id");
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "claim_tokens_token_idx" ON "claim_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "claim_tokens_lead_id_idx" ON "claim_tokens" USING btree ("lead_id");
