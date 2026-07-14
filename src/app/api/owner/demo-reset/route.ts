import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq, and, ne, inArray } from "drizzle-orm";
import { clerkClient } from "@clerk/nextjs/server";
import { getSessionToken } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/guards";
import { db } from "@/lib/db";
import {
  brokerages,
  users,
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
  leadEvents,
  routingRules,
  crmAgentMappings,
  userNotificationPreferences,
  ownerAuditLog,
} from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  confirm: z.literal("RESET"),
  newName: z.string().min(1).max(255).optional(),
});

/**
 * POST /api/owner/demo-reset
 *
 * One-click "clean for demo" reset scoped strictly to the CALLER'S OWN
 * brokerage. Runs inside the deployed app, so it operates on whatever
 * database the app is connected to (production when published).
 *
 * Effects (single transaction):
 *  1. Hard-delete all lead-derived data (leads, messages, tasks, sms queue,
 *     intake/notification/in-app logs, notes, sequences, events, audit rows).
 *  2. Detach the platform super-admin (DEV_ADMIN_EMAIL) from the brokerage
 *     (brokerage_id = NULL) — their DB row and Clerk login are preserved.
 *  3. Hard-delete every remaining non-owner user in the brokerage, clearing
 *     the config rows that reference them first (routing rules, CRM agent
 *     mappings, notification preferences).
 *  4. Optionally rename the brokerage.
 *  5. Write an owner_audit_log entry.
 *
 * After commit, best-effort delete the Clerk accounts for the removed users
 * so they cannot re-bind on next sign-in.
 *
 * Allowed for: super_admin only. This is a founder demo tool, not a customer
 * account-management action.
 */
export async function POST(request: NextRequest) {
  const session = await getSessionToken(request);
  if (!session) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Sign in required" } },
      { status: 401 }
    );
  }

  if (!isSuperAdmin(session)) {
    console.warn(
      `[demo-reset] denied: user=${session.email ?? session.userId} role=${session.role}`
    );
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Access denied" } },
      { status: 403 }
    );
  }

  const brokerageId = session.brokerageId;
  if (!brokerageId) {
    return NextResponse.json(
      { success: false, error: { code: "NO_BROKERAGE", message: "No brokerage on session" } },
      { status: 400 }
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
          message: 'Body must be { confirm: "RESET", newName?: string }',
        },
      },
      { status: 400 }
    );
  }
  const { newName } = parsed.data;
  const detachEmail = (process.env.DEV_ADMIN_EMAIL ?? "").trim().toLowerCase();

  const counts: Record<string, number> = {
    leads: 0,
    messages: 0,
    removedUsers: 0,
    detachedSuperAdmin: 0,
  };
  let deletedClerkIds: string[] = [];

  try {
    await db.transaction(async (tx) => {
      // ── Phase 1: wipe all lead-derived data ──
      const leadRows = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(eq(leads.brokerageId, brokerageId));
      const leadIds = leadRows.map((r) => r.id);
      counts.leads = leadIds.length;

      if (leadIds.length > 0) {
        await tx.delete(leadSequences).where(inArray(leadSequences.leadId, leadIds));
        await tx
          .delete(ownershipAuditLog)
          .where(inArray(ownershipAuditLog.leadId, leadIds));
      }

      await tx.delete(notificationLogs).where(eq(notificationLogs.brokerageId, brokerageId));
      await tx.delete(inAppNotifications).where(eq(inAppNotifications.brokerageId, brokerageId));
      await tx.delete(leadEvents).where(eq(leadEvents.brokerageId, brokerageId));
      await tx.delete(leadNotes).where(eq(leadNotes.brokerageId, brokerageId));
      await tx.delete(agentTasks).where(eq(agentTasks.brokerageId, brokerageId));
      const delMsgs = await tx
        .delete(messages)
        .where(eq(messages.brokerageId, brokerageId))
        .returning({ id: messages.id });
      counts.messages = delMsgs.length;
      await tx.delete(smsQueue).where(eq(smsQueue.brokerageId, brokerageId));
      await tx.delete(intakeLogs).where(eq(intakeLogs.brokerageId, brokerageId));
      await tx.delete(overrideLogs).where(eq(overrideLogs.brokerageId, brokerageId));

      if (leadIds.length > 0) {
        await tx.delete(leads).where(eq(leads.brokerageId, brokerageId));
      }

      // ── Phase 2: detach the platform super-admin (keep row + Clerk) ──
      if (detachEmail) {
        const detached = await tx
          .update(users)
          .set({ brokerageId: null, updatedAt: new Date() })
          .where(
            and(eq(users.brokerageId, brokerageId), eq(users.email, detachEmail))
          )
          .returning({ id: users.id });
        counts.detachedSuperAdmin = detached.length;
      }

      // ── Phase 3: hard-delete remaining non-owner users ──
      const removableWhere = detachEmail
        ? and(
            eq(users.brokerageId, brokerageId),
            ne(users.role, "owner"),
            ne(users.email, detachEmail)
          )
        : and(eq(users.brokerageId, brokerageId), ne(users.role, "owner"));

      const removable = await tx
        .select({ id: users.id, clerkId: users.clerkId })
        .from(users)
        .where(removableWhere);
      const removeIds = removable.map((u) => u.id);
      deletedClerkIds = removable
        .map((u) => u.clerkId)
        .filter((c): c is string => !!c);

      if (removeIds.length > 0) {
        await tx
          .delete(userNotificationPreferences)
          .where(inArray(userNotificationPreferences.userId, removeIds));
        await tx
          .delete(crmAgentMappings)
          .where(
            and(
              eq(crmAgentMappings.brokerageId, brokerageId),
              inArray(crmAgentMappings.userId, removeIds)
            )
          );
        await tx
          .delete(routingRules)
          .where(
            and(
              eq(routingRules.brokerageId, brokerageId),
              inArray(routingRules.targetAgentId, removeIds)
            )
          );
        // Defensive: notification_logs.brokerage_id is nullable, so a row with
        // a recipient in removeIds but null brokerage would block the user
        // delete despite the brokerage-scoped wipe above.
        await tx
          .delete(notificationLogs)
          .where(inArray(notificationLogs.recipientUserId, removeIds));
        await tx.delete(users).where(inArray(users.id, removeIds));
        counts.removedUsers = removeIds.length;
      }

      // ── Phase 4: optional rename ──
      if (newName) {
        await tx
          .update(brokerages)
          .set({ name: newName, updatedAt: new Date() })
          .where(eq(brokerages.id, brokerageId));
      }

      // ── Phase 5: audit ──
      await tx.insert(ownerAuditLog).values({
        actorUserId: session.userId,
        action: "demo_reset",
        brokerageId,
        metadata: {
          actorEmail: session.email ?? null,
          newName: newName ?? null,
          counts,
        },
      });
    });
  } catch (err) {
    console.error("[demo-reset] transaction failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "RESET_FAILED",
          message: err instanceof Error ? err.message : "Reset failed",
        },
      },
      { status: 500 }
    );
  }

  // Best-effort: delete the Clerk accounts for removed users.
  let clerkDeleted = 0;
  let clerkFailed = 0;
  if (deletedClerkIds.length > 0) {
    try {
      const client = await clerkClient();
      for (const cid of deletedClerkIds) {
        try {
          await client.users.deleteUser(cid);
          clerkDeleted++;
        } catch (e) {
          clerkFailed++;
          console.error(`[demo-reset] Clerk delete failed for ${cid}:`, e);
        }
      }
    } catch (e) {
      console.error("[demo-reset] Clerk client init failed:", e);
    }
  }
  counts.clerkUsersDeleted = clerkDeleted;
  counts.clerkUsersFailed = clerkFailed;

  console.info(
    `[demo-reset] OK brokerage=${brokerageId} actor=${session.email ?? session.userId}`,
    counts
  );

  return NextResponse.json({ success: true, data: { brokerageId, counts } });
}
