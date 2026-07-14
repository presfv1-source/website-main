import { NextRequest, NextResponse } from "next/server";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { drainInboundJobs } from "@/lib/inbound/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Inbound-jobs drainer (zero-miss layer). Requeues stuck `processing` rows and
 * retries `failed`/orphaned-`pending` jobs with backoff. SMS/email may dispatch
 * inline after persistence; CRM webhook notifications are deliberately picked
 * up only here so the provider receives a fast acknowledgment with no remote
 * fetch on its request path.
 */
export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const start = Date.now();
    const result = await withCronHeartbeat("inbound-jobs", () => drainInboundJobs());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    const elapsed = Date.now() - start;
    console.info(
      `[cron/inbound-jobs] Completed in ${elapsed}ms — requeuedStuck=${result.requeuedStuck} processed=${result.processed} completed=${result.completed} failed=${result.failed}`,
    );
    return NextResponse.json({ success: true, elapsedMs: elapsed, ...result });
  } catch (err) {
    console.error("[cron/inbound-jobs] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
