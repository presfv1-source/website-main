import { NextRequest, NextResponse } from "next/server";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";
import { processRetryQueue } from "@/lib/sms-queue";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Outbound SMS retry drainer. `sendSmsWithRetry` enqueues into sms_queue when
 * an immediate Twilio send throws; this cron is what actually drains that
 * queue with backoff. It previously had NO scheduler — enqueued retries never
 * ran (found during the zero-miss reliability pass).
 */
export async function GET(req: NextRequest) {
  const deny = validateCronSecret(req);
  if (deny) return deny;

  try {
    const start = Date.now();
    const result = await withCronHeartbeat("sms-queue", () => processRetryQueue());
    if (isCronOverlapSkipped(result)) return NextResponse.json({ success: true, ...result });
    const elapsed = Date.now() - start;
    console.info(
      `[cron/sms-queue] Completed in ${elapsed}ms — processed=${result.processed} sent=${result.succeeded} failed=${result.failed}`,
    );
    return NextResponse.json({ success: true, elapsedMs: elapsed, ...result });
  } catch (err) {
    console.error("[cron/sms-queue] Error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
