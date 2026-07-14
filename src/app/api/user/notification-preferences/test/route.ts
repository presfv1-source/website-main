import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getUserByClerkId, getBrokerageById } from "@/lib/db/queries";
import { getUserNotificationPrefs, resolveOwnerChannels } from "@/lib/notifications/preferences";
import { sendEmail, EMAIL_SUPPORT } from "@/lib/email";
import { sendNotificationSms } from "@/lib/notifications/sms-delivery-log";
import { renderEmailShell, calloutBox } from "@/lib/email/shell";

export const dynamic = "force-dynamic";

type ChannelResult =
  | { status: "sent" }
  | { status: "skipped"; reason: string }
  | { status: "failed"; error: string };

export async function POST() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const user = await getUserByClerkId(session.userId);
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const brokerage = user.brokerageId ? await getBrokerageById(user.brokerageId) : null;
    const prefs = await getUserNotificationPrefs(user.id);

    // Use "qualified_lead" as the proxy event — that's the most commonly
    // expected owner notification, so a successful test there mirrors the
    // production code path the owner cares about most.
    const channels = resolveOwnerChannels(
      { id: user.id, phone: user.phone, email: user.email },
      brokerage,
      "qualified_lead",
      prefs,
    );

    const smsBody =
      `LeadHandler test text - your notifications are wired up. ` +
      `Reply STOP to opt out.`;

    const emailSubject = "LeadHandler — Test notification";
    const emailHtml = renderEmailShell({
      variant: "default",
      preheader: "This is a test notification from LeadHandler.",
      headerLabel: "Test Notification",
      eyebrow: "Test notification",
      title: "Your notifications are working",
      body: calloutBox({
        accent: "default",
        text:
          "You triggered this from Settings → Notifications to verify delivery. " +
          "This test uses the same delivery path, business texting number, and email transport that real owner alerts use.",
      }),
      footer: brokerage?.name
        ? { kind: "brokerage", brokerageName: brokerage.name }
        : { kind: "note", text: "LeadHandler.ai" },
    });
    const emailText = "This is a test notification from LeadHandler. Your notifications are wired up.";

    let smsResult: ChannelResult;
    if (channels.sms.send) {
      try {
        await sendNotificationSms({
          purpose: "qualification_notification",
          to: user.phone!,
          body: smsBody,
          from: brokerage?.twilioFromNumber ?? undefined,
          messagingServiceSid: brokerage?.twilioMessagingServiceSid ?? null,
          brokerageId: brokerage?.id ?? null,
          recipientUserId: user.id,
        });
        smsResult = { status: "sent" };
      } catch (err) {
        smsResult = {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      smsResult = { status: "skipped", reason: channels.sms.reason ?? "unknown" };
    }

    let emailResult: ChannelResult;
    if (channels.email.send) {
      try {
        const sent = await sendEmail({
          to: user.email!,
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
          replyTo: EMAIL_SUPPORT,
        });
        emailResult = sent
          ? { status: "sent" }
          : { status: "failed", error: "Email provider returned null" };
      } catch (err) {
        emailResult = {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      emailResult = { status: "skipped", reason: channels.email.reason ?? "unknown" };
    }

    return NextResponse.json({ success: true, data: { smsResult, emailResult } });
  } catch (err) {
    console.error("[notification-preferences/test]", err);
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
