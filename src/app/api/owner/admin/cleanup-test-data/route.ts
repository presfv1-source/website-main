import { NextRequest, NextResponse } from "next/server";
import { and, eq, ilike, inArray, like, notInArray, or, sql } from "drizzle-orm";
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
  webhookDeliveries,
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

/**
 * POST /api/owner/admin/cleanup-test-data
 *
 * Super-admin only. Purges the specific seeded/test junk that pollutes the
 * production dashboards (leads, team, brokerage lists) WITHOUT touching any
 * real tenant, agent, or lead.
 *
 * SAFETY MODEL
 *  - DRY-RUN by default. It only mutates data when the request body contains
 *    `{ "confirm": true }`. Any other value (or omission) returns the exact
 *    itemized plan of what *would* be removed and changes nothing.
 *  - Every entity is matched by a narrow, auditable marker. Real entities are
 *    protected by explicit allow/deny lists that are cross-checked before any
 *    work happens.
 *  - The whole mutation runs in a single transaction with FK-safe ordering, so
 *    a failure aborts cleanly and leaves production untouched.
 *
 * WHAT IT REMOVES
 *  1. Test Realty's fake leads — matched by any of: `is_test = true`, phone in
 *     the `+1999000xxxx` block, phone using the reserved `555` fictional
 *     exchange (`+1AAA555XXXX`), or a known junk name. This covers the ~11
 *     duplicate "Jordan Ellis", the 2 "Google Calendar Verification Lead", the
 *     "Codex LaunchQA", "Test Lead (Webhook Test)", and the seeded demo leads.
 *  2. Test Realty's fake agents — the `@texaspremier.test` accounts (Maria,
 *     Jake, Priya, Cody), "Test agent 1", and the inactive "Zoe".
 *  3. Dead brokerages — "Test broker 1", "Test Brokerage 2", "main test broker"
 *     (matched by explicit id) and everything belonging to them.
 *
 * WHAT IT NEVER TOUCHES
 *  - Test Realty itself, "preston realty", "preston realty v2".
 *  - The real lead Preston (`+14092043334`).
 *  - Any super_admin, the keeper agent `presfv1@gmail.com`, or the caller.
 *
 * It also dedupes the two "Preston" agents in Test Realty (keeping
 * `presfv1@gmail.com`) by reassigning any leads/tasks from a duplicate to the
 * keeper and deactivating the duplicate — idempotent, so it's a no-op once done.
 */

// ── Protected / target constants (hardcoded from verified production ids) ──
const TEST_REALTY_ID = "02569b41-13b8-43c8-9588-cd26515e3a0f";

const PROTECTED_BROKERAGE_IDS = new Set<string>([
  TEST_REALTY_ID, // Test Realty
  "4bfe85a1-733b-4e09-9ed5-1a33925892de", // preston realty
  "17fff3bd-aeba-497c-ba95-63281ca26aa1", // preston realty v2
]);

const JUNK_BROKERAGE_IDS: string[] = [
  "45604c30-9492-46c8-ac97-79b3203187ad", // Test broker 1
  "1d9091ab-a641-47bf-be00-58b5ba41b376", // Test Brokerage 2
  "97b8c045-9b09-4c7a-8656-32a02b54cc50", // main test broker
];

/** Real lead(s) that must never be deleted even if a marker somehow matched. */
const PROTECTED_LEAD_PHONES = ["+14092043334"]; // real lead Preston

/** Agents that must never be deleted or deduped away. */
const PROTECTED_USER_EMAILS = new Set<string>([
  "preston@leadhandler.ai", // platform super-admin
  "presfv1@gmail.com", // keeper Preston agent
]);

/** Keeper for the Preston dedupe inside Test Realty. */
const PRESTON_KEEPER_EMAIL = "presfv1@gmail.com";

/** Reserved fictional `555` exchange: +1 AAA 555 XXXX. */
const PHONE_555_REGEX = String.raw`^\+1[0-9]{3}555[0-9]{4}$`;

/** Exact junk lead names (belt-and-suspenders on top of the phone markers). */
const JUNK_LEAD_NAMES = [
  "Google Calendar Verification Lead",
  "Test Lead (Webhook Test)",
  "Jordan Ellis",
];

type Counts = Record<string, number>;

function forbidden(message: string) {
  return NextResponse.json(
    { success: false, error: { code: "FORBIDDEN", message } },
    { status: 403 }
  );
}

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
      `[cleanup-test-data] denied: user=${session.email ?? session.userId} role=${session.role}`
    );
    return forbidden("Super-admin only");
  }

  // Cross-check allow/deny lists BEFORE doing anything: refuse if the junk list
  // ever overlaps a protected brokerage (guards against copy-paste mistakes).
  for (const id of JUNK_BROKERAGE_IDS) {
    if (PROTECTED_BROKERAGE_IDS.has(id)) {
      return forbidden(
        `Refusing to run: junk brokerage ${id} is also in the protected list`
      );
    }
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } },
      { status: 400 }
    );
  }
  const confirm =
    typeof body === "object" && body !== null && (body as { confirm?: unknown }).confirm === true;
  const dryRun = !confirm;

  const callerEmail = session.email?.toLowerCase() ?? null;
  const callerDbUserId = session.dbUserId ?? null;

  // ── Identification (reads only) ─────────────────────────────────────────

  // 1. Junk leads in Test Realty.
  const junkLeadPredicate = and(
    eq(leads.brokerageId, TEST_REALTY_ID),
    notInArray(leads.phone, PROTECTED_LEAD_PHONES),
    or(
      eq(leads.isTest, true),
      like(leads.phone, "+1999000%"),
      sql`${leads.phone} ~ ${PHONE_555_REGEX}`,
      inArray(leads.name, JUNK_LEAD_NAMES),
      ilike(leads.name, "Codex LaunchQA%")
    )
  );
  const junkLeads = await db
    .select({
      id: leads.id,
      name: leads.name,
      phone: leads.phone,
      isTest: leads.isTest,
      status: leads.status,
    })
    .from(leads)
    .where(junkLeadPredicate);

  // 2. Junk agents in Test Realty. Select all Test Realty users, then classify
  // in JS so the protection rules are explicit and easy to audit.
  const testRealtyUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      platformRole: users.platformRole,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.brokerageId, TEST_REALTY_ID));

  const isProtectedUser = (u: (typeof testRealtyUsers)[number]) =>
    u.platformRole === "super_admin" ||
    (u.email && PROTECTED_USER_EMAILS.has(u.email.toLowerCase())) ||
    (callerEmail && u.email?.toLowerCase() === callerEmail) ||
    (callerDbUserId && u.id === callerDbUserId);

  const junkUsers: { id: string; name: string; email: string; reason: string }[] = [];
  for (const u of testRealtyUsers) {
    if (isProtectedUser(u)) continue;
    const email = (u.email ?? "").toLowerCase();
    let reason: string | null = null;
    if (email.endsWith("@texaspremier.test")) reason = "seeded @texaspremier.test agent";
    else if (u.name === "Test agent 1") reason = 'named "Test agent 1"';
    else if (u.name === "Zoe" && u.isActive === false) reason = 'inactive "Zoe"';
    if (reason) junkUsers.push({ id: u.id, name: u.name ?? "", email: u.email ?? "", reason });
  }

  // 3. Junk brokerages (explicit ids) + their contents for the report.
  const junkBrokerages: {
    id: string;
    name: string;
    userCount: number;
    leadCount: number;
    users: { id: string; email: string }[];
  }[] = [];
  for (const bId of JUNK_BROKERAGE_IDS) {
    const [b] = await db
      .select({ id: brokerages.id, name: brokerages.name })
      .from(brokerages)
      .where(eq(brokerages.id, bId));
    if (!b) continue; // already gone — idempotent
    const bUsers = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.brokerageId, bId));
    const bLeads = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.brokerageId, bId));
    junkBrokerages.push({
      id: b.id,
      name: b.name,
      userCount: bUsers.length,
      leadCount: bLeads.length,
      users: bUsers,
    });
  }

  // 4. Preston dedupe candidates inside Test Realty.
  const [keeper] = testRealtyUsers.filter(
    (u) => u.email?.toLowerCase() === PRESTON_KEEPER_EMAIL
  );
  const prestonDuplicates = testRealtyUsers.filter(
    (u) =>
      !isProtectedUser(u) &&
      (u.name?.toLowerCase().includes("preston") ||
        u.email?.toLowerCase() === PRESTON_KEEPER_EMAIL) &&
      u.email?.toLowerCase() !== PRESTON_KEEPER_EMAIL
  );

  const plan = {
    dryRun,
    protected: {
      brokerageIds: [...PROTECTED_BROKERAGE_IDS],
      leadPhones: PROTECTED_LEAD_PHONES,
      userEmails: [...PROTECTED_USER_EMAILS],
    },
    junkLeads,
    junkUsers,
    junkBrokerages,
    prestonDedupe: {
      keeperId: keeper?.id ?? null,
      keeperEmail: keeper ? PRESTON_KEEPER_EMAIL : null,
      duplicates: prestonDuplicates.map((u) => ({ id: u.id, email: u.email })),
    },
    summary: {
      junkLeads: junkLeads.length,
      junkAgents: junkUsers.length,
      junkBrokerages: junkBrokerages.length,
      prestonDuplicates: prestonDuplicates.length,
    },
  };

  console.info(
    `[cleanup-test-data] ${dryRun ? "DRY-RUN" : "EXECUTE"} actor=${
      session.email ?? session.userId
    }`,
    plan.summary
  );

  if (dryRun) {
    return NextResponse.json({
      success: true,
      data: {
        message:
          "DRY-RUN — nothing was changed. Re-send with { \"confirm\": true } to execute.",
        ...plan,
      },
    });
  }

  // ── Execution (single transaction, FK-safe order) ───────────────────────
  const counts: Counts = {};
  try {
    await db.transaction(async (tx) => {
      // Delete every child row that references a set of lead ids, in FK order.
      const deleteLeadChildren = async (leadIds: string[]) => {
        if (leadIds.length === 0) return;
        await tx.delete(ownershipAuditLog).where(inArray(ownershipAuditLog.leadId, leadIds));
        await tx.delete(overrideLogs).where(inArray(overrideLogs.leadId, leadIds));
        await tx.delete(leadSequences).where(inArray(leadSequences.leadId, leadIds));
        await tx.delete(leadNotes).where(inArray(leadNotes.leadId, leadIds));
        await tx.delete(messages).where(inArray(messages.leadId, leadIds));
        await tx.delete(smsQueue).where(inArray(smsQueue.leadId, leadIds));
        await tx.delete(notificationLogs).where(inArray(notificationLogs.leadId, leadIds));
        await tx.delete(inAppNotifications).where(inArray(inAppNotifications.leadId, leadIds));
        await tx.delete(agentTasks).where(inArray(agentTasks.leadId, leadIds));
        await tx.delete(leadEvents).where(inArray(leadEvents.leadId, leadIds));
      };

      // Fully remove a user: null every nullable FK that points at them, delete
      // the NOT-NULL children, then the user row. Works regardless of which
      // brokerage those references live in.
      const deleteUserFully = async (userId: string) => {
        await tx.update(leads).set({ assignedAgentId: null }).where(eq(leads.assignedAgentId, userId));
        await tx.update(leads).set({ ownershipChangedBy: null }).where(eq(leads.ownershipChangedBy, userId));
        await tx.update(leads).set({ feedbackAgentId: null }).where(eq(leads.feedbackAgentId, userId));
        await tx
          .update(leads)
          .set({ lastAgentSmsRecipientId: null })
          .where(eq(leads.lastAgentSmsRecipientId, userId));
        await tx.update(agentTasks).set({ agentId: null }).where(eq(agentTasks.agentId, userId));
        await tx.update(messages).set({ sentByUserId: null }).where(eq(messages.sentByUserId, userId));
        await tx.update(ownershipAuditLog).set({ changedBy: null }).where(eq(ownershipAuditLog.changedBy, userId));
        await tx.update(overrideLogs).set({ userId: null }).where(eq(overrideLogs.userId, userId));
        await tx
          .update(notificationLogs)
          .set({ recipientUserId: null })
          .where(eq(notificationLogs.recipientUserId, userId));
        await tx.update(routingRules).set({ targetAgentId: null }).where(eq(routingRules.targetAgentId, userId));
        await tx.delete(leadNotes).where(eq(leadNotes.userId, userId));
        await tx.delete(crmAgentMappings).where(eq(crmAgentMappings.userId, userId));
        await tx.delete(inAppNotifications).where(eq(inAppNotifications.userId, userId));
        await tx.delete(userNotificationPreferences).where(eq(userNotificationPreferences.userId, userId));
        await tx.delete(users).where(eq(users.id, userId));
      };

      // ── Step 0: Preston dedupe (reassign to keeper, then deactivate dup) ──
      let prestonReassigned = 0;
      let prestonDeactivated = 0;
      if (keeper && prestonDuplicates.length > 0) {
        for (const dup of prestonDuplicates) {
          const rl = await tx
            .update(leads)
            .set({ assignedAgentId: keeper.id })
            .where(eq(leads.assignedAgentId, dup.id))
            .returning({ id: leads.id });
          const rt = await tx
            .update(agentTasks)
            .set({ agentId: keeper.id })
            .where(eq(agentTasks.agentId, dup.id))
            .returning({ id: agentTasks.id });
          prestonReassigned += rl.length + rt.length;
          await tx
            .update(users)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(users.id, dup.id));
          prestonDeactivated += 1;
        }
      }
      counts.prestonLeadsAndTasksReassigned = prestonReassigned;
      counts.prestonDuplicatesDeactivated = prestonDeactivated;

      // ── Step 1: Junk leads in Test Realty ──
      const junkLeadIds = junkLeads.map((l) => l.id);
      await deleteLeadChildren(junkLeadIds);
      if (junkLeadIds.length > 0) {
        const delLeads = await tx
          .delete(leads)
          .where(inArray(leads.id, junkLeadIds))
          .returning({ id: leads.id });
        counts.deletedLeads = delLeads.length;
      } else {
        counts.deletedLeads = 0;
      }

      // ── Step 2: Junk agents in Test Realty ──
      let deletedAgents = 0;
      for (const u of junkUsers) {
        await deleteUserFully(u.id);
        deletedAgents += 1;
      }
      counts.deletedAgents = deletedAgents;

      // ── Step 3: Dead brokerages (full cascade) ──
      let deletedBrokerages = 0;
      let deletedBrokerageUsers = 0;
      let deletedBrokerageLeads = 0;
      for (const b of junkBrokerages) {
        const bId = b.id;

        const leadRows = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(eq(leads.brokerageId, bId));
        const leadIds = leadRows.map((r) => r.id);
        await deleteLeadChildren(leadIds);
        if (leadIds.length > 0) {
          await tx.delete(leads).where(eq(leads.brokerageId, bId));
          deletedBrokerageLeads += leadIds.length;
        }

        // Brokerage-scoped tables (order: notification/event, then content).
        await tx.delete(notificationLogs).where(eq(notificationLogs.brokerageId, bId));
        await tx.delete(inAppNotifications).where(eq(inAppNotifications.brokerageId, bId));
        await tx.delete(leadEvents).where(eq(leadEvents.brokerageId, bId));
        await tx.delete(leadNotes).where(eq(leadNotes.brokerageId, bId));
        await tx.delete(agentTasks).where(eq(agentTasks.brokerageId, bId));
        await tx.delete(messages).where(eq(messages.brokerageId, bId));
        await tx.delete(smsQueue).where(eq(smsQueue.brokerageId, bId));
        await tx.delete(intakeLogs).where(eq(intakeLogs.brokerageId, bId));
        await tx.delete(overrideLogs).where(eq(overrideLogs.brokerageId, bId));
        await tx.delete(followUpSequences).where(eq(followUpSequences.brokerageId, bId));
        await tx.delete(playbooks).where(eq(playbooks.brokerageId, bId));
        await tx.delete(replyTemplates).where(eq(replyTemplates.brokerageId, bId));
        await tx.delete(routingRules).where(eq(routingRules.brokerageId, bId));
        // webhook_deliveries FK -> outbound_webhooks: delete deliveries first.
        const whooks = await tx
          .select({ id: outboundWebhooks.id })
          .from(outboundWebhooks)
          .where(eq(outboundWebhooks.brokerageId, bId));
        const whookIds = whooks.map((w) => w.id);
        if (whookIds.length > 0) {
          await tx.delete(webhookDeliveries).where(inArray(webhookDeliveries.webhookId, whookIds));
        }
        await tx.delete(outboundWebhooks).where(eq(outboundWebhooks.brokerageId, bId));
        await tx.delete(optOuts).where(eq(optOuts.brokerageId, bId));
        await tx.delete(featureFlags).where(eq(featureFlags.brokerageId, bId));
        await tx.delete(crmAgentMappings).where(eq(crmAgentMappings.brokerageId, bId));
        await tx.delete(crmTags).where(eq(crmTags.brokerageId, bId));
        await tx.delete(crmConnections).where(eq(crmConnections.brokerageId, bId));
        await tx.delete(rescueCampaignRuns).where(eq(rescueCampaignRuns.brokerageId, bId));
        await tx.delete(twilioNumberLog).where(eq(twilioNumberLog.brokerageId, bId));
        await tx.delete(ownerAuditLog).where(eq(ownerAuditLog.brokerageId, bId));

        // Users of this brokerage — never a protected account by construction,
        // but guard anyway.
        const bUsers = await tx
          .select({ id: users.id, email: users.email, platformRole: users.platformRole })
          .from(users)
          .where(eq(users.brokerageId, bId));
        for (const u of bUsers) {
          if (
            u.platformRole === "super_admin" ||
            (u.email && PROTECTED_USER_EMAILS.has(u.email.toLowerCase())) ||
            (callerDbUserId && u.id === callerDbUserId)
          ) {
            throw new Error(
              `Refusing to delete protected user ${u.email ?? u.id} in junk brokerage ${bId}`
            );
          }
          await deleteUserFully(u.id);
          deletedBrokerageUsers += 1;
        }

        await tx.delete(brokerages).where(eq(brokerages.id, bId));
        deletedBrokerages += 1;
      }
      counts.deletedBrokerages = deletedBrokerages;
      counts.deletedBrokerageUsers = deletedBrokerageUsers;
      counts.deletedBrokerageLeads = deletedBrokerageLeads;

      // ── Defensive: protected brokerages must all still exist ──
      const stillProtected = await tx
        .select({ id: brokerages.id })
        .from(brokerages)
        .where(inArray(brokerages.id, [...PROTECTED_BROKERAGE_IDS]));
      if (stillProtected.length !== PROTECTED_BROKERAGE_IDS.size) {
        throw new Error(
          "Post-cleanup sanity check failed: a protected brokerage is missing — aborting"
        );
      }
      // The real Preston lead must still exist.
      const prestonLead = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(inArray(leads.phone, PROTECTED_LEAD_PHONES));
      if (prestonLead.length === 0) {
        throw new Error(
          "Post-cleanup sanity check failed: protected lead is missing — aborting"
        );
      }

      // ── Audit ──
      await tx.insert(ownerAuditLog).values({
        actorUserId: session.userId,
        action: "cleanup_test_data",
        brokerageId: TEST_REALTY_ID,
        metadata: {
          actorEmail: session.email ?? null,
          counts,
          junkLeadIds,
          junkAgentIds: junkUsers.map((u) => u.id),
          junkBrokerageIds: junkBrokerages.map((b) => b.id),
        },
      });
    });
  } catch (err) {
    console.error("[cleanup-test-data] transaction failed:", err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "CLEANUP_FAILED",
          message: err instanceof Error ? err.message : "Cleanup failed",
        },
      },
      { status: 500 }
    );
  }

  console.info(
    `[cleanup-test-data] OK actor=${session.email ?? session.userId}`,
    counts
  );

  return NextResponse.json({
    success: true,
    data: {
      message: "Cleanup executed.",
      counts,
      removed: {
        junkLeads,
        junkAgents: junkUsers,
        junkBrokerages: junkBrokerages.map((b) => ({ id: b.id, name: b.name })),
      },
    },
  });
}
