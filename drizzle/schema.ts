import { pgTable, index, uuid, varchar, jsonb, timestamp, text, foreignKey, unique, boolean, integer, pgEnum } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const ctaStyle = pgEnum("cta_style", ['soft', 'balanced', 'direct'])
export const leadStatus = pgEnum("lead_status", ['new', 'contacted', 'qualified', 'assigned', 'needs_action', 'human_review', 'converted', 'dead', 'appointment', 'closed', 'handed_off', 'lost', 'qualifying', 'do_not_contact'])
export const messageDirection = pgEnum("message_direction", ['inbound', 'outbound'])
export const ownershipState = pgEnum("ownership_state", ['ai_owned', 'human_owned', 'team_queue', 'closed'])
export const sequenceStatus = pgEnum("sequence_status", ['active', 'paused', 'completed', 'cancelled'])
export const urgencyLevel = pgEnum("urgency_level", ['low', 'medium', 'high', 'critical'])
export const userRole = pgEnum("user_role", ['owner', 'broker_pro', 'broker_essential', 'agent'])


export const webhookEvents = pgTable("webhook_events", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        source: varchar({ length: 50 }).notNull(),
        eventType: varchar("event_type", { length: 100 }).notNull(),
        payload: jsonb().default({}),
        processedAt: timestamp("processed_at", { mode: 'string' }),
        error: text(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("webhook_events_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        index("webhook_events_source_idx").using("btree", table.source.asc().nullsLast().op("text_ops")),
]);

export const users = pgTable("users", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        clerkId: varchar("clerk_id", { length: 255 }),
        email: varchar({ length: 255 }).notNull(),
        name: varchar({ length: 255 }),
        phone: varchar({ length: 20 }),
        role: userRole().default('agent').notNull(),
        brokerageId: uuid("brokerage_id"),
        platformRole: varchar("platform_role", { length: 50 }),
        isActive: boolean("is_active").default(true).notNull(),
        airtableRecordId: varchar("airtable_record_id", { length: 255 }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
        routingWeight: integer("routing_weight").default(5).notNull(),
}, (table) => [
        index("users_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("users_clerk_id_idx").using("btree", table.clerkId.asc().nullsLast().op("text_ops")),
        index("users_email_idx").using("btree", table.email.asc().nullsLast().op("text_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "users_brokerage_id_brokerages_id_fk"
                }),
        unique("users_clerk_id_unique").on(table.clerkId),
        unique("users_email_unique").on(table.email),
]);

export const messages = pgTable("messages", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        leadId: uuid("lead_id").notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        direction: messageDirection().notNull(),
        body: text().notNull(),
        fromNumber: varchar("from_number", { length: 20 }),
        toNumber: varchar("to_number", { length: 20 }),
        twilioSid: varchar("twilio_sid", { length: 255 }),
        isAiGenerated: boolean("is_ai_generated").default(false),
        sentByUserId: uuid("sent_by_user_id"),
        metadata: jsonb().default({}),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("messages_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("messages_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        index("messages_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "messages_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "messages_lead_id_leads_id_fk"
                }),
        foreignKey({
                        columns: [table.sentByUserId],
                        foreignColumns: [users.id],
                        name: "messages_sent_by_user_id_users_id_fk"
                }),
]);

export const routingRules = pgTable("routing_rules", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        name: varchar({ length: 255 }).notNull(),
        priority: integer().default(0).notNull(),
        conditions: jsonb().default({}),
        targetAgentId: uuid("target_agent_id"),
        isActive: boolean("is_active").default(true).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("routing_rules_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "routing_rules_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.targetAgentId],
                        foreignColumns: [users.id],
                        name: "routing_rules_target_agent_id_users_id_fk"
                }),
]);

export const brokerages = pgTable("brokerages", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        name: varchar({ length: 255 }).notNull(),
        slug: varchar({ length: 100 }),
        plan: varchar({ length: 50 }).default('essential').notNull(),
        stripeCustomerId: varchar("stripe_customer_id", { length: 255 }),
        stripeSubscriptionId: varchar("stripe_subscription_id", { length: 255 }),
        subscriptionStatus: varchar("subscription_status", { length: 50 }).default('inactive'),
        subscriptionPastDueSince: timestamp("subscription_past_due_since", { mode: 'string' }),
        twilioFromNumber: varchar("twilio_from_number", { length: 20 }),
        timezone: varchar({ length: 50 }).default('America/Chicago'),
        aiProvider: varchar("ai_provider", { length: 20 }).default('openai'),
        aiModel: varchar("ai_model", { length: 50 }).default('gpt-4o'),
        aiSystemPrompt: text("ai_system_prompt"),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
        routingMode: varchar("routing_mode", { length: 30 }).default('round-robin'),
        notifyEmailNewLead: boolean("notify_email_new_lead").default(true),
        notifySmsHotLead: boolean("notify_sms_hot_lead").default(true),
        notifyDailyDigest: boolean("notify_daily_digest").default(false),
        notifyWeeklyReport: boolean("notify_weekly_report").default(false),
        qualificationPrompt: text("qualification_prompt"),
        firstMessageTemplate: text("first_message_template"),
        followUpTemplate: text("follow_up_template"),
        escalationTarget: varchar("escalation_target", { length: 255 }),
        escalationMinutes: integer("escalation_minutes"),
        twilioNumberSid: varchar("twilio_number_sid", { length: 50 }),
        reEngagementEnabled: boolean("re_engagement_enabled").default(false),
        reEngagementDays: integer("re_engagement_days").default(14),
        webhookSecret: varchar("webhook_secret", { length: 255 }),
        messagingPaused: boolean("messaging_paused").default(false).notNull(),
        routingPaused: boolean("routing_paused").default(false).notNull(),
        assumeConsentForCrmImports: boolean("assume_consent_for_crm_imports").default(false).notNull(),
        messagingHoursStart: integer("messaging_hours_start").default(8),
        messagingHoursEnd: integer("messaging_hours_end").default(20),
        numberProvisionedAt: timestamp("number_provisioned_at", { mode: 'string' }),
        trialStartDate: timestamp("trial_start_date", { mode: 'string' }),
        trialEndDate: timestamp("trial_end_date", { mode: 'string' }),
        marketArea: varchar("market_area", { length: 255 }),
        cta: varchar({ length: 500 }),
        businessHours: varchar("business_hours", { length: 255 }),
        specialties: varchar({ length: 500 }),
        conversationStyle: varchar("conversation_style", { length: 20 }).default('conversational'),
        trialEmailsSent: jsonb("trial_emails_sent").default([]),
        notifyEscalationAlerts: boolean("notify_escalation_alerts").default(true),
        launchedAt: timestamp("launched_at", { mode: 'string' }),
        claimTimeoutMinutes: integer("claim_timeout_minutes").default(10),
}, (table) => [
        index("brokerages_stripe_customer_id_idx").using("btree", table.stripeCustomerId.asc().nullsLast().op("text_ops")),
        index("brokerages_twilio_from_number_idx").using("btree", table.twilioFromNumber.asc().nullsLast().op("text_ops")),
        unique("brokerages_slug_unique").on(table.slug),
]);

export const crmConnections = pgTable("crm_connections", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        provider: varchar({ length: 30 }).notNull(),
        status: varchar({ length: 20 }).default('connected').notNull(),
        accessTokenEnc: text("access_token_enc"),
        refreshTokenEnc: text("refresh_token_enc"),
        tokenExpiresAt: timestamp("token_expires_at", { mode: 'string' }),
        webhookId: varchar("webhook_id", { length: 255 }),
        lastSyncAt: timestamp("last_sync_at", { mode: 'string' }),
        lastError: text("last_error"),
        config: jsonb().default({}),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("crm_connections_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("crm_connections_brokerage_provider_idx").using("btree", table.brokerageId.asc().nullsLast().op("text_ops"), table.provider.asc().nullsLast().op("text_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "crm_connections_brokerage_id_brokerages_id_fk"
                }),
]);

export const smsQueue = pgTable("sms_queue", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        leadId: uuid("lead_id"),
        toNumber: varchar("to_number", { length: 20 }).notNull(),
        fromNumber: varchar("from_number", { length: 20 }).notNull(),
        body: text().notNull(),
        status: varchar({ length: 20 }).default('pending').notNull(),
        retryCount: integer("retry_count").default(0).notNull(),
        maxRetries: integer("max_retries").default(3).notNull(),
        nextRetryAt: timestamp("next_retry_at", { mode: 'string' }),
        errorMessage: text("error_message"),
        twilioSid: varchar("twilio_sid", { length: 255 }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("sms_queue_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("sms_queue_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        index("sms_queue_status_next_retry_idx").using("btree", table.status.asc().nullsLast().op("timestamp_ops"), table.nextRetryAt.asc().nullsLast().op("timestamp_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "sms_queue_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "sms_queue_lead_id_leads_id_fk"
                }),
]);

export const waitlistEntries = pgTable("waitlist_entries", {
        id: varchar({ length: 36 }).primaryKey().notNull(),
        email: varchar({ length: 255 }).notNull(),
        name: varchar({ length: 255 }),
        source: varchar({ length: 500 }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
});

export const leadSequences = pgTable("lead_sequences", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        leadId: uuid("lead_id").notNull(),
        sequenceId: uuid("sequence_id").notNull(),
        currentStep: integer("current_step").default(0).notNull(),
        status: sequenceStatus().default('active').notNull(),
        nextRunAt: timestamp("next_run_at", { mode: 'string' }),
        startedAt: timestamp("started_at", { mode: 'string' }).defaultNow().notNull(),
        completedAt: timestamp("completed_at", { mode: 'string' }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("lead_sequences_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        index("lead_sequences_next_run_at_idx").using("btree", table.nextRunAt.asc().nullsLast().op("timestamp_ops")),
        index("lead_sequences_sequence_id_idx").using("btree", table.sequenceId.asc().nullsLast().op("uuid_ops")),
        index("lead_sequences_status_idx").using("btree", table.status.asc().nullsLast().op("enum_ops")),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "lead_sequences_lead_id_leads_id_fk"
                }),
        foreignKey({
                        columns: [table.sequenceId],
                        foreignColumns: [followUpSequences.id],
                        name: "lead_sequences_sequence_id_follow_up_sequences_id_fk"
                }),
]);

export const followUpSequences = pgTable("follow_up_sequences", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        name: varchar({ length: 255 }).notNull(),
        steps: jsonb().default([]).notNull(),
        isActive: boolean("is_active").default(true).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("follow_up_sequences_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "follow_up_sequences_brokerage_id_brokerages_id_fk"
                }),
]);

export const leadNotes = pgTable("lead_notes", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        leadId: uuid("lead_id").notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        userId: uuid("user_id").notNull(),
        content: text().notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("lead_notes_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("lead_notes_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "lead_notes_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "lead_notes_lead_id_leads_id_fk"
                }),
        foreignKey({
                        columns: [table.userId],
                        foreignColumns: [users.id],
                        name: "lead_notes_user_id_users_id_fk"
                }),
]);

export const outboundWebhooks = pgTable("outbound_webhooks", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        url: varchar({ length: 2048 }).notNull(),
        events: jsonb().default([]).notNull(),
        secret: varchar({ length: 255 }),
        isActive: boolean("is_active").default(true).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("outbound_webhooks_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "outbound_webhooks_brokerage_id_brokerages_id_fk"
                }),
]);

export const webhookDeliveries = pgTable("webhook_deliveries", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        webhookId: uuid("webhook_id").notNull(),
        eventType: varchar("event_type", { length: 100 }).notNull(),
        payload: jsonb().default({}),
        statusCode: integer("status_code"),
        response: text(),
        deliveredAt: timestamp("delivered_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("webhook_deliveries_delivered_at_idx").using("btree", table.deliveredAt.asc().nullsLast().op("timestamp_ops")),
        index("webhook_deliveries_webhook_id_idx").using("btree", table.webhookId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.webhookId],
                        foreignColumns: [outboundWebhooks.id],
                        name: "webhook_deliveries_webhook_id_outbound_webhooks_id_fk"
                }),
]);

export const ownershipAuditLog = pgTable("ownership_audit_log", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        leadId: uuid("lead_id").notNull(),
        changedBy: uuid("changed_by"),
        changedByName: varchar("changed_by_name", { length: 255 }),
        fromState: varchar("from_state", { length: 30 }).notNull(),
        toState: varchar("to_state", { length: 30 }).notNull(),
        notes: text(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("ownership_audit_log_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        index("ownership_audit_log_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.changedBy],
                        foreignColumns: [users.id],
                        name: "ownership_audit_log_changed_by_users_id_fk"
                }),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "ownership_audit_log_lead_id_leads_id_fk"
                }),
]);

export const replyTemplates = pgTable("reply_templates", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        label: varchar({ length: 255 }).notNull(),
        body: text().notNull(),
        sortOrder: integer("sort_order").default(0).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("reply_templates_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "reply_templates_brokerage_id_brokerages_id_fk"
                }),
]);

export const notificationLogs = pgTable("notification_logs", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        leadId: uuid("lead_id"),
        recipientUserId: uuid("recipient_user_id"),
        channel: varchar({ length: 10 }).notNull(),
        status: varchar({ length: 10 }).notNull(),
        errorMessage: text("error_message"),
        sentAt: timestamp("sent_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("notification_logs_lead_id_idx").using("btree", table.leadId.asc().nullsLast().op("uuid_ops")),
        index("notification_logs_sent_at_idx").using("btree", table.sentAt.asc().nullsLast().op("timestamp_ops")),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "notification_logs_lead_id_leads_id_fk"
                }),
        foreignKey({
                        columns: [table.recipientUserId],
                        foreignColumns: [users.id],
                        name: "notification_logs_recipient_user_id_users_id_fk"
                }),
]);

export const processedSmsSids = pgTable("processed_sms_sids", {
        sid: varchar({ length: 255 }).primaryKey().notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
});

export const twilioNumberLog = pgTable("twilio_number_log", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id"),
        phoneNumber: varchar("phone_number", { length: 20 }),
        numberSid: varchar("number_sid", { length: 50 }),
        action: varchar({ length: 20 }).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "twilio_number_log_brokerage_id_brokerages_id_fk"
                }),
]);

export const processedStripeEvents = pgTable("processed_stripe_events", {
        eventId: varchar("event_id", { length: 255 }).primaryKey().notNull(),
        eventType: varchar("event_type", { length: 100 }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
});

export const featureFlags = pgTable("feature_flags", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        key: varchar({ length: 100 }).notNull(),
        enabled: boolean().default(false).notNull(),
        notes: text(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("feature_flags_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "feature_flags_brokerage_id_brokerages_id_fk"
                }),
]);

export const ownerAuditLog = pgTable("owner_audit_log", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        actorUserId: varchar("actor_user_id", { length: 255 }).notNull(),
        action: varchar({ length: 255 }).notNull(),
        brokerageId: uuid("brokerage_id"),
        metadata: jsonb().default({}),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("owner_audit_log_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("owner_audit_log_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "owner_audit_log_brokerage_id_brokerages_id_fk"
                }),
]);

export const intakeLogs = pgTable("intake_logs", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        source: varchar({ length: 100 }),
        externalLeadId: varchar("external_lead_id", { length: 255 }),
        phone: varchar({ length: 20 }),
        receivedAt: timestamp("received_at", { mode: 'string' }).defaultNow().notNull(),
        status: varchar({ length: 20 }).notNull(),
        errorMessage: text("error_message"),
        payload: jsonb().default({}),
}, (table) => [
        index("intake_logs_brokerage_id_received_at_idx").using("btree", table.brokerageId.asc().nullsLast().op("timestamp_ops"), table.receivedAt.asc().nullsLast().op("timestamp_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "intake_logs_brokerage_id_brokerages_id_fk"
                }),
]);

export const leads = pgTable("leads", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        phone: varchar({ length: 20 }).notNull(),
        name: varchar({ length: 255 }),
        email: varchar({ length: 255 }),
        source: varchar({ length: 100 }),
        sourceDetail: text("source_detail"),
        status: leadStatus().default('new').notNull(),
        assignedAgentId: uuid("assigned_agent_id"),
        aiScore: integer("ai_score"),
        aiSummary: text("ai_summary"),
        propertyInterest: text("property_interest"),
        budget: varchar({ length: 100 }),
        timeline: varchar({ length: 100 }),
        tags: jsonb().default([]),
        metadata: jsonb().default({}),
        airtableRecordId: varchar("airtable_record_id", { length: 255 }),
        firstContactAt: timestamp("first_contact_at", { mode: 'string' }),
        lastContactAt: timestamp("last_contact_at", { mode: 'string' }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
        optedOut: boolean("opted_out").default(false),
        consentedAt: timestamp("consented_at", { mode: 'string' }),
        needsActionReason: varchar("needs_action_reason", { length: 50 }),
        lastViewedAt: timestamp("last_viewed_at", { mode: 'string' }),
        aiConfidence: varchar("ai_confidence", { length: 10 }),
        agentFeedback: varchar("agent_feedback", { length: 20 }),
        agentFeedbackAt: timestamp("agent_feedback_at", { mode: 'string' }),
        feedbackAgentId: uuid("feedback_agent_id"),
        assignedAt: timestamp("assigned_at", { mode: 'string' }),
        autoAssigned: boolean("auto_assigned"),
        externalLeadId: varchar("external_lead_id", { length: 255 }),
        consentStatus: varchar("consent_status", { length: 20 }).default('unknown'),
        consentSource: varchar("consent_source", { length: 20 }).default('unknown'),
        lastImportedAt: timestamp("last_imported_at", { mode: 'string' }),
        optedOutAt: timestamp("opted_out_at", { mode: 'string' }),
        conversationState: varchar("conversation_state", { length: 30 }).default('ai_conversing'),
        qualificationSummary: jsonb("qualification_summary"),
        ownershipState: ownershipState("ownership_state").default('ai_owned').notNull(),
        ownershipChangedAt: timestamp("ownership_changed_at", { mode: 'string' }),
        ownershipChangedBy: uuid("ownership_changed_by"),
        rescueStatus: varchar("rescue_status", { length: 20 }).default('not_rescued'),
        rescueSentAt: timestamp("rescue_sent_at", { mode: 'string' }),
        reactivatedAt: timestamp("reactivated_at", { mode: 'string' }),
        rescueOutcome: varchar("rescue_outcome", { length: 30 }),
        rescueSource: varchar("rescue_source", { length: 30 }),
        appointmentBookedAt: timestamp("appointment_booked_at", { mode: 'string' }),
        closedWonAt: timestamp("closed_won_at", { mode: 'string' }),
        playbookId: uuid("playbook_id"),
}, (table) => [
        index("leads_assigned_agent_idx").using("btree", table.assignedAgentId.asc().nullsLast().op("uuid_ops")),
        index("leads_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("leads_brokerage_phone_idx").using("btree", table.brokerageId.asc().nullsLast().op("text_ops"), table.phone.asc().nullsLast().op("uuid_ops")),
        index("leads_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        index("leads_last_contact_at_idx").using("btree", table.lastContactAt.asc().nullsLast().op("timestamp_ops")),
        index("leads_ownership_state_idx").using("btree", table.ownershipState.asc().nullsLast().op("enum_ops")),
        index("leads_phone_idx").using("btree", table.phone.asc().nullsLast().op("text_ops")),
        index("leads_rescue_status_idx").using("btree", table.rescueStatus.asc().nullsLast().op("text_ops")),
        index("leads_status_idx").using("btree", table.status.asc().nullsLast().op("enum_ops")),
        foreignKey({
                        columns: [table.assignedAgentId],
                        foreignColumns: [users.id],
                        name: "leads_assigned_agent_id_users_id_fk"
                }),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "leads_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.feedbackAgentId],
                        foreignColumns: [users.id],
                        name: "leads_feedback_agent_id_users_id_fk"
                }),
        foreignKey({
                        columns: [table.ownershipChangedBy],
                        foreignColumns: [users.id],
                        name: "leads_ownership_changed_by_users_id_fk"
                }),
]);

export const playbooks = pgTable("playbooks", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        sourceMatch: varchar("source_match", { length: 100 }).notNull(),
        leadTypeMatch: varchar("lead_type_match", { length: 50 }),
        displayName: varchar("display_name", { length: 255 }).notNull(),
        tone: varchar({ length: 50 }).default('conversational'),
        urgency: urgencyLevel().default('medium'),
        maxFollowUps: integer("max_follow_ups").default(4),
        qualificationFocus: jsonb("qualification_focus").default([]),
        ctaStyle: ctaStyle("cta_style").default('balanced'),
        handoffThreshold: integer("handoff_threshold").default(60),
        isActive: boolean("is_active").default(true).notNull(),
        isDefault: boolean("is_default").default(false).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("playbooks_brokerage_id_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("playbooks_source_match_idx").using("btree", table.brokerageId.asc().nullsLast().op("text_ops"), table.sourceMatch.asc().nullsLast().op("text_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "playbooks_brokerage_id_brokerages_id_fk"
                }),
]);

export const inAppNotifications = pgTable("in_app_notifications", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        userId: uuid("user_id").notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        type: varchar({ length: 50 }).notNull(),
        title: varchar({ length: 500 }).notNull(),
        body: text(),
        leadId: uuid("lead_id"),
        metadata: jsonb().default({}),
        read: boolean().default(false).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("in_app_notifications_created_at_idx").using("btree", table.createdAt.asc().nullsLast().op("timestamp_ops")),
        index("in_app_notifications_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
        index("in_app_notifications_user_read_idx").using("btree", table.userId.asc().nullsLast().op("bool_ops"), table.read.asc().nullsLast().op("bool_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "in_app_notifications_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.leadId],
                        foreignColumns: [leads.id],
                        name: "in_app_notifications_lead_id_leads_id_fk"
                }),
        foreignKey({
                        columns: [table.userId],
                        foreignColumns: [users.id],
                        name: "in_app_notifications_user_id_users_id_fk"
                }),
]);

export const userNotificationPreferences = pgTable("user_notification_preferences", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        userId: uuid("user_id").notNull(),
        smsNewLead: boolean("sms_new_lead").default(true).notNull(),
        smsQualifiedLead: boolean("sms_qualified_lead").default(true).notNull(),
        smsEscalation: boolean("sms_escalation").default(true).notNull(),
        smsClaim: boolean("sms_claim").default(true).notNull(),
        smsDailyDigest: boolean("sms_daily_digest").default(false).notNull(),
        smsWeeklyReport: boolean("sms_weekly_report").default(false).notNull(),
        emailNewLead: boolean("email_new_lead").default(true).notNull(),
        emailQualifiedLead: boolean("email_qualified_lead").default(true).notNull(),
        emailEscalation: boolean("email_escalation").default(true).notNull(),
        emailClaim: boolean("email_claim").default(true).notNull(),
        emailDailyDigest: boolean("email_daily_digest").default(true).notNull(),
        emailWeeklyReport: boolean("email_weekly_report").default(true).notNull(),
        inAppNewLead: boolean("in_app_new_lead").default(true).notNull(),
        inAppQualifiedLead: boolean("in_app_qualified_lead").default(true).notNull(),
        inAppEscalation: boolean("in_app_escalation").default(true).notNull(),
        inAppClaim: boolean("in_app_claim").default(true).notNull(),
        inAppDailyDigest: boolean("in_app_daily_digest").default(true).notNull(),
        inAppWeeklyReport: boolean("in_app_weekly_report").default(true).notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("user_notification_preferences_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.userId],
                        foreignColumns: [users.id],
                        name: "user_notification_preferences_user_id_users_id_fk"
                }),
        unique("user_notification_preferences_user_id_unique").on(table.userId),
]);

export const crmAgentMappings = pgTable("crm_agent_mappings", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        provider: varchar({ length: 30 }).notNull(),
        externalAgentId: varchar("external_agent_id", { length: 255 }).notNull(),
        userId: uuid("user_id").notNull(),
        isActive: boolean("is_active").default(true).notNull(),
        lastSyncAt: timestamp("last_sync_at", { mode: 'string' }),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("crm_agent_mappings_brokerage_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("crm_agent_mappings_provider_external_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.externalAgentId.asc().nullsLast().op("text_ops")),
        index("crm_agent_mappings_user_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "crm_agent_mappings_brokerage_id_brokerages_id_fk"
                }),
        foreignKey({
                        columns: [table.userId],
                        foreignColumns: [users.id],
                        name: "crm_agent_mappings_user_id_users_id_fk"
                }),
        unique("crm_agent_mappings_brokerage_provider_external").on(table.brokerageId, table.provider, table.externalAgentId),
]);

export const crmTags = pgTable("crm_tags", {
        id: uuid().defaultRandom().primaryKey().notNull(),
        brokerageId: uuid("brokerage_id").notNull(),
        provider: varchar({ length: 30 }).notNull(),
        externalTagId: varchar("external_tag_id", { length: 255 }).notNull(),
        name: varchar({ length: 255 }).notNull(),
        isActive: boolean("is_active").default(true).notNull(),
        createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
        updatedAt: timestamp("updated_at", { mode: 'string' }).defaultNow().notNull(),
}, (table) => [
        index("crm_tags_brokerage_idx").using("btree", table.brokerageId.asc().nullsLast().op("uuid_ops")),
        index("crm_tags_provider_external_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.externalTagId.asc().nullsLast().op("text_ops")),
        foreignKey({
                        columns: [table.brokerageId],
                        foreignColumns: [brokerages.id],
                        name: "crm_tags_brokerage_id_brokerages_id_fk"
                }),
        unique("crm_tags_brokerage_provider_external").on(table.brokerageId, table.provider, table.externalTagId),
]);
