import { NextRequest, NextResponse } from "next/server";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { drainCrmWritebackJobs } from "@/lib/integrations/crm-writeback-queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Durable CRM write-back drainer. Keeps provider failures from being lost. */
export async function GET(request: NextRequest) {
  const deny = validateCronSecret(request);
  if (deny) return deny;

  try {
    const result = await withCronHeartbeat("crm-writeback", () => drainCrmWritebackJobs());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    console.info(
      `[cron/crm-writeback] requeuedStuck=${result.requeuedStuck} processed=${result.processed} completed=${result.completed} failed=${result.failed} dead=${result.dead}`,
    );
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error("[cron/crm-writeback] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
