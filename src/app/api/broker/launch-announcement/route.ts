import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { sendLaunchAnnouncementToAgents } from "@/lib/notifications/comms";

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const body = await request.json().catch(() => ({}));

    const result = await sendLaunchAnnouncementToAgents(brokerage.id, body.message);

    return NextResponse.json({ success: true, sent: result.sent });
  } catch (err) {
    console.error("[launch-announcement POST]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
