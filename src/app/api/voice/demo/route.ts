import { NextRequest } from "next/server";
import { twimlResponse, twimlSay } from "@/lib/twilio-webhook-helpers";
import { rateLimitByIp } from "@/lib/rate-limit";
import { sendInternalAlert } from "@/lib/email";
import { formatPhone } from "@/lib/sms/formatters";

// Inbound voice greeting for the configured LeadHandler company/demo number.
// Answers, speaks one branded line in a natural voice, hangs up, and pings the
// founder that someone called (hot lead). Intentionally NOT routed through
// /api/webhooks/twilio/voice (that path is the brokerage home-buyer lead qualifier,
// the wrong brain for someone calling LeadHandler itself).
//
// To activate: set the company-owned Twilio number's Voice "A call comes in"
// webhook (HTTP POST) to
//   https://leadhandler.ai/api/voice/demo
// (Optional hardening: verify the Twilio signature before alerting.)

const GREETING =
  "Hi, this is the LeadHandler assistant — this is how I sound when I answer your leads. " +
  "LeadHandler helps real estate brokerages respond to new leads in seconds, qualify them, and book the next step automatically. " +
  "To see it in action, book a demo at leadhandler dot A I. Talk soon!";

function twiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${twimlSay(GREETING, "Polly.Joanna-Neural")}<Hangup/></Response>`;
}

export async function POST(req: NextRequest) {
  // Light abuse backstop on a public endpoint.
  const rl = rateLimitByIp(req, 30, 60_000);
  if (!rl.allowed) {
    return twimlResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
  }

  // Twilio POSTs form-encoded call params. Notify on a real inbound call.
  try {
    const form = await req.formData();
    const from = form.get("From")?.toString();
    if (from) {
      void sendInternalAlert(
        "Inbound call to the demo number",
        `Someone called LeadHandler on the configured company/demo voice line from ${formatPhone(from)}. ` +
          `They heard the greeting and were asked to text or book. Follow up fast.`,
        { immediate: true },
      );
    }
  } catch {
    // Never let alerting block the greeting.
  }

  return twimlResponse(twiml());
}

// Some Twilio voice configs issue GET; return the same greeting.
export async function GET() {
  return twimlResponse(twiml());
}
