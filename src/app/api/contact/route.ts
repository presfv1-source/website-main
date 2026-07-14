import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { waitlistEntries } from "@/lib/db/schema";
import { sendSms } from "@/lib/sms";
import { sendEmail, EMAIL_FOUNDER } from "@/lib/email";
import { renderEmailShell, detailBox, calloutBox, formatBrokerageTimestamp } from "@/lib/email/shell";
import { formatPhone } from "@/lib/sms/formatters";
import { rateLimitByIp } from "@/lib/rate-limit";

const contactSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  brokerage: z.string().optional(),
  phone: z.string().optional(),
  interest: z.string().optional(),
  message: z.string().min(1),
});

// Optional SMS notification destination for new contact-form submissions.
// Leave CONTACT_NOTIFY_PHONE unset to disable the SMS ping entirely; the
// founder email notification still goes out either way.
const NOTIFY_PHONE = process.env.CONTACT_NOTIFY_PHONE?.trim() || "";
const TWILIO_FROM = process.env.TWILIO_FROM_NUMBER || "";

function buildContactEmailHtml(opts: {
  name: string;
  email: string;
  brokerage?: string;
  phone?: string;
  interest?: string;
  message: string;
}): string {
  const rows: Array<{ label: string; value: string }> = [
    { label: "Name", value: opts.name },
    { label: "Email", value: opts.email },
  ];
  if (opts.brokerage) rows.push({ label: "Brokerage", value: opts.brokerage });
  if (opts.phone) rows.push({ label: "Phone", value: formatPhone(opts.phone) });
  if (opts.interest) rows.push({ label: "Interest", value: opts.interest });

  const detailHtml = detailBox({ accent: "info", rows });
  const messageHtml = calloutBox({ accent: "default", label: "Message", text: opts.message });

  const timestamp = formatBrokerageTimestamp(new Date(), "America/Chicago");
  const subjectTag = opts.brokerage ? `${opts.name} — ${opts.brokerage}` : opts.name;

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://leadhandler.ai").replace(/\/$/, "");

  return renderEmailShell({
    preheader: `New contact: ${opts.name}${opts.brokerage ? ` from ${opts.brokerage}` : ""}`,
    headerLabel: "Contact Form",
    eyebrow: "New contact",
    title: subjectTag,
    subtitle: timestamp,
    body: `${detailHtml}${messageHtml}`,
    cta: { label: "Open in dashboard", href: `${appUrl}/app/leads` },
    footer: { kind: "note", text: "Reply directly to this email to respond to the sender." },
  });
}

export async function POST(request: NextRequest) {
  const limit = rateLimitByIp(request, 5, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please try again shortly." } },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: parsed.error.message } },
      { status: 400 }
    );
  }

  const sourceBits = [
    "contact",
    parsed.data.phone ? `phone=${parsed.data.phone}` : null,
    parsed.data.interest ? `interest=${parsed.data.interest}` : null,
    parsed.data.message,
  ].filter(Boolean);
  const source = sourceBits.join(" | ");

  try {
    await db.insert(waitlistEntries).values({
      email: parsed.data.email.trim().toLowerCase(),
      name: parsed.data.name,
      source,
    });
  } catch (e) {
    console.error("[contact] save failed (continuing for UX):", e);
  }

  const subjectName = parsed.data.brokerage
    ? `${parsed.data.name} — ${parsed.data.brokerage}`
    : parsed.data.name;
  // Subject ≤60 chars: trim if too long.
  let subject = `New contact: ${subjectName}`;
  if (subject.length > 60) subject = subject.slice(0, 57) + "...";

  try {
    await sendEmail({
      to: EMAIL_FOUNDER,
      subject,
      html: buildContactEmailHtml({
        name: parsed.data.name,
        email: parsed.data.email,
        brokerage: parsed.data.brokerage,
        phone: parsed.data.phone,
        interest: parsed.data.interest,
        message: parsed.data.message,
      }),
      text: `New contact from ${parsed.data.name} (${parsed.data.email})${parsed.data.brokerage ? ` — ${parsed.data.brokerage}` : ""}${parsed.data.phone ? ` — ${formatPhone(parsed.data.phone)}` : ""}${parsed.data.interest ? ` — Interest: ${parsed.data.interest}` : ""}:\n\n${parsed.data.message}`,
      replyTo: parsed.data.email,
    });
  } catch (e) {
    console.error("[contact] Email notification failed (non-blocking):", e);
  }

  if (TWILIO_FROM && NOTIFY_PHONE) {
    try {
      const preview = parsed.data.message.length > 120
        ? parsed.data.message.slice(0, 120) + "..."
        : parsed.data.message;
      await sendSms({
        to: NOTIFY_PHONE,
        from: TWILIO_FROM,
        body: `New contact from ${parsed.data.name} (${parsed.data.email}): ${preview}`,
      });
    } catch (e) {
      console.error("[contact] SMS notification failed (non-blocking):", e);
    }
  }

  return NextResponse.json({ success: true });
}
