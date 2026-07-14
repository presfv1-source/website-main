import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const VALID_DAYS = [0, 1, 2, 3, 4, 5, 6];

export async function GET() {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [user] = await db.select({
    workingDays: users.workingDays,
    workingHoursStart: users.workingHoursStart,
    workingHoursEnd: users.workingHoursEnd,
    timezone: users.timezone,
    calendarConnected: users.calendarConnected,
    calendarProvider: users.calendarProvider,
    calendarEmail: users.calendarEmail,
  }).from(users).where(eq(users.clerkId, session.userId)).limit(1);

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, data: user });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const updates: Record<string, unknown> = { updatedAt: new Date() };

  if (body.workingDays !== undefined) {
    if (!Array.isArray(body.workingDays) || !body.workingDays.every((d: unknown) => typeof d === "number" && VALID_DAYS.includes(d))) {
      return NextResponse.json({ error: "Invalid working days" }, { status: 400 });
    }
    updates.workingDays = body.workingDays;
  }

  if (body.workingHoursStart !== undefined) {
    const h = Number(body.workingHoursStart);
    if (isNaN(h) || h < 0 || h > 23) {
      return NextResponse.json({ error: "Invalid start hour" }, { status: 400 });
    }
    updates.workingHoursStart = h;
  }

  if (body.workingHoursEnd !== undefined) {
    const h = Number(body.workingHoursEnd);
    if (isNaN(h) || h < 0 || h > 23) {
      return NextResponse.json({ error: "Invalid end hour" }, { status: 400 });
    }
    updates.workingHoursEnd = h;
  }

  if (body.timezone !== undefined) {
    if (typeof body.timezone !== "string" || body.timezone.length > 100) {
      return NextResponse.json({ error: "Invalid timezone" }, { status: 400 });
    }
    updates.timezone = body.timezone;
  }

  await db.update(users).set(updates).where(eq(users.clerkId, session.userId));

  return NextResponse.json({ success: true });
}
