import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { syncAgentRoster, syncLeadsFromCrm, syncTagsFromCrm } from "@/lib/integrations/crm-sync";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";

export async function GET(request: NextRequest) {
  const deny = validateCronSecret(request);
  if (deny) return deny;

  const results = await withCronHeartbeat("crm-sync", async () => {
    const connections = await db
      .select()
      .from(crmConnections)
      .where(eq(crmConnections.status, "connected"));

    const out: Array<{ brokerageId: string; provider: string; roster: unknown; tags: unknown; leads?: unknown }> = [];

    for (const conn of connections) {
      const config = (conn.config ?? {}) as Record<string, unknown>;
      if (config.enabled === false) continue;

      try {
        const roster = await syncAgentRoster(conn.brokerageId, conn.provider);
        const tags = await syncTagsFromCrm(conn.brokerageId, conn.provider);
        const cursor = typeof config.fubReconciliationCursor === "string"
          ? config.fubReconciliationCursor
          : null;
        const leads = conn.provider === "followupboss" && cursor
          ? await syncLeadsFromCrm(conn.brokerageId, conn.provider, {
              maxLeads: 200,
              pageSize: 50,
              since: cursor,
            })
          : undefined;
        out.push({ brokerageId: conn.brokerageId, provider: conn.provider, roster, tags, leads });
      } catch (err) {
        console.error(`[cron/crm-sync] Failed for brokerage ${conn.brokerageId}:`, err);
        out.push({
          brokerageId: conn.brokerageId,
          provider: conn.provider,
          roster: { error: err instanceof Error ? err.message : "Unknown error" },
          tags: { error: "skipped" },
          leads: { error: "skipped" },
        });
      }
    }
    return out;
  });

  if (isCronOverlapSkipped(results)) {
    return NextResponse.json({ success: true, ...results });
  }

  return NextResponse.json({ success: true, synced: results.length, results });
}
