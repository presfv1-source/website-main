import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sendEmail, sendInternalAlert } from "@/lib/email";
import { rateLimitByIp } from "@/lib/rate-limit";

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name."),
  email: z.string().email("Enter a valid email."),
  brokerage: z.string().trim().optional(),
  website: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  source: z.string().trim().max(80).optional(),
});

function clean(value: string) {
  return value.replace(/[<>]/g, "");
}

function confirmationHtml(name: string): string {
  return `
  <div style="font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
    <h1 style="font-size: 22px; margin: 0 0 12px;">Your LeadHandler pipeline audit is on the way</h1>
    <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px;">
      Thanks, ${clean(name)}. We will mystery-shop your lead funnel and show you how fast a new online lead gets a first response, plus where leads may be slipping through.
    </p>
    <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px;">
      You will hear back from us shortly with your results.
    </p>
    <p style="color: #94a3b8; font-size: 13px;">The LeadHandler team</p>
  </div>`;
}

export async function POST(request: NextRequest) {
  const limit = rateLimitByIp(request, 5, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please try again shortly." } },
      { status: 429 },
    );
  }

  const json = await request.json().catch(() => ({}));
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const message = parsed.error.issues?.[0]?.message || "Please check the form and try again.";
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message } },
      { status: 400 },
    );
  }

  const data = parsed.data;
  const email = data.email.trim().toLowerCase();
  const source = data.source || "audit_page";

  void sendInternalAlert(
    "Pipeline audit request",
    `${data.name} (${email}) requested a pipeline audit.\n\nBrokerage: ${data.brokerage || "not provided"}\nWebsite / lead source: ${data.website || "not provided"}\nPhone: ${data.phone || "not provided"}\nSource: ${source}\n\nRun the audit and send the report.`,
    { immediate: true },
  );

  await sendEmail({
    to: email,
    subject: "Your LeadHandler pipeline audit is on the way",
    html: confirmationHtml(data.name),
    text: `Thanks ${data.name}. We will mystery-shop your lead funnel and send your results shortly. The LeadHandler team`,
    replyTo: "support@leadhandler.ai",
  });

  return NextResponse.json({ success: true });
}
