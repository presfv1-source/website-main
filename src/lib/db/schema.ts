import {
  pgTable,
  uuid,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  jsonb,
  index,
  uniqueIndex,
  unique,
  pgEnum,
  check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const roleEnum = pgEnum("user_role", [
  "owner",
  "broker_pro",
  "broker_essential",
  "broker",
  "agent",
]);

export const ownershipStateEnum = pgEnum("ownership_state", [
  "ai_owned",
  "human_owned",
  "team_queue",
  "closed",
]);

export const leadStatusEnum = pgEnum("lead_status", [
  "new",
  "contacted",
  "qualified",
  "assigned",
  "needs_action",
  "human_review",
  "converted",
  "dead",
  "appointment",
  "closed",
  "handed_off",
  "lost",
  "qualifying",
  "do_not_contact",
  "committed",
]);

export const messageDirectionEnum = pgEnum("message_direction", [
  "inbound",
  "outbound",
]);

export interface BrokeragePolicy {
  requireCommitmentBeforeAssignment: boolean;
  aiReEngageAfterHandoffAllowed: boolean;
  callbackSlaMins: number;
  criticalRiskAlertEnabled: boolean;
  autoRoutingEnabled: boolean;
  commitmentAttemptWindowMins: number;
}

export const DEFAULT_BROKERAGE_POLICY: BrokeragePolicy = {
  requireCommitmentBeforeAssignment: false,
  aiReEngageAfterHandoffAllowed: true,
  callbackSlaMins: 30,
  criticalRiskAlertEnabled: true,
  autoRoutingEnabled: true,
  commitmentAttemptWindowMins: 120,
};

/**
 * Returns the resolved brokerage policy.
 * null/undefined policy is canonical — it means "use all platform defaults".
 * No DB seeding is required; getEffectivePolicy() is the single source of truth.
 * Each field is validated at read-time with explicit type checks and bounds.
 */
export function getEffectivePolicy(brokerage: { policy?: BrokeragePolicy | null }): BrokeragePolicy {
  const raw: Partial<BrokeragePolicy> = brokerage.policy ?? {};
  return {
    requireCommitmentBeforeAssignment:
      typeof raw.requireCommitmentBeforeAssignment === "boolean"
        ? raw.requireCommitmentBeforeAssignment
        : DEFAULT_BROKERAGE_POLICY.requireCommitmentBeforeAssignment,
    aiReEngageAfterHandoffAllowed:
      typeof raw.aiReEngageAfterHandoffAllowed === "boolean"
        ? raw.aiReEngageAfterHandoffAllowed
        : DEFAULT_BROKERAGE_POLICY.aiReEngageAfterHandoffAllowed,
    callbackSlaMins:
      typeof raw.callbackSlaMins === "number" && raw.callbackSlaMins >= 1 && raw.callbackSlaMins <= 1440
        ? raw.callbackSlaMins
        : DEFAULT_BROKERAGE_POLICY.callbackSlaMins,
    criticalRiskAlertEnabled:
      typeof raw.criticalRiskAlertEnabled === "boolean"
        ? raw.criticalRiskAlertEnabled
        : DEFAULT_BROKERAGE_POLICY.criticalRiskAlertEnabled,
    autoRoutingEnabled:
      typeof raw.autoRoutingEnabled === "boolean"
        ? raw.autoRoutingEnabled
        : DEFAULT_BROKERAGE_POLICY.autoRoutingEnabled,
    commitmentAttemptWindowMins:
      typeof raw.commitmentAttemptWindowMins === "number" && raw.commitmentAttemptWindowMins >= 15 && raw.commitmentAttemptWindowMins <= 1440
        ? raw.commitmentAttemptWindowMins
        : DEFAULT_BROKERAGE_POLICY.commitmentAttemptWindowMins,
  };
}

export interface NbaHistoryEntry {
  action: string;
  reason: string;
  computedAt: string;
  riskLevel: string;
  qualificationPct: number;
}

export interface DecisionOutcomeEntry {
  nbaAction: string;
  nbaReason: string;
  nbaComputedAt: string;
  outcomeType: string;
  elapsedMs: number;
  recordedAt: string;
}

export const brokerages = pgTable("brokerages", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 100 }).unique(),
  plan: varchar("plan", { length: 50 }).default("pro").notNull(),
  stripeCustomerId: varchar("stripe_customer_id", { length: 255 }),
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 255 }),
  subscriptionStatus: varchar("subscription_status", { length: 50 }).default("inactive"),
  subscriptionPastDueSince: timestamp("subscription_past_due_since"),
  twilioFromNumber: varchar("twilio_from_number", { length: 20 }),
  twilioNumberSid: varchar("twilio_number_sid", { length: 50 }),
  twilioMessagingServiceSid: varchar("twilio_messaging_service_sid", { length: 50 }),
  numberProvisionedAt: timestamp("number_provisioned_at"),
  timezone: varchar("timezone", { length: 50 }).default("America/Chicago"),
  aiProvider: varchar("ai_provider", { length: 20 }).default("openai"),
  aiModel: varchar("ai_model", { length: 50 }).default("gpt-4o"),
  aiSystemPrompt: text("ai_system_prompt"),
  conversationStyle: varchar("conversation_style", { length: 20 }).default("conversational"),
  routingMode: varchar("routing_mode", { length: 30 }).default("round-robin"),
  routingFallbackMode: varchar("routing_fallback_mode", { length: 30 }).default("round-robin"),
  notifyEmailNewLead: boolean("notify_email_new_lead").default(true),
  notifySmsHotLead: boolean("notify_sms_hot_lead").default(true),
  notifyDailyDigest: boolean("notify_daily_digest").default(false),
  notifyWeeklyReport: boolean("notify_weekly_report").default(false),
  notifyEscalationAlerts: boolean("notify_escalation_alerts").default(true),
  escalationTarget: varchar("escalation_target", { length: 255 }),
  escalationMinutes: integer("escalation_minutes"),
  escalationNextAgentEnabled: boolean("escalation_next_agent_enabled").default(false).notNull(),
  escalationBusinessHoursOnly: boolean("escalation_business_hours_only").default(false).notNull(),
  reEngagementEnabled: boolean("re_engagement_enabled").default(false),
  reEngagementDays: integer("re_engagement_days").default(14),
  qualificationPrompt: text("qualification_prompt"),
  firstMessageTemplate: text("first_message_template"),
  followUpTemplate: text("follow_up_template"),
  webhookSecret: varchar("webhook_secret", { length: 255 }),
  publicIntakeToken: varchar("public_intake_token", { length: 16 }).unique(),
  emailIntakeTriggerAi: boolean("email_intake_trigger_ai").default(true).notNull(),
  crmAutoWriteback: boolean("crm_auto_writeback").default(true).notNull(),
  assumeConsentForCrmImports: boolean("assume_consent_for_crm_imports").default(false).notNull(),
  importConsentSource: varchar("import_consent_source", { length: 50 }),
  importConsentOverride: boolean("import_consent_override").default(false).notNull(),
  messagingHoursStart: integer("messaging_hours_start").default(8),
  messagingHoursEnd: integer("messaging_hours_end").default(20),
  marketArea: varchar("market_area", { length: 255 }),
  cta: varchar("cta", { length: 500 }),
  businessHours: varchar("business_hours", { length: 255 }),
  specialties: varchar("specialties", { length: 500 }),
  messagingPaused: boolean("messaging_paused").default(false).notNull(),
  routingPaused: boolean("routing_paused").default(false).notNull(),
  sendTestTrafficToRealNumbers: boolean("send_test_traffic_to_real_numbers").default(false).notNull(),
  trialStartDate: timestamp("trial_start_date"),
  trialEndDate: timestamp("trial_end_date"),
  trialEmailsSent: jsonb("trial_emails_sent").default([]),
  launchedAt: timestamp("launched_at"),
  claimTimeoutMinutes: integer("claim_timeout_minutes").default(10),
  smsConsentAgreedAt: timestamp("sms_consent_agreed_at"),
  ein: varchar("ein", { length: 20 }),
  address: varchar("address", { length: 500 }),
  website: varchar("website", { length: 500 }),
  phone: varchar("phone", { length: 30 }),
  agentCount: integer("agent_count").default(5),
  paidSeatQuantity: integer("paid_seat_quantity"),
  commitmentSystemEnabled: boolean("commitment_system_enabled").default(true),
  commitmentFlowByMode: jsonb("commitment_flow_by_mode").$type<Partial<Record<"round-robin" | "broker-only" | "rules-based", boolean>>>(),
  portRequestNumber: varchar("port_request_number", { length: 30 }),
  policy: jsonb("policy").$type<BrokeragePolicy>(),
  policyMeta: jsonb("policy_meta").$type<Record<string, string>>(),
  weeklyReportRecipients: jsonb("weekly_report_recipients").$type<string[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
},
(table) => [
  index("brokerages_twilio_from_number_idx").on(table.twilioFromNumber),
  index("brokerages_stripe_customer_id_idx").on(table.stripeCustomerId),
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkId: varchar("clerk_id", { length: 255 }).unique(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    name: varchar("name", { length: 255 }),
    phone: varchar("phone", { length: 20 }),
    role: roleEnum("role").default("agent").notNull(),
    brokerageId: uuid("brokerage_id").references(() => brokerages.id),
    platformRole: varchar("platform_role", { length: 50 }),
    isActive: boolean("is_active").default(true).notNull(),
    routingWeight: integer("routing_weight").default(5).notNull(),
    capacityPerDay: integer("capacity_per_day").default(8),
    airtableRecordId: varchar("airtable_record_id", { length: 255 }),
    workingDays: jsonb("working_days").$type<number[]>().default([0, 1, 2, 3, 4, 5, 6]),
    workingHoursStart: integer("working_hours_start").default(0),
    workingHoursEnd: integer("working_hours_end").default(24),
    timezone: varchar("timezone", { length: 100 }).default("America/New_York"),
    calendarConnected: boolean("calendar_connected").default(false),
    calendarProvider: varchar("calendar_provider", { length: 50 }),
    calendarTokenEnc: text("calendar_token_enc"),
    calendarRefreshTokenEnc: text("calendar_refresh_token_enc"),
    calendarTokenExpiresAt: timestamp("calendar_token_expires_at"),
    calendarEmail: varchar("calendar_email", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    // Soft-delete marker for "removed" users. Distinct from `isActive`
    // (the availability toggle): a removed user has `deletedAt` set and is
    // hidden from the agents list, while an inactive user stays visible but
    // toggled off. Removal also frees the agent's seat via `isActive=false`.
    deletedAt: timestamp("deleted_at"),
  },
  (table) => [
    index("users_clerk_id_idx").on(table.clerkId),
    index("users_email_idx").on(table.email),
    index("users_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    phone: varchar("phone", { length: 20 }).notNull(),
    name: varchar("name", { length: 255 }),
    email: varchar("email", { length: 255 }),
    shortId: varchar("short_id", { length: 12 }).unique(),
    source: varchar("source", { length: 100 }),
    sourceDetail: text("source_detail"),
    status: leadStatusEnum("status").default("new").notNull(),
    needsActionReason: varchar("needs_action_reason", { length: 50 }),
    assignedAgentId: uuid("assigned_agent_id").references(() => users.id),
    assignedAt: timestamp("assigned_at"),
    autoAssigned: boolean("auto_assigned"),
    aiScore: integer("ai_score"),
    aiConfidence: varchar("ai_confidence", { length: 10 }),
    aiSummary: text("ai_summary"),
    propertyInterest: text("property_interest"),
    budget: varchar("budget", { length: 100 }),
    timeline: varchar("timeline", { length: 100 }),
    lastViewedAt: timestamp("last_viewed_at"),
    optedOut: boolean("opted_out").default(false),
    optedOutAt: timestamp("opted_out_at"),
    conversationState: varchar("conversation_state", { length: 30 }).default("ai_conversing"),
    ownershipState: ownershipStateEnum("ownership_state").default("ai_owned").notNull(),
    ownershipChangedAt: timestamp("ownership_changed_at"),
    ownershipChangedBy: uuid("ownership_changed_by").references(() => users.id),
    consentedAt: timestamp("consented_at"),
    tags: jsonb("tags").$type<string[]>().default([]),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    agentFeedback: varchar("agent_feedback", { length: 20 }),
    agentFeedbackAt: timestamp("agent_feedback_at"),
    feedbackAgentId: uuid("feedback_agent_id").references(() => users.id),
    externalLeadId: varchar("external_lead_id", { length: 255 }),
    consentStatus: varchar("consent_status", { length: 20 }).default("unknown"),
    consentSource: varchar("consent_source", { length: 20 }).default("unknown"),
    consentSourceUrl: varchar("consent_source_url", { length: 500 }),
    consentTextVersion: varchar("consent_text_version", { length: 50 }),
    consentCapturedBy: varchar("consent_captured_by", { length: 100 }),
    sendingPhoneNumber: varchar("sending_phone_number", { length: 20 }),
    lastImportedAt: timestamp("last_imported_at"),
    qualificationSummary: jsonb("qualification_summary").$type<string[]>(),
    airtableRecordId: varchar("airtable_record_id", { length: 255 }),
    playbookId: uuid("playbook_id"),
    firstContactAt: timestamp("first_contact_at"),
    firstMessageSentAt: timestamp("first_message_sent_at"),
    lastContactAt: timestamp("last_contact_at"),
    rescueStatus: varchar("rescue_status", { length: 20 }).default("not_rescued"),
    rescueSentAt: timestamp("rescue_sent_at"),
    reactivatedAt: timestamp("reactivated_at"),
    rescueOutcome: varchar("rescue_outcome", { length: 30 }),
    rescueSource: varchar("rescue_source", { length: 30 }),
    appointmentBookedAt: timestamp("appointment_booked_at"),
    closedWonAt: timestamp("closed_won_at"),
    nbaAction: varchar("nba_action", { length: 50 }),
    nbaReason: text("nba_reason"),
    nbaComputedAt: timestamp("nba_computed_at"),
    missingFields: jsonb("missing_fields").$type<string[]>().default([]),
    blockers: text("blockers").array().default([]),
    riskLevel: varchar("risk_level", { length: 20 }),
    riskLevelReason: text("risk_level_reason"),
    conversationStateReason: text("conversation_state_reason"),
    qualificationPct: integer("qualification_pct"),
    agentFirstReplyAt: timestamp("agent_first_reply_at"),
    agentReplyCount: integer("agent_reply_count").default(0),
    agentOutcomeReported: varchar("agent_outcome_reported", { length: 30 }),
    outcomeType: varchar("outcome_type", { length: 30 }),
    outcomeNote: text("outcome_note"),
    handoffPacketSnapshot: jsonb("handoff_packet_snapshot"),
    lastAgentSmsTemplate: varchar("last_agent_sms_template", { length: 50 }),
    lastAgentSmsAt: timestamp("last_agent_sms_at"),
    lastAgentSmsRecipientId: uuid("last_agent_sms_recipient_id").references(() => users.id),
    nbaHistory: jsonb("nba_history").$type<NbaHistoryEntry[]>(),
    decisionOutcomes: jsonb("decision_outcomes").$type<DecisionOutcomeEntry[]>(),
    ingestWarnings: jsonb("ingest_warnings").$type<Array<{field: string; policy: string; message: string}>>(),
    isTest: boolean("is_test").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("leads_brokerage_id_idx").on(table.brokerageId),
    index("leads_phone_idx").on(table.phone),
    index("leads_status_idx").on(table.status),
    index("leads_assigned_agent_idx").on(table.assignedAgentId),
    index("leads_created_at_idx").on(table.createdAt),
    index("leads_last_contact_at_idx").on(table.lastContactAt),
    index("leads_brokerage_phone_idx").on(table.brokerageId, table.phone),
    index("leads_ownership_state_idx").on(table.ownershipState),
    index("leads_rescue_status_idx").on(table.rescueStatus),
    index("leads_brokerage_status_idx").on(table.brokerageId, table.status),
    index("leads_brokerage_agent_idx").on(table.brokerageId, table.assignedAgentId),
    index("leads_brokerage_created_idx").on(table.brokerageId, table.createdAt),
    index("leads_brokerage_last_contact_idx").on(table.brokerageId, table.lastContactAt),
    check("leads_outcome_type_check", sql`${table.outcomeType} IS NULL OR ${table.outcomeType} IN ('converted','lost','no_show','wrong_number','rescheduled','referred_out')`),
  ]
);

export const ownershipAuditLog = pgTable(
  "ownership_audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id")
      .references(() => leads.id)
      .notNull(),
    changedBy: uuid("changed_by").references(() => users.id),
    changedByName: varchar("changed_by_name", { length: 255 }),
    fromState: varchar("from_state", { length: 30 }).notNull(),
    toState: varchar("to_state", { length: 30 }).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ownership_audit_log_lead_id_idx").on(table.leadId),
    index("ownership_audit_log_created_at_idx").on(table.createdAt),
  ]
);

export const ownershipAuditLogRelations = relations(ownershipAuditLog, ({ one }) => ({
  lead: one(leads, {
    fields: [ownershipAuditLog.leadId],
    references: [leads.id],
  }),
  user: one(users, {
    fields: [ownershipAuditLog.changedBy],
    references: [users.id],
  }),
}));

export const overrideLogs = pgTable(
  "override_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").references(() => leads.id).notNull(),
    brokerageId: uuid("brokerage_id").references(() => brokerages.id).notNull(),
    userId: uuid("user_id").references(() => users.id),
    overriddenNbaAction: varchar("overridden_nba_action", { length: 50 }),
    overriddenNbaReason: text("overridden_nba_reason"),
    humanAction: varchar("human_action", { length: 100 }).notNull(),
    humanActionDetail: text("human_action_detail"),
    playbookId: uuid("playbook_id"),
    leadSource: varchar("lead_source", { length: 100 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("override_logs_lead_id_idx").on(table.leadId),
    index("override_logs_brokerage_id_idx").on(table.brokerageId),
    index("override_logs_created_at_idx").on(table.createdAt),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id")
      .references(() => leads.id)
      .notNull(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    direction: messageDirectionEnum("direction").notNull(),
    body: text("body").notNull(),
    fromNumber: varchar("from_number", { length: 20 }),
    toNumber: varchar("to_number", { length: 20 }),
    twilioSid: varchar("twilio_sid", { length: 255 }),
    isAiGenerated: boolean("is_ai_generated").default(false),
    sentByUserId: uuid("sent_by_user_id").references(() => users.id),
    deliveryStatus: varchar("delivery_status", { length: 20 }),
    deliveryError: text("delivery_error"),
    deliveryUpdatedAt: timestamp("delivery_updated_at"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("messages_lead_id_idx").on(table.leadId),
    index("messages_brokerage_id_idx").on(table.brokerageId),
    index("messages_created_at_idx").on(table.createdAt),
    index("messages_lead_created_idx").on(table.leadId, table.createdAt),
    index("messages_twilio_sid_idx").on(table.twilioSid),
  ]
);

export type RoutingRuleConditionField = "source" | "lead_type" | "budget_min" | "budget_max" | "area" | "zip" | "property_type" | "language" | "tags";
export type RoutingRuleConditionOperator = "equals" | "contains" | "gte" | "lte" | "in";

export interface RoutingRuleCondition {
  field: RoutingRuleConditionField;
  operator: RoutingRuleConditionOperator;
  value: string;
}

export const routingRules = pgTable(
  "routing_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    priority: integer("priority").default(0).notNull(),
    conditions: jsonb("conditions").$type<RoutingRuleCondition[]>().default([]),
    targetAgentId: uuid("target_agent_id").references(() => users.id),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("routing_rules_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    source: varchar("source", { length: 50 }).notNull(),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}),
    processedAt: timestamp("processed_at"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("webhook_events_source_idx").on(table.source),
    index("webhook_events_created_at_idx").on(table.createdAt),
  ]
);

export const replyTemplates = pgTable(
  "reply_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    label: varchar("label", { length: 255 }).notNull(),
    body: text("body").notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("reply_templates_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const urgencyLevelEnum = pgEnum("urgency_level", [
  "low",
  "medium",
  "high",
  "critical",
]);

export const ctaStyleEnum = pgEnum("cta_style", [
  "soft",
  "balanced",
  "direct",
]);

export const playbooks = pgTable(
  "playbooks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    sourceMatch: varchar("source_match", { length: 100 }).notNull(),
    leadTypeMatch: varchar("lead_type_match", { length: 50 }),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    tone: varchar("tone", { length: 50 }).default("conversational"),
    urgency: urgencyLevelEnum("urgency").default("medium"),
    maxFollowUps: integer("max_follow_ups").default(4),
    qualificationFocus: jsonb("qualification_focus").$type<string[]>().default([]),
    ctaStyle: ctaStyleEnum("cta_style").default("balanced"),
    handoffThreshold: integer("handoff_threshold").default(60),
    isActive: boolean("is_active").default(true).notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("playbooks_brokerage_id_idx").on(table.brokerageId),
    index("playbooks_source_match_idx").on(table.brokerageId, table.sourceMatch),
  ]
);

export const playbookRelations = relations(playbooks, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [playbooks.brokerageId],
    references: [brokerages.id],
  }),
}));

export const brokerageRelations = relations(brokerages, ({ many }) => ({
  users: many(users),
  leads: many(leads),
  messages: many(messages),
  routingRules: many(routingRules),
  replyTemplates: many(replyTemplates),
  playbooks: many(playbooks),
}));

export const userRelations = relations(users, ({ one, many }) => ({
  brokerage: one(brokerages, {
    fields: [users.brokerageId],
    references: [brokerages.id],
  }),
  assignedLeads: many(leads),
  sentMessages: many(messages),
}));

export const leadRelations = relations(leads, ({ one, many }) => ({
  brokerage: one(brokerages, {
    fields: [leads.brokerageId],
    references: [brokerages.id],
  }),
  assignedAgent: one(users, {
    fields: [leads.assignedAgentId],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messageRelations = relations(messages, ({ one }) => ({
  lead: one(leads, {
    fields: [messages.leadId],
    references: [leads.id],
  }),
  brokerage: one(brokerages, {
    fields: [messages.brokerageId],
    references: [brokerages.id],
  }),
  sentBy: one(users, {
    fields: [messages.sentByUserId],
    references: [users.id],
  }),
}));

export const sequenceStatusEnum = pgEnum("sequence_status", [
  "active",
  "paused",
  "completed",
  "cancelled",
]);

export const followUpSequences = pgTable(
  "follow_up_sequences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    steps: jsonb("steps")
      .$type<{ delayMinutes: number; messageTemplate: string }[]>()
      .default([])
      .notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("follow_up_sequences_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const leadSequences = pgTable(
  "lead_sequences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id")
      .references(() => leads.id)
      .notNull(),
    sequenceId: uuid("sequence_id")
      .references(() => followUpSequences.id)
      .notNull(),
    currentStep: integer("current_step").default(0).notNull(),
    status: sequenceStatusEnum("status").default("active").notNull(),
    nextRunAt: timestamp("next_run_at"),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("lead_sequences_lead_id_idx").on(table.leadId),
    index("lead_sequences_sequence_id_idx").on(table.sequenceId),
    index("lead_sequences_next_run_at_idx").on(table.nextRunAt),
    index("lead_sequences_status_idx").on(table.status),
  ]
);

export const leadNotes = pgTable(
  "lead_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id")
      .references(() => leads.id)
      .notNull(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("lead_notes_lead_id_idx").on(table.leadId),
    index("lead_notes_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const outboundWebhooks = pgTable(
  "outbound_webhooks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    url: varchar("url", { length: 2048 }).notNull(),
    events: jsonb("events").$type<string[]>().default([]).notNull(),
    secret: varchar("secret", { length: 255 }),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("outbound_webhooks_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    webhookId: uuid("webhook_id")
      .references(() => outboundWebhooks.id)
      .notNull(),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}),
    statusCode: integer("status_code"),
    response: text("response"),
    deliveredAt: timestamp("delivered_at").defaultNow().notNull(),
  },
  (table) => [
    index("webhook_deliveries_webhook_id_idx").on(table.webhookId),
    index("webhook_deliveries_delivered_at_idx").on(table.deliveredAt),
  ]
);

export const followUpSequenceRelations = relations(followUpSequences, ({ one, many }) => ({
  brokerage: one(brokerages, {
    fields: [followUpSequences.brokerageId],
    references: [brokerages.id],
  }),
  leadSequences: many(leadSequences),
}));

export const leadSequenceRelations = relations(leadSequences, ({ one }) => ({
  lead: one(leads, {
    fields: [leadSequences.leadId],
    references: [leads.id],
  }),
  sequence: one(followUpSequences, {
    fields: [leadSequences.sequenceId],
    references: [followUpSequences.id],
  }),
}));

export const leadNoteRelations = relations(leadNotes, ({ one }) => ({
  lead: one(leads, {
    fields: [leadNotes.leadId],
    references: [leads.id],
  }),
  brokerage: one(brokerages, {
    fields: [leadNotes.brokerageId],
    references: [brokerages.id],
  }),
  user: one(users, {
    fields: [leadNotes.userId],
    references: [users.id],
  }),
}));

export const outboundWebhookRelations = relations(outboundWebhooks, ({ one, many }) => ({
  brokerage: one(brokerages, {
    fields: [outboundWebhooks.brokerageId],
    references: [brokerages.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveryRelations = relations(webhookDeliveries, ({ one }) => ({
  webhook: one(outboundWebhooks, {
    fields: [webhookDeliveries.webhookId],
    references: [outboundWebhooks.id],
  }),
}));

export const smsQueue = pgTable(
  "sms_queue",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    leadId: uuid("lead_id").references(() => leads.id),
    toNumber: varchar("to_number", { length: 20 }).notNull(),
    fromNumber: varchar("from_number", { length: 20 }).notNull(),
    body: text("body").notNull(),
    status: varchar("status", { length: 20 }).default("pending").notNull(),
    retryCount: integer("retry_count").default(0).notNull(),
    maxRetries: integer("max_retries").default(3).notNull(),
    nextRetryAt: timestamp("next_retry_at"),
    errorMessage: text("error_message"),
    twilioSid: varchar("twilio_sid", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("sms_queue_status_next_retry_idx").on(table.status, table.nextRetryAt),
    index("sms_queue_brokerage_id_idx").on(table.brokerageId),
    index("sms_queue_lead_id_idx").on(table.leadId),
  ]
);

export const smsQueueRelations = relations(smsQueue, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [smsQueue.brokerageId],
    references: [brokerages.id],
  }),
  lead: one(leads, {
    fields: [smsQueue.leadId],
    references: [leads.id],
  }),
}));

export const optOuts = pgTable(
  "opt_outs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id, { onDelete: "cascade" })
      .notNull(),
    leadPhone: varchar("lead_phone", { length: 20 }).notNull(),
    sendingNumber: varchar("sending_number", { length: 20 }),
    channel: varchar("channel", { length: 10 }).default("sms").notNull(),
    source: varchar("source", { length: 50 }).default("stop_keyword").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("opt_outs_brokerage_phone_idx").on(table.brokerageId, table.leadPhone),
  ],
);

export const processedSmsSids = pgTable("processed_sms_sids", {
  sid: varchar("sid", { length: 255 }).primaryKey(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const processedStripeEvents = pgTable("processed_stripe_events", {
  eventId: varchar("event_id", { length: 255 }).primaryKey(),
  eventType: varchar("event_type", { length: 100 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const waitlistEntries = pgTable("waitlist_entries", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  email: varchar("email", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }),
  source: varchar("source", { length: 500 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const replyTemplateRelations = relations(replyTemplates, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [replyTemplates.brokerageId],
    references: [brokerages.id],
  }),
}));

export const routingRuleRelations = relations(routingRules, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [routingRules.brokerageId],
    references: [brokerages.id],
  }),
  targetAgent: one(users, {
    fields: [routingRules.targetAgentId],
    references: [users.id],
  }),
}));

export const featureFlags = pgTable(
  "feature_flags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    key: varchar("key", { length: 100 }).notNull(),
    enabled: boolean("enabled").default(false).notNull(),
    notes: text("notes"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("feature_flags_brokerage_id_idx").on(table.brokerageId),
  ]
);

export const featureFlagRelations = relations(featureFlags, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [featureFlags.brokerageId],
    references: [brokerages.id],
  }),
}));

export const ownerAuditLog = pgTable(
  "owner_audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: varchar("actor_user_id", { length: 255 }).notNull(),
    action: varchar("action", { length: 255 }).notNull(),
    brokerageId: uuid("brokerage_id").references(() => brokerages.id),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("owner_audit_log_brokerage_id_idx").on(table.brokerageId),
    index("owner_audit_log_created_at_idx").on(table.createdAt),
  ]
);

export const ownerAuditLogRelations = relations(ownerAuditLog, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [ownerAuditLog.brokerageId],
    references: [brokerages.id],
  }),
}));

export const intakeLogs = pgTable(
  "intake_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    source: varchar("source", { length: 100 }),
    externalLeadId: varchar("external_lead_id", { length: 255 }),
    phone: varchar("phone", { length: 20 }),
    receivedAt: timestamp("received_at").defaultNow().notNull(),
    status: varchar("status", { length: 20 }).notNull(),
    errorMessage: text("error_message"),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}),
  },
  (table) => [
    index("intake_logs_brokerage_id_received_at_idx").on(table.brokerageId, table.receivedAt),
  ]
);

export const intakeLogRelations = relations(intakeLogs, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [intakeLogs.brokerageId],
    references: [brokerages.id],
  }),
}));

export const crmConnections = pgTable(
  "crm_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    provider: varchar("provider", { length: 30 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("connected"),
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    tokenExpiresAt: timestamp("token_expires_at"),
    /** Stable provider account identity used to fence credentials and retries. */
    externalAccountId: varchar("external_account_id", { length: 255 }),
    webhookId: varchar("webhook_id", { length: 255 }),
    lastSyncAt: timestamp("last_sync_at"),
    lastError: text("last_error"),
    config: jsonb("config").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("crm_connections_brokerage_id_idx").on(table.brokerageId),
    index("crm_connections_brokerage_provider_idx").on(table.brokerageId, table.provider),
    uniqueIndex("crm_connections_connected_brokerage_provider_uniq")
      .on(table.brokerageId, table.provider)
      .where(sql`${table.status} = 'connected'`),
    uniqueIndex("crm_connections_connected_fub_account_uniq")
      .on(table.externalAccountId)
      .where(sql`${table.provider} = 'followupboss' and ${table.status} = 'connected' and ${table.externalAccountId} is not null`),
  ]
);

export const crmConnectionRelations = relations(crmConnections, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [crmConnections.brokerageId],
    references: [brokerages.id],
  }),
}));

export const crmAgentMappings = pgTable(
  "crm_agent_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    provider: varchar("provider", { length: 30 }).notNull(),
    externalAgentId: varchar("external_agent_id", { length: 255 }).notNull(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    lastSyncAt: timestamp("last_sync_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("crm_agent_mappings_brokerage_idx").on(table.brokerageId),
    index("crm_agent_mappings_provider_external_idx").on(table.provider, table.externalAgentId),
    index("crm_agent_mappings_user_idx").on(table.userId),
    unique("crm_agent_mappings_brokerage_provider_external").on(table.brokerageId, table.provider, table.externalAgentId),
  ]
);

export const crmAgentMappingRelations = relations(crmAgentMappings, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [crmAgentMappings.brokerageId],
    references: [brokerages.id],
  }),
  user: one(users, {
    fields: [crmAgentMappings.userId],
    references: [users.id],
  }),
}));

export const crmTags = pgTable(
  "crm_tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    provider: varchar("provider", { length: 30 }).notNull(),
    externalTagId: varchar("external_tag_id", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("crm_tags_brokerage_idx").on(table.brokerageId),
    index("crm_tags_provider_external_idx").on(table.provider, table.externalTagId),
    unique("crm_tags_brokerage_provider_external").on(table.brokerageId, table.provider, table.externalTagId),
  ]
);

export const crmTagRelations = relations(crmTags, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [crmTags.brokerageId],
    references: [brokerages.id],
  }),
}));

export const notificationLogs = pgTable(
  "notification_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").references(() => leads.id),
    brokerageId: uuid("brokerage_id").references(() => brokerages.id),
    recipientUserId: uuid("recipient_user_id").references(() => users.id),
    recipientPhone: varchar("recipient_phone", { length: 20 }),
    purpose: varchar("purpose", { length: 50 }),
    channel: varchar("channel", { length: 10 }).notNull(),
    status: varchar("status", { length: 10 }).notNull(),
    errorMessage: text("error_message"),
    subject: text("subject"),
    body: text("body"),
    twilioSid: varchar("twilio_sid", { length: 255 }),
    deliveryStatus: varchar("delivery_status", { length: 20 }),
    deliveryError: text("delivery_error"),
    deliveryUpdatedAt: timestamp("delivery_updated_at"),
    skipReason: varchar("skip_reason", { length: 50 }),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (table) => [
    index("notification_logs_lead_id_idx").on(table.leadId),
    index("notification_logs_brokerage_id_idx").on(table.brokerageId),
    index("notification_logs_sent_at_idx").on(table.sentAt),
    index("notification_logs_twilio_sid_idx").on(table.twilioSid),
  ]
);

export const notificationLogRelations = relations(notificationLogs, ({ one }) => ({
  lead: one(leads, {
    fields: [notificationLogs.leadId],
    references: [leads.id],
  }),
  recipient: one(users, {
    fields: [notificationLogs.recipientUserId],
    references: [users.id],
  }),
}));

export const inAppNotifications = pgTable(
  "in_app_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    type: varchar("type", { length: 50 }).notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    body: text("body"),
    leadId: uuid("lead_id").references(() => leads.id),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    read: boolean("read").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("in_app_notifications_user_id_idx").on(table.userId),
    index("in_app_notifications_user_read_idx").on(table.userId, table.read),
    index("in_app_notifications_created_at_idx").on(table.createdAt),
  ]
);

export const inAppNotificationRelations = relations(inAppNotifications, ({ one }) => ({
  user: one(users, {
    fields: [inAppNotifications.userId],
    references: [users.id],
  }),
  brokerage: one(brokerages, {
    fields: [inAppNotifications.brokerageId],
    references: [brokerages.id],
  }),
  lead: one(leads, {
    fields: [inAppNotifications.leadId],
    references: [leads.id],
  }),
}));

export const userNotificationPreferences = pgTable(
  "user_notification_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .references(() => users.id)
      .notNull()
      .unique(),
    smsNewLead: boolean("sms_new_lead").default(true).notNull(),
    smsQualifiedLead: boolean("sms_qualified_lead").default(true).notNull(),
    smsEscalation: boolean("sms_escalation").default(true).notNull(),
    smsClaim: boolean("sms_claim").default(true).notNull(),
    smsDailyDigest: boolean("sms_daily_digest").default(false).notNull(),
    smsWeeklyReport: boolean("sms_weekly_report").default(false).notNull(),
    smsAppointmentBooked: boolean("sms_appointment_booked").default(true).notNull(),
    emailNewLead: boolean("email_new_lead").default(true).notNull(),
    emailQualifiedLead: boolean("email_qualified_lead").default(true).notNull(),
    emailEscalation: boolean("email_escalation").default(true).notNull(),
    emailClaim: boolean("email_claim").default(true).notNull(),
    emailDailyDigest: boolean("email_daily_digest").default(true).notNull(),
    emailWeeklyReport: boolean("email_weekly_report").default(true).notNull(),
    emailAppointmentBooked: boolean("email_appointment_booked").default(true).notNull(),
    inAppNewLead: boolean("in_app_new_lead").default(true).notNull(),
    inAppQualifiedLead: boolean("in_app_qualified_lead").default(true).notNull(),
    inAppEscalation: boolean("in_app_escalation").default(true).notNull(),
    inAppClaim: boolean("in_app_claim").default(true).notNull(),
    inAppDailyDigest: boolean("in_app_daily_digest").default(true).notNull(),
    inAppWeeklyReport: boolean("in_app_weekly_report").default(true).notNull(),
    inAppAppointmentBooked: boolean("in_app_appointment_booked").default(true).notNull(),
    notifyVia: varchar("notify_via", { length: 10 }).default("both").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("user_notification_preferences_user_id_idx").on(table.userId),
  ]
);

export const userNotificationPreferenceRelations = relations(userNotificationPreferences, ({ one }) => ({
  user: one(users, {
    fields: [userNotificationPreferences.userId],
    references: [users.id],
  }),
}));

export const agentTaskStatusEnum = pgEnum("agent_task_status", [
  "pending",
  "completed",
  "overdue",
  "canceled",
  "rescheduled",
  "no_show",
]);

export const agentTasks = pgTable(
  "agent_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id)
      .notNull(),
    leadId: uuid("lead_id")
      .references(() => leads.id)
      .notNull(),
    agentId: uuid("agent_id").references(() => users.id),
    taskType: varchar("task_type", { length: 50 }).default("callback").notNull(),
    commitmentDetail: text("commitment_detail"),
    commitmentSource: varchar("commitment_source", { length: 30 }),
    commitmentType: varchar("commitment_type", { length: 50 }),
    deadline: timestamp("deadline").notNull(),
    escalationAt: timestamp("escalation_at"),
    status: agentTaskStatusEnum("status").default("pending").notNull(),
    escalated: boolean("escalated").default(false).notNull(),
    escalatedAt: timestamp("escalated_at"),
    secondEscalation: boolean("second_escalation").default(false).notNull(),
    secondEscalatedAt: timestamp("second_escalated_at"),
    ownerEscalationNotifiedAt: timestamp("owner_escalation_notified_at"),
    leadConfirmationSentAt: timestamp("lead_confirmation_sent_at"),
    agentHandoffNotifiedAt: timestamp("agent_handoff_notified_at"),
    calendarEventId: varchar("calendar_event_id", { length: 255 }),
    completionNotes: text("completion_notes"),
    outcomeType: varchar("outcome_type", { length: 30 }),
    outcomeNote: text("outcome_note"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("agent_tasks_brokerage_id_idx").on(table.brokerageId),
    index("agent_tasks_lead_id_idx").on(table.leadId),
    index("agent_tasks_agent_id_idx").on(table.agentId),
    index("agent_tasks_status_idx").on(table.status),
    index("agent_tasks_deadline_idx").on(table.deadline),
    index("agent_tasks_lead_status_idx").on(table.leadId, table.status),
    index("agent_tasks_agent_status_idx").on(table.agentId, table.status),
    index("agent_tasks_escalation_at_idx").on(table.escalationAt),
    check("agent_tasks_outcome_type_check", sql`${table.outcomeType} IS NULL OR ${table.outcomeType} IN ('converted','lost','no_show','wrong_number','rescheduled','referred_out')`),
    // T104: Partial unique index — at most one *active* commitment task per
    // lead. "Active" is the same predicate ensure-accountability uses for
    // its single-row reuse logic: status in (pending, overdue) AND task_type
    // in the commitment-bearing set. The DB-level invariant is the backstop
    // for the in-code reconciliation already in ensure-accountability:
    // even if two converging callers race past the SELECT window, the
    // INSERT for the loser will fail and we converge on a single row of
    // record. Other task types (handoff_followup, manual, etc.) and
    // closed/canceled rows are intentionally excluded so historical and
    // ad-hoc tasks don't conflict.
    uniqueIndex("agent_tasks_active_commitment_per_lead_uniq")
      .on(table.leadId)
      .where(sql`${table.status} IN ('pending','overdue') AND ${table.taskType} IN ('callback','consult','assignment_required','claim_required')`),
  ]
);

/**
 * `lead_events` — unified per-lead activity stream introduced by Task #93.
 * Existing logs (ownership_audit_log, override_logs, notification_logs, messages)
 * remain authoritative for their domains; this table is for the lightweight
 * timeline rendered in the lead drawer and dashboard panels.
 */
export const leadEvents = pgTable(
  "lead_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id, { onDelete: "cascade" })
      .notNull(),
    leadId: uuid("lead_id")
      .references(() => leads.id, { onDelete: "cascade" })
      .notNull(),
    type: varchar("type", { length: 50 }).notNull(),
    actor: varchar("actor", { length: 20 }).notNull(),
    metadata: jsonb("metadata").default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("lead_events_lead_id_idx").on(t.leadId, t.createdAt),
    index("lead_events_brokerage_idx").on(t.brokerageId, t.createdAt),
    index("lead_events_type_idx").on(t.type),
  ],
);

export const leadEventRelations = relations(leadEvents, ({ one }) => ({
  lead: one(leads, { fields: [leadEvents.leadId], references: [leads.id] }),
  brokerage: one(brokerages, { fields: [leadEvents.brokerageId], references: [brokerages.id] }),
}));

export const agentTaskRelations = relations(agentTasks, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [agentTasks.brokerageId],
    references: [brokerages.id],
  }),
  lead: one(leads, {
    fields: [agentTasks.leadId],
    references: [leads.id],
  }),
  agent: one(users, {
    fields: [agentTasks.agentId],
    references: [users.id],
  }),
}));

export const rescueCampaignRuns = pgTable(
  "rescue_campaign_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    brokerageId: uuid("brokerage_id")
      .references(() => brokerages.id, { onDelete: "cascade" })
      .notNull(),
    playbook: varchar("playbook", { length: 50 }),
    triggeredBy: varchar("triggered_by", { length: 100 }),
    recipientCount: integer("recipient_count").default(0).notNull(),
    sendCostCents: integer("send_cost_cents").default(0).notNull(),
    repliesCount: integer("replies_count").default(0).notNull(),
    reactivatedCount: integer("reactivated_count").default(0).notNull(),
    committedCount: integer("committed_count").default(0).notNull(),
    closedCount: integer("closed_count").default(0).notNull(),
    attributedDollars: integer("attributed_dollars").default(0).notNull(),
    projectedPipelineDollars: integer("projected_pipeline_dollars").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("idx_rescue_campaign_runs_brokerage").on(t.brokerageId, t.createdAt)],
);

export const rescueCampaignRunsRelations = relations(rescueCampaignRuns, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [rescueCampaignRuns.brokerageId],
    references: [brokerages.id],
  }),
}));

export const twilioNumberLog = pgTable("twilio_number_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  brokerageId: uuid("brokerage_id").references(() => brokerages.id),
  phoneNumber: varchar("phone_number", { length: 20 }),
  numberSid: varchar("number_sid", { length: 50 }),
  action: varchar("action", { length: 20 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const twilioNumberLogRelations = relations(twilioNumberLog, ({ one }) => ({
  brokerage: one(brokerages, {
    fields: [twilioNumberLog.brokerageId],
    references: [brokerages.id],
  }),
}));

/**
 * Public SMS consent submissions captured from /sms-consent. Used for A2P
 * 10DLC compliance evidence (who consented, when, from where, exact disclosure
 * shown). Phone is normalized to E.164 by the route handler before insert.
 */
/**
 * Platform-wide settings (singleton key/value store, super-admin owned).
 * Used to hold runtime config that would otherwise live in env vars but needs
 * to be editable from the UI — e.g. Google Calendar OAuth client id/secret.
 * Sensitive values are stored encrypted via lib/encryption.ts.
 */
export const platformSettings = pgTable("platform_settings", {
  key: varchar("key", { length: 100 }).primaryKey(),
  valueEnc: text("value_enc").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  updatedByUserId: uuid("updated_by_user_id"),
});

export const smsConsentLog = pgTable(
  "sms_consent_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: text("full_name").notNull(),
    phone: varchar("phone", { length: 20 }).notNull(),
    interest: text("interest"),
    consentText: text("consent_text").notNull(),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_sms_consent_log_phone_captured").on(t.phone, t.capturedAt)],
);

/**
 * Durable inbound-processing jobs (zero-miss layer). Every inbound event
 * (Twilio SMS now; inbound email in the universal-intake phase) is persisted
 * here BEFORE the webhook acknowledges the provider, so a crash mid-processing
 * can never lose the message. The unique messageSid doubles as the dedupe
 * claim (replaces the pre-dispatch processed_sms_sids claim).
 * status: pending | processing | completed | failed | dead
 */
export const inboundJobs = pgTable(
  "inbound_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channel: varchar("channel", { length: 20 }).default("sms").notNull(),
    messageSid: varchar("message_sid", { length: 128 }).notNull().unique(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    status: varchar("status", { length: 20 }).default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at"),
    processingStartedAt: timestamp("processing_started_at"),
    completedAt: timestamp("completed_at"),
    lastError: text("last_error"),
    brokerageId: uuid("brokerage_id").references(() => brokerages.id),
    leadId: uuid("lead_id").references(() => leads.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("inbound_jobs_status_next_attempt_idx").on(table.status, table.nextAttemptAt),
    index("inbound_jobs_created_at_idx").on(table.createdAt),
  ]
);

export const claimTokens = pgTable(
  "claim_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }).notNull(),
    agentId: uuid("agent_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    token: varchar("token", { length: 24 }).notNull().unique(),
    expiresAt: timestamp("expires_at").default(sql`now() + interval '24 hours'`).notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("claim_tokens_token_idx").on(table.token),
    index("claim_tokens_lead_id_idx").on(table.leadId),
  ],
);

/**
 * Cron heartbeat log. Every cron handler records a row per run via
 * withCronHeartbeat so the watchdog (and owner health report) can detect a
 * job that silently stopped running — previously undetectable.
 */
export const cronRuns = pgTable(
  "cron_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobName: varchar("job_name", { length: 50 }).notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
    ok: boolean("ok"),
    durationMs: integer("duration_ms"),
    detail: jsonb("detail").$type<Record<string, unknown>>().default({}),
  },
  (table) => [index("cron_runs_job_started_idx").on(table.jobName, table.startedAt)]
);
