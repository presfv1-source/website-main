import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

/**
 * Current user's own calendar-connection status. Available to every signed-in
 * role (agents included) — it only ever reads the caller's own row.
 */
export async function GET() {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const where = session.dbUserId
    ? eq(users.id, session.dbUserId)
    : eq(users.clerkId, session.userId);

  const [user] = await db
    .select({
      calendarConnected: users.calendarConnected,
      calendarEmail: users.calendarEmail,
      calendarProvider: users.calendarProvider,
    })
    .from(users)
    .where(where)
    .limit(1);

  return NextResponse.json({
    success: true,
    data: {
      connected: !!user?.calendarConnected,
      email: user?.calendarEmail ?? null,
      provider: user?.calendarProvider ?? null,
    },
  });
}
