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
  followUpSequences,
  playbooks,
  replyTemplates,
  routingRules,
  outboundWebhooks,
  optOuts,
  featureFlags,
  crmConnections,
  crmAgentMappings,
  crmTags,
  rescueCampaignRuns,
  twilioNumberLog,
  ownerAuditLog,
  userNotificationPreferences,
} from "@/lib/db/schema";

const bodySchema = z.object({
  keepBrokerageId: z.string().uuid(),
  twilioSourceBrokerageId: z.string().uuid(),
  newName: z.string().min(1).max(255),
  newSlug: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/i),
  detachUserEmail: z.string().email(),
  deleteBrokerageIds: z.array(z.string().uuid()).min(1).max(20),
  confirm: z.literal("FACTORY_RESET_PRODUCTION"),
});

type Counts = Record<string, number>;

/**
 * POST /api/owner/admin/factory-reset
 *
 * One-time launch-readiness reset for production. Super-admin only.
 *
 * Effects (single transaction):
 *  1. Copy Twilio number config from twilioSourceBrokerageId to keepBrokerageId
 *     (preserving the keep brokerage's own messaging service SID).
 *  2. Clear Twilio number on the source so it cleanly "moves".
 *  3. Rename the keep brokerage to newName / newSlug.
 *  4. Detach detachUserEmail (the platform super-admin) by setting
 *     brokerage_id = NULL — they remain a Clerk super_admin without a tenant.
 *  5. For every brokerage in deleteBrokerageIds: hard-delete all dependent
 *     rows, then the user rows attached to it (excluding detachUserEmail),
 *     then the brokerage row itself.
 *  6. Write an owner_audit_log entry summarising the operation.
 *
 * After the transaction commits, best-effort delete the Clerk user accounts
 * for the deleted DB users so they cannot re-bind on next sign-in.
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
      `[factory-reset] denied: user=${session.email ?? session.userId} role=${session.role}`
    );
    return NextResponse.json(
      { success: false, error: { code: "FORBIDDEN", message: "Super-admin only" } },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid body",
        },
      },
      { status: 400 }
    );
  }
  const {
    keepBrokerageId,
    twilioSourceBrokerageId,
    newName,
    newSlug,
    detachUserEmail,
    deleteBrokerageIds,
    confirm: _confirm,
  } = parsed.data;

  if (deleteBrokerageIds.includes(keepBrokerageId)) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "deleteBrokerageIds cannot include keepBrokerageId",
        },
      },
      { status: 400 }
    );
  }

  const counts: Counts = {};
  let deletedClerkIds: string[] = [];
  let twilioMoved: { from?: string | null; sid?: string | null } = {};

  try {
    await db.transaction(async (tx) => {
      // ── Step 1+2: Move Twilio number from source → destination ──
      const [source] = await tx
        .select({
          twilioFromNumber: brokerages.twilioFromNumber,
          twilioNumberSid: brokerages.twilioNumberSid,
          numberProvisionedAt: brokerages.numberProvisionedAt,
        })
        .from(brokerages)
        .where(eq(brokerages.id, twilioSourceBrokerageId));

      if (source) {
        twilioMoved = {
          from: source.twilioFromNumber,
          sid: source.twilioNumberSid,
        };
        if (source.twilioFromNumber) {
          // Clear the source's number first, then assign to destination.
          // The index on twilio_from_number is non-unique so this isn't
          // strictly required, but it keeps the move ordering explicit and
          // safe if a unique constraint is added later.
          await tx
            .update(brokerages)
            .set({
              twilioFromNumber: null,
              twilioNumberSid: null,
              numberProvisionedAt: null,
            })
            .where(eq(brokerages.id, twilioSourceBrokerageId));

          await tx
            .update(brokerages)
            .set({
              twilioFromNumber: source.twilioFromNumber,
              twilioNumberSid: source.twilioNumberSid,
              numberProvisionedAt: source.numberProvisionedAt,
            })
            .where(eq(brokerages.id, keepBrokerageId));
        }
      }

      // ── Step 3: Rename keep brokerage ──
      await tx
        .update(brokerages)
        .set({
          name: newName,
          slug: newSlug,
          updatedAt: new Date(),
        })
        .where(eq(brokerages.id, keepBrokerageId));

      // ── Step 4: Detach platform super-admin from any brokerage ──
      const detached = await tx
        .update(users)
        .set({ brokerageId: null, updatedAt: new Date() })
        .where(eq(users.email, detachUserEmail))
        .returning({ id: users.id });
      counts.detachedSuperAdmin = detached.length;

      // ── Step 5: For each brokerage to delete, cascade through children ──
      let totalLeads = 0;
      let totalMessages = 0;
      let totalUsers = 0;
      const clerkIdsToDelete: string[] = [];

      for (const bId of deleteBrokerageIds) {
        // Collect lead IDs for this brokerage (children of leads need leadId).
        const leadRows = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(eq(leads.brokerageId, bId));
        const leadIds = leadRows.map((r) => r.id);
        totalLeads += leadIds.length;

        // Children of leads (FK lead_id, no brokerage_id of their own).
        if (leadIds.length > 0) {
          await tx
            .delete(ownershipAuditLog)
            .where(inArray(ownershipAuditLog.leadId, leadIds));
          await tx
            .delete(leadSequences)
            .where(inArray(leadSequences.leadId, leadIds));
        }

        // Brokerage-scoped tables (delete BEFORE leads/users/brokerage).
        // Order: notification + event tables first, then content, then leads.
        await tx
          .delete(notificationLogs)
          .where(eq(notificationLogs.brokerageId, bId));
        await tx
          .delete(inAppNotifications)
          .where(eq(inAppNotifications.brokerageId, bId));
        await tx.delete(leadEvents).where(eq(leadEvents.brokerageId, bId));
        await tx.delete(leadNotes).where(eq(leadNotes.brokerageId, bId));
        await tx.delete(agentTasks).where(eq(agentTasks.brokerageId, bId));
        const delMsgs = await tx
          .delete(messages)
          .where(eq(messages.brokerageId, bId))
          .returning({ id: messages.id });
        totalMessages += delMsgs.length;
        await tx.delete(smsQueue).where(eq(smsQueue.brokerageId, bId));
        await tx.delete(intakeLogs).where(eq(intakeLogs.brokerageId, bId));
        await tx.delete(overrideLogs).where(eq(overrideLogs.brokerageId, bId));
        await tx
          .delete(followUpSequences)
          .where(eq(followUpSequences.brokerageId, bId));
        await tx.delete(playbooks).where(eq(playbooks.brokerageId, bId));
        await tx
          .delete(replyTemplates)
          .where(eq(replyTemplates.brokerageId, bId));
        await tx.delete(routingRules).where(eq(routingRules.brokerageId, bId));
        await tx
          .delete(outboundWebhooks)
          .where(eq(outboundWebhooks.brokerageId, bId));
        await tx.delete(optOuts).where(eq(optOuts.brokerageId, bId));
        await tx.delete(featureFlags).where(eq(featureFlags.brokerageId, bId));
        await tx
          .delete(crmAgentMappings)
          .where(eq(crmAgentMappings.brokerageId, bId));
        await tx.delete(crmTags).where(eq(crmTags.brokerageId, bId));
        await tx
          .delete(crmConnections)
          .where(eq(crmConnections.brokerageId, bId));
        await tx
          .delete(rescueCampaignRuns)
          .where(eq(rescueCampaignRuns.brokerageId, bId));
        await tx
          .delete(twilioNumberLog)
          .where(eq(twilioNumberLog.brokerageId, bId));
        // owner_audit_log retained for forensic value, but rows tied to
        // brokerages we're deleting must go (FK references brokerages.id).
        await tx
          .delete(ownerAuditLog)
          .where(eq(ownerAuditLog.brokerageId, bId));

        // Now leads (no remaining FK references from our other tables).
        if (leadIds.length > 0) {
          await tx.delete(leads).where(eq(leads.brokerageId, bId));
        }

        // Users belonging to this brokerage, EXCLUDING the platform super
        // admin (already detached above).
        const usersHere = await tx
          .select({ id: users.id, clerkId: users.clerkId, email: users.email })
          .from(users)
          .where(
            and(
              eq(users.brokerageId, bId),
              ne(users.email, detachUserEmail)
            )
          );
        for (const u of usersHere) {
          if (u.clerkId) clerkIdsToDelete.push(u.clerkId);
        }
        if (usersHere.length > 0) {
          const userIds = usersHere.map((u) => u.id);

          // user_notification_preferences has a NOT NULL FK to users.id with
          // no ON DELETE — we must clear these rows first or the user delete
          // will fail with a foreign-key violation.
          await tx
            .delete(userNotificationPreferences)
            .where(inArray(userNotificationPreferences.userId, userIds));

          await tx
            .delete(users)
            .where(inArray(users.id, userIds));
          totalUsers += usersHere.length;
        }

        // Finally the brokerage row.
        await tx.delete(brokerages).where(eq(brokerages.id, bId));
      }

      counts.deletedBrokerages = deleteBrokerageIds.length;
      counts.deletedLeads = totalLeads;
      counts.deletedMessages = totalMessages;
      counts.deletedUsers = totalUsers;
      counts.clerkIdsQueuedForDeletion = clerkIdsToDelete.length;

      deletedClerkIds = clerkIdsToDelete;

      // ── Step 6: Audit ──
      await tx.insert(ownerAuditLog).values({
        actorUserId: session.userId,
        action: "factory_reset_production",
        brokerageId: keepBrokerageId,
        metadata: {
          actorEmail: session.email ?? null,
          keepBrokerageId,
          twilioSourceBrokerageId,
          newName,
          newSlug,
          detachUserEmail,
          deleteBrokerageIds,
          twilioMoved,
          counts,
        },
      });

      // Sanity: confirm exactly one brokerage remains (defensive — abort if not).
      const remaining = await tx
        .select({ id: brokerages.id })
        .from(brokerages);
      if (remaining.length !== 1 || remaining[0].id !== keepBrokerageId) {
        throw new Error(
          `Post-reset sanity check failed: expected only ${keepBrokerageId} to remain, got ${remaining
            .map((r) => r.id)
            .join(",")}`
        );
      }
    });
  } catch (err) {
    console.error("[factory-reset] transaction failed:", err);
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

  // Best-effort: delete the Clerk user accounts. Non-fatal on failure.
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
          console.error(`[factory-reset] Clerk delete failed for ${cid}:`, e);
        }
      }
    } catch (e) {
      console.error("[factory-reset] Clerk client init failed:", e);
    }
  }
  counts.clerkUsersDeleted = clerkDeleted;
  counts.clerkUsersFailed = clerkFailed;

  console.info(
    `[factory-reset] OK actor=${session.email ?? session.userId} keep=${keepBrokerageId}`,
    counts
  );

  return NextResponse.json({
    success: true,
    data: {
      keepBrokerageId,
      newName,
      twilioMoved,
      counts,
    },
  });
}
