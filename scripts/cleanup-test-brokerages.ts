/**
 * Cleanup empty test brokerages — DRY-RUN FIRST.
 *
 * 1. Idempotent texting fix: if the main test broker still has a
 *    twilioMessagingServiceSid set, clear it (only with --apply).
 * 2. Prints a full table of EVERY brokerage with its key fields + counts.
 * 3. Marks an explicit allow-list of test brokerages as DELETE_CANDIDATE,
 *    but ONLY when they have zero leads AND zero messages.
 * 4. Flags the protected/real brokerages as REVIEW and never deletes them.
 *
 * Default behaviour is a DRY RUN: it prints the table + candidates and stops.
 * Nothing is changed or deleted.
 *
 *   npx tsx scripts/cleanup-test-brokerages.ts            # dry run (safe)
 *   npx tsx scripts/cleanup-test-brokerages.ts --apply    # destructive
 *
 * Full brokerage deletion lives ONLY in this script's --apply path. The
 * /api/owner/wipe-brokerage route (which only wipes lead-derived data, not the
 * brokerage row) is intentionally left unchanged.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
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

const APPLY = process.argv.includes("--apply");

// Texting fix: this test broker should not keep a messaging service SID.
const TEXTING_FIX_BROKERAGE_ID = "97b8c045-9b09-4c7a-8656-32a02b54cc50";

// The ONLY brokerages eligible for deletion, and only if 0 leads & 0 messages.
const DELETE_ALLOWLIST = new Set<string>([
  "1d9091ab-a641-47bf-be00-58b5ba41b376", // Test Brokerage 2
  "45604c30-9492-46c8-ac97-79b3203187ad", // Test broker 1
  "97b8c045-9b09-4c7a-8656-32a02b54cc50", // main test broker
]);

// Brokerages to surface as REVIEW and always leave untouched.
const REVIEW_PREFIXES = ["4bfe85a1", "17fff3bd"]; // preston realty, preston realty v2
const REVIEW_KEEP_EXACT = new Set<string>([
  "02569b41-13b8-43c8-9588-cd26515e3a0f", // Test Realty (KEEP — live)
]);

function isReview(id: string): boolean {
  if (REVIEW_KEEP_EXACT.has(id)) return true;
  return REVIEW_PREFIXES.some((p) => id.startsWith(p));
}

async function countWhere(
  table: typeof leads | typeof messages | typeof users,
  brokerageId: string
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(table)
    .where(eq(table.brokerageId, brokerageId));
  return row?.n ?? 0;
}

/**
 * Full cascade deletion of a single brokerage and all its dependent rows.
 * Adapted from /api/owner/admin/factory-reset. Only invoked under --apply.
 */
async function deleteBrokerageCascade(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  bId: string
): Promise<{ leads: number; messages: number; users: number }> {
  const leadRows = await tx
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.brokerageId, bId));
  const leadIds = leadRows.map((r) => r.id);

  if (leadIds.length > 0) {
    await tx
      .delete(ownershipAuditLog)
      .where(inArray(ownershipAuditLog.leadId, leadIds));
    await tx.delete(leadSequences).where(inArray(leadSequences.leadId, leadIds));
  }

  await tx.delete(notificationLogs).where(eq(notificationLogs.brokerageId, bId));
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
  await tx.delete(smsQueue).where(eq(smsQueue.brokerageId, bId));
  await tx.delete(intakeLogs).where(eq(intakeLogs.brokerageId, bId));
  await tx.delete(overrideLogs).where(eq(overrideLogs.brokerageId, bId));
  await tx
    .delete(followUpSequences)
    .where(eq(followUpSequences.brokerageId, bId));
  await tx.delete(playbooks).where(eq(playbooks.brokerageId, bId));
  await tx.delete(replyTemplates).where(eq(replyTemplates.brokerageId, bId));
  await tx.delete(routingRules).where(eq(routingRules.brokerageId, bId));
  await tx.delete(outboundWebhooks).where(eq(outboundWebhooks.brokerageId, bId));
  await tx.delete(optOuts).where(eq(optOuts.brokerageId, bId));
  await tx.delete(featureFlags).where(eq(featureFlags.brokerageId, bId));
  await tx.delete(crmAgentMappings).where(eq(crmAgentMappings.brokerageId, bId));
  await tx.delete(crmTags).where(eq(crmTags.brokerageId, bId));
  await tx.delete(crmConnections).where(eq(crmConnections.brokerageId, bId));
  await tx
    .delete(rescueCampaignRuns)
    .where(eq(rescueCampaignRuns.brokerageId, bId));
  await tx.delete(twilioNumberLog).where(eq(twilioNumberLog.brokerageId, bId));
  await tx.delete(ownerAuditLog).where(eq(ownerAuditLog.brokerageId, bId));

  if (leadIds.length > 0) {
    await tx.delete(leads).where(eq(leads.brokerageId, bId));
  }

  const usersHere = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.brokerageId, bId));
  let deletedUsers = 0;
  if (usersHere.length > 0) {
    const userIds = usersHere.map((u) => u.id);
    await tx
      .delete(userNotificationPreferences)
      .where(inArray(userNotificationPreferences.userId, userIds));
    await tx.delete(users).where(inArray(users.id, userIds));
    deletedUsers = usersHere.length;
  }

  await tx.delete(brokerages).where(eq(brokerages.id, bId));

  return { leads: leadIds.length, messages: delMsgs.length, users: deletedUsers };
}

async function main() {
  console.log(
    `\n=== Test-brokerage cleanup — ${APPLY ? "APPLY (DESTRUCTIVE)" : "DRY RUN (no changes)"} ===\n`
  );

  // ── Step 1: idempotent texting fix ──
  const [fixTarget] = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      sid: brokerages.twilioMessagingServiceSid,
    })
    .from(brokerages)
    .where(eq(brokerages.id, TEXTING_FIX_BROKERAGE_ID));

  if (!fixTarget) {
    console.log(
      `[texting-fix] brokerage ${TEXTING_FIX_BROKERAGE_ID} not found — nothing to fix.`
    );
  } else if (fixTarget.sid) {
    if (APPLY) {
      await db
        .update(brokerages)
        .set({ twilioMessagingServiceSid: null, updatedAt: new Date() })
        .where(eq(brokerages.id, TEXTING_FIX_BROKERAGE_ID));
      console.log(
        `[texting-fix] CLEARED twilioMessagingServiceSid on ${fixTarget.id} (${fixTarget.name}).`
      );
    } else {
      console.log(
        `[texting-fix] WOULD CLEAR twilioMessagingServiceSid on ${fixTarget.id} (${fixTarget.name}) — currently set.`
      );
    }
  } else {
    console.log(
      `[texting-fix] ${fixTarget.id} (${fixTarget.name}) already has no messaging service SID — no action.`
    );
  }

  // ── Step 2: full brokerage table ──
  const allBrokerages = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      twilioFromNumber: brokerages.twilioFromNumber,
      messagingServiceSid: brokerages.twilioMessagingServiceSid,
      subscriptionStatus: brokerages.subscriptionStatus,
    })
    .from(brokerages);

  console.log(`\nFound ${allBrokerages.length} brokerage(s) total.\n`);

  type Row = {
    id: string;
    name: string;
    from: string;
    sid: string;
    sub: string;
    leadCount: number;
    messageCount: number;
    userCount: number;
    decision: string;
  };

  const rows: Row[] = [];
  const candidates: Row[] = [];

  for (const b of allBrokerages) {
    const leadCount = await countWhere(leads, b.id);
    const messageCount = await countWhere(messages, b.id);
    const userCount = await countWhere(users, b.id);

    let decision: string;
    if (isReview(b.id)) {
      decision = "REVIEW (left untouched)";
    } else if (DELETE_ALLOWLIST.has(b.id)) {
      if (leadCount === 0 && messageCount === 0) {
        decision = "DELETE_CANDIDATE";
      } else {
        decision = `KEEP (has ${leadCount} lead(s), ${messageCount} message(s))`;
      }
    } else {
      decision = "KEEP (not in allow-list)";
    }

    const row: Row = {
      id: b.id,
      name: b.name ?? "",
      from: b.twilioFromNumber ?? "(none)",
      sid: b.messagingServiceSid ?? "(none)",
      sub: b.subscriptionStatus ?? "(none)",
      leadCount,
      messageCount,
      userCount,
      decision,
    };
    rows.push(row);
    if (decision === "DELETE_CANDIDATE") candidates.push(row);
  }

  // Print table.
  console.log(
    [
      "id".padEnd(36),
      "name".padEnd(22),
      "from".padEnd(14),
      "msgSvcSid".padEnd(36),
      "sub".padEnd(10),
      "leads".padStart(5),
      "msgs".padStart(5),
      "users".padStart(5),
      "DECISION",
    ].join(" | ")
  );
  console.log("-".repeat(170));
  for (const r of rows) {
    console.log(
      [
        r.id.padEnd(36),
        (r.name.length > 22 ? r.name.slice(0, 19) + "..." : r.name).padEnd(22),
        r.from.padEnd(14),
        r.sid.padEnd(36),
        r.sub.padEnd(10),
        String(r.leadCount).padStart(5),
        String(r.messageCount).padStart(5),
        String(r.userCount).padStart(5),
        r.decision,
      ].join(" | ")
    );
  }

  console.log(
    `\nTotal brokerages: ${rows.length} | DELETE_CANDIDATES: ${candidates.length}`
  );
  if (candidates.length > 0) {
    console.log("\nCandidate brokerage IDs:");
    for (const c of candidates) {
      console.log(`  - ${c.id}  (${c.name || "no name"})`);
    }
  }

  if (!APPLY) {
    console.log(
      "\nDRY RUN complete. Nothing was changed or deleted. Re-run with --apply to act.\n"
    );
    return;
  }

  // --apply path: delete candidates, each in its own transaction with try/catch.
  console.log(`\n=== APPLY: deleting ${candidates.length} candidate(s) ===\n`);
  let deleted = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      const result = await db.transaction(async (tx) =>
        deleteBrokerageCascade(tx, c.id)
      );
      deleted++;
      console.log(
        `  deleted ${c.id} (${c.name || "no name"}) — leads=${result.leads} messages=${result.messages} users=${result.users}`
      );
    } catch (err) {
      failed++;
      console.error(
        `  FAILED ${c.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  console.log(`\nApply summary: deleted=${deleted} failed=${failed}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[cleanup-test-brokerages] error:", err);
    process.exit(1);
  });
