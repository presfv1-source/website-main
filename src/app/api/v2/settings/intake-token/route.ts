import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guards";
import { rotateBrokeragePublicIntakeToken } from "@/lib/intake-tokens";

export async function PATCH() {
  const session = await getSession();
  const deny = requireRole(session, "broker");
  if (deny) return deny;

  const token = await rotateBrokeragePublicIntakeToken(session!.brokerageId!);
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai").replace(/\/$/, "");

  return NextResponse.json({
    success: true,
    publicIntakeToken: token,
    emailForwardingAddress: `leads-${token}@in.leadhandler.ai`,
    publicFormUrl: `${appUrl}/intake/${token}`,
  });
}
