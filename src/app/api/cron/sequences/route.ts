import { NextRequest, NextResponse } from "next/server";
import { processPendingSequences } from "@/lib/pipeline/sequences";
import { validateCronSecret } from "@/lib/cron-auth";
import { isCronOverlapSkipped, withCronHeartbeat } from "@/lib/cron-heartbeat";

export async function GET(request: NextRequest) {
  try {
    const deny = validateCronSecret(request);
    if (deny) return deny;

    const results = await withCronHeartbeat("sequences", () => processPendingSequences());
    if (isCronOverlapSkipped(results)) return NextResponse.json({ success: true, ...results });

    const sent = results.filter(r => r.sent).length;
    const failed = results.filter(r => !r.sent).length;

    console.info(`[cron/sequences] Processed ${results.length} pending steps: ${sent} sent, ${failed} failed`);

    return NextResponse.json({
      success: true,
      data: { processed: results.length, sent, failed, details: results },
    });
  } catch (err) {
    console.error("[cron/sequences]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  return GET(request);
}
