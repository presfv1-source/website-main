import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSessionToken } from "@/lib/auth";
import { requireAuth, requireRole } from "@/lib/guards";
import { db } from "@/lib/db";
import {
  leads,
  messages,
  ownershipAuditLog,
  leadSequences,
  leadNotes,
  smsQueue,
  notificationLogs,
  inAppNotifications,
  agentTasks,
  overrideLogs,
} from "@/lib/db/schema";
import { getLeadById } from "@/lib/db/queries";

/**
 * Reset a lead back to "new" so it can be re-tested with the same phone number.
 * Wipes all conversation history, AI state, qualification, and downstream artifacts,
 * but keeps the lead row (id + phone + brokerage) so the next inbound message/call
 * triggers a fresh first-touch flow.
 *
 * Owner/admin only. Brokerage-scoped.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionToken(request);
  const deny = requireAuth(session) ?? requireRole(session, "broker");
  if (deny) return deny;

  const { id } = await params;
  const lead = await getLeadById(id);
  if (!lead) {
    return NextResponse.json(
      { success: false, error: { code: "NOT_FOUND", message: "Lead not found" } },
      { status: 404 }
    );
  }

  if (lead.brokerageId !== session!.brokerageId) {
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Not your lead" } },
      { status: 403 }
    );
  }

  // Wipe related rows. Order matters only for FKs that ON DELETE RESTRICT;
  // all of these are simple references and safe to delete in any order.
  await db.delete(messages).where(eq(messages.leadId, id));
  await db.delete(ownershipAuditLog).where(eq(ownershipAuditLog.leadId, id));
  await db.delete(leadSequences).where(eq(leadSequences.leadId, id));
  await db.delete(leadNotes).where(eq(leadNotes.leadId, id));
  await db.delete(smsQueue).where(eq(smsQueue.leadId, id));
  await db.delete(notificationLogs).where(eq(notificationLogs.leadId, id));
  await db.delete(inAppNotifications).where(eq(inAppNotifications.leadId, id));
  await db.delete(agentTasks).where(eq(agentTasks.leadId, id));
  await db.delete(overrideLogs).where(eq(overrideLogs.leadId, id));

  // Reset the lead row to a fresh state. Keep id, brokerageId, phone, name, email,
  // and (optionally) source/sourceDetail so re-tests preserve the scenario type.
  await db
    .update(leads)
    .set({
      status: "new",
      needsActionReason: null,
      assignedAgentId: null,
      assignedAt: null,
      autoAssigned: null,
      aiScore: null,
      aiConfidence: null,
      aiSummary: null,
      propertyInterest: null,
      budget: null,
      timeline: null,
      lastViewedAt: null,
      conversationState: "ai_conversing",
      ownershipState: "ai_owned",
      ownershipChangedAt: null,
      ownershipChangedBy: null,
      tags: [],
      metadata: {},
      agentFeedback: null,
      agentFeedbackAt: null,
      feedbackAgentId: null,
      qualificationSummary: null,
      playbookId: null,
      firstContactAt: null,
      lastContactAt: null,
      rescueStatus: "not_rescued",
      rescueSentAt: null,
      reactivatedAt: null,
      rescueOutcome: null,
      rescueSource: null,
      appointmentBookedAt: null,
      closedWonAt: null,
      nbaAction: null,
      nbaReason: null,
      nbaComputedAt: null,
      missingFields: [],
      blockers: [],
      riskLevel: null,
      riskLevelReason: null,
      conversationStateReason: null,
      qualificationPct: null,
      agentFirstReplyAt: null,
      agentReplyCount: 0,
      agentOutcomeReported: null,
      outcomeType: null,
      outcomeNote: null,
      handoffPacketSnapshot: null,
      nbaHistory: null,
      decisionOutcomes: null,
      optedOut: false,
      optedOutAt: null,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, id));

  console.info(`[lead-reset] Lead ${id} reset by user ${session!.userId} (brokerage ${session!.brokerageId})`);

  return NextResponse.json({ success: true, data: { id, reset: true } });
}
