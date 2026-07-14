import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { exchangeCodeForTokens, saveCalendarConnection } from "@/lib/calendar/google";

export async function GET(req: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "";

  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.redirect(`${appUrl}/app/settings?calendar=error&reason=unauthorized`);
  }

  // Agents connect their own calendar from the Account page; brokers/admins
  // from Settings → Connections. Land each role back where they started.
  const role = session.effectiveRole ?? session.role;
  const returnPath = role === "agent" ? "/app/account" : "/app/settings";

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const error = req.nextUrl.searchParams.get("error");

  if (error) {
    console.error(`[google-cal] OAuth error: ${error}`);
    return NextResponse.redirect(`${appUrl}${returnPath}?calendar=error&reason=${error}`);
  }

  if (!code || !state) {
    return NextResponse.redirect(`${appUrl}${returnPath}?calendar=error&reason=missing_params`);
  }

  try {
    const stateData = JSON.parse(Buffer.from(state, "base64url").toString());
    const stateUserId = stateData.userId;

    if (stateUserId !== session.userId) {
      console.error(`[google-cal] State userId mismatch: state=${stateUserId}, session=${session.userId}`);
      return NextResponse.redirect(`${appUrl}${returnPath}?calendar=error&reason=state_mismatch`);
    }

    const tokens = await exchangeCodeForTokens(code);
    await saveCalendarConnection({ dbUserId: session.dbUserId, clerkId: session.userId }, tokens);

    console.info(`[google-cal] Connected calendar for user ${session.userId} (${tokens.email})`);
    return NextResponse.redirect(`${appUrl}${returnPath}?calendar=connected`);
  } catch (err) {
    console.error("[google-cal] Callback error:", err);
    return NextResponse.redirect(`${appUrl}${returnPath}?calendar=error&reason=token_exchange`);
  }
}
