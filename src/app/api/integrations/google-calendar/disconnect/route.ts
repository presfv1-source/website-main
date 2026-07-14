import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { disconnectCalendar } from "@/lib/calendar/google";

export async function POST() {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await disconnectCalendar({ dbUserId: session.dbUserId, clerkId: session.userId });
  return NextResponse.json({ success: true });
}
