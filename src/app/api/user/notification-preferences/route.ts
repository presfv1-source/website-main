import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUserNotificationPrefs, updateUserNotificationPrefs } from "@/lib/notifications/preferences";
import { getUserByClerkId, getBrokerageById } from "@/lib/db/queries";

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const prefs = await getUserNotificationPrefs(user.id);
    const brokerage = user.brokerageId ? await getBrokerageById(user.brokerageId) : null;
    const diagnostic = {
      userHasPhone: !!user.phone,
      userHasEmail: !!user.email,
      brokerageHasSmsNumber: !!(brokerage?.twilioFromNumber || brokerage?.twilioMessagingServiceSid),
    };
    return NextResponse.json({ success: true, data: prefs, diagnostic });
  } catch (err) {
    console.error("[notification-preferences GET]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid body" }, { status: 400 });
    }

    const ALLOWED_BOOL_KEYS = new Set([
      "smsNewLead", "smsQualifiedLead", "smsEscalation", "smsClaim",
      "smsDailyDigest", "smsWeeklyReport", "smsAppointmentBooked",
      "emailNewLead", "emailQualifiedLead", "emailEscalation", "emailClaim",
      "emailDailyDigest", "emailWeeklyReport", "emailAppointmentBooked",
      "inAppNewLead", "inAppQualifiedLead", "inAppEscalation", "inAppClaim",
      "inAppDailyDigest", "inAppWeeklyReport", "inAppAppointmentBooked",
    ]);
    const VALID_NOTIFY_VIA = new Set(["sms", "email", "both"]);

    const sanitized: Record<string, boolean | string> = {};
    for (const [key, value] of Object.entries(body)) {
      if (ALLOWED_BOOL_KEYS.has(key) && typeof value === "boolean") {
        sanitized[key] = value;
      } else if (key === "notifyVia" && typeof value === "string" && VALID_NOTIFY_VIA.has(value)) {
        sanitized[key] = value;
      }
    }

    if (Object.keys(sanitized).length === 0) {
      return NextResponse.json({ success: false, error: "No valid preferences provided" }, { status: 400 });
    }

    const updated = await updateUserNotificationPrefs(user.id, sanitized);
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[notification-preferences PUT]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
