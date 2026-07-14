-- Current sql file was generated after introspecting the database
-- If you want to run this migration please uncomment this code before executing migrations
/*
CREATE TYPE "public"."cta_style" AS ENUM('soft', 'balanced', 'direct');--> statement-breakpoint
CREATE TYPE "public"."lead_status" AS ENUM('new', 'contacted', 'qualified', 'assigned', 'needs_action', 'human_review', 'converted', 'dead', 'appointment', 'closed', 'handed_off', 'lost', 'qualifying', 'do_not_contact');--> statement-breakpoint
CREATE TYPE "public"."message_direction" AS ENUM('inbound', 'outbound');--> statement-breakpoint
CREATE TYPE "public"."ownership_state" AS ENUM('ai_owned', 'human_owned', 'team_queue', 'closed');--> statement-breakpoint
CREATE TYPE "public"."sequence_status" AS ENUM('active', 'paused', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."urgency_level" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('owner', 'broker_pro', 'broker_essential', 'agent');--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" varchar(50) NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb,
	"processed_at" timestamp,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_id" varchar(255),
	"email" varchar(255) NOT NULL,
	"name" varchar(255),
	"phone" varchar(20),
	"role" "user_role" DEFAULT 'agent' NOT NULL,
	"brokerage_id" uuid,
	"platform_role" varchar(50),
	"is_active" boolean DEFAULT true NOT NULL,
	"airtable_record_id" varchar(255),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"routing_weight" integer DEFAULT 5 NOT NULL,
	CONSTRAINT "users_clerk_id_unique" UNIQUE("clerk_id"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"direction" "message_direction" NOT NULL,
	"body" text NOT NULL,
	"from_number" varchar(20),
	"to_number" varchar(20),
	"twilio_sid" varchar(255),
	"is_ai_generated" boolean DEFAULT false,
	"sent_by_user_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "routing_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"conditions" jsonb DEFAULT '{}'::jsonb,
	"target_agent_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brokerages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"slug" varchar(100),
	"plan" varchar(50) DEFAULT 'essential' NOT NULL,
	"stripe_customer_id" varchar(255),
	"stripe_subscription_id" varchar(255),
	"subscription_status" varchar(50) DEFAULT 'inactive',
	"twilio_from_number" varchar(20),
	"timezone" varchar(50) DEFAULT 'America/Chicago',
	"ai_provider" varchar(20) DEFAULT 'openai',
	"ai_model" varchar(50) DEFAULT 'gpt-4o',
	"ai_system_prompt" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"routing_mode" varchar(30) DEFAULT 'round-robin',
	"notify_email_new_lead" boolean DEFAULT true,
	"notify_sms_hot_lead" boolean DEFAULT true,
	"notify_daily_digest" boolean DEFAULT false,
	"notify_weekly_report" boolean DEFAULT false,
	"qualification_prompt" text,
	"first_message_template" text,
	"follow_up_template" text,
	"escalation_target" varchar(255),
	"escalation_minutes" integer,
	"twilio_number_sid" varchar(50),
	"re_engagement_enabled" boolean DEFAULT false,
	"re_engagement_days" integer DEFAULT 14,
	"webhook_secret" varchar(255),
	"messaging_paused" boolean DEFAULT false NOT NULL,
	"routing_paused" boolean DEFAULT false NOT NULL,
	"assume_consent_for_crm_imports" boolean DEFAULT false NOT NULL,
	"messaging_hours_start" integer DEFAULT 8,
	"messaging_hours_end" integer DEFAULT 20,
	"number_provisioned_at" timestamp,
	"trial_start_date" timestamp,
	"trial_end_date" timestamp,
	"market_area" varchar(255),
	"cta" varchar(500),
	"business_hours" varchar(255),
	"specialties" varchar(500),
	"conversation_style" varchar(20) DEFAULT 'conversational',
	"trial_emails_sent" jsonb DEFAULT '[]'::jsonb,
	"notify_escalation_alerts" boolean DEFAULT true,
	"launched_at" timestamp,
	"claim_timeout_minutes" integer DEFAULT 10,
	CONSTRAINT "brokerages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "crm_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"status" varchar(20) DEFAULT 'connected' NOT NULL,
	"access_token_enc" text,
	"refresh_token_enc" text,
	"token_expires_at" timestamp,
	"webhook_id" varchar(255),
	"last_sync_at" timestamp,
	"last_error" text,
	"config" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sms_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"lead_id" uuid,
	"to_number" varchar(20) NOT NULL,
	"from_number" varchar(20) NOT NULL,
	"body" text NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"max_retries" integer DEFAULT 3 NOT NULL,
	"next_retry_at" timestamp,
	"error_message" text,
	"twilio_sid" varchar(255),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waitlist_entries" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"email" varchar(255) NOT NULL,
	"name" varchar(255),
	"source" varchar(500),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"sequence_id" uuid NOT NULL,
	"current_step" integer DEFAULT 0 NOT NULL,
	"status" "sequence_status" DEFAULT 'active' NOT NULL,
	"next_run_at" timestamp,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "follow_up_sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lead_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_webhooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"url" varchar(2048) NOT NULL,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"secret" varchar(255),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"webhook_id" uuid NOT NULL,
	"event_type" varchar(100) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb,
	"status_code" integer,
	"response" text,
	"delivered_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ownership_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"changed_by" uuid,
	"changed_by_name" varchar(255),
	"from_state" varchar(30) NOT NULL,
	"to_state" varchar(30) NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reply_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"label" varchar(255) NOT NULL,
	"body" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid,
	"recipient_user_id" uuid,
	"channel" varchar(10) NOT NULL,
	"status" varchar(10) NOT NULL,
	"error_message" text,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processed_sms_sids" (
	"sid" varchar(255) PRIMARY KEY NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "twilio_number_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid,
	"phone_number" varchar(20),
	"number_sid" varchar(50),
	"action" varchar(20) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processed_stripe_events" (
	"event_id" varchar(255) PRIMARY KEY NOT NULL,
	"event_type" varchar(100),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"key" varchar(100) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"notes" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" varchar(255) NOT NULL,
	"action" varchar(255) NOT NULL,
	"brokerage_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "intake_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"source" varchar(100),
	"external_lead_id" varchar(255),
	"phone" varchar(20),
	"received_at" timestamp DEFAULT now() NOT NULL,
	"status" varchar(20) NOT NULL,
	"error_message" text,
	"payload" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"phone" varchar(20) NOT NULL,
	"name" varchar(255),
	"email" varchar(255),
	"source" varchar(100),
	"source_detail" text,
	"status" "lead_status" DEFAULT 'new' NOT NULL,
	"assigned_agent_id" uuid,
	"ai_score" integer,
	"ai_summary" text,
	"property_interest" text,
	"budget" varchar(100),
	"timeline" varchar(100),
	"tags" jsonb DEFAULT '[]'::jsonb,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"airtable_record_id" varchar(255),
	"first_contact_at" timestamp,
	"last_contact_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"opted_out" boolean DEFAULT false,
	"consented_at" timestamp,
	"needs_action_reason" varchar(50),
	"last_viewed_at" timestamp,
	"ai_confidence" varchar(10),
	"agent_feedback" varchar(20),
	"agent_feedback_at" timestamp,
	"feedback_agent_id" uuid,
	"assigned_at" timestamp,
	"auto_assigned" boolean,
	"external_lead_id" varchar(255),
	"consent_status" varchar(20) DEFAULT 'unknown',
	"consent_source" varchar(20) DEFAULT 'unknown',
	"last_imported_at" timestamp,
	"opted_out_at" timestamp,
	"conversation_state" varchar(30) DEFAULT 'ai_conversing',
	"qualification_summary" jsonb,
	"ownership_state" "ownership_state" DEFAULT 'ai_owned' NOT NULL,
	"ownership_changed_at" timestamp,
	"ownership_changed_by" uuid,
	"rescue_status" varchar(20) DEFAULT 'not_rescued',
	"rescue_sent_at" timestamp,
	"reactivated_at" timestamp,
	"rescue_outcome" varchar(30),
	"rescue_source" varchar(30),
	"appointment_booked_at" timestamp,
	"closed_won_at" timestamp,
	"playbook_id" uuid
);
--> statement-breakpoint
CREATE TABLE "playbooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"source_match" varchar(100) NOT NULL,
	"lead_type_match" varchar(50),
	"display_name" varchar(255) NOT NULL,
	"tone" varchar(50) DEFAULT 'conversational',
	"urgency" "urgency_level" DEFAULT 'medium',
	"max_follow_ups" integer DEFAULT 4,
	"qualification_focus" jsonb DEFAULT '[]'::jsonb,
	"cta_style" "cta_style" DEFAULT 'balanced',
	"handoff_threshold" integer DEFAULT 60,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "in_app_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"type" varchar(50) NOT NULL,
	"title" varchar(500) NOT NULL,
	"body" text,
	"lead_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb,
	"read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_notification_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"sms_new_lead" boolean DEFAULT true NOT NULL,
	"sms_qualified_lead" boolean DEFAULT true NOT NULL,
	"sms_escalation" boolean DEFAULT true NOT NULL,
	"sms_claim" boolean DEFAULT true NOT NULL,
	"sms_daily_digest" boolean DEFAULT false NOT NULL,
	"sms_weekly_report" boolean DEFAULT false NOT NULL,
	"email_new_lead" boolean DEFAULT true NOT NULL,
	"email_qualified_lead" boolean DEFAULT true NOT NULL,
	"email_escalation" boolean DEFAULT true NOT NULL,
	"email_claim" boolean DEFAULT true NOT NULL,
	"email_daily_digest" boolean DEFAULT true NOT NULL,
	"email_weekly_report" boolean DEFAULT true NOT NULL,
	"in_app_new_lead" boolean DEFAULT true NOT NULL,
	"in_app_qualified_lead" boolean DEFAULT true NOT NULL,
	"in_app_escalation" boolean DEFAULT true NOT NULL,
	"in_app_claim" boolean DEFAULT true NOT NULL,
	"in_app_daily_digest" boolean DEFAULT true NOT NULL,
	"in_app_weekly_report" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_notification_preferences_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "crm_agent_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"external_agent_id" varchar(255) NOT NULL,
	"user_id" uuid NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_sync_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crm_agent_mappings_brokerage_provider_external" UNIQUE("brokerage_id","provider","external_agent_id")
);
--> statement-breakpoint
CREATE TABLE "crm_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brokerage_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"external_tag_id" varchar(255) NOT NULL,
	"name" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crm_tags_brokerage_provider_external" UNIQUE("brokerage_id","provider","external_tag_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sent_by_user_id_users_id_fk" FOREIGN KEY ("sent_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_target_agent_id_users_id_fk" FOREIGN KEY ("target_agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_connections" ADD CONSTRAINT "crm_connections_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_queue" ADD CONSTRAINT "sms_queue_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_queue" ADD CONSTRAINT "sms_queue_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_sequences" ADD CONSTRAINT "lead_sequences_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_sequences" ADD CONSTRAINT "lead_sequences_sequence_id_follow_up_sequences_id_fk" FOREIGN KEY ("sequence_id") REFERENCES "public"."follow_up_sequences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_sequences" ADD CONSTRAINT "follow_up_sequences_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_webhooks" ADD CONSTRAINT "outbound_webhooks_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_webhook_id_outbound_webhooks_id_fk" FOREIGN KEY ("webhook_id") REFERENCES "public"."outbound_webhooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_audit_log" ADD CONSTRAINT "ownership_audit_log_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_audit_log" ADD CONSTRAINT "ownership_audit_log_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reply_templates" ADD CONSTRAINT "reply_templates_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "twilio_number_log" ADD CONSTRAINT "twilio_number_log_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_flags" ADD CONSTRAINT "feature_flags_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_audit_log" ADD CONSTRAINT "owner_audit_log_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_agent_id_users_id_fk" FOREIGN KEY ("assigned_agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_feedback_agent_id_users_id_fk" FOREIGN KEY ("feedback_agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_ownership_changed_by_users_id_fk" FOREIGN KEY ("ownership_changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbooks" ADD CONSTRAINT "playbooks_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notification_preferences" ADD CONSTRAINT "user_notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_agent_mappings" ADD CONSTRAINT "crm_agent_mappings_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_agent_mappings" ADD CONSTRAINT "crm_agent_mappings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_tags" ADD CONSTRAINT "crm_tags_brokerage_id_brokerages_id_fk" FOREIGN KEY ("brokerage_id") REFERENCES "public"."brokerages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhook_events_created_at_idx" ON "webhook_events" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "webhook_events_source_idx" ON "webhook_events" USING btree ("source" text_ops);--> statement-breakpoint
CREATE INDEX "users_brokerage_id_idx" ON "users" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "users_clerk_id_idx" ON "users" USING btree ("clerk_id" text_ops);--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email" text_ops);--> statement-breakpoint
CREATE INDEX "messages_brokerage_id_idx" ON "messages" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "messages_created_at_idx" ON "messages" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "messages_lead_id_idx" ON "messages" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "routing_rules_brokerage_id_idx" ON "routing_rules" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "brokerages_stripe_customer_id_idx" ON "brokerages" USING btree ("stripe_customer_id" text_ops);--> statement-breakpoint
CREATE INDEX "brokerages_twilio_from_number_idx" ON "brokerages" USING btree ("twilio_from_number" text_ops);--> statement-breakpoint
CREATE INDEX "crm_connections_brokerage_id_idx" ON "crm_connections" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "crm_connections_brokerage_provider_idx" ON "crm_connections" USING btree ("brokerage_id" text_ops,"provider" text_ops);--> statement-breakpoint
CREATE INDEX "sms_queue_brokerage_id_idx" ON "sms_queue" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "sms_queue_lead_id_idx" ON "sms_queue" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "sms_queue_status_next_retry_idx" ON "sms_queue" USING btree ("status" timestamp_ops,"next_retry_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "lead_sequences_lead_id_idx" ON "lead_sequences" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "lead_sequences_next_run_at_idx" ON "lead_sequences" USING btree ("next_run_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "lead_sequences_sequence_id_idx" ON "lead_sequences" USING btree ("sequence_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "lead_sequences_status_idx" ON "lead_sequences" USING btree ("status" enum_ops);--> statement-breakpoint
CREATE INDEX "follow_up_sequences_brokerage_id_idx" ON "follow_up_sequences" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "lead_notes_brokerage_id_idx" ON "lead_notes" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "lead_notes_lead_id_idx" ON "lead_notes" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "outbound_webhooks_brokerage_id_idx" ON "outbound_webhooks" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "webhook_deliveries_delivered_at_idx" ON "webhook_deliveries" USING btree ("delivered_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "webhook_deliveries_webhook_id_idx" ON "webhook_deliveries" USING btree ("webhook_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "ownership_audit_log_created_at_idx" ON "ownership_audit_log" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "ownership_audit_log_lead_id_idx" ON "ownership_audit_log" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "reply_templates_brokerage_id_idx" ON "reply_templates" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "notification_logs_lead_id_idx" ON "notification_logs" USING btree ("lead_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "notification_logs_sent_at_idx" ON "notification_logs" USING btree ("sent_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "feature_flags_brokerage_id_idx" ON "feature_flags" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "owner_audit_log_brokerage_id_idx" ON "owner_audit_log" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "owner_audit_log_created_at_idx" ON "owner_audit_log" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "intake_logs_brokerage_id_received_at_idx" ON "intake_logs" USING btree ("brokerage_id" timestamp_ops,"received_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "leads_assigned_agent_idx" ON "leads" USING btree ("assigned_agent_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "leads_brokerage_id_idx" ON "leads" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "leads_brokerage_phone_idx" ON "leads" USING btree ("brokerage_id" text_ops,"phone" uuid_ops);--> statement-breakpoint
CREATE INDEX "leads_created_at_idx" ON "leads" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "leads_last_contact_at_idx" ON "leads" USING btree ("last_contact_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "leads_ownership_state_idx" ON "leads" USING btree ("ownership_state" enum_ops);--> statement-breakpoint
CREATE INDEX "leads_phone_idx" ON "leads" USING btree ("phone" text_ops);--> statement-breakpoint
CREATE INDEX "leads_rescue_status_idx" ON "leads" USING btree ("rescue_status" text_ops);--> statement-breakpoint
CREATE INDEX "leads_status_idx" ON "leads" USING btree ("status" enum_ops);--> statement-breakpoint
CREATE INDEX "playbooks_brokerage_id_idx" ON "playbooks" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "playbooks_source_match_idx" ON "playbooks" USING btree ("brokerage_id" text_ops,"source_match" text_ops);--> statement-breakpoint
CREATE INDEX "in_app_notifications_created_at_idx" ON "in_app_notifications" USING btree ("created_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX "in_app_notifications_user_id_idx" ON "in_app_notifications" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "in_app_notifications_user_read_idx" ON "in_app_notifications" USING btree ("user_id" bool_ops,"read" bool_ops);--> statement-breakpoint
CREATE INDEX "user_notification_preferences_user_id_idx" ON "user_notification_preferences" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "crm_agent_mappings_brokerage_idx" ON "crm_agent_mappings" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "crm_agent_mappings_provider_external_idx" ON "crm_agent_mappings" USING btree ("provider" text_ops,"external_agent_id" text_ops);--> statement-breakpoint
CREATE INDEX "crm_agent_mappings_user_idx" ON "crm_agent_mappings" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "crm_tags_brokerage_idx" ON "crm_tags" USING btree ("brokerage_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "crm_tags_provider_external_idx" ON "crm_tags" USING btree ("provider" text_ops,"external_tag_id" text_ops);
*/