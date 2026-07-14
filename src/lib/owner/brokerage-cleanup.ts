import { and, eq, inArray, ne } from "drizzle-orm";
import type { db } from "@/lib/db";
import {
  agentTasks,
  brokerages,
  crmAgentMappings,
  crmConnections,
  crmTags,
  featureFlags,
  followUpSequences,
  inAppNotifications,
  intakeLogs,
  leadEvents,
  leadNotes,
  leads,
  leadSequences,
  messages,
  notificationLogs,
  optOuts,
  outboundWebhooks,
  ownerAuditLog,
  ownershipAuditLog,
  overrideLogs,
  playbooks,
  replyTemplates,
  rescueCampaignRuns,
  routingRules,
  smsQueue,
  twilioNumberLog,
  userNotificationPreferences,
  users,
  webhookDeliveries,
} from "@/lib/db/schema";

type DbExecutor = Pick<typeof db, "delete" | "select">;

export type BrokerageCleanupCounts = {
  leads: number;
  messages: number;
  agentTasks: number;
  smsQueue: number;
  intakeLogs: number;
  inAppNotifications: number;
  notificationLogs: number;
  leadNotes: number;
  leadSequences: number;
  leadEvents: number;
  ownershipAuditLog: number;
  overrideLogs: number;
  followUpSequences: number;
  playbooks: number;
  replyTemplates: number;
  routingRules: number;
  webhookDeliveries: number;
  outboundWebhooks: number;
  optOuts: number;
  featureFlags: number;
  crmAgentMappings: number;
  crmTags: number;
  crmConnections: number;
  rescueCampaignRuns: number;
  twilioNumberLog: number;
  ownerAuditLog: number;
  userNotificationPreferences: number;
  users: number;
  brokerages: number;
  clerkIdsQueuedForDeletion: number;
};

export type DeleteBrokerageCascadeOptions = {
  deleteBrokerageRow?: boolean;
  deleteBrokerageConfig?: boolean;
  deleteUsers?: boolean;
  excludeUserEmail?: string;
  deleteOwnerAuditLog?: boolean;
};

export type DeleteBrokerageCascadeResult = {
  counts: BrokerageCleanupCounts;
  deletedDbUsers: Array<{ id: string; email: string; clerkId: string | null }>;
  clerkIdsQueuedForDeletion: string[];
};

export function createBrokerageCleanupCounts(): BrokerageCleanupCounts {
  return {
    leads: 0,
    messages: 0,
    agentTasks: 0,
    smsQueue: 0,
    intakeLogs: 0,
    inAppNotifications: 0,
    notificationLogs: 0,
    leadNotes: 0,
    leadSequences: 0,
    leadEvents: 0,
    ownershipAuditLog: 0,
    overrideLogs: 0,
    followUpSequences: 0,
    playbooks: 0,
    replyTemplates: 0,
    routingRules: 0,
    webhookDeliveries: 0,
    outboundWebhooks: 0,
    optOuts: 0,
    featureFlags: 0,
    crmAgentMappings: 0,
    crmTags: 0,
    crmConnections: 0,
    rescueCampaignRuns: 0,
    twilioNumberLog: 0,
    ownerAuditLog: 0,
    userNotificationPreferences: 0,
    users: 0,
    brokerages: 0,
    clerkIdsQueuedForDeletion: 0,
  };
}

async function deleteReturningId(
  executor: DbExecutor,
  table: any,
  where: any,
) {
  const deleted = await executor.delete(table).where(where).returning({ id: table.id });
  return deleted.length;
}

/**
 * Shared destructive cleanup used by owner tooling and one-off maintenance
 * scripts. By default this preserves the brokerage row and users, matching
 * /api/owner/wipe-brokerage. Set deleteBrokerageRow/deleteUsers for hard
 * deletion of already-reviewed empty test brokerages.
 */
export async function deleteBrokerageCascade(
  executor: DbExecutor,
  brokerageId: string,
  options: DeleteBrokerageCascadeOptions = {},
): Promise<DeleteBrokerageCascadeResult> {
  const counts = createBrokerageCleanupCounts();
  const deletedDbUsers: Array<{ id: string; email: string; clerkId: string | null }> = [];
  const clerkIdsQueuedForDeletion: string[] = [];
  const deleteBrokerageConfig = options.deleteBrokerageConfig === true || options.deleteBrokerageRow === true;

  const leadRows = await executor
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.brokerageId, brokerageId));
  const leadIds = leadRows.map((row) => row.id);
  counts.leads = leadIds.length;

  if (leadIds.length > 0) {
    counts.leadEvents += await deleteReturningId(
      executor,
      leadEvents,
      inArray(leadEvents.leadId, leadIds),
    );
    counts.leadSequences += await deleteReturningId(
      executor,
      leadSequences,
      inArray(leadSequences.leadId, leadIds),
    );
    counts.ownershipAuditLog += await deleteReturningId(
      executor,
      ownershipAuditLog,
      inArray(ownershipAuditLog.leadId, leadIds),
    );
    counts.notificationLogs += await deleteReturningId(
      executor,
      notificationLogs,
      inArray(notificationLogs.leadId, leadIds),
    );
  }

  counts.notificationLogs += await deleteReturningId(
    executor,
    notificationLogs,
    eq(notificationLogs.brokerageId, brokerageId),
  );
  counts.inAppNotifications += await deleteReturningId(
    executor,
    inAppNotifications,
    eq(inAppNotifications.brokerageId, brokerageId),
  );
  counts.leadEvents += await deleteReturningId(
    executor,
    leadEvents,
    eq(leadEvents.brokerageId, brokerageId),
  );
  counts.leadNotes += await deleteReturningId(
    executor,
    leadNotes,
    eq(leadNotes.brokerageId, brokerageId),
  );
  counts.agentTasks += await deleteReturningId(
    executor,
    agentTasks,
    eq(agentTasks.brokerageId, brokerageId),
  );
  counts.messages += await deleteReturningId(
    executor,
    messages,
    eq(messages.brokerageId, brokerageId),
  );
  counts.smsQueue += await deleteReturningId(
    executor,
    smsQueue,
    eq(smsQueue.brokerageId, brokerageId),
  );
  counts.intakeLogs += await deleteReturningId(
    executor,
    intakeLogs,
    eq(intakeLogs.brokerageId, brokerageId),
  );
  counts.overrideLogs += await deleteReturningId(
    executor,
    overrideLogs,
    eq(overrideLogs.brokerageId, brokerageId),
  );
  if (deleteBrokerageConfig) {
    counts.followUpSequences += await deleteReturningId(
      executor,
      followUpSequences,
      eq(followUpSequences.brokerageId, brokerageId),
    );
    counts.playbooks += await deleteReturningId(
      executor,
      playbooks,
      eq(playbooks.brokerageId, brokerageId),
    );
    counts.replyTemplates += await deleteReturningId(
      executor,
      replyTemplates,
      eq(replyTemplates.brokerageId, brokerageId),
    );
    counts.routingRules += await deleteReturningId(
      executor,
      routingRules,
      eq(routingRules.brokerageId, brokerageId),
    );

    const webhookRows = await executor
      .select({ id: outboundWebhooks.id })
      .from(outboundWebhooks)
      .where(eq(outboundWebhooks.brokerageId, brokerageId));
    const webhookIds = webhookRows.map((row) => row.id);
    if (webhookIds.length > 0) {
      counts.webhookDeliveries += await deleteReturningId(
        executor,
        webhookDeliveries,
        inArray(webhookDeliveries.webhookId, webhookIds),
      );
    }
    counts.outboundWebhooks += await deleteReturningId(
      executor,
      outboundWebhooks,
      eq(outboundWebhooks.brokerageId, brokerageId),
    );

    counts.optOuts += await deleteReturningId(
      executor,
      optOuts,
      eq(optOuts.brokerageId, brokerageId),
    );
    counts.featureFlags += await deleteReturningId(
      executor,
      featureFlags,
      eq(featureFlags.brokerageId, brokerageId),
    );
    counts.crmAgentMappings += await deleteReturningId(
      executor,
      crmAgentMappings,
      eq(crmAgentMappings.brokerageId, brokerageId),
    );
    counts.crmTags += await deleteReturningId(
      executor,
      crmTags,
      eq(crmTags.brokerageId, brokerageId),
    );
    counts.crmConnections += await deleteReturningId(
      executor,
      crmConnections,
      eq(crmConnections.brokerageId, brokerageId),
    );
    counts.rescueCampaignRuns += await deleteReturningId(
      executor,
      rescueCampaignRuns,
      eq(rescueCampaignRuns.brokerageId, brokerageId),
    );
    counts.twilioNumberLog += await deleteReturningId(
      executor,
      twilioNumberLog,
      eq(twilioNumberLog.brokerageId, brokerageId),
    );
  }

  if (options.deleteOwnerAuditLog) {
    counts.ownerAuditLog += await deleteReturningId(
      executor,
      ownerAuditLog,
      eq(ownerAuditLog.brokerageId, brokerageId),
    );
  }

  if (leadIds.length > 0) {
    await executor.delete(leads).where(eq(leads.brokerageId, brokerageId));
  }

  if (options.deleteUsers) {
    const userWhere = options.excludeUserEmail
      ? and(eq(users.brokerageId, brokerageId), ne(users.email, options.excludeUserEmail))
      : eq(users.brokerageId, brokerageId);
    const usersHere = await executor
      .select({ id: users.id, clerkId: users.clerkId, email: users.email })
      .from(users)
      .where(userWhere);

    if (usersHere.length > 0) {
      const userIds = usersHere.map((user) => user.id);
      counts.userNotificationPreferences += await deleteReturningId(
        executor,
        userNotificationPreferences,
        inArray(userNotificationPreferences.userId, userIds),
      );
      const deletedUsers = await executor
        .delete(users)
        .where(inArray(users.id, userIds))
        .returning({ id: users.id, email: users.email, clerkId: users.clerkId });
      for (const user of deletedUsers) {
        deletedDbUsers.push(user);
        if (user.clerkId) clerkIdsQueuedForDeletion.push(user.clerkId);
      }
      counts.users = deletedUsers.length;
      counts.clerkIdsQueuedForDeletion = clerkIdsQueuedForDeletion.length;
    }
  }

  if (options.deleteBrokerageRow) {
    const deletedBrokerages = await executor
      .delete(brokerages)
      .where(eq(brokerages.id, brokerageId))
      .returning({ id: brokerages.id });
    counts.brokerages = deletedBrokerages.length;
  }

  return { counts, deletedDbUsers, clerkIdsQueuedForDeletion };
}
