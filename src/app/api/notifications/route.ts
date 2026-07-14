import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUserByClerkId } from "@/lib/db/queries";
import {
  getNotificationsForUser,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
} from "@/lib/notifications/in-app";

function timeAgo(date: Date): string {
  const now = Date.now();
  const diff = now - date.getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const TYPE_DISPLAY: Record<string, { icon: string }> = {
  new_lead: { icon: "lead" },
  qualified_lead: { icon: "lead" },
  lead_claimed: { icon: "system" },
  lead_assigned: { icon: "lead" },
  lead_rerouted: { icon: "system" },
  escalation: { icon: "system" },
  ownership_change: { icon: "system" },
  agent_welcome: { icon: "system" },
  launch: { icon: "system" },
  daily_summary: { icon: "system" },
  weekly_report: { icon: "system" },
  system: { icon: "system" },
};

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ notifications: [], unreadCount: 0 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ notifications: [], unreadCount: 0 });
    }

    const url = new URL(request.url);
    if (url.searchParams.get("countOnly")) {
      const unread = await getUnreadCount(user.id);
      return NextResponse.json({ unreadCount: unread });
    }

    const [notifs, unread] = await Promise.all([
      getNotificationsForUser(user.id, 20),
      getUnreadCount(user.id),
    ]);

    const notifications = notifs.map((n) => ({
      id: n.id,
      type: TYPE_DISPLAY[n.type]?.icon ?? "system",
      title: n.title,
      description: n.body,
      time: timeAgo(n.createdAt),
      read: n.read,
      leadId: n.leadId,
      notificationType: n.type,
    }));

    return NextResponse.json({ notifications, unreadCount: unread });
  } catch {
    return NextResponse.json({ notifications: [], unreadCount: 0 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ success: false }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));

    if (body.markAllRead) {
      await markAllNotificationsRead(user.id);
      return NextResponse.json({ success: true });
    }

    if (body.notificationId) {
      await markNotificationRead(body.notificationId, user.id);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Invalid request" }, { status: 400 });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
