import { db } from "@/lib/db";
import { rescueCampaignRuns, leads } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { projectedLeadValue } from "./value";

export interface LastRescueCampaignMeta {
  runId?: string;
  playbook?: string;
  sentAt?: string;
  attributedReply?: boolean;
  attributedReactivated?: boolean;
  attributedCommitted?: boolean;
  attributedClosed?: boolean;
}

type AttributionFlag =
  | "attributedReply"
  | "attributedReactivated"
  | "attributedCommitted"
  | "attributedClosed";

async function readFreshCampaignMeta(
  leadId: string,
): Promise<LastRescueCampaignMeta | null> {
  const rows = await db
    .select({ metadata: leads.metadata })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);
  const meta = (rows[0]?.metadata ?? {}) as Record<string, unknown>;
  const lc = meta.lastRescueCampaign;
  if (!lc || typeof lc !== "object") return null;
  return lc as LastRescueCampaignMeta;
}

async function setFlagAtomically(leadId: string, flag: AttributionFlag): Promise<void> {
  await db
    .update(leads)
    .set({
      metadata: sql`jsonb_set(coalesce(${leads.metadata}, '{}'::jsonb), ${`{lastRescueCampaign,${flag}}`}, 'true'::jsonb, true)`,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId));
}

async function bumpRun(
  runId: string,
  field: "repliesCount" | "reactivatedCount" | "committedCount" | "closedCount",
  extraDollars = 0,
): Promise<void> {
  const col =
    field === "repliesCount"
      ? rescueCampaignRuns.repliesCount
      : field === "reactivatedCount"
        ? rescueCampaignRuns.reactivatedCount
        : field === "committedCount"
          ? rescueCampaignRuns.committedCount
          : rescueCampaignRuns.closedCount;
  const setClause: Record<string, unknown> = {
    [field]: sql`${col} + 1`,
    updatedAt: new Date(),
  };
  if (extraDollars > 0) {
    setClause.attributedDollars = sql`${rescueCampaignRuns.attributedDollars} + ${extraDollars}`;
  }
  await db.update(rescueCampaignRuns).set(setClause).where(eq(rescueCampaignRuns.id, runId));
}

async function attributeOnce(
  leadId: string,
  flag: AttributionFlag,
  field: "repliesCount" | "reactivatedCount" | "committedCount" | "closedCount",
  extraDollars = 0,
): Promise<void> {
  try {
    const campaign = await readFreshCampaignMeta(leadId);
    if (!campaign?.runId) return;
    if (campaign[flag]) return;
    await bumpRun(campaign.runId, field, extraDollars);
    await setFlagAtomically(leadId, flag);
  } catch (err) {
    console.warn(`[rescue/attribution] ${flag} bump failed:`, err instanceof Error ? err.message : err);
  }
}

export async function attributeRescueReply(lead: {
  id: string;
  rescueSentAt: Date | null;
}): Promise<void> {
  if (!lead.rescueSentAt) return;
  await attributeOnce(lead.id, "attributedReply", "repliesCount");
}

export async function attributeRescueReactivated(lead: { id: string }): Promise<void> {
  await attributeOnce(lead.id, "attributedReactivated", "reactivatedCount");
}

export async function attributeRescueCommitted(lead: {
  id: string;
  budget: string | null;
}): Promise<void> {
  const dollars = projectedLeadValue(lead.budget);
  await attributeOnce(lead.id, "attributedCommitted", "committedCount", dollars);
}

export async function attributeRescueClosed(lead: { id: string }): Promise<void> {
  await attributeOnce(lead.id, "attributedClosed", "closedCount");
}
