import { NextRequest, NextResponse } from "next/server";
import { validateTwilioSignature } from "@/lib/twilio-validate";
import { db } from "@/lib/db";
import { processedSmsSids } from "@/lib/db/schema";

export function buildCanonicalWebhookUrl(req: NextRequest, path: string): string {
  const proto = req.headers.get("x-forwarded-proto") ?? "https";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return `${proto}://${host}${path}`;
}

export async function verifyTwilioWebhook(
  req: NextRequest,
  path: string,
  params: Record<string, string>
): Promise<boolean> {
  const sig = req.headers.get("x-twilio-signature");
  const webhookUrl = buildCanonicalWebhookUrl(req, path);

  const isValid = await validateTwilioSignature(webhookUrl, params, sig);
  if (isValid) return true;

  const domains = process.env.REPLIT_DOMAINS || "";
  const primaryDomain = domains.split(",")[0]?.trim();
  if (primaryDomain) {
    const altUrl = `https://${primaryDomain}${path}`;
    const altValid = await validateTwilioSignature(altUrl, params, sig);
    if (altValid) {
      console.info(`[twilio-verify] Signature valid with alt domain: ${primaryDomain}`);
      return true;
    }
  }

  console.warn(`[twilio-verify] Invalid signature for ${webhookUrl}`);
  return false;
}

export async function claimCallEvent(callSid: string, stage: string): Promise<boolean> {
  const dedupeKey = `voice:${callSid}:${stage}`;
  try {
    const result = await db
      .insert(processedSmsSids)
      .values({ sid: dedupeKey })
      .onConflictDoNothing();
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    console.error("[twilio-verify] Voice dedup claim failed:", err);
    return true;
  }
}

export function twimlResponse(body: string): NextResponse {
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

export function twimlSay(text: string, voice = "Polly.Joanna"): string {
  return `<Say voice="${voice}">${escapeXml(text)}</Say>`;
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
