import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq, inArray } from "drizzle-orm";
import { getSessionToken } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import {
  leads,
  messages,
  agentTasks,
  smsQueue,
  intakeLogs,
  inAppNotifications,
  notificationLogs,
  ownershipAuditLog,
  overrideLogs,
  leadNotes,
  leadSequences,
  ownerAuditLog,
} from "@/lib/db/schema";

const bodySchema = z.object({
  brokerageId: z.string().uuid(),
  confirm: z.literal("WIPE"),
});

/**
 * POST /api/owner/wipe-brokerage
 *
 * Permanently deletes all lead-derived data for a brokerage:
 *   leads, messages, agent tasks, sms queue, intake logs,
 *   in-app + notification logs, lead notes, ownership/override audit logs,
 *   and lead sequences.
 *
 * Preserves:
 *   brokerage row, users, agents, playbooks, reply templates, routing rules,
 *   webhooks, integrations, billing/subscription, twilio config.
 *
 * Allowed for: super_admin OR the brokerage's own owner.
 * Requires `{ confirm: "WIPE" }` in the body.
 */
export async function POST(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 }
    );
  }

  let parsed;
  try {
    parsed = bodySchema.safeParse(await request.json());
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: 'Body must be { brokerageId, confirm: "WIPE" }',
        },
      },
      { status: 400 }
    );
  }
  const { brokerageId } = parsed.data;

  const isAdmin = isSuperAdmin(session);
  // Strictly owner-only (not broker / broker_pro / broker_essential) for the
  // brokerage being wiped. Super-admins bypass the brokerage match.
  const isOwnerOfThis =
    session.role === "owner" && session.brokerageId === brokerageId;
  if (!isAdmin && !isOwnerOfThis) {
    console.warn(
      `[wipe-brokerage] denied: user=${session.email ?? session.userId} role=${session.role} target=${brokerageId}`
    );
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Not allowed" } },
      { status: 403 }
    );
  }

  const counts = {
    leads: 0,
    messages: 0,
    agentTasks: 0,
    smsQueue: 0,
    intakeLogs: 0,
    inAppNotifications: 0,
    notificationLogs: 0,
    leadNotes: 0,
    leadSequences: 0,
    ownershipAuditLog: 0,
    overrideLogs: 0,
  };

  try {
    await db.transaction(async (tx) => {
      const leadRows = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(eq(leads.brokerageId, brokerageId));
      const leadIds = leadRows.map((r) => r.id);
      counts.leads = leadIds.length;

      // Children of leads (some lack brokerage_id) — delete via leadIds.
      if (leadIds.length > 0) {
        const delLeadSeq = await tx
          .delete(leadSequences)
          .where(inArray(leadSequences.leadId, leadIds))
          .returning({ id: leadSequences.id });
        counts.leadSequences = delLeadSeq.length;

        const delAudit = await tx
          .delete(ownershipAuditLog)
          .where(inArray(ownershipAuditLog.leadId, leadIds))
          .returning({ id: ownershipAuditLog.id });
        counts.ownershipAuditLog = delAudit.length;

        const delNotifLogs = await tx
          .delete(notificationLogs)
          .where(inArray(notificationLogs.leadId, leadIds))
          .returning({ id: notificationLogs.id });
        counts.notificationLogs = delNotifLogs.length;
      }

      // Brokerage-scoped tables.
      const delMsgs = await tx
        .delete(messages)
        .where(eq(messages.brokerageId, brokerageId))
        .returning({ id: messages.id });
      counts.messages = delMsgs.length;

      const delTasks = await tx
        .delete(agentTasks)
        .where(eq(agentTasks.brokerageId, brokerageId))
        .returning({ id: agentTasks.id });
      counts.agentTasks = delTasks.length;

      const delSms = await tx
        .delete(smsQueue)
        .where(eq(smsQueue.brokerageId, brokerageId))
        .returning({ id: smsQueue.id });
      counts.smsQueue = delSms.length;

      const delIntake = await tx
        .delete(intakeLogs)
        .where(eq(intakeLogs.brokerageId, brokerageId))
        .returning({ id: intakeLogs.id });
      counts.intakeLogs = delIntake.length;

      const delInApp = await tx
        .delete(inAppNotifications)
        .where(eq(inAppNotifications.brokerageId, brokerageId))
        .returning({ id: inAppNotifications.id });
      counts.inAppNotifications = delInApp.length;

      const delNotes = await tx
        .delete(leadNotes)
        .where(eq(leadNotes.brokerageId, brokerageId))
        .returning({ id: leadNotes.id });
      counts.leadNotes = delNotes.length;

      const delOverride = await tx
        .delete(overrideLogs)
        .where(eq(overrideLogs.brokerageId, brokerageId))
        .returning({ id: overrideLogs.id });
      counts.overrideLogs = delOverride.length;

      // Finally leads themselves.
      if (leadIds.length > 0) {
        await tx.delete(leads).where(eq(leads.brokerageId, brokerageId));
      }

      // Audit the wipe.
      await tx.insert(ownerAuditLog).values({
        actorUserId: session.userId,
        action: "wipe_brokerage_data",
        brokerageId,
        metadata: { counts, actorEmail: session.email ?? null },
      });
    });
  } catch (err) {
    console.error("[wipe-brokerage] transaction failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "WIPE_FAILED",
          message: err instanceof Error ? err.message : "Wipe failed",
        },
      },
      { status: 500 }
    );
  }

  console.info(
    `[wipe-brokerage] OK brokerage=${brokerageId} actor=${session.email ?? session.userId}`,
    counts
  );

  return NextResponse.json({ success: true, data: { brokerageId, counts } });
}
