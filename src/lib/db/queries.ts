import { eq, and, desc, asc, sql, like, or, gte, lte, isNull, ne } from "drizzle-orm";
import { db, withDbRetry } from "./index";
import {
  leads, messages, users, brokerages, webhookEvents, routingRules, replyTemplates,
  followUpSequences, leadSequences, leadNotes, outboundWebhooks, webhookDeliveries,
  ownershipAuditLog, playbooks, agentTasks,
  type RoutingRuleCondition,
} from "./schema";
import { generateLeadShortId, isShortIdCollisionError } from "@/lib/lead-short-id";

export async function insertLeadWithShortId(values: typeof leads.$inferInsert) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const [lead] = await db
        .insert(leads)
        .values({
          ...values,
          shortId: values.shortId ?? generateLeadShortId(),
        })
        .returning();
      return lead;
    } catch (err) {
      if (!isShortIdCollisionError(err) || attempt === 5) throw err;
    }
  }
  throw new Error("Could not generate a unique lead short id");
}

export async function findOrCreateLead(
  brokerageId: string,
  phone: string,
  extra?: { name?: string; source?: string; sourceDetail?: string }
) {
  const existing = await db
    .select()
    .from(leads)
    .where(and(eq(leads.brokerageId, brokerageId), eq(leads.phone, phone)))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(leads)
      .set({ lastContactAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, existing[0].id));
    return { ...existing[0], _isReturning: true as const };
  }

  const isInboundSms = extra?.source === "sms";
  const lead = await insertLeadWithShortId({
    brokerageId,
    phone,
    name: extra?.name,
    source: extra?.source ?? "unknown",
    sourceDetail: extra?.sourceDetail,
    firstContactAt: new Date(),
    lastContactAt: new Date(),
    consentedAt: isInboundSms ? new Date() : undefined,
  });

  return lead;
}

export async function insertMessage(data: {
  leadId: string;
  brokerageId: string;
  direction: "inbound" | "outbound";
  body: string;
  fromNumber?: string;
  toNumber?: string;
  twilioSid?: string;
  isAiGenerated?: boolean;
  sentByUserId?: string;
  metadata?: Record<string, unknown>;
  deliveryStatus?: string;
  deliveryError?: string;
}) {
  // Send-boundary safety contract (Task #96): any inbound or outbound message
  // whose counterparty number is in the reserved `+1500555…` simulator range
  // is auto-tagged `metadata.simulated=true` regardless of caller. This means
  // the Trust Center simulator can never accidentally pollute real-traffic
  // metrics, even if a future code path forgets to pass the flag through.
  const { isSimulatedDestination } = await import("@/lib/twilio");
  const counterparty = data.direction === "outbound" ? data.toNumber : data.fromNumber;
  const autoSimulated = !!counterparty && isSimulatedDestination(counterparty);
  const finalMetadata = autoSimulated
    ? { ...(data.metadata ?? {}), simulated: true }
    : data.metadata;
  const [msg] = await db.insert(messages).values({ ...data, metadata: finalMetadata }).returning();

  // Task #93: emit SMS lifecycle event into lead_events for the timeline.
  // Best-effort — recordLeadEvent already swallows DB errors so insertMessage
  // remains the source of truth for message persistence.
  try {
    const { recordLeadEvent } = await import("@/lib/events/lead-events");
    if (data.direction === "inbound") {
      await recordLeadEvent({
        leadId: data.leadId,
        brokerageId: data.brokerageId,
        type: "sms.received",
        actor: "lead",
        metadata: {
          messageId: msg?.id,
          bodyPreview: data.body.slice(0, 120),
          fromNumber: data.fromNumber ?? null,
        },
      });
    } else {
      await recordLeadEvent({
        leadId: data.leadId,
        brokerageId: data.brokerageId,
        type: data.isAiGenerated ? "ai.replied" : "sms.sent",
        actor: data.isAiGenerated ? "ai" : data.sentByUserId ? "agent" : "system",
        metadata: {
          messageId: msg?.id,
          bodyPreview: data.body.slice(0, 120),
          toNumber: data.toNumber ?? null,
          twilioSid: data.twilioSid ?? null,
          sentByUserId: data.sentByUserId ?? null,
        },
      });
    }
  } catch (err) {
    console.warn(`[insertMessage] lead_events emission failed:`, err instanceof Error ? err.message : err);
  }

  return msg;
}

export async function getLeadMessages(leadId: string, limit = 50) {
  // Idempotent read — retry on transient DB connect blips (e.g. a waking/
  // briefly-saturated Postgres) so the inbound AI-reply pipeline doesn't
  // silently drop a lead's reply when this history load momentarily can't
  // acquire a connection.
  return withDbRetry(
    () =>
      db
        .select()
        .from(messages)
        .where(eq(messages.leadId, leadId))
        .orderBy(desc(messages.createdAt))
        .limit(limit),
    { label: "getLeadMessages" },
  );
}

/**
 * Valid-but-unassignable UUID used to fail an agent scope CLOSED. It never
 * matches a real `users.id`, so an agent-scoped read returns zero rows instead
 * of falling open to the whole brokerage when the caller's id can't be
 * resolved. Unlike a non-UUID sentinel string, this is a legal `uuid` value so
 * it won't raise a Postgres cast error in an `assigned_agent_id = ?` filter.
 */
export const NO_MATCH_AGENT_ID = "00000000-0000-0000-0000-000000000000";

export async function getLeadsForBrokerage(
  brokerageId: string,
  opts?: { status?: string; limit?: number; offset?: number; agentId?: string; includeTestLeads?: boolean }
) {
  const conditions = [eq(leads.brokerageId, brokerageId)];
  if (!opts?.includeTestLeads) {
    // Production-only by default: hide test/simulator leads from every list view.
    // Demo-mode leads (metadata.isDemo='true') stay visible so demo accounts work.
    conditions.push(sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`);
  }
  if (opts?.status) {
    conditions.push(eq(leads.status, opts.status as typeof leads.$inferSelect.status));
  }
  if (opts?.agentId) {
    conditions.push(eq(leads.assignedAgentId, opts.agentId));
  }

  return db
    .select({
      id: leads.id,
      brokerageId: leads.brokerageId,
      phone: leads.phone,
      name: leads.name,
      email: leads.email,
      source: leads.source,
      sourceDetail: leads.sourceDetail,
      status: leads.status,
      needsActionReason: leads.needsActionReason,
      assignedAgentId: leads.assignedAgentId,
      aiScore: leads.aiScore,
      aiSummary: leads.aiSummary,
      propertyInterest: leads.propertyInterest,
      budget: leads.budget,
      timeline: leads.timeline,
      lastViewedAt: leads.lastViewedAt,
      optedOut: leads.optedOut,
      consentedAt: leads.consentedAt,
      tags: leads.tags,
      metadata: leads.metadata,
      ownershipState: leads.ownershipState,
      ownershipChangedAt: leads.ownershipChangedAt,
      assignedAt: leads.assignedAt,
      rescueStatus: leads.rescueStatus,
      airtableRecordId: leads.airtableRecordId,
      firstContactAt: leads.firstContactAt,
      lastContactAt: leads.lastContactAt,
      isTest: leads.isTest,
      createdAt: leads.createdAt,
      updatedAt: leads.updatedAt,
      lastMessage: sql<string>`(select left(m.body, 120) from messages m where m.lead_id = ${leads.id} order by m.created_at desc limit 1)`,
      lastMessageAt: sql<string>`(select m.created_at::text from messages m where m.lead_id = ${leads.id} order by m.created_at desc limit 1)`,
      unreadCount: sql<number>`(select count(*)::int from messages m where m.lead_id = ${leads.id} and m.direction = 'inbound' and (${leads.lastViewedAt} is null or m.created_at > ${leads.lastViewedAt}))`,
      activeTaskType: sql<string | null>`(select t.task_type from agent_tasks t where t.lead_id = ${leads.id} and t.status in ('pending', 'overdue') order by t.deadline asc limit 1)`,
      activeTaskStatus: sql<string | null>`(select t.status::text from agent_tasks t where t.lead_id = ${leads.id} and t.status in ('pending', 'overdue') order by t.deadline asc limit 1)`,
      activeTaskDeadline: sql<string | null>`(select t.deadline::text from agent_tasks t where t.lead_id = ${leads.id} and t.status in ('pending', 'overdue') order by t.deadline asc limit 1)`,
    })
    .from(leads)
    .where(and(...conditions))
    .orderBy(desc(leads.createdAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);
}

export async function updateLeadStatus(leadId: string, status: string) {
  return db
    .update(leads)
    .set({ status: status as typeof leads.$inferInsert.status, updatedAt: new Date() })
    .where(eq(leads.id, leadId));
}

export async function assignLeadToAgent(leadId: string, agentId: string, auto = true): Promise<boolean> {
  const [currentLead] = await db
    .select({ status: leads.status })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);

  const preserveStatus = currentLead?.status === "committed" || currentLead?.status === "converted";
  const newStatus = preserveStatus ? currentLead.status : "assigned";

  const result = await db
    .update(leads)
    .set({
      assignedAgentId: agentId,
      assignedAt: new Date(),
      autoAssigned: auto,
      status: newStatus,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(leads.id, leadId),
        isNull(leads.assignedAgentId)
      )
    );
  return (result.rowCount ?? 0) > 0;
}

export async function getBrokerageByTwilioNumber(twilioNumber: string) {
  const results = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.twilioFromNumber, twilioNumber))
    .limit(1);
  return results[0] ?? null;
}

export async function getActiveRoutingRules(brokerageId: string) {
  return db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.brokerageId, brokerageId),
        eq(routingRules.isActive, true)
      )
    )
    .orderBy(routingRules.priority);
}

export async function logWebhookEvent(data: {
  source: string;
  eventType: string;
  payload: Record<string, unknown>;
}) {
  const [event] = await db.insert(webhookEvents).values(data).returning();
  return event;
}

export async function markWebhookProcessed(eventId: string, error?: string) {
  return db
    .update(webhookEvents)
    .set({ processedAt: new Date(), error })
    .where(eq(webhookEvents.id, eventId));
}

export async function getLeadStats(brokerageId: string) {
  const result = await db
    .select({
      total: sql<number>`count(*)::int`,
      newLeads: sql<number>`count(*) filter (where ${leads.status} = 'new')::int`,
      contacted: sql<number>`count(*) filter (where ${leads.status} = 'contacted')::int`,
      qualified: sql<number>`count(*) filter (where ${leads.status} = 'qualified')::int`,
      assigned: sql<number>`count(*) filter (where ${leads.status} = 'assigned')::int`,
      needsAction: sql<number>`count(*) filter (where ${leads.status} = 'needs_action')::int`,
      converted: sql<number>`count(*) filter (where ${leads.status} = 'converted')::int`,
    })
    .from(leads)
    .where(eq(leads.brokerageId, brokerageId));

  return result[0];
}

// ---------------------------------------------------------------------------
// Brokerage queries
// ---------------------------------------------------------------------------

export async function getBrokerageForClerkUser(clerkId: string) {
  const user = await db
    .select()
    .from(users)
    .where(eq(users.clerkId, clerkId))
    .limit(1);

  if (user.length > 0 && user[0].brokerageId) {
    const brok = await db
      .select()
      .from(brokerages)
      .where(eq(brokerages.id, user[0].brokerageId))
      .limit(1);
    if (brok.length > 0) return brok[0];
  }

  return null;
}

export async function resolveBrokerage(clerkId: string, email?: string) {
  // FUB embedded synthetic session ids carry the verified brokerage id
  // directly: "fub-embedded:<brokerageId>:<fubUserId>". Resolve to that
  // brokerage without ever falling back to "My Brokerage" — which would
  // cross tenant boundaries.
  if (clerkId.startsWith("fub-embedded:")) {
    const parts = clerkId.split(":");
    const embeddedBrokerageId = parts[1];
    if (embeddedBrokerageId) {
      const brokerage = await getBrokerageById(embeddedBrokerageId);
      if (brokerage) return brokerage;
    }
    throw new Error("FUB embedded session references unknown brokerage");
  }

  const userBrokerage = await getBrokerageForClerkUser(clerkId);
  if (userBrokerage) return userBrokerage;

  const brokerage = await getOrCreateBrokerage({ name: "My Brokerage" });

  const existingUser = await db
    .select()
    .from(users)
    .where(eq(users.clerkId, clerkId))
    .limit(1);

  if (existingUser.length === 0 && email) {
    await db
      .insert(users)
      .values({
        clerkId,
        email,
        role: "owner",
        brokerageId: brokerage.id,
      })
      .onConflictDoNothing();
  } else if (existingUser.length > 0 && !existingUser[0].brokerageId) {
    await db
      .update(users)
      .set({ brokerageId: brokerage.id })
      .where(eq(users.id, existingUser[0].id));
  }

  return brokerage;
}

export async function getOrCreateBrokerage(data: {
  name: string;
  slug?: string;
  plan?: string;
}) {
  const slugValue = data.slug ?? data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

  const existing = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.slug, slugValue))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const [brokerage] = await db
    .insert(brokerages)
    .values({
      name: data.name,
      slug: slugValue,
      plan: data.plan ?? "pro",
      webhookSecret: crypto.randomUUID(),
    })
    .returning();

  return brokerage;
}

export async function getBrokerageById(id: string) {
  const results = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, id))
    .limit(1);
  return results[0] ?? null;
}

export async function updateBrokerage(
  id: string,
  data: Partial<{
    name: string;
    slug: string;
    plan: string;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    subscriptionStatus: string;
    subscriptionPastDueSince: Date | null;
    trialStartDate: Date | null;
    trialEndDate: Date | null;
    twilioFromNumber: string;
    twilioNumberSid: string;
    numberProvisionedAt: Date;
    timezone: string;
    aiProvider: string;
    aiModel: string;
    aiSystemPrompt: string;
    routingMode: string;
    escalationTarget: string | null;
    escalationMinutes: number;
    escalationNextAgentEnabled: boolean;
    escalationBusinessHoursOnly: boolean;
    reEngagementEnabled: boolean;
    reEngagementDays: number;
    notifyEmailNewLead: boolean;
    notifySmsHotLead: boolean;
    conversationStyle: string;
    notifyDailyDigest: boolean;
    notifyWeeklyReport: boolean;
    weeklyReportRecipients: string[] | null;
    qualificationPrompt: string;
    firstMessageTemplate: string;
    followUpTemplate: string;
    assumeConsentForCrmImports: boolean;
    messagingHoursStart: number;
    messagingHoursEnd: number;
    marketArea: string;
    cta: string;
    businessHours: string;
    specialties: string;
    smsConsentAgreedAt: Date;
    ein: string;
    address: string;
    website: string;
    phone: string;
    agentCount: number;
    paidSeatQuantity: number | null;
    commitmentSystemEnabled: boolean;
    portRequestNumber: string;
  }>
) {
  const [updated] = await db
    .update(brokerages)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(brokerages.id, id))
    .returning();
  return updated ?? null;
}

export async function getBrokerageByUserEmail(email: string) {
  const result = await db
    .select({ brokerage: brokerages })
    .from(users)
    .innerJoin(brokerages, eq(users.brokerageId, brokerages.id))
    .where(eq(users.email, email))
    .limit(1);
  return result[0]?.brokerage ?? null;
}

export async function getBrokerageByStripeCustomerId(customerId: string) {
  const result = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.stripeCustomerId, customerId))
    .limit(1);
  return result[0] ?? null;
}

// ---------------------------------------------------------------------------
// User / Agent queries
// ---------------------------------------------------------------------------

export async function getAgentsForBrokerage(brokerageId: string) {
  return db
    .select()
    .from(users)
    // Exclude removed (soft-deleted) users. Inactive/toggled-off agents
    // (isActive=false, deletedAt=null) stay visible so the availability
    // toggle keeps working.
    .where(and(eq(users.brokerageId, brokerageId), isNull(users.deletedAt)))
    .orderBy(asc(users.name));
}

export async function getUserByClerkId(clerkId: string) {
  const results = await db
    .select()
    .from(users)
    .where(eq(users.clerkId, clerkId))
    .limit(1);
  return results[0] ?? null;
}

export async function getUserByEmail(email: string) {
  const results = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return results[0] ?? null;
}

export async function createUser(data: {
  clerkId?: string;
  email: string;
  name?: string;
  phone?: string;
  role?: "owner" | "broker" | "broker" | "agent";
  brokerageId?: string;
  platformRole?: string;
}) {
  const [user] = await db
    .insert(users)
    .values({
      clerkId: data.clerkId,
      email: data.email,
      name: data.name,
      phone: data.phone,
      role: data.role ?? "agent",
      brokerageId: data.brokerageId,
      platformRole: data.platformRole,
    })
    .returning();
  return user;
}

export async function updateUser(
  id: string,
  data: Partial<{
    clerkId: string;
    email: string;
    name: string;
    phone: string;
    role: "owner" | "broker" | "broker" | "agent";
    brokerageId: string;
    platformRole: string;
    isActive: boolean;
    airtableRecordId: string;
    capacityPerDay: number;
    routingWeight: number;
  }>
) {
  const [updated] = await db
    .update(users)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

export async function unassignLeadsFromAgent(agentId: string) {
  const result = await db
    .update(leads)
    .set({ assignedAgentId: null, updatedAt: new Date() })
    .where(eq(leads.assignedAgentId, agentId));
  return result;
}

export async function removeAgent(id: string) {
  await unassignLeadsFromAgent(id);
  const [updated] = await db
    .update(users)
    // Set deletedAt so the user is hidden from the agents list, and
    // isActive=false so the seat is freed and routing skips them.
    .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

/**
 * Revive a soft-deleted user (clears deletedAt, re-activates, updates
 * profile fields). Used when re-inviting a previously-removed teammate by
 * the same email instead of failing with EMAIL_TAKEN.
 */
export async function reactivateUser(
  id: string,
  fields: {
    role: "owner" | "broker" | "agent";
    name?: string | null;
    phone?: string | null;
  }
) {
  const [updated] = await db
    .update(users)
    .set({
      deletedAt: null,
      isActive: true,
      role: fields.role,
      name: fields.name ?? undefined,
      phone: fields.phone ?? undefined,
      updatedAt: new Date(),
    })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

// ---------------------------------------------------------------------------
// Enhanced lead queries
// ---------------------------------------------------------------------------

export async function getLeadById(id: string) {
  const results = await db
    .select({
      lead: leads,
      agent: users,
      playbookName: playbooks.displayName,
    })
    .from(leads)
    .leftJoin(users, eq(leads.assignedAgentId, users.id))
    .leftJoin(playbooks, eq(leads.playbookId, playbooks.id))
    .where(eq(leads.id, id))
    .limit(1);

  if (results.length === 0) return null;

  return {
    ...results[0].lead,
    agent: results[0].agent,
    playbookName: results[0].playbookName ?? null,
  };
}

export async function getLeadWithMessages(id: string) {
  const leadResult = await getLeadById(id);
  if (!leadResult) return null;

  const leadMessages = await withDbRetry(
    () =>
      db
        .select()
        .from(messages)
        .where(eq(messages.leadId, id))
        .orderBy(asc(messages.createdAt)),
    { label: "getLeadWithMessages" },
  );

  return {
    ...leadResult,
    messages: leadMessages,
  };
}

export async function searchLeads(brokerageId: string, query: string) {
  const searchPattern = `%${query}%`;

  return db
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        // Production-only: hide test/simulator leads from search, matching list views.
        // Demo-mode leads (metadata.isDemo='true') stay visible.
        sql`(${leads.isTest} = false OR ${leads.metadata}->>'isDemo' = 'true')`,
        or(
          like(leads.name, searchPattern),
          like(leads.phone, searchPattern),
          like(leads.email, searchPattern)
        )
      )
    )
    .orderBy(desc(leads.createdAt))
    .limit(50);
}

export async function getLeadsByAgent(agentId: string) {
  return db
    .select()
    .from(leads)
    .where(eq(leads.assignedAgentId, agentId))
    .orderBy(desc(leads.createdAt));
}

export async function updateLead(
  id: string,
  data: Partial<{
    name: string;
    email: string;
    phone: string;
    status: "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "human_review" | "converted" | "dead" | "appointment" | "closed" | "handed_off" | "lost" | "qualifying" | "do_not_contact" | "committed";
    needsActionReason: string | null;
    assignedAgentId: string | null;
    aiScore: number;
    aiConfidence: string | null;
    aiSummary: string;
    propertyInterest: string;
    budget: string;
    timeline: string;
    tags: string[];
    metadata: Record<string, unknown>;
    source: string;
    sourceDetail: string;
    externalLeadId: string;
    airtableRecordId: string;
    lastContactAt: Date;
    lastImportedAt: Date;
    lastViewedAt: Date;
    consentedAt: Date;
    consentSource: string;
    consentStatus: string;
    consentSourceUrl: string;
    consentTextVersion: string;
    consentCapturedBy: string;
    sendingPhoneNumber: string;
    ingestWarnings: Array<{ field: string; policy: string; message: string }>;
    conversationState: string;
    ownershipState: "ai_owned" | "human_owned" | "team_queue" | "closed";
    ownershipChangedAt: Date;
    ownershipChangedBy: string | null;
    optedOutAt: Date | null;
    rescueStatus: string;
    rescueSentAt: Date;
    reactivatedAt: Date;
    rescueOutcome: string;
    rescueSource: string;
    appointmentBookedAt: Date | null;
    closedWonAt: Date | null;
    playbookId: string | null;
    nbaAction: string | null;
    nbaReason: string | null;
    nbaComputedAt: Date | null;
    missingFields: string[];
    blockers: string[];
    riskLevel: string | null;
    riskLevelReason: string | null;
    conversationStateReason: string | null;
    qualificationPct: number | null;
    agentFirstReplyAt: Date | null;
    agentReplyCount: number;
    agentOutcomeReported: string | null;
    isTest: boolean;
    firstMessageSentAt: Date | null;
  }>
) {
  const [updated] = await db
    .update(leads)
    .set({ ...data, updatedAt: new Date() } as typeof leads.$inferInsert)
    .where(eq(leads.id, id))
    .returning();
  return updated ?? null;
}

export async function hasLeadPendingOrOverdueTask(leadId: string): Promise<boolean> {
  const rows = await db
    .select({ id: agentTasks.id })
    .from(agentTasks)
    .where(
      and(
        eq(agentTasks.leadId, leadId),
        sql`${agentTasks.status} in ('pending', 'overdue')`
      )
    )
    .limit(1);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Dashboard stats queries
// ---------------------------------------------------------------------------

export async function getDashboardStats(brokerageId: string, opts?: { agentId?: string | null }) {
  const agentId = opts?.agentId ?? null;
  const leadCond = agentId
    ? and(eq(leads.brokerageId, brokerageId), eq(leads.assignedAgentId, agentId))!
    : eq(leads.brokerageId, brokerageId);
  const messageCond = agentId
    ? and(
        eq(messages.brokerageId, brokerageId),
        eq(messages.direction, "inbound"),
        sql`${messages.leadId} in (select id from leads where brokerage_id = ${brokerageId} and assigned_agent_id = ${agentId})`,
      )!
    : and(
        eq(messages.brokerageId, brokerageId),
        eq(messages.direction, "inbound"),
      )!;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(todayStart);
  weekStart.setDate(weekStart.getDate() - 7);
  const prevWeekStart = new Date(weekStart);
  prevWeekStart.setDate(prevWeekStart.getDate() - 7);

  const [statsResult] = await db
    .select({
      totalLeads: sql<number>`count(*)::int`,
      leadsToday: sql<number>`count(*) filter (where ${leads.createdAt} >= ${todayStart})::int`,
      leadsThisWeek: sql<number>`count(*) filter (where ${leads.createdAt} >= ${weekStart})::int`,
      leadsLastWeek: sql<number>`count(*) filter (where ${leads.createdAt} >= ${prevWeekStart} and ${leads.createdAt} < ${weekStart})::int`,
      newCount: sql<number>`count(*) filter (where ${leads.status} = 'new')::int`,
      contactedCount: sql<number>`count(*) filter (where ${leads.status} = 'contacted')::int`,
      qualifiedCount: sql<number>`count(*) filter (where ${leads.status} = 'qualified')::int`,
      assignedCount: sql<number>`count(*) filter (where ${leads.status} = 'assigned')::int`,
      needsActionCount: sql<number>`count(*) filter (where ${leads.status} = 'needs_action')::int`,
      convertedCount: sql<number>`count(*) filter (where ${leads.status} = 'converted')::int`,
      deadCount: sql<number>`count(*) filter (where ${leads.status} = 'dead')::int`,
    })
    .from(leads)
    .where(leadCond);

  const [responseTimeResult] = await db
    .select({
      avgResponseSeconds: sql<number>`
        coalesce(
          avg(
            extract(epoch from (
              (select min(m2."created_at") from messages m2
               where m2."lead_id" = ${messages.leadId}
               and m2."direction" = 'outbound'
               and m2."created_at" > ${messages.createdAt})
              - ${messages.createdAt}
            ))
          )::int,
          0
        )`,
    })
    .from(messages)
    .where(messageCond);

  const totalNonDead = (statsResult.totalLeads ?? 0) - (statsResult.deadCount ?? 0);
  const conversionRate = totalNonDead > 0
    ? Math.round(((statsResult.convertedCount ?? 0) / totalNonDead) * 100)
    : 0;

  const avgSeconds = responseTimeResult?.avgResponseSeconds ?? 0;
  const avgResponseTime = avgSeconds > 3600
    ? `${Math.round(avgSeconds / 3600)}h`
    : avgSeconds > 60
      ? `${Math.round(avgSeconds / 60)}m`
      : `${avgSeconds}s`;

  const thisWeek = statsResult.leadsThisWeek ?? 0;
  const lastWeek = statsResult.leadsLastWeek ?? 0;
  const leadsTrend = lastWeek > 0
    ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100)
    : thisWeek > 0 ? 100 : 0;

  return {
    totalLeads: statsResult.totalLeads ?? 0,
    leadsToday: statsResult.leadsToday ?? 0,
    leadsThisWeek: thisWeek,
    leadsLastWeek: lastWeek,
    leadsTrend,
    newCount: statsResult.newCount ?? 0,
    contactedCount: statsResult.contactedCount ?? 0,
    qualifiedCount: statsResult.qualifiedCount ?? 0,
    assignedCount: statsResult.assignedCount ?? 0,
    needsActionCount: statsResult.needsActionCount ?? 0,
    convertedCount: statsResult.convertedCount ?? 0,
    deadCount: statsResult.deadCount ?? 0,
    conversionRate,
    avgResponseTime,
    avgResponseSeconds: avgSeconds,
  };
}

export async function getLeadsByDay(
  brokerageId: string,
  days = 30,
  opts?: { agentId?: string | null }
) {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  const agentId = opts?.agentId ?? null;

  return db
    .select({
      date: sql<string>`date_trunc('day', ${leads.createdAt})::date::text`,
      count: sql<number>`count(*)::int`,
    })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        gte(leads.createdAt, startDate),
        ...(agentId ? [eq(leads.assignedAgentId, agentId)] : [])
      )
    )
    .groupBy(sql`date_trunc('day', ${leads.createdAt})`)
    .orderBy(asc(sql`date_trunc('day', ${leads.createdAt})`));
}

export async function getLeadsBySource(brokerageId: string) {
  return db
    .select({
      source: sql<string>`coalesce(${leads.source}, 'unknown')`,
      count: sql<number>`count(*)::int`,
    })
    .from(leads)
    .where(eq(leads.brokerageId, brokerageId))
    .groupBy(sql`coalesce(${leads.source}, 'unknown')`)
    .orderBy(desc(sql`count(*)`));
}

export async function getRecentActivity(
  brokerageId: string,
  limit = 20,
  opts?: { agentId?: string | null }
) {
  const agentId = opts?.agentId ?? null;
  const recentLeads = await db
    .select({
      id: leads.id,
      type: sql<string>`'lead_created'`,
      title: sql<string>`coalesce(${leads.name}, ${leads.phone})`,
      description: sql<string>`'New lead from ' || coalesce(${leads.source}, 'unknown')`,
      leadId: leads.id,
      leadName: leads.name,
      createdAt: leads.createdAt,
    })
    .from(leads)
    .where(
      agentId
        ? and(eq(leads.brokerageId, brokerageId), eq(leads.assignedAgentId, agentId))
        : eq(leads.brokerageId, brokerageId)
    )
    .orderBy(desc(leads.createdAt))
    .limit(limit);

  const recentMessages = await db
    .select({
      id: messages.id,
      type: sql<string>`case when ${messages.direction} = 'inbound' then 'message_received' else 'message_sent' end`,
      title: sql<string>`case when ${messages.direction} = 'inbound' then 'Message received' else 'Message sent' end`,
      description: sql<string>`left(${messages.body}, 100)`,
      leadId: messages.leadId,
      leadName: sql<string>`null`,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      agentId
        ? and(
            eq(messages.brokerageId, brokerageId),
            sql`${messages.leadId} in (select id from leads where brokerage_id = ${brokerageId} and assigned_agent_id = ${agentId})`
          )
        : eq(messages.brokerageId, brokerageId)
    )
    .orderBy(desc(messages.createdAt))
    .limit(limit);

  const combined = [...recentLeads, ...recentMessages]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  return combined;
}

export async function getAgentPerformance(brokerageId: string) {
  return db
    .select({
      agentId: users.id,
      agentName: users.name,
      agentEmail: users.email,
      totalLeads: sql<number>`count(${leads.id})::int`,
      newLeads: sql<number>`count(*) filter (where ${leads.status} = 'new')::int`,
      contactedLeads: sql<number>`count(*) filter (where ${leads.status} = 'contacted')::int`,
      qualifiedLeads: sql<number>`count(*) filter (where ${leads.status} = 'qualified')::int`,
      convertedLeads: sql<number>`count(*) filter (where ${leads.status} = 'converted')::int`,
      conversionRate: sql<number>`
        case when count(${leads.id}) > 0
          then round((count(*) filter (where ${leads.status} = 'converted')::numeric / count(${leads.id})) * 100)
          else 0
        end::int`,
    })
    .from(users)
    .leftJoin(leads, eq(leads.assignedAgentId, users.id))
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.isActive, true)
      )
    )
    .groupBy(users.id, users.name, users.email)
    .orderBy(desc(sql`count(${leads.id})`));
}

// ---------------------------------------------------------------------------
// Team performance & adoption visibility
// ---------------------------------------------------------------------------

export const OPEN_LEAD_STATUSES = [
  "new",
  "contacted",
  "qualifying",
  "qualified",
  "assigned",
  "needs_action",
  "human_review",
  "appointment",
  "committed",
] as const;
export const COMMITTED_STATUSES = ["committed", "appointment", "converted"] as const;
export const CLOSED_LEAD_STATUSES = ["converted", "closed"] as const;

function statusInList(values: readonly string[]) {
  return sql.raw(`(${values.map((s) => `'${s}'`).join(",")})`);
}

export interface AgentTeamPerformanceRow {
  agentId: string;
  name: string | null;
  email: string;
  isActive: boolean;
  capacityPerDay: number;
  routingWeight: number;
  createdAt: string;
  assignedInWindow: number;
  committedInWindow: number;
  conversionRate: number;
  avgResponseSeconds: number | null;
  closedThisMonth: number;
  lastActiveAt: string | null;
  daysSinceLastActive: number | null;
  activityScore: number;
  handoffAcceptanceRate: number | null;
  handoffsInWindow: number;
  openLoad: number;
  loadPct: number;
}

export interface TeamCapacitySnapshot {
  totalCapacity: number;
  totalLoad: number;
  capacityUtilizationPct: number;
  agentsOverloaded: number;
  agentsDark: number;
  agentsActive: number;
}

export interface AgentTeamPerformanceResult {
  windowDays: number;
  callbackSlaMins: number;
  agents: AgentTeamPerformanceRow[];
  capacity: TeamCapacitySnapshot;
}

export async function getAgentTeamPerformance(
  brokerageId: string,
  options: { windowDays?: number; callbackSlaMins?: number; darkAfterDays?: number } = {}
): Promise<AgentTeamPerformanceResult> {
  const windowDays = Math.max(1, Math.min(365, options.windowDays ?? 30));
  const callbackSlaMins = Math.max(1, Math.min(1440, options.callbackSlaMins ?? 30));
  const darkAfterDays = Math.max(1, options.darkAfterDays ?? 7);

  const windowStart = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const slaSeconds = callbackSlaMins * 60;
  const openStatusList = statusInList(OPEN_LEAD_STATUSES);
  const committedStatusList = statusInList(COMMITTED_STATUSES);
  const closedStatusList = statusInList(CLOSED_LEAD_STATUSES);

  const rows = await db
    .select({
      agentId: users.id,
      name: users.name,
      email: users.email,
      isActive: users.isActive,
      capacityPerDay: users.capacityPerDay,
      routingWeight: users.routingWeight,
      role: users.role,
      createdAt: users.createdAt,
      assignedInWindow: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.assigned_at >= ${windowStart}
      )`,
      committedInWindow: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.assigned_at >= ${windowStart}
          and l.status in ${committedStatusList}
      )`,
      avgResponseSeconds: sql<number | null>`(
        select avg(extract(epoch from (l.agent_first_reply_at - l.assigned_at)))::float
        from leads l
        where l.assigned_agent_id = ${users.id}
          and l.assigned_at >= ${windowStart}
          and l.agent_first_reply_at is not null
          and l.agent_first_reply_at > l.assigned_at
      )`,
      closedThisMonth: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.status in ${closedStatusList}
          and coalesce(l.closed_won_at, l.updated_at) >= ${monthStart}
      )`,
      lastMessageAt: sql<string | null>`(
        select max(m.created_at)::text from messages m
        where m.sent_by_user_id = ${users.id}
          and m.direction = 'outbound'
      )`,
      lastAssignedAt: sql<string | null>`(
        select max(l.assigned_at)::text from leads l
        where l.assigned_agent_id = ${users.id}
      )`,
      handoffsInWindow: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.ownership_changed_at >= ${windowStart}
          and l.ownership_state in ('human_owned','closed')
      )`,
      handoffsAccepted: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.ownership_changed_at >= ${windowStart}
          and l.ownership_state in ('human_owned','closed')
          and l.agent_first_reply_at is not null
          and l.ownership_changed_at is not null
          and extract(epoch from (l.agent_first_reply_at - l.ownership_changed_at)) <= ${slaSeconds}
      )`,
      openLoad: sql<number>`(
        select count(*)::int from leads l
        where l.assigned_agent_id = ${users.id}
          and l.status::text in ${openStatusList}
      )`,
    })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        ne(users.role, "owner"),
      )
    )
    .orderBy(asc(users.name));

  const now = Date.now();
  const agents: AgentTeamPerformanceRow[] = rows.map((r) => {
    const lastActiveCandidates = [r.lastMessageAt, r.lastAssignedAt].filter(Boolean) as string[];
    const lastActiveAt = lastActiveCandidates
      .map((s) => new Date(s).getTime())
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => b - a)[0] ?? null;
    const daysSinceLastActive =
      lastActiveAt == null ? null : Math.floor((now - lastActiveAt) / 86400000);

    const assigned = r.assignedInWindow ?? 0;
    const committed = r.committedInWindow ?? 0;
    const conversionRate = assigned > 0 ? Math.round((committed / assigned) * 100) : 0;
    const handoffsInWindow = r.handoffsInWindow ?? 0;
    const handoffsAccepted = r.handoffsAccepted ?? 0;
    const handoffAcceptanceRate =
      handoffsInWindow > 0 ? Math.round((handoffsAccepted / handoffsInWindow) * 100) : null;

    const recencyScore = daysSinceLastActive == null ? 0 : Math.max(0, 40 - daysSinceLastActive * 6);
    const responseScore = (() => {
      const avg = r.avgResponseSeconds;
      if (avg == null) return 0;
      if (avg <= slaSeconds) return 30;
      if (avg <= slaSeconds * 2) return 20;
      if (avg <= slaSeconds * 4) return 10;
      return 0;
    })();
    const conversionScore = Math.min(30, Math.round(conversionRate * 0.3));
    const activityScore = Math.max(0, Math.min(100, recencyScore + responseScore + conversionScore));

    const capacityPerDay = r.capacityPerDay ?? 8;
    const capacityWindow = Math.max(1, capacityPerDay * 5);
    const loadPct = Math.round(((r.openLoad ?? 0) / capacityWindow) * 100);

    return {
      agentId: r.agentId,
      name: r.name,
      email: r.email,
      isActive: r.isActive,
      capacityPerDay,
      routingWeight: r.routingWeight,
      createdAt: (r.createdAt as Date).toISOString(),
      assignedInWindow: assigned,
      committedInWindow: committed,
      conversionRate,
      avgResponseSeconds: r.avgResponseSeconds == null ? null : Math.round(r.avgResponseSeconds),
      closedThisMonth: r.closedThisMonth ?? 0,
      lastActiveAt: lastActiveAt == null ? null : new Date(lastActiveAt).toISOString(),
      daysSinceLastActive,
      activityScore,
      handoffAcceptanceRate,
      handoffsInWindow,
      openLoad: r.openLoad ?? 0,
      loadPct,
    };
  });

  const activeAgents = agents.filter((a) => a.isActive);
  const totalCapacity = activeAgents.reduce((sum, a) => sum + Math.max(1, a.capacityPerDay) * 5, 0);
  const totalLoad = activeAgents.reduce((sum, a) => sum + a.openLoad, 0);
  const overloaded = activeAgents.filter((a) => a.loadPct > 100).length;
  const dark = activeAgents.filter((a) => a.daysSinceLastActive != null && a.daysSinceLastActive >= darkAfterDays).length;

  return {
    windowDays,
    callbackSlaMins,
    agents,
    capacity: {
      totalCapacity,
      totalLoad,
      capacityUtilizationPct: totalCapacity > 0 ? Math.round((totalLoad / totalCapacity) * 100) : 0,
      agentsOverloaded: overloaded,
      agentsDark: dark,
      agentsActive: activeAgents.length,
    },
  };
}

export interface AgentActivityEvent {
  type: "lead_assigned" | "agent_message" | "lead_committed" | "lead_converted" | "ownership_changed";
  at: string;
  leadId: string;
  leadName: string | null;
  detail: string | null;
}

export interface AgentActivityResult {
  funnel: {
    assigned: number;
    contacted: number;
    committed: number;
    closed: number;
  };
  events: AgentActivityEvent[];
  openLeads: { id: string; name: string | null; status: string; lastContactAt: string | null }[];
}

export async function getAgentActivity(
  brokerageId: string,
  agentId: string,
  options: { windowDays?: number; eventLimit?: number } = {}
): Promise<AgentActivityResult> {
  const windowDays = Math.max(1, Math.min(365, options.windowDays ?? 30));
  const limit = Math.max(1, Math.min(100, options.eventLimit ?? 20));
  const windowStart = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const [funnelRow] = await db
    .select({
      assigned: sql<number>`count(*) filter (where assigned_at >= ${windowStart})::int`,
      contacted: sql<number>`count(*) filter (where assigned_at >= ${windowStart} and agent_first_reply_at is not null)::int`,
      committed: sql<number>`count(*) filter (where assigned_at >= ${windowStart} and status in ('committed','appointment','converted'))::int`,
      closed: sql<number>`count(*) filter (where status in ('converted','closed') and coalesce(closed_won_at, updated_at) >= ${windowStart})::int`,
    })
    .from(leads)
    .where(and(eq(leads.brokerageId, brokerageId), eq(leads.assignedAgentId, agentId)));

  const recentMsgs = await db
    .select({
      at: messages.createdAt,
      leadId: messages.leadId,
      body: messages.body,
      leadName: leads.name,
    })
    .from(messages)
    .leftJoin(leads, eq(leads.id, messages.leadId))
    .where(
      and(
        eq(messages.brokerageId, brokerageId),
        eq(messages.sentByUserId, agentId),
        eq(messages.direction, "outbound"),
        gte(messages.createdAt, windowStart),
      )
    )
    .orderBy(desc(messages.createdAt))
    .limit(limit);

  const recentAssignments = await db
    .select({
      at: leads.assignedAt,
      leadId: leads.id,
      leadName: leads.name,
      status: leads.status,
      committedAt: leads.appointmentBookedAt,
      convertedAt: leads.closedWonAt,
    })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        eq(leads.assignedAgentId, agentId),
        gte(leads.assignedAt, windowStart),
      )
    )
    .orderBy(desc(leads.assignedAt))
    .limit(limit);

  const events: AgentActivityEvent[] = [];
  for (const m of recentMsgs) {
    if (!m.at) continue;
    events.push({
      type: "agent_message",
      at: (m.at as Date).toISOString(),
      leadId: m.leadId,
      leadName: m.leadName,
      detail: m.body.slice(0, 140),
    });
  }
  for (const a of recentAssignments) {
    if (a.at) {
      events.push({
        type: "lead_assigned",
        at: (a.at as Date).toISOString(),
        leadId: a.leadId,
        leadName: a.leadName,
        detail: null,
      });
    }
    if (a.committedAt && (a.committedAt as Date) >= windowStart) {
      events.push({
        type: "lead_committed",
        at: (a.committedAt as Date).toISOString(),
        leadId: a.leadId,
        leadName: a.leadName,
        detail: null,
      });
    }
    if (a.convertedAt && (a.convertedAt as Date) >= windowStart) {
      events.push({
        type: "lead_converted",
        at: (a.convertedAt as Date).toISOString(),
        leadId: a.leadId,
        leadName: a.leadName,
        detail: null,
      });
    }
  }
  events.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());

  const openLeads = await db
    .select({
      id: leads.id,
      name: leads.name,
      status: leads.status,
      lastContactAt: leads.lastContactAt,
    })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        eq(leads.assignedAgentId, agentId),
        sql`${leads.status}::text in ('new','contacted','qualifying','qualified','assigned','needs_action','human_review','appointment','committed')`,
      )
    )
    .orderBy(desc(leads.lastContactAt))
    .limit(50);

  return {
    funnel: {
      assigned: funnelRow?.assigned ?? 0,
      contacted: funnelRow?.contacted ?? 0,
      committed: funnelRow?.committed ?? 0,
      closed: funnelRow?.closed ?? 0,
    },
    events: events.slice(0, limit),
    openLeads: openLeads.map((l) => ({
      id: l.id,
      name: l.name,
      status: l.status,
      lastContactAt: l.lastContactAt ? (l.lastContactAt as Date).toISOString() : null,
    })),
  };
}

export async function reassignAgentOpenLeads(
  brokerageId: string,
  fromAgentId: string,
  options: { toAgentId?: string | null } = {}
): Promise<{ reassigned: number; toAgentId: string | null }> {
  const open = await db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        eq(leads.assignedAgentId, fromAgentId),
        sql`${leads.status}::text in ('new','contacted','qualifying','qualified','assigned','needs_action','human_review','appointment','committed')`,
      )
    );

  if (open.length === 0) {
    return { reassigned: 0, toAgentId: options.toAgentId ?? null };
  }

  let toAgentId = options.toAgentId ?? null;
  if (toAgentId === undefined) toAgentId = null;
  if (toAgentId) {
    const [target] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, toAgentId),
          eq(users.brokerageId, brokerageId),
          eq(users.isActive, true),
        )
      )
      .limit(1);
    if (!target) toAgentId = null;
  }

  const result = await db
    .update(leads)
    .set({
      assignedAgentId: toAgentId,
      assignedAt: toAgentId ? new Date() : null,
      ownershipState: toAgentId ? "human_owned" : "team_queue",
      ownershipChangedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        eq(leads.assignedAgentId, fromAgentId),
        sql`${leads.status}::text in ('new','contacted','qualifying','qualified','assigned','needs_action','human_review','appointment','committed')`,
      )
    )
    .returning({ id: leads.id });

  return { reassigned: result.length, toAgentId };
}

// ---------------------------------------------------------------------------
// Routing queries
// ---------------------------------------------------------------------------

export async function getNextAgentRoundRobin(brokerageId: string) {
  const activeAgents = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      assignedCount: sql<number>`(
        select count(*)::int from leads
        where leads.assigned_agent_id = ${users.id}
        and leads.status not in ('converted', 'dead')
      )`,
    })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.isActive, true),
        eq(users.role, "agent")
      )
    )
    .orderBy(asc(sql`(
      select count(*)::int from leads
      where leads.assigned_agent_id = ${users.id}
      and leads.status not in ('converted', 'dead')
    )`));

  return activeAgents[0] ?? null;
}

export async function createRoutingRule(data: {
  brokerageId: string;
  name: string;
  priority?: number;
  conditions?: RoutingRuleCondition[];
  targetAgentId?: string;
  isActive?: boolean;
}) {
  const [rule] = await db
    .insert(routingRules)
    .values({
      brokerageId: data.brokerageId,
      name: data.name,
      priority: data.priority ?? 0,
      conditions: data.conditions ?? [],
      targetAgentId: data.targetAgentId,
      isActive: data.isActive ?? true,
    })
    .returning();
  return rule;
}

export async function updateRoutingRule(
  id: string,
  data: Partial<{
    name: string;
    priority: number;
    conditions: RoutingRuleCondition[];
    targetAgentId: string;
    isActive: boolean;
  }>
) {
  const [updated] = await db
    .update(routingRules)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(routingRules.id, id))
    .returning();
  return updated ?? null;
}

export async function deleteRoutingRule(id: string) {
  const [deleted] = await db
    .delete(routingRules)
    .where(eq(routingRules.id, id))
    .returning();
  return deleted ?? null;
}

export async function getUserById(id: string) {
  const results = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return results[0] ?? null;
}

export async function deleteLead(id: string) {
  await db.delete(messages).where(eq(messages.leadId, id));
  const [deleted] = await db
    .delete(leads)
    .where(eq(leads.id, id))
    .returning();
  return deleted ?? null;
}

export async function getDigestStats(brokerageId: string, days: number) {
  const now = new Date();
  const periodStart = new Date(now);
  periodStart.setDate(periodStart.getDate() - days);

  const [stats] = await db
    .select({
      newLeads: sql<number>`count(*) filter (where ${leads.createdAt} >= ${periodStart})::int`,
      qualifiedLeads: sql<number>`count(*) filter (where ${leads.createdAt} >= ${periodStart} and ${leads.status} = 'qualified')::int`,
      convertedLeads: sql<number>`count(*) filter (where ${leads.createdAt} >= ${periodStart} and ${leads.status} = 'converted')::int`,
      totalActive: sql<number>`count(*) filter (where ${leads.status} not in ('converted', 'dead'))::int`,
    })
    .from(leads)
    .where(eq(leads.brokerageId, brokerageId));

  const sourceBreakdown = await db
    .select({
      source: sql<string>`coalesce(${leads.source}, 'unknown')`,
      count: sql<number>`count(*)::int`,
    })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        gte(leads.createdAt, periodStart)
      )
    )
    .groupBy(sql`coalesce(${leads.source}, 'unknown')`)
    .orderBy(desc(sql`count(*)`));

  const topAgents = await db
    .select({
      agentName: users.name,
      agentEmail: users.email,
      leadsHandled: sql<number>`count(${leads.id})::int`,
    })
    .from(users)
    .leftJoin(
      leads,
      and(
        eq(leads.assignedAgentId, users.id),
        gte(leads.createdAt, periodStart)
      )
    )
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.isActive, true),
        eq(users.role, "agent")
      )
    )
    .groupBy(users.id, users.name, users.email)
    .orderBy(desc(sql`count(${leads.id})`))
    .limit(5);

  return {
    newLeads: stats?.newLeads ?? 0,
    qualifiedLeads: stats?.qualifiedLeads ?? 0,
    convertedLeads: stats?.convertedLeads ?? 0,
    totalActive: stats?.totalActive ?? 0,
    sourceBreakdown,
    topAgents,
  };
}

export async function getBrokeragesWithDigestEnabled(type: "daily" | "weekly") {
  const field = type === "daily" ? brokerages.notifyDailyDigest : brokerages.notifyWeeklyReport;
  return db
    .select()
    .from(brokerages)
    .where(eq(field, true));
}

export async function getReplyTemplates(brokerageId: string) {
  return db
    .select()
    .from(replyTemplates)
    .where(eq(replyTemplates.brokerageId, brokerageId))
    .orderBy(asc(replyTemplates.sortOrder));
}

export async function createReplyTemplate(data: {
  brokerageId: string;
  label: string;
  body: string;
  sortOrder?: number;
}) {
  const [template] = await db
    .insert(replyTemplates)
    .values({
      brokerageId: data.brokerageId,
      label: data.label,
      body: data.body,
      sortOrder: data.sortOrder ?? 0,
    })
    .returning();
  return template;
}

export async function updateReplyTemplate(id: string, data: { label?: string; body?: string; sortOrder?: number }) {
  const [updated] = await db
    .update(replyTemplates)
    .set(data)
    .where(eq(replyTemplates.id, id))
    .returning();
  return updated ?? null;
}

export async function deleteReplyTemplate(id: string) {
  const [deleted] = await db
    .delete(replyTemplates)
    .where(eq(replyTemplates.id, id))
    .returning();
  return deleted ?? null;
}

export async function seedDefaultReplyTemplates(brokerageId: string) {
  const existing = await getReplyTemplates(brokerageId);
  if (existing.length > 0) return existing;

  const defaults = [
    { label: "Ask timeline", body: "Thanks for reaching out! What's your timeline for buying/selling?" },
    { label: "Pre-approval", body: "Are you pre-approved for a mortgage, or would you like a lender recommendation?" },
    { label: "Area interest", body: "What area or neighborhood are you most interested in?" },
    { label: "Schedule showing", body: "Would you like to schedule a showing? What times work for you?" },
    { label: "Agent follow-up", body: "I'll have one of our agents follow up with you shortly." },
  ];

  const templates = [];
  for (let i = 0; i < defaults.length; i++) {
    const t = await createReplyTemplate({
      brokerageId,
      label: defaults[i].label,
      body: defaults[i].body,
      sortOrder: i,
    });
    templates.push(t);
  }
  return templates;
}

export async function getSequences(brokerageId: string) {
  return db
    .select()
    .from(followUpSequences)
    .where(eq(followUpSequences.brokerageId, brokerageId))
    .orderBy(desc(followUpSequences.createdAt));
}

export async function getSequenceById(id: string) {
  const [seq] = await db.select().from(followUpSequences).where(eq(followUpSequences.id, id)).limit(1);
  return seq ?? null;
}

export async function createSequence(data: {
  brokerageId: string;
  name: string;
  steps: { delayMinutes: number; messageTemplate: string }[];
}) {
  const [seq] = await db.insert(followUpSequences).values(data).returning();
  return seq;
}

export async function updateSequence(id: string, data: {
  name?: string;
  steps?: { delayMinutes: number; messageTemplate: string }[];
  isActive?: boolean;
}) {
  const [updated] = await db
    .update(followUpSequences)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(followUpSequences.id, id))
    .returning();
  return updated ?? null;
}

export async function deleteSequence(id: string) {
  const [deleted] = await db.delete(followUpSequences).where(eq(followUpSequences.id, id)).returning();
  return deleted ?? null;
}

export async function assignLeadToSequence(leadId: string, sequenceId: string, delayMinutes: number) {
  const nextRunAt = new Date(Date.now() + delayMinutes * 60 * 1000);
  const [ls] = await db
    .insert(leadSequences)
    .values({ leadId, sequenceId, nextRunAt, currentStep: 0 })
    .returning();
  return ls;
}

export async function getActiveLeadSequence(leadId: string) {
  const [ls] = await db
    .select()
    .from(leadSequences)
    .where(and(eq(leadSequences.leadId, leadId), eq(leadSequences.status, "active")))
    .limit(1);
  return ls ?? null;
}

export async function getPendingSequenceSteps() {
  return db
    .select({
      leadSequence: leadSequences,
      sequence: followUpSequences,
      lead: leads,
    })
    .from(leadSequences)
    .innerJoin(followUpSequences, eq(leadSequences.sequenceId, followUpSequences.id))
    .innerJoin(leads, eq(leadSequences.leadId, leads.id))
    .where(
      and(
        eq(leadSequences.status, "active"),
        lte(leadSequences.nextRunAt, new Date())
      )
    );
}

export async function advanceLeadSequence(id: string, nextStep: number, totalSteps: number, nextDelayMinutes?: number) {
  if (nextStep >= totalSteps) {
    const [updated] = await db
      .update(leadSequences)
      .set({ status: "completed", completedAt: new Date(), currentStep: nextStep })
      .where(eq(leadSequences.id, id))
      .returning();
    return updated;
  }
  const nextRunAt = nextDelayMinutes ? new Date(Date.now() + nextDelayMinutes * 60 * 1000) : null;
  const [updated] = await db
    .update(leadSequences)
    .set({ currentStep: nextStep, nextRunAt })
    .where(eq(leadSequences.id, id))
    .returning();
  return updated;
}

export async function cancelLeadSequences(leadId: string) {
  await db
    .update(leadSequences)
    .set({ status: "cancelled", completedAt: new Date() })
    .where(and(eq(leadSequences.leadId, leadId), eq(leadSequences.status, "active")));
}

export async function getLeadNotes(leadId: string) {
  return db
    .select({
      id: leadNotes.id,
      content: leadNotes.content,
      createdAt: leadNotes.createdAt,
      userId: leadNotes.userId,
      userName: users.name,
    })
    .from(leadNotes)
    .leftJoin(users, eq(leadNotes.userId, users.id))
    .where(eq(leadNotes.leadId, leadId))
    .orderBy(asc(leadNotes.createdAt));
}

export async function createLeadNote(data: { leadId: string; brokerageId: string; userId: string; content: string }) {
  const [note] = await db.insert(leadNotes).values(data).returning();
  return note;
}

export async function getOutboundWebhooks(brokerageId: string) {
  return db
    .select()
    .from(outboundWebhooks)
    .where(eq(outboundWebhooks.brokerageId, brokerageId))
    .orderBy(desc(outboundWebhooks.createdAt));
}

export async function createOutboundWebhook(data: {
  brokerageId: string;
  url: string;
  events: string[];
  secret?: string;
}) {
  const [wh] = await db.insert(outboundWebhooks).values(data).returning();
  return wh;
}

export async function updateOutboundWebhook(id: string, data: {
  url?: string;
  events?: string[];
  isActive?: boolean;
}) {
  const [updated] = await db
    .update(outboundWebhooks)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(outboundWebhooks.id, id))
    .returning();
  return updated ?? null;
}

export async function deleteOutboundWebhook(id: string) {
  const [deleted] = await db.delete(outboundWebhooks).where(eq(outboundWebhooks.id, id)).returning();
  return deleted ?? null;
}

export async function getActiveWebhooksForEvent(brokerageId: string, eventType: string) {
  const all = await db
    .select()
    .from(outboundWebhooks)
    .where(and(eq(outboundWebhooks.brokerageId, brokerageId), eq(outboundWebhooks.isActive, true)));
  return all.filter((wh) => (wh.events as string[]).includes(eventType));
}

export async function logWebhookDelivery(data: {
  webhookId: string;
  eventType: string;
  payload: Record<string, unknown>;
  statusCode?: number;
  response?: string;
}) {
  const [delivery] = await db.insert(webhookDeliveries).values(data).returning();
  return delivery;
}

export async function getSpeedToLeadStats(brokerageId: string) {
  const result = await db.execute(sql`
    WITH first_responses AS (
      SELECT
        l.id as lead_id,
        l.created_at as lead_created,
        MIN(m.created_at) as first_response
      FROM leads l
      INNER JOIN messages m ON m.lead_id = l.id AND m.direction = 'outbound'
      WHERE l.brokerage_id = ${brokerageId}
        AND l.created_at > NOW() - INTERVAL '30 days'
      GROUP BY l.id, l.created_at
    )
    SELECT
      AVG(EXTRACT(EPOCH FROM (first_response - lead_created))) as avg_seconds,
      PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_response - lead_created))) as median_seconds,
      COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_response - lead_created)) < 60) as under_1m,
      COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_response - lead_created)) BETWEEN 60 AND 300) as between_1_5m,
      COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_response - lead_created)) BETWEEN 300 AND 900) as between_5_15m,
      COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_response - lead_created)) BETWEEN 900 AND 3600) as between_15_60m,
      COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_response - lead_created)) > 3600) as over_1h,
      COUNT(*) as total
    FROM first_responses
  `);
  const row = (result as unknown as { rows: Record<string, unknown>[] }).rows?.[0] ?? {};
  return {
    avgSeconds: Number(row.avg_seconds ?? 0),
    medianSeconds: Number(row.median_seconds ?? 0),
    distribution: {
      under1m: Number(row.under_1m ?? 0),
      between1_5m: Number(row.between_1_5m ?? 0),
      between5_15m: Number(row.between_5_15m ?? 0),
      between15_60m: Number(row.between_15_60m ?? 0),
      over1h: Number(row.over_1h ?? 0),
    },
    total: Number(row.total ?? 0),
  };
}

export async function getLeadSourceStats(brokerageId: string) {
  const result = await db.execute(sql`
    SELECT
      COALESCE(source, 'unknown') as source,
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE status IN ('qualified', 'converted')) as qualified,
      COUNT(*) FILTER (WHERE status = 'converted') as converted,
      ROUND(AVG(ai_score)::numeric, 0) as avg_score
    FROM leads
    WHERE brokerage_id = ${brokerageId}
      AND created_at > NOW() - INTERVAL '30 days'
    GROUP BY COALESCE(source, 'unknown')
    ORDER BY COUNT(*) DESC
  `);
  return ((result as unknown as { rows: Record<string, unknown>[] }).rows ?? []).map((row) => ({
    source: String(row.source ?? "unknown"),
    total: Number(row.total ?? 0),
    qualified: Number(row.qualified ?? 0),
    converted: Number(row.converted ?? 0),
    conversionRate: Number(row.total) > 0 ? Math.round((Number(row.converted) / Number(row.total)) * 100) : 0,
    avgScore: Number(row.avg_score ?? 0),
  }));
}

export async function getPerformanceData(
  brokerageId: string,
  startDate: Date,
  endDate: Date
) {
  const result = await db.execute(sql`
    WITH date_leads AS (
      SELECT * FROM leads
      WHERE brokerage_id = ${brokerageId}
        AND created_at >= ${startDate}
        AND created_at < ${endDate}
    ),
    first_ai AS (
      SELECT
        m.lead_id,
        MIN(m.created_at) AS first_ai_at
      FROM messages m
      INNER JOIN date_leads dl ON dl.id = m.lead_id
      WHERE m.direction = 'outbound' AND m.is_ai_generated = true
      GROUP BY m.lead_id
    ),
    first_reply AS (
      SELECT
        m.lead_id,
        MIN(m.created_at) AS first_reply_at
      FROM messages m
      INNER JOIN first_ai fa ON fa.lead_id = m.lead_id
      WHERE m.direction = 'inbound' AND m.created_at > fa.first_ai_at
      GROUP BY m.lead_id
    ),
    first_human_msg AS (
      SELECT
        m.lead_id,
        MIN(m.created_at) AS first_human_at
      FROM messages m
      INNER JOIN date_leads dl ON dl.id = m.lead_id
      WHERE m.direction = 'outbound' AND m.is_ai_generated = false
      GROUP BY m.lead_id
    ),
    kpis AS (
      SELECT
        COUNT(*)::int AS total_leads,
        COUNT(*) FILTER (WHERE dl.status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed'))::int AS qualified_leads,
        COUNT(fr.lead_id)::int AS replied_leads,
        COUNT(*) FILTER (WHERE dl.status = 'assigned' AND dl.auto_assigned = true)::int AS auto_assigned_count,
        COUNT(*) FILTER (WHERE dl.status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed'))::int AS qualified_total,
        COUNT(*) FILTER (WHERE dl.status = 'new')::int AS new_count,
        COUNT(*) FILTER (WHERE dl.status = 'contacted')::int AS contacted_count,
        COUNT(*) FILTER (WHERE dl.status = 'assigned')::int AS assigned_count,
        COUNT(*) FILTER (WHERE dl.status = 'dead')::int AS dead_count,
        COUNT(*) FILTER (WHERE dl.status = 'needs_action')::int AS needs_action_count,
        COUNT(fa.lead_id)::int AS ai_contacted_count,
        COUNT(*) FILTER (WHERE dl.status = 'appointment' OR dl.appointment_booked_at IS NOT NULL)::int AS appointment_count,
        COUNT(*) FILTER (WHERE dl.status = 'closed' OR dl.closed_won_at IS NOT NULL)::int AS closed_count,
        COUNT(*) FILTER (WHERE dl.status = 'handed_off')::int AS handed_off_count,
        COUNT(*) FILTER (
          WHERE dl.status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed', 'handed_off')
            AND fa.lead_id IS NOT NULL
            AND fhm.lead_id IS NULL
        )::int AS ai_qualified_no_human,
        COUNT(*) FILTER (
          WHERE dl.status IN ('appointment', 'closed', 'converted')
            AND fa.lead_id IS NOT NULL
        )::int AS ai_influenced_pipeline
      FROM date_leads dl
      LEFT JOIN first_ai fa ON fa.lead_id = dl.id
      LEFT JOIN first_reply fr ON fr.lead_id = dl.id
      LEFT JOIN first_human_msg fhm ON fhm.lead_id = dl.id
    ),
    median_resp AS (
      SELECT
        PERCENTILE_CONT(0.5) WITHIN GROUP (
          ORDER BY EXTRACT(EPOCH FROM (fa.first_ai_at - dl.created_at))
        ) AS median_seconds
      FROM date_leads dl
      INNER JOIN first_ai fa ON fa.lead_id = dl.id
    ),
    by_day AS (
      SELECT
        date_trunc('day', created_at)::date::text AS date,
        COUNT(*)::int AS count
      FROM date_leads
      GROUP BY date_trunc('day', created_at)
      ORDER BY date_trunc('day', created_at)
    ),
    by_source AS (
      SELECT
        COALESCE(source, 'unknown') AS source,
        COUNT(*)::int AS count,
        COUNT(*) FILTER (WHERE status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed'))::int AS qualified
      FROM date_leads
      GROUP BY COALESCE(source, 'unknown')
      ORDER BY COUNT(*) DESC
    ),
    avg_qual_time AS (
      SELECT
        AVG(
          COALESCE(
            NULLIF(dl.metadata->>'timeToQualificationMinutes', '')::numeric,
            EXTRACT(EPOCH FROM (COALESCE(dl.assigned_at, dl.updated_at) - dl.created_at)) / 60.0
          )
        ) AS avg_minutes
      FROM date_leads dl
      WHERE dl.status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed')
        AND dl.created_at IS NOT NULL
    ),
    agent_stats AS (
      SELECT
        u.id AS agent_id,
        u.name AS agent_name,
        u.email AS agent_email,
        COUNT(dl.id)::int AS assigned_leads,
        COUNT(dl.id) FILTER (WHERE dl.status IN ('qualified', 'assigned', 'converted', 'appointment', 'closed'))::int AS qualified_leads,
        COUNT(dl.id) FILTER (WHERE dl.status IN ('closed', 'converted'))::int AS closed_leads,
        COUNT(dl.id) FILTER (
          WHERE dl.assigned_at IS NOT NULL
            AND dl.assigned_at < NOW() - INTERVAL '15 minutes'
            AND NOT EXISTS (
              SELECT 1 FROM messages m
              WHERE m.lead_id = dl.id
                AND m.direction = 'outbound'
                AND m.is_ai_generated = false
                AND m.created_at > dl.assigned_at
            )
        )::int AS stale_leads,
        AVG(
          CASE WHEN fhm.first_human_at IS NOT NULL AND dl.assigned_at IS NOT NULL
          THEN EXTRACT(EPOCH FROM (fhm.first_human_at - dl.assigned_at))
          ELSE NULL END
        )::numeric AS avg_response_seconds
      FROM users u
      LEFT JOIN date_leads dl ON dl.assigned_agent_id = u.id
      LEFT JOIN first_human_msg fhm ON fhm.lead_id = dl.id
      WHERE u.brokerage_id = ${brokerageId}
        AND u.is_active = true
        AND u.role != 'owner'
      GROUP BY u.id, u.name, u.email
      ORDER BY COUNT(dl.id) DESC
    )
    SELECT
      json_build_object(
        'totalLeads', (SELECT total_leads FROM kpis),
        'qualifiedLeads', (SELECT qualified_leads FROM kpis),
        'repliedLeads', (SELECT replied_leads FROM kpis),
        'autoAssignedCount', (SELECT auto_assigned_count FROM kpis),
        'qualifiedTotal', (SELECT qualified_total FROM kpis),
        'newCount', (SELECT new_count FROM kpis),
        'contactedCount', (SELECT contacted_count FROM kpis),
        'assignedCount', (SELECT assigned_count FROM kpis),
        'deadCount', (SELECT dead_count FROM kpis),
        'needsActionCount', (SELECT needs_action_count FROM kpis),
        'aiContactedCount', (SELECT ai_contacted_count FROM kpis),
        'appointmentCount', (SELECT appointment_count FROM kpis),
        'closedCount', (SELECT closed_count FROM kpis),
        'handedOffCount', (SELECT handed_off_count FROM kpis),
        'aiQualifiedNoHuman', (SELECT ai_qualified_no_human FROM kpis),
        'aiInfluencedPipeline', (SELECT ai_influenced_pipeline FROM kpis),
        'medianResponseSeconds', (SELECT COALESCE(median_seconds, 0) FROM median_resp),
        'avgTimeToQualificationMinutes', (SELECT COALESCE(ROUND(avg_minutes::numeric, 1), 0) FROM avg_qual_time),
        'byDay', (SELECT COALESCE(json_agg(json_build_object('date', date, 'count', count)), '[]'::json) FROM by_day),
        'bySource', (SELECT COALESCE(json_agg(json_build_object('source', source, 'count', count, 'qualified', qualified)), '[]'::json) FROM by_source),
        'agentStats', (SELECT COALESCE(json_agg(json_build_object(
          'agentId', agent_id,
          'agentName', agent_name,
          'agentEmail', agent_email,
          'assignedLeads', assigned_leads,
          'qualifiedLeads', qualified_leads,
          'closedLeads', closed_leads,
          'staleLeads', stale_leads,
          'avgResponseSeconds', avg_response_seconds
        )), '[]'::json) FROM agent_stats)
      ) AS data
  `);

  const row = (result as unknown as { rows: { data: unknown }[] }).rows?.[0];
  const data = (row?.data ?? {}) as Record<string, unknown>;

  const totalLeads = Number(data.totalLeads ?? 0);
  const qualifiedLeads = Number(data.qualifiedLeads ?? 0);
  const repliedLeads = Number(data.repliedLeads ?? 0);
  const autoAssignedCount = Number(data.autoAssignedCount ?? 0);
  const qualifiedTotal = Number(data.qualifiedTotal ?? 0);
  const medianResponseSeconds = Number(data.medianResponseSeconds ?? 0);
  const aiContactedCount = Number(data.aiContactedCount ?? 0);
  const aiQualifiedNoHuman = Number(data.aiQualifiedNoHuman ?? 0);
  const aiInfluencedPipeline = Number(data.aiInfluencedPipeline ?? 0);

  const avgTimeToQualificationMinutes = Number(data.avgTimeToQualificationMinutes ?? 0);

  const bySourceRaw = (data.bySource as { source: string; count: number; qualified: number }[]) ?? [];

  return {
    totalLeads,
    qualifiedLeads,
    medianResponseSeconds,
    avgTimeToQualificationMinutes,
    leadReplyRate: totalLeads > 0 ? Math.round((repliedLeads / totalLeads) * 100) : 0,
    autoAssignedPct: qualifiedTotal > 0 ? Math.round((autoAssignedCount / qualifiedTotal) * 100) : 0,
    aiQualificationRate: aiContactedCount > 0 ? Math.round((aiQualifiedNoHuman / aiContactedCount) * 100) : 0,
    aiInfluencedPipeline,
    funnel: {
      new: Number(data.newCount ?? 0),
      aiContacted: Number(data.aiContactedCount ?? 0),
      replied: repliedLeads,
      qualified: qualifiedLeads,
      assigned: Number(data.assignedCount ?? 0),
      handedOff: Number(data.handedOffCount ?? 0),
      appointment: Number(data.appointmentCount ?? 0),
      closed: Number(data.closedCount ?? 0),
      dead: Number(data.deadCount ?? 0),
    },
    byDay: (data.byDay as { date: string; count: number }[]) ?? [],
    bySource: bySourceRaw.map((s) => ({
      source: String(s.source),
      count: Number(s.count),
      qualified: Number(s.qualified),
      qualificationRate: Number(s.count) > 0 ? Math.round((Number(s.qualified) / Number(s.count)) * 100) : 0,
    })),
    agentStats: ((data.agentStats as Record<string, unknown>[]) ?? []).map((a) => ({
      agentId: String(a.agentId ?? ""),
      agentName: String(a.agentName ?? a.agentEmail ?? "Unknown"),
      assignedLeads: Number(a.assignedLeads ?? 0),
      qualifiedLeads: Number(a.qualifiedLeads ?? 0),
      closedLeads: Number(a.closedLeads ?? 0),
      staleLeads: Number(a.staleLeads ?? 0),
      avgResponseSeconds: Number(a.avgResponseSeconds ?? 0),
    })),
  };
}

export async function getStaleLeadsForReEngagement(brokerageId: string, days: number) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return db
    .select()
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        lte(leads.lastContactAt, cutoff),
        ne(leads.status, "converted"),
        ne(leads.status, "dead"),
        eq(leads.optedOut, false)
      )
    )
    .orderBy(asc(leads.lastContactAt))
    .limit(50);
}

export type OwnershipState = "ai_owned" | "human_owned" | "team_queue" | "closed";

export async function transitionOwnership(
  leadId: string,
  fromState: OwnershipState,
  toState: OwnershipState,
  actor: { userId: string; name: string },
  extras?: {
    conversationState?: string;
    conversationStateReason?: string;
    assignedAgentId?: string | null;
    notes?: string;
  }
) {
  return db.transaction(async (tx) => {
    const updateFields: Record<string, unknown> = {
      ownershipState: toState,
      ownershipChangedAt: new Date(),
      ownershipChangedBy: actor.userId,
      updatedAt: new Date(),
    };
    if (extras?.conversationState !== undefined) {
      updateFields.conversationState = extras.conversationState;
    }
    if (extras?.conversationStateReason !== undefined) {
      updateFields.conversationStateReason = extras.conversationStateReason;
    }
    if (extras?.assignedAgentId !== undefined) {
      updateFields.assignedAgentId = extras.assignedAgentId;
    }

    const [updated] = await tx
      .update(leads)
      .set(updateFields as typeof leads.$inferInsert)
      .where(and(eq(leads.id, leadId), eq(leads.ownershipState, fromState)))
      .returning();

    if (!updated) {
      throw new Error(`Ownership transition failed: lead ${leadId} is no longer in state '${fromState}'`);
    }

    await tx.insert(ownershipAuditLog).values({
      leadId,
      changedBy: actor.userId,
      changedByName: actor.name,
      fromState,
      toState,
      notes: extras?.notes ?? `${fromState} → ${toState} by ${actor.name}`,
    });

    return updated ?? null;
  });
}

export async function createOwnershipAuditEntry(data: {
  leadId: string;
  changedBy: string | null;
  changedByName: string | null;
  fromState: string;
  toState: string;
  notes?: string;
}) {
  const [entry] = await db
    .insert(ownershipAuditLog)
    .values({
      leadId: data.leadId,
      changedBy: data.changedBy,
      changedByName: data.changedByName,
      fromState: data.fromState,
      toState: data.toState,
      notes: data.notes ?? null,
    })
    .returning();
  return entry;
}

export async function getOwnershipHistory(leadId: string) {
  return db
    .select({
      id: ownershipAuditLog.id,
      fromState: ownershipAuditLog.fromState,
      toState: ownershipAuditLog.toState,
      changedByName: ownershipAuditLog.changedByName,
      notes: ownershipAuditLog.notes,
      createdAt: ownershipAuditLog.createdAt,
    })
    .from(ownershipAuditLog)
    .where(eq(ownershipAuditLog.leadId, leadId))
    .orderBy(desc(ownershipAuditLog.createdAt))
    .limit(50);
}

export async function getPlaybooksForBrokerage(brokerageId: string) {
  return db
    .select()
    .from(playbooks)
    .where(eq(playbooks.brokerageId, brokerageId))
    .orderBy(asc(playbooks.displayName));
}

export async function getPlaybookById(id: string) {
  const rows = await db.select().from(playbooks).where(eq(playbooks.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function createPlaybook(data: {
  brokerageId: string;
  sourceMatch: string;
  leadTypeMatch?: string | null;
  displayName: string;
  tone?: string;
  urgency?: "low" | "medium" | "high" | "critical";
  maxFollowUps?: number;
  qualificationFocus?: string[];
  ctaStyle?: "soft" | "balanced" | "direct";
  handoffThreshold?: number;
  isActive?: boolean;
  isDefault?: boolean;
}) {
  const [row] = await db
    .insert(playbooks)
    .values({
      brokerageId: data.brokerageId,
      sourceMatch: data.sourceMatch,
      leadTypeMatch: data.leadTypeMatch ?? null,
      displayName: data.displayName,
      tone: data.tone ?? "conversational",
      urgency: data.urgency ?? "medium",
      maxFollowUps: data.maxFollowUps ?? 4,
      qualificationFocus: data.qualificationFocus ?? [],
      ctaStyle: data.ctaStyle ?? "balanced",
      handoffThreshold: data.handoffThreshold ?? 60,
      isActive: data.isActive ?? true,
      isDefault: data.isDefault ?? false,
    })
    .returning();
  return row;
}

export async function updatePlaybook(
  id: string,
  data: Partial<{
    sourceMatch: string;
    leadTypeMatch: string | null;
    displayName: string;
    tone: string;
    urgency: "low" | "medium" | "high" | "critical";
    maxFollowUps: number;
    qualificationFocus: string[];
    ctaStyle: "soft" | "balanced" | "direct";
    handoffThreshold: number;
    isActive: boolean;
  }>
) {
  const [row] = await db
    .update(playbooks)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(playbooks.id, id))
    .returning();
  return row;
}

export async function deletePlaybook(id: string) {
  await db.delete(playbooks).where(eq(playbooks.id, id));
}

export async function matchPlaybookForLead(
  brokerageId: string,
  source: string | null | undefined,
  leadType: string | null | undefined,
): Promise<typeof playbooks.$inferSelect | null> {
  const allPlaybooks = await db
    .select()
    .from(playbooks)
    .where(and(eq(playbooks.brokerageId, brokerageId), eq(playbooks.isActive, true)));

  if (allPlaybooks.length === 0) return null;

  const normalizedSource = (source ?? "").toLowerCase().trim();
  const normalizedType = (leadType ?? "").toLowerCase().trim();

  let best: typeof playbooks.$inferSelect | null = null;
  let bestScore = -1;

  for (const pb of allPlaybooks) {
    let score = 0;
    const pbSource = pb.sourceMatch.toLowerCase().trim();
    const pbType = (pb.leadTypeMatch ?? "").toLowerCase().trim();

    if (pbSource === "*" || pbSource === "default") {
      score += 1;
    } else if (normalizedSource && pbSource && (normalizedSource.includes(pbSource) || pbSource.includes(normalizedSource))) {
      score += 10;
    } else {
      continue;
    }

    if (pbType && normalizedType) {
      if (normalizedType.includes(pbType) || pbType.includes(normalizedType)) {
        score += 5;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = pb;
    }
  }

  return best;
}

export async function seedDefaultPlaybooks(brokerageId: string) {
  const existing = await db
    .select({ id: playbooks.id })
    .from(playbooks)
    .where(eq(playbooks.brokerageId, brokerageId))
    .limit(1);

  if (existing.length > 0) return;

  const defaults = [
    {
      sourceMatch: "zillow",
      displayName: "Zillow Leads",
      tone: "direct",
      urgency: "high" as const,
      maxFollowUps: 5,
      qualificationFocus: ["timeline", "financing", "budget"],
      ctaStyle: "direct" as const,
      handoffThreshold: 55,
    },
    {
      sourceMatch: "facebook",
      displayName: "Facebook Leads",
      tone: "conversational",
      urgency: "medium" as const,
      maxFollowUps: 6,
      qualificationFocus: ["intent", "location", "timeline"],
      ctaStyle: "soft" as const,
      handoffThreshold: 60,
    },
    {
      sourceMatch: "website",
      displayName: "Website Leads",
      tone: "conversational",
      urgency: "medium" as const,
      maxFollowUps: 4,
      qualificationFocus: ["intent", "location", "budget"],
      ctaStyle: "balanced" as const,
      handoffThreshold: 60,
    },
    {
      sourceMatch: "yard_sign",
      displayName: "Yard Sign Leads",
      tone: "concierge",
      urgency: "high" as const,
      maxFollowUps: 3,
      qualificationFocus: ["location", "timeline", "financing"],
      ctaStyle: "direct" as const,
      handoffThreshold: 50,
    },
    {
      sourceMatch: "*",
      leadTypeMatch: "seller",
      displayName: "Seller Leads",
      tone: "concierge",
      urgency: "high" as const,
      maxFollowUps: 4,
      qualificationFocus: ["property_address", "listing_timeline", "motivation"],
      ctaStyle: "balanced" as const,
      handoffThreshold: 55,
    },
    {
      sourceMatch: "*",
      leadTypeMatch: "renter",
      displayName: "Renter Leads",
      tone: "direct",
      urgency: "low" as const,
      maxFollowUps: 3,
      qualificationFocus: ["location", "budget", "timeline"],
      ctaStyle: "soft" as const,
      handoffThreshold: 70,
    },
  ];

  for (const d of defaults) {
    await createPlaybook({
      brokerageId,
      sourceMatch: d.sourceMatch,
      leadTypeMatch: d.leadTypeMatch ?? null,
      displayName: d.displayName,
      tone: d.tone,
      urgency: d.urgency,
      maxFollowUps: d.maxFollowUps,
      qualificationFocus: d.qualificationFocus,
      ctaStyle: d.ctaStyle,
      handoffThreshold: d.handoffThreshold,
      isDefault: true,
    });
  }
}
