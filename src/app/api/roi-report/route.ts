import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimitByIp } from "@/lib/rate-limit";
import { sendEmail, sendInternalAlert } from "@/lib/email";

// Public "email me this ROI report" capture. No DB: the prospect gets the
// breakdown, the founder gets an instant lead alert (forward to FUB as needed).

const schema = z.object({
  email: z.string().email(),
  leads: z.number().optional(),
  closeRate: z.number().optional(),
  avgCommission: z.number().optional(),
  additionalConversations: z.number().optional(),
  additionalClosings: z.number().optional(),
  additionalGrossCommission: z.number().optional(),
  netMonthly: z.number().optional(),
  annualImpact: z.number().optional(),
  roiMultiple: z.number().optional(),
});

const usd = (n?: number) =>
  typeof n === "number" ? `$${Math.round(n).toLocaleString("en-US")}` : "—";

function reportHtml(d: z.infer<typeof schema>): string {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai").replace(/\/$/, "");
  return `
  <div style="font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a;">
    <h1 style="font-size: 22px; margin: 0 0 8px;">Your LeadHandler ROI estimate</h1>
    <p style="color: #64748b; font-size: 14px; margin: 0 0 20px;">Based on the numbers you entered on leadhandler.ai.</p>
    <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
      <tr><td style="padding: 8px 0; color: #64748b;">Monthly online leads</td><td style="padding: 8px 0; text-align: right; font-weight: 600;">${d.leads?.toLocaleString("en-US") ?? "—"}</td></tr>
      <tr><td style="padding: 8px 0; color: #64748b;">Additional conversations / mo</td><td style="padding: 8px 0; text-align: right; font-weight: 600;">+${d.additionalConversations != null ? Math.round(d.additionalConversations) : "—"}</td></tr>
      <tr><td style="padding: 8px 0; color: #64748b;">Projected additional closings / mo</td><td style="padding: 8px 0; text-align: right; font-weight: 600;">+${d.additionalClosings != null ? d.additionalClosings.toFixed(1) : "—"}</td></tr>
      <tr><td style="padding: 12px 0; color: #0f172a; font-weight: 700; border-top: 1px solid #e2e8f0;">Projected commission impact / mo</td><td style="padding: 12px 0; text-align: right; font-weight: 700; color: #16a34a; border-top: 1px solid #e2e8f0;">${usd(d.additionalGrossCommission)}</td></tr>
      <tr><td style="padding: 8px 0; color: #64748b;">Annual impact</td><td style="padding: 8px 0; text-align: right; font-weight: 600;">${usd(d.annualImpact)}</td></tr>
      <tr><td style="padding: 8px 0; color: #64748b;">Estimated ROI</td><td style="padding: 8px 0; text-align: right; font-weight: 600;">${d.roiMultiple != null ? d.roiMultiple.toFixed(1) + "x" : "—"}</td></tr>
    </table>
    <div style="margin: 28px 0;">
      <a href="${appUrl}/book" style="display: inline-block; background: #2563eb; color: #fff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 12px 24px; border-radius: 12px;">Book a demo to make it real →</a>
    </div>
    <p style="color: #94a3b8; font-size: 12px; line-height: 1.6;">Model estimate only. Results depend on lead quality, source mix, team responsiveness, routing, and local market conditions.</p>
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
    return NextResponse.json(
      { success: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid email." } },
      { status: 400 },
    );
  }
  const d = parsed.data;
  const email = d.email.trim().toLowerCase();

  // Send the report to the prospect.
  await sendEmail({
    to: email,
    subject: "Your LeadHandler ROI estimate",
    html: reportHtml(d),
    text: `Your LeadHandler ROI estimate — projected commission impact ${usd(d.additionalGrossCommission)}/mo, annual ${usd(d.annualImpact)}, ROI ${d.roiMultiple?.toFixed(1) ?? "—"}x. Book a demo: ${(process.env.NEXT_PUBLIC_APP_URL || "https://leadhandler.ai").replace(/\/$/, "")}/book`,
    replyTo: "support@leadhandler.ai",
  });

  // Notify the founder of the captured lead.
  void sendInternalAlert(
    "ROI calculator capture",
    `${email} requested their ROI report.\n\nLeads/mo: ${d.leads ?? "—"} · Projected impact: ${usd(d.additionalGrossCommission)}/mo · Annual: ${usd(d.annualImpact)} · ROI: ${d.roiMultiple?.toFixed(1) ?? "—"}x`,
    { immediate: true },
  );

  return NextResponse.json({ success: true });
}
