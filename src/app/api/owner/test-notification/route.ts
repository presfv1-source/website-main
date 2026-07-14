import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requireSuperAdmin } from "@/lib/guards";
import { sendEmail } from "@/lib/email";
import { renderEmailShell } from "@/lib/email/shell";
import { sendSms } from "@/lib/twilio";
import { db } from "@/lib/db/index";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function POST() {
  const session = await getSession();
  const deny = requireSuperAdmin(session);
  if (deny) return deny;

  const results: { email?: string; sms?: string } = {};

  try {
    const adminUser = await db
      .select({ email: users.email, phone: users.phone })
      .from(users)
      .where(eq(users.clerkId, session!.userId))
      .limit(1);

    const email = adminUser[0]?.email;
    const phone = adminUser[0]?.phone;

    if (email) {
      const emailResult = await sendEmail({
        to: email,
        subject: "LeadHandler Test Notification",
        html: renderEmailShell({
          preheader: "LeadHandler notification system test",
          headerLabel: "System Test",
          eyebrow: "Test notification",
          title: "Email delivery confirmed",
          body: `
            <p style="margin: 0 0 12px; color: #475569; font-size: 14px; line-height: 1.6;">This is a test notification from the LeadHandler platform. If you received this, email notifications are working correctly.</p>
            <p style="margin: 0; color: #94a3b8; font-size: 12px;">Sent at ${new Date().toLocaleString()}</p>
          `,
          footer: { kind: "internal" },
        }),
      });
      results.email = emailResult ? "sent" : "failed";
    } else {
      results.email = "no_email_on_file";
    }

    if (phone) {
      const smsResult = await sendSms({
        to: phone,
        body: `[LeadHandler Test] Notification system check — ${new Date().toLocaleTimeString()}. If you see this, SMS is working.`,
      });
      results.sms = smsResult?.queued ? "sent" : "failed";
    } else {
      results.sms = "no_phone_on_file";
    }

    return NextResponse.json({ success: true, results });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
