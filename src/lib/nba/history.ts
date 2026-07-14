import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import type { NbaHistoryEntry } from "@/lib/db/schema";

const MAX_HISTORY = 50;

export async function appendNbaHistory(
  leadId: string,
  entry: NbaHistoryEntry
): Promise<void> {
  await db
    .update(leads)
    .set({
      nbaHistory: sql`(
        SELECT jsonb_agg(e)
        FROM (
          SELECT e FROM jsonb_array_elements(
            COALESCE(${leads.nbaHistory}, '[]'::jsonb) || ${JSON.stringify(entry)}::jsonb
          ) AS e
          ORDER BY (e->>'computedAt') DESC
          LIMIT ${MAX_HISTORY}
        ) sub(e)
      )`,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, leadId));
}

export function buildNbaHistoryEntry(
  action: string,
  reason: string,
  riskLevel: string,
  qualificationPct: number
): NbaHistoryEntry {
  return {
    action,
    reason,
    computedAt: new Date().toISOString(),
    riskLevel,
    qualificationPct,
  };
}
