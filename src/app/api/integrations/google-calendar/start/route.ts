import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { buildGoogleAuthUrl } from "@/lib/calendar/google";

export async function GET() {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const authUrl = await buildGoogleAuthUrl(session.userId);
    return NextResponse.redirect(authUrl);
  } catch (err) {
    console.error("[google-cal] Failed to build auth URL:", err);
    return NextResponse.json(
      { error: "Google Calendar is not configured yet" },
      { status: 500 }
    );
  }
}
