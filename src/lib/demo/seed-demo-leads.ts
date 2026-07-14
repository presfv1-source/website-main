/**
 * Demo data seeder — Task #147.
 *
 * Populates a brokerage with 6 fully-formed sample leads spanning every
 * stage of the funnel (new → qualifying → qualified → committed → overdue
 * post-commit → opted-out) so owners can run sales demos without firing
 * real Twilio SMS or any AI provider. All rows are written directly to
 * the DB with pre-written message bodies — `processInboundSms`, the
 * outbound SMS gate, Twilio, and OpenAI/Anthropic are intentionally
 * bypassed.
 *
 * Phone range: `+15550001001`–`+15550001006` (NANP 555-0001-XXX is in
 * the IANA-reserved fictitious block, guaranteed to never route to a
 * real subscriber). The leading prefix `+15550001` is the deletion key
 * for `clearDemoLeads` — anything in this brokerage with that prefix is
 * considered demo data.
 *
 * Every demo lead is marked with `isTest = true` AND
 * `metadata.isDemo = true`. The `isDemo` discriminator lets dashboard
 * counters include demo rows while still excluding simulator test rows
 * (which are `isTest = true` but have `metadata.testLead = true`).
 */

import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  agentTasks,
  inAppNotifications,
  leadEvents,
  leadNotes,
  leadSequences,
  leads,
  messages,
  notificationLogs,
  ownershipAuditLog,
  overrideLogs,
  smsQueue,
  users,
} from "@/lib/db/schema";
import { generateLeadShortId } from "@/lib/lead-short-id";

export const DEMO_PHONE_PREFIX = "+15550001";

const DEMO_PHONES = {
  marcus: "+15550001001",
  jennifer: "+15550001002",
  david: "+15550001003",
  rachel: "+15550001004",
  brian: "+15550001005",
  sandra: "+15550001006",
} as const;

function minutesAgo(m: number): Date {
  return new Date(Date.now() - m * 60_000);
}
function hoursAgo(h: number, m = 0): Date {
  return new Date(Date.now() - h * 3_600_000 - m * 60_000);
}
function tomorrowAt(hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

const DEMO_META_BASE = { isDemo: true, demoSeed: "v1" } as const;

interface SeedResult {
  inserted: number;
  skipped: number;
  leadIds: string[];
}

interface MessageSpec {
  direction: "inbound" | "outbound";
  body: string;
  isAi: boolean;
  offsetMin: number; // minutes after lead.createdAt
  status?: string;
}

interface LeadSpec {
  phone: string;
  name: string;
  email?: string;
  source: string;
  sourceDetail?: string;
  status:
    | "new"
    | "qualifying"
    | "qualified"
    | "committed"
    | "needs_action"
    | "do_not_contact";
  ownershipState: "ai_owned" | "human_owned" | "team_queue" | "closed";
  conversationState: string;
  needsActionReason?: string | null;
  budget?: string;
  timeline?: string;
  propertyInterest?: string;
  aiScore?: number;
  aiSummary?: string;
  qualificationPct?: number;
  qualificationSummary?: string[];
  optedOut?: boolean;
  consentStatus?: string;
  createdMinutesAgo: number;
  messages: MessageSpec[];
  agentTask?: {
    taskType: "callback" | "consult";
    commitmentDetail: string;
    commitmentType?: string;
    deadlineAt: Date;
    status: "pending" | "overdue";
    assigned: boolean;
  };
}

function buildSpecs(): LeadSpec[] {
  return [
    {
      phone: DEMO_PHONES.marcus,
      name: "Marcus Webb",
      email: "marcus.webb@example.com",
      source: "zillow",
      sourceDetail: "Zillow inquiry — 4BR Spring Branch",
      status: "new",
      ownershipState: "ai_owned",
      conversationState: "ai_conversing",
      aiScore: 35,
      consentStatus: "express",
      createdMinutesAgo: 6,
      messages: [],
    },
    {
      phone: DEMO_PHONES.jennifer,
      name: "Jennifer Torres",
      email: "jen.torres@example.com",
      source: "follow_up_boss",
      sourceDetail: "Follow Up Boss — Houston Heights buyer",
      status: "qualifying",
      ownershipState: "ai_owned",
      conversationState: "ai_conversing",
      budget: "$450K-$550K",
      timeline: "2-3 months",
      propertyInterest: "Single family in Houston Heights, 3BR+",
      aiScore: 62,
      aiSummary:
        "Buyer in Houston Heights, $450K-$550K, 2-3 month timeline. Pre-approval pending.",
      qualificationPct: 60,
      qualificationSummary: [
        "Budget: $450K-$550K",
        "Area: Houston Heights",
        "Timeline: 2-3 months",
      ],
      consentStatus: "express",
      createdMinutesAgo: 42,
      messages: [
        {
          direction: "outbound",
          body: "Hi Jennifer, this is Avery with the team — saw your inquiry on Houston Heights. Are you looking to buy in the next few months?",
          isAi: true,
          offsetMin: 0,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Yes, hopefully in the next 2-3 months. Budget is around 450-550k.",
          isAi: false,
          offsetMin: 4,
        },
        {
          direction: "outbound",
          body: "Got it — Houston Heights, $450-550K, 2-3 months. Are you pre-approved with a lender yet, and any specific streets or schools you’re focused on?",
          isAi: true,
          offsetMin: 6,
          status: "delivered",
        },
      ],
    },
    {
      phone: DEMO_PHONES.david,
      name: "David Kim",
      email: "david.kim@example.com",
      source: "website",
      sourceDetail: "Website — Sugar Land seller form",
      status: "qualified",
      ownershipState: "ai_owned",
      conversationState: "ai_conversing",
      budget: "List price ~$720K",
      timeline: "60 days",
      propertyInterest: "Selling 4BR/3BA in Sugar Land, ~$720K target",
      aiScore: 88,
      aiSummary:
        "Strong seller — 4BR Sugar Land, target ~$720K, 60-day timeline, motivated by job relocation to Dallas.",
      qualificationPct: 100,
      qualificationSummary: [
        "Selling 4BR/3BA in Sugar Land",
        "Target list price ~$720K",
        "Timeline: 60 days",
        "Motivation: job relocation to Dallas",
      ],
      consentStatus: "express",
      createdMinutesAgo: 60 * 26,
      messages: [
        {
          direction: "outbound",
          body: "Hi David, thanks for reaching out about selling your Sugar Land home. Mind if I ask a few quick questions to get you matched with the right agent?",
          isAi: true,
          offsetMin: 0,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Sure. 4 bed 3 bath in Sugar Land. Need to sell in about 2 months — relocating to Dallas for work.",
          isAi: false,
          offsetMin: 5,
        },
        {
          direction: "outbound",
          body: "Got it. Any sense of what you’d like to list it at, and have you done any updates in the last 5 years?",
          isAi: true,
          offsetMin: 7,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Probably around 720. Renovated kitchen and primary bath in 2022, new roof last year.",
          isAi: false,
          offsetMin: 14,
        },
        {
          direction: "outbound",
          body: "Perfect — that’s exactly what we needed. I’m getting one of our Sugar Land specialists to reach out today to walk through pricing and timing.",
          isAi: true,
          offsetMin: 16,
          status: "delivered",
        },
      ],
    },
    {
      phone: DEMO_PHONES.rachel,
      name: "Rachel Santos",
      email: "rachel.santos@example.com",
      source: "zillow",
      sourceDetail: "Zillow — Cypress 3BR buyer",
      status: "committed",
      ownershipState: "human_owned",
      conversationState: "committed",
      budget: "$380K-$440K",
      timeline: "30-60 days",
      propertyInterest: "3BR in Cypress, fenced yard preferred",
      aiScore: 81,
      aiSummary:
        "Buyer in Cypress, $380-440K, 30-60 day timeline. Committed to call tomorrow at 11am.",
      qualificationPct: 90,
      qualificationSummary: [
        "Budget: $380K-$440K",
        "Area: Cypress, TX",
        "Timeline: 30-60 days",
        "Pre-approved with Rocket Mortgage",
      ],
      consentStatus: "express",
      createdMinutesAgo: 60 * 5,
      messages: [
        {
          direction: "outbound",
          body: "Hi Rachel, saw you were looking at Cypress on Zillow — are you actively shopping?",
          isAi: true,
          offsetMin: 0,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Yes! Looking for a 3BR in Cypress, around 400k.",
          isAi: false,
          offsetMin: 3,
        },
        {
          direction: "outbound",
          body: "Nice — what’s your timeline and are you pre-approved?",
          isAi: true,
          offsetMin: 4,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Pre-approved with Rocket. Want to be in something in the next 30-60 days.",
          isAi: false,
          offsetMin: 12,
        },
        {
          direction: "outbound",
          body: "Great — I can set you up with one of our Cypress agents. Are you free for a quick 15-min call tomorrow at 11am or 2pm?",
          isAi: true,
          offsetMin: 14,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "11am works.",
          isAi: false,
          offsetMin: 22,
        },
        {
          direction: "outbound",
          body: "Perfect — you're all set, one of our agents will call you tomorrow at 11am.",
          isAi: true,
          offsetMin: 23,
          status: "delivered",
        },
      ],
      agentTask: {
        taskType: "callback",
        commitmentDetail: "Call Rachel tomorrow at 11:00 AM",
        commitmentType: "call",
        deadlineAt: tomorrowAt(11),
        status: "pending",
        assigned: true,
      },
    },
    {
      phone: DEMO_PHONES.brian,
      name: "Brian Foster",
      email: "brian.foster@example.com",
      source: "follow_up_boss",
      sourceDetail: "Follow Up Boss — Katy buyer",
      status: "committed",
      ownershipState: "human_owned",
      conversationState: "committed",
      needsActionReason: "no_agent_response",
      budget: "$525K-$625K",
      timeline: "ASAP",
      propertyInterest: "4BR in Katy, near Cinco Ranch schools",
      aiScore: 84,
      aiSummary:
        "Buyer in Katy, $525-625K, ASAP. Committed to a 30-min discovery call 2h ago — agent has not responded.",
      qualificationPct: 95,
      qualificationSummary: [
        "Budget: $525K-$625K",
        "Area: Katy / Cinco Ranch",
        "Timeline: ASAP",
        "Cash + financing combo, 20% down",
      ],
      consentStatus: "express",
      createdMinutesAgo: 60 * 8,
      messages: [
        {
          direction: "outbound",
          body: "Hi Brian, this is Avery — saw your Katy inquiry. Mind if I ask a few quick questions?",
          isAi: true,
          offsetMin: 0,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Go for it. Looking near Cinco Ranch, 4BR.",
          isAi: false,
          offsetMin: 2,
        },
        {
          direction: "outbound",
          body: "What’s your budget and how soon are you looking to move?",
          isAi: true,
          offsetMin: 3,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "525-625k, ASAP. Already sold our place in Sugar Land.",
          isAi: false,
          offsetMin: 10,
        },
        {
          direction: "outbound",
          body: "Got it. I can get you on the phone with our Katy agent today — does a 30-min call in the next 2 hours work?",
          isAi: true,
          offsetMin: 12,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "Yes, lock it in.",
          isAi: false,
          offsetMin: 18,
        },
        {
          direction: "outbound",
          body: "Done — you’ll hear from your agent within the next 2 hours.",
          isAi: true,
          offsetMin: 19,
          status: "delivered",
        },
      ],
      agentTask: {
        taskType: "callback",
        commitmentDetail: "30-min discovery call (committed 2h ago)",
        commitmentType: "call",
        deadlineAt: hoursAgo(2),
        status: "overdue",
        assigned: true,
      },
    },
    {
      phone: DEMO_PHONES.sandra,
      name: "Sandra Lee",
      email: "sandra.lee@example.com",
      source: "website",
      sourceDetail: "Website — general inquiry",
      status: "do_not_contact",
      ownershipState: "closed",
      conversationState: "opted_out",
      optedOut: true,
      consentStatus: "revoked",
      aiScore: 20,
      createdMinutesAgo: 60 * 3,
      messages: [
        {
          direction: "outbound",
          body: "Hi Sandra, this is Avery — thanks for reaching out. What are you looking for?",
          isAi: true,
          offsetMin: 0,
          status: "delivered",
        },
        {
          direction: "inbound",
          body: "STOP",
          isAi: false,
          offsetMin: 4,
        },
      ],
    },
  ];
}

/**
 * Insert (or skip if already present) the 6 demo leads for the brokerage.
 * Idempotent: re-running will skip leads whose phone already exists for
 * this brokerage.
 */
export async function seedDemoLeads(brokerageId: string): Promise<SeedResult> {
  const specs = buildSpecs();
  const result: SeedResult = { inserted: 0, skipped: 0, leadIds: [] };

  // Resolve first active agent in the brokerage for the assigned tasks.
  const activeAgent = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.brokerageId, brokerageId),
        eq(users.role, "agent"),
        eq(users.isActive, true),
      ),
    )
    .orderBy(users.createdAt)
    .limit(1);
  const agentId = activeAgent[0]?.id ?? null;

  await db.transaction(async (tx) => {
    for (const spec of specs) {
      const existing = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            eq(leads.phone, spec.phone),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        result.skipped += 1;
        result.leadIds.push(existing[0].id);
        continue;
      }

      const createdAt = minutesAgo(spec.createdMinutesAgo);
      const lastContactAt =
        spec.messages.length > 0
          ? new Date(
              createdAt.getTime() +
                spec.messages[spec.messages.length - 1].offsetMin * 60_000,
            )
          : null;

      const assignedAgentId =
        spec.agentTask?.assigned && agentId ? agentId : null;
      const inserted = await tx
        .insert(leads)
        .values({
          brokerageId,
          phone: spec.phone,
          shortId: generateLeadShortId(),
          name: spec.name,
          email: spec.email ?? null,
          source: spec.source,
          sourceDetail: spec.sourceDetail ?? null,
          status: spec.status,
          needsActionReason: spec.needsActionReason ?? null,
          assignedAgentId,
          assignedAt: assignedAgentId ? createdAt : null,
          autoAssigned: assignedAgentId ? true : null,
          aiScore: spec.aiScore ?? null,
          aiSummary: spec.aiSummary ?? null,
          propertyInterest: spec.propertyInterest ?? null,
          budget: spec.budget ?? null,
          timeline: spec.timeline ?? null,
          optedOut: spec.optedOut ?? false,
          optedOutAt: spec.optedOut ? lastContactAt ?? createdAt : null,
          conversationState: spec.conversationState,
          ownershipState: spec.ownershipState,
          ownershipChangedAt:
            spec.ownershipState === "human_owned" ? createdAt : null,
          consentedAt: spec.consentStatus === "express" ? createdAt : null,
          consentStatus: spec.consentStatus ?? "unknown",
          consentSource: "demo_seed",
          qualificationPct: spec.qualificationPct ?? null,
          qualificationSummary: spec.qualificationSummary ?? null,
          firstContactAt: spec.messages.length > 0 ? createdAt : null,
          lastContactAt,
          isTest: true,
          metadata: { ...DEMO_META_BASE },
          tags: ["demo"],
          createdAt,
          updatedAt: lastContactAt ?? createdAt,
        })
        .returning({ id: leads.id });

      const leadId = inserted[0].id;
      result.inserted += 1;
      result.leadIds.push(leadId);

      // Messages
      for (const m of spec.messages) {
        const ts = new Date(createdAt.getTime() + m.offsetMin * 60_000);
        await tx.insert(messages).values({
          leadId,
          brokerageId,
          direction: m.direction,
          body: m.body,
          fromNumber: m.direction === "outbound" ? null : spec.phone,
          toNumber: m.direction === "outbound" ? spec.phone : null,
          isAiGenerated: m.isAi,
          deliveryStatus: m.direction === "outbound" ? m.status ?? "delivered" : null,
          deliveryUpdatedAt: m.direction === "outbound" ? ts : null,
          metadata: { ...DEMO_META_BASE },
          createdAt: ts,
        });
      }

      // Lead events for the timeline
      await tx.insert(leadEvents).values({
        leadId,
        brokerageId,
        type: "lead.created",
        actor: "system",
        metadata: { ...DEMO_META_BASE, source: spec.source },
        createdAt,
      });

      // Agent task (committed paths)
      if (spec.agentTask) {
        const deadline = spec.agentTask.deadlineAt;
        await tx.insert(agentTasks).values({
          brokerageId,
          leadId,
          agentId: assignedAgentId,
          taskType: spec.agentTask.taskType,
          commitmentDetail: spec.agentTask.commitmentDetail,
          commitmentSource: "ai",
          commitmentType: spec.agentTask.commitmentType ?? null,
          deadline,
          status: spec.agentTask.status,
          createdAt: lastContactAt ?? createdAt,
          updatedAt: lastContactAt ?? createdAt,
        });

        await tx.insert(leadEvents).values({
          leadId,
          brokerageId,
          type: "commitment.accepted",
          actor: "ai",
          metadata: {
            ...DEMO_META_BASE,
            commitmentDetail: spec.agentTask.commitmentDetail,
          },
          createdAt: lastContactAt ?? createdAt,
        });
      }
    }
  });

  return result;
}

/**
 * Delete every demo lead (and its child rows) for the brokerage.
 * Scope is restricted to the demo phone prefix; real leads are never
 * touched.
 */
export async function clearDemoLeads(
  brokerageId: string,
): Promise<{ removed: number }> {
  const rows = await db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        like(leads.phone, `${DEMO_PHONE_PREFIX}%`),
      ),
    );
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return { removed: 0 };

  await db.transaction(async (tx) => {
    // Delete every table with an FK to leads.id (none of which currently
    // declare onDelete: cascade in schema.ts, so we must clean them
    // explicitly). Tables that also carry brokerageId are additionally
    // scoped by brokerageId as a defence against stray UUID collisions.
    await tx
      .delete(messages)
      .where(
        and(
          eq(messages.brokerageId, brokerageId),
          inArray(messages.leadId, ids),
        ),
      );
    await tx
      .delete(agentTasks)
      .where(
        and(
          eq(agentTasks.brokerageId, brokerageId),
          inArray(agentTasks.leadId, ids),
        ),
      );
    await tx
      .delete(leadEvents)
      .where(
        and(
          eq(leadEvents.brokerageId, brokerageId),
          inArray(leadEvents.leadId, ids),
        ),
      );
    await tx
      .delete(leadNotes)
      .where(
        and(
          eq(leadNotes.brokerageId, brokerageId),
          inArray(leadNotes.leadId, ids),
        ),
      );
    await tx
      .delete(leadSequences)
      .where(inArray(leadSequences.leadId, ids));
    await tx
      .delete(ownershipAuditLog)
      .where(inArray(ownershipAuditLog.leadId, ids));
    await tx
      .delete(overrideLogs)
      .where(
        and(
          eq(overrideLogs.brokerageId, brokerageId),
          inArray(overrideLogs.leadId, ids),
        ),
      );
    // smsQueue / notificationLogs / inAppNotifications all have a
    // *nullable* leadId FK — we must still delete any rows that point
    // at our demo leads or the final leads-delete will fail.
    await tx
      .delete(smsQueue)
      .where(
        and(
          eq(smsQueue.brokerageId, brokerageId),
          inArray(smsQueue.leadId, ids),
        ),
      );
    await tx
      .delete(notificationLogs)
      .where(inArray(notificationLogs.leadId, ids));
    await tx
      .delete(inAppNotifications)
      .where(inArray(inAppNotifications.leadId, ids));

    await tx
      .delete(leads)
      .where(
        and(
          eq(leads.brokerageId, brokerageId),
          inArray(leads.id, ids),
          // Belt-and-suspenders: only delete rows whose phone is in the
          // demo range. A lead row whose phone has been mutated since
          // seeding stays put.
          sql`${leads.phone} LIKE ${`${DEMO_PHONE_PREFIX}%`}`,
        ),
      );
  });

  return { removed: ids.length };
}
