CREATE TABLE IF NOT EXISTS "crm_agent_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"external_agent_id" varchar(255) NOT NULL,
	"user_id" uuid NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_sync_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crm_agent_mappings_brokerage_provider_external" UNIQUE("brokerage_id", "provider", "external_agent_id")
);

CREATE TABLE IF NOT EXISTS "crm_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"external_tag_id" varchar(255) NOT NULL,
	"name" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crm_tags_brokerage_provider_external" UNIQUE("brokerage_id", "provider", "external_tag_id")
);

DO $$ BEGIN
 ALTER TABLE "crm_agent_mappings" ADD CONSTRAINT "crm_agent_mappings_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
 ALTER TABLE "crm_agent_mappings" ADD CONSTRAINT "crm_agent_mappings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
 ALTER TABLE "crm_tags" ADD CONSTRAINT "crm_tags_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;

CREATE INDEX IF NOT EXISTS "crm_agent_mappings_brokerage_idx" ON "crm_agent_mappings" USING btree ("brokerage_id");
CREATE INDEX IF NOT EXISTS "crm_agent_mappings_provider_external_idx" ON "crm_agent_mappings" USING btree ("provider","external_agent_id");
CREATE INDEX IF NOT EXISTS "crm_agent_mappings_user_idx" ON "crm_agent_mappings" USING btree ("user_id");
CREATE INDEX IF NOT EXISTS "crm_tags_brokerage_idx" ON "crm_tags" USING btree ("brokerage_id");
CREATE INDEX IF NOT EXISTS "crm_tags_provider_external_idx" ON "crm_tags" USING btree ("provider","external_tag_id");
