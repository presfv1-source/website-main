/**
 * One-click Live Demo Simulator — Task #96.
 *
 * POST /api/owner/test-lead
 *   Seeds a fully-tagged "test" lead, drives the AI scheduling exchange end-to-end
 *   (inbound → AI offers two slots → "1" reply → ensureCommittedLeadAccountability
 *   creates a routed task), and returns a structured timeline of every step.
 *   Twilio is short-circuited because the lead phone is in the `+1500555…`
 *   sandbox range (see `isSimulatedDestination`).  Outbound rows are tagged
 *   `metadata.simulated=true` so they never affect Activity Pulse / Trust Center
 *   real-traffic signals.
 *
 * DELETE /api/owner/test-lead
 *   Cleans up all leads in the brokerage with `metadata.testLead=true`,
 *   along with their messages, agent_tasks, and lead_events rows.
 *
 * RBAC: owner OR broker (broker_pro+).  All actions are recorded in
 * `owner_audit_log`.
 */

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  agentTasks,
  brokerages,
  leadEvents,
  leadNotes,
  leads,
  messages,
  ownerAuditLog,
} from "@/lib/db/schema";
import { getSession, type Session } from "@/lib/auth";
import { processInboundSms } from "@/lib/pipeline";
import { isSimulatedDestination } from "@/lib/twilio";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { updateLead } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// E.164 NANP form: `+1` + area `500` + exchange `555` + 4-digit subscriber.
// MUST match `isSimulatedDestination` in src/lib/twilio.ts (regex
// `/^\+?1?500555\d{4}$/`). Length is 12 chars: `+1500555` (8) + 4 digits.
const TEST_LEAD_PHONE_PREFIX = "+1500555";
const REQUIRED_CONFIRM_TOKEN = "RUN_TEST_LEAD";
const SIMULATOR_PRO_PLANS = new Set(["pro", "enterprise"]);

/**
 * Live Demo Simulator gating (Task #96).
 *
 * The simulator can only be invoked by:
 *   - an owner of the brokerage, OR
 *   - a broker on a "pro" or "enterprise" plan.
 *
 * `broker_essential` brokerages are intentionally excluded — the simulator is
 * a Pro+ feature.  We deliberately don't rely on `requireRole("broker")`
 * because in this codebase `broker_essential`, `broker`, and `broker_pro` all
 * normalize to role=`broker`, so role alone cannot distinguish tiers; we gate
 * on plan instead.
 */
export function canRunSimulator(
  session: Pick<Session, "role"> | null | undefined,
  brokerage: { plan?: string | null } | null | undefined,
): boolean {
  if (!session?.role) return false;
  if (session.role === "owner") return true;
  if (session.role === "broker") {
    return SIMULATOR_PRO_PLANS.has(brokerage?.plan ?? "");
  }
  return false;
}

export function makeTestPhone(): string {
  const tail = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
  return `${TEST_LEAD_PHONE_PREFIX}${tail}`;
}

function makeTestSid(prefix = "SMSIM"): string {
  const rand = Math.random().toString(36).slice(2, 14).padEnd(12, "0");
  return `${prefix}${rand}`.toUpperCase().slice(0, 34);
}

function nextSlotDate(daysFromNow: number, hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function formatSlotLabel(d: Date): string {
  return d.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.brokerageId || !session?.userId) {
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }

  const brokerageId = session.brokerageId;
  const brokerage = await db.query.brokerages.findFirst({
    where: eq(brokerages.id, brokerageId),
  });
  if (!brokerage) {
    return Response.json(
      { success: false, error: { code: "NOT_FOUND", message: "Brokerage not found" } },
      { status: 404 },
    );
  }

  // RBAC: owner OR broker on pro/enterprise plan only.
  if (!canRunSimulator(session, brokerage)) {
    return Response.json(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Live Demo Simulator is available to owners and Pro+ brokerages.",
        },
      },
      { status: 403 },
    );
  }

  // Safety gate: require an explicit confirmation token from the caller.
  // This prevents the simulator from being triggered by an XHR without an
  // intentional, in-product user action — and forces any external script
  // calling this route to acknowledge the destructive seeding behavior.
  const body = (await request.json().catch(() => ({}))) as { confirm?: unknown };
  if (body?.confirm !== REQUIRED_CONFIRM_TOKEN) {
    return Response.json(
      {
        success: false,
        error: {
          code: "CONFIRM_REQUIRED",
          message:
            `Simulator requires explicit confirmation. POST { "confirm": "${REQUIRED_CONFIRM_TOKEN}" }.`,
        },
      },
      { status: 400 },
    );
  }

  if (!brokerage.twilioFromNumber) {
    return Response.json(
      {
        success: false,
        error: {
          code: "NO_TWILIO_NUMBER",
          message:
            "Assign a Twilio number to your brokerage before running the simulator (Settings → Profile).",
        },
      },
      { status: 412 },
    );
  }

  const phone = makeTestPhone();
  // Defense in depth: if the test phone generator ever produces a number that
  // isn't in the simulator sandbox range, refuse — Twilio short-circuiting
  // depends on this invariant and we will not seed simulated traffic against
  // a number that could route to a real device.
  if (!isSimulatedDestination(phone)) {
    return Response.json(
      {
        success: false,
        error: {
          code: "UNSAFE_PHONE",
          message: "Refused to seed simulator: generated phone is not in sandbox range.",
        },
      },
      { status: 500 },
    );
  }
  const startedAt = new Date();
  const timeline: Array<{ step: string; at: string; detail?: string }> = [];
  const slot1 = nextSlotDate(1, 14);
  const slot2 = nextSlotDate(2, 10);
  const proposedSlots = [
    { iso: slot1.toISOString(), label: formatSlotLabel(slot1) },
    { iso: slot2.toISOString(), label: formatSlotLabel(slot2) },
  ];

  // 1) Seed lead through unified ingest layer, then apply simulator-specific
  //    state (conversationState, proposedSlots) that cannot be expressed as
  //    NormalizedLeadInput. Using ingestLeadFromImport ensures the lead row
  //    goes through the canonical creation path (consent recording, timeline
  //    event, ingest_warnings, dedup) before we layer on simulation state.
  //
  //    isTest=true is set (Task #115) so every downstream query can filter on
  //    it without parsing JSON. metadata.testLead is kept for backward
  //    compatibility with older cleanup queries and audit log searches.
  const { leadId: seedLeadId } = await ingestLeadFromImport({
    brokerageId,
    phone,
    name: "Trust Center Test Lead",
    source: "trust_center_simulator",
    sourceDetail: "Synthetic lead created from Trust Center simulator",
    consentStatus: "explicit",
    consentSource: "trust_center_simulator",
    sendingPhoneNumber: brokerage.twilioFromNumber,
    area: "3-bed in test market",
    timeline: "1-2 weeks",
    budget: "$500k–$650k",
    phoneDedupScope: "global",
    triggerAi: false,
    isTest: true, // Task #115
  });

  // Apply simulator-specific state that is outside NormalizedLeadInput's scope.
  await updateLead(seedLeadId, {
    status: "qualifying",
    conversationState: "awaiting_commitment",
    aiSummary: "Synthetic lead seeded by Trust Center simulator.",
    tags: ["test-lead", "simulator"],
    metadata: {
      testLead: true,
      simulator: "trust_center",
      proposedSlots,
      proposedSlotsAt: startedAt.toISOString(),
    },
  });

  const [seedLead] = await db.select().from(leads).where(eq(leads.id, seedLeadId)).limit(1);
  if (!seedLead) {
    return Response.json(
      { success: false, error: { code: "SERVER_ERROR", message: "Failed to seed test lead" } },
      { status: 500 },
    );
  }

  timeline.push({
    step: "lead_seeded",
    at: new Date().toISOString(),
    detail: `Test lead ${seedLead.id} created in awaiting_commitment.`,
  });

  // 2) Seed the inbound + outbound message history that produced the slot offer.
  await db.insert(messages).values([
    {
      leadId: seedLead.id,
      brokerageId,
      direction: "inbound",
      body: "Hey — saw your listing on 4th. Still available?",
      fromNumber: phone,
      toNumber: brokerage.twilioFromNumber,
      twilioSid: makeTestSid("SMIN"),
      metadata: { simulated: true, testLead: true, step: "initial_inquiry" },
      createdAt: new Date(startedAt.getTime() - 60_000),
    },
    {
      leadId: seedLead.id,
      brokerageId,
      direction: "outbound",
      body:
        "Yes! Two times to chat with an agent — would " +
        proposedSlots[0].label +
        " work, or is " +
        proposedSlots[1].label +
        " better?",
      fromNumber: brokerage.twilioFromNumber,
      toNumber: phone,
      twilioSid: makeTestSid("SMOFF"),
      isAiGenerated: true,
      metadata: { simulated: true, testLead: true, step: "slot_offer", proposedSlots },
      createdAt: new Date(startedAt.getTime() - 30_000),
    },
  ]);
  timeline.push({
    step: "ai_offered_slots",
    at: new Date().toISOString(),
    detail: "Seeded inbound inquiry + outbound slot offer.",
  });

  // 3) Drive the inbound "1" reply through the real pipeline. Pipeline detects
  //    awaiting_commitment + slot regex, calls handleRescheduleSlotSelection,
  //    which calls ensureCommittedLeadAccountability — creates the routed task
  //    + lead_event "routed" and sends the confirmation SMS (Twilio
  //    short-circuited because the destination phone is +1500555…).
  let pipelineResult: { success: boolean; leadId?: string; brokerageId?: string; error?: string };
  try {
    pipelineResult = (await processInboundSms({
      From: phone,
      To: brokerage.twilioFromNumber,
      Body: "1",
      MessageSid: makeTestSid("SMINBOUND"),
    })) as typeof pipelineResult;
    timeline.push({
      step: "slot_selected",
      at: new Date().toISOString(),
      detail: `Pipeline result: ${pipelineResult.success ? "ok" : pipelineResult.error ?? "failed"}.`,
    });
  } catch (err) {
    pipelineResult = {
      success: false,
      error: err instanceof Error ? err.message : "Pipeline error",
    };
    timeline.push({
      step: "slot_selected_error",
      at: new Date().toISOString(),
      detail: pipelineResult.error,
    });
  }

  // 4) Belt-and-suspenders: stamp `metadata.testLead=true` on every message
  //    for this lead. `insertMessage` already auto-tags `metadata.simulated`
  //    at the send boundary (because the destination is in the +1500555…
  //    sandbox range), so this pass only adds `testLead` for downstream
  //    cleanup queries — without overwriting the simulated flag.
  await db.execute(sql`
    UPDATE messages
       SET metadata = jsonb_set(
         coalesce(metadata, '{}'::jsonb),
         '{testLead}', 'true'::jsonb, true
       )
     WHERE lead_id = ${seedLead.id}
  `);

  // 5) Reload the resulting lead + task so the UI can show what happened.
  const finalLead = await db.query.leads.findFirst({ where: eq(leads.id, seedLead.id) });
  const [resultingTask] = await db
    .select()
    .from(agentTasks)
    .where(eq(agentTasks.leadId, seedLead.id))
    .orderBy(sql`${agentTasks.createdAt} desc`)
    .limit(1);
  if (resultingTask) {
    timeline.push({
      step: "accountability_task_created",
      at: new Date().toISOString(),
      detail: `Task ${resultingTask.id} (${resultingTask.taskType}) for agent ${resultingTask.agentId ?? "unassigned"}, deadline ${resultingTask.deadline?.toISOString?.() ?? "n/a"}.`,
    });
  } else {
    timeline.push({
      step: "accountability_task_missing",
      at: new Date().toISOString(),
      detail: "No agent_task created — check routing & escalation policy.",
    });
  }

  // 6) Audit log.
  await db.insert(ownerAuditLog).values({
    actorUserId: session.userId,
    action: "trust_center.test_lead.create",
    brokerageId,
    metadata: {
      leadId: seedLead.id,
      phone,
      pipelineSuccess: pipelineResult.success,
      taskId: resultingTask?.id ?? null,
    },
  });

  return Response.json({
    success: true,
    data: {
      leadId: seedLead.id,
      phone,
      timeline,
      pipelineResult,
      lead: finalLead
        ? {
            id: finalLead.id,
            status: finalLead.status,
            conversationState: finalLead.conversationState,
            ownershipState: finalLead.ownershipState,
            assignedAgentId: finalLead.assignedAgentId,
          }
        : null,
      task: resultingTask
        ? {
            id: resultingTask.id,
            taskType: resultingTask.taskType,
            agentId: resultingTask.agentId,
            deadline: resultingTask.deadline,
            escalationAt: resultingTask.escalationAt,
            status: resultingTask.status,
          }
        : null,
    },
  });
}

export async function DELETE() {
  const session = await getSession();
  if (!session?.brokerageId || !session?.userId) {
    return Response.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 },
    );
  }
  // Destructive hard-delete of all test leads requires owner role exclusively.
  // broker Pro+ may run the simulator (POST) but must not be able to wipe records.
  if (session.role !== "owner") {
    return Response.json(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Test lead cleanup requires owner role.",
        },
      },
      { status: 403 },
    );
  }

  const brokerageId = session.brokerageId;

  // Task #115: query by the top-level isTest column (canonical) AND fall back
  // to metadata.testLead=true for any legacy rows created before the migration.
  const testLeadRows = await db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        sql`(${leads.isTest} = TRUE OR ${leads.metadata}->>'testLead' = 'true')`,
      ),
    );
  const ids = testLeadRows.map((r) => r.id);

  if (ids.length === 0) {
    await db.insert(ownerAuditLog).values({
      actorUserId: session.userId,
      action: "trust_center.test_lead.cleanup",
      brokerageId,
      metadata: { removed: 0 },
    });
    return Response.json({ success: true, data: { removed: 0 } });
  }

  // Wrap all deletions + audit log in a single transaction so the cleanup
  // is atomic — partial deletes cannot leave orphaned records behind.
  await db.transaction(async (tx) => {
    await tx.delete(messages).where(inArray(messages.leadId, ids));
    await tx.delete(agentTasks).where(inArray(agentTasks.leadId, ids));
    await tx.delete(leadEvents).where(inArray(leadEvents.leadId, ids));
    await tx.delete(leadNotes).where(inArray(leadNotes.leadId, ids));
    await tx.delete(leads).where(inArray(leads.id, ids));
    await tx.insert(ownerAuditLog).values({
      actorUserId: session.userId,
      action: "trust_center.test_lead.cleanup",
      brokerageId,
      metadata: { removed: ids.length, leadIds: ids },
    });
  });

  return Response.json({ success: true, data: { removed: ids.length } });
}
