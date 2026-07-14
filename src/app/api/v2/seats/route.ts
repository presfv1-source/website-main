import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { resolveBrokerage } from "@/lib/db/queries";
import { getSeatUsage } from "@/lib/seats";

export async function GET() {
  try {
    const session = await getSession();
    const deny = requireRole(session, "broker");
    if (deny) return deny;

    const brokerage = await resolveBrokerage(session!.userId);
    const usage = await getSeatUsage(brokerage);
    return NextResponse.json({ success: true, data: usage });
  } catch (err) {
    console.error("[seats GET]", err);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL", message: "Failed to load seat usage" } },
      { status: 500 },
    );
  }
}
