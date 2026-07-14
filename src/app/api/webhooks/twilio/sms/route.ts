import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { leads, ownerAuditLog } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { enqueueInboundJob, runInboundJob } from "@/lib/inbound/jobs";
import { validateTwilioSignature } from "@/lib/twilio-validate";
import { validatePhoneNumber } from "@/lib/phone-validation";
import { processClaimReply } from "@/lib/notifications/claim";
import { rateLimitByIp } from "@/lib/rate-limit";
import { recordOptOut, clearOptOut } from "@/lib/sms/can-send-outbound";
import { isNaturalLanguageOptOut } from "@/lib/sms/consent-policy";
import { resolveBrokerageForTwilioInbound, summarizeTwilioRouteFailure } from "@/lib/twilio-inbound-routing";
import { isCompanyNumber } from "@/lib/company-numbers";

// CANCEL is intentionally NOT a STOP keyword. For a committed lead, "CANCEL"
// means cancel/reschedule the appointment, not a permanent SMS opt-out — that
// is handled by the committed-state handler. Carrier opt-out keywords below
// remain hard, permanent opt-outs.
const STOP_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "END", "QUIT"]);
const UNSTOP_KEYWORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);
const HELP_KEYWORDS = new Set(["HELP", "INFO"]);
const TWIML_EMPTY = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
const TWIML_OPTOUT_CONFIRM = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>You've been opted out. Text START if you change your mind.</Message></Response>`;
const TWIML_HELP = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>LeadHandler: Reply STOP to opt out. For support, contact your brokerage directly.</Message></Response>`;
const TWIML_COMPANY_INFO = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>Thanks for texting LeadHandler! We help real estate brokerages respond to and qualify leads faster. Book a demo at leadhandler.ai. Reply STOP to opt out.</Message></Response>`;

function twimlResponse(body: string) {
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

/**
 * Apply STOP/START scoped to (brokerage, leadPhone, sendingNumber).
 *
 * - We resolve the brokerage via the shared resolver
 *   (resolveBrokerageForTwilioInbound) in lenient mode: To number →
 *   MessagingServiceSid → single-tenant lead-phone fallback. It fails closed
 *   (returns !ok) on ambiguous/duplicate configuration so a STOP/START can
 *   never silence or re-enable the wrong tenant.
 * - We write to the tenant-scoped `opt_outs` table (the source of truth for
 *   the canSendOutbound gate).
 * - We mirror the change onto leads.optedOut for back-compat with the many
 *   existing call paths/queries that check that boolean.
 */
async function applyOptOutScoped(opts: {
  leadPhone: string;
  sendingNumber: string;
  optedOut: boolean;
  conversationState?: string;
  messagingServiceSid?: string | null;
}): Promise<string | null> {
  try {
    const route = await resolveBrokerageForTwilioInbound({
      to: opts.sendingNumber,
      from: opts.leadPhone,
      messagingServiceSid: opts.messagingServiceSid ?? null,
      allowLeadPhoneFallback: true,
      requireConfiguredNumber: false,
    });
    const brokerage = route.ok && route.brokerage ? { id: route.brokerage.id } : null;
    if (!brokerage) {
      console.warn(
        `[twilio-webhook] STOP/START scope unresolved for sender ${opts.sendingNumber}: ${summarizeTwilioRouteFailure(route)}`,
      );
    }

    if (brokerage) {
      if (opts.optedOut) {
        await recordOptOut({
          brokerageId: brokerage.id,
          leadPhone: opts.leadPhone,
          sendingNumber: opts.sendingNumber,
          channel: "sms",
          source: "stop_keyword",
        });
      } else {
        await clearOptOut({
          brokerageId: brokerage.id,
          leadPhone: opts.leadPhone,
          sendingNumber: opts.sendingNumber,
          channel: "sms",
        });
      }
    } else {
      console.warn(
        `[twilio-webhook] No brokerage matched sender ${opts.sendingNumber} — opt-out kept on lead row only`,
      );
    }

    // Mirror onto leads.optedOut for back-compat. Scope by brokerage when known.
    const updateData: Record<string, unknown> = {
      optedOut: opts.optedOut,
      updatedAt: new Date(),
    };
    if (opts.conversationState) updateData.conversationState = opts.conversationState;
    updateData.optedOutAt = opts.optedOut ? new Date() : null;

    if (brokerage) {
      await db
        .update(leads)
        .set(updateData)
        .where(and(eq(leads.brokerageId, brokerage.id), eq(leads.phone, opts.leadPhone)));
    } else {
      // Refuse to mutate cross-tenant lead state when we cannot resolve the
      // brokerage from the inbound `To` (sending number). Logging instead of
      // a global UPDATE prevents one tenant's STOP/START from silencing or
      // re-enabling another tenant's identical phone number.
      console.warn(
        `[twilio-webhook] No brokerage matched sender ${opts.sendingNumber} for ${opts.leadPhone} — refusing global lead.optedOut mutation`,
      );
    }
    return brokerage?.id ?? null;
  } catch (err) {
    console.error("[twilio-webhook] Failed to apply scoped opt-out:", err);
    return null;
  }
}

async function resolveKeywordBrokerage(payload: Record<string, string>): Promise<string | null> {
  const route = await resolveBrokerageForTwilioInbound({
    to: payload.To,
    from: payload.From,
    messagingServiceSid: payload.MessagingServiceSid ?? null,
    allowLeadPhoneFallback: true,
    requireConfiguredNumber: false,
  });
  return route.ok && route.brokerage ? route.brokerage.id : null;
}

async function recordKeywordEvidence(
  brokerageId: string | null,
  keyword: "stop" | "start" | "help",
  providerMessageSid?: string,
): Promise<void> {
  if (!brokerageId) return;
  try {
    await db.insert(ownerAuditLog).values({
      actorUserId: "system:twilio",
      brokerageId,
      action: "pilot.sms_keyword_verified",
      metadata: {
        keyword,
        providerMessageSid: providerMessageSid || null,
        signedProviderCallback: true,
      },
    });
  } catch (err) {
    // Keyword behavior must still return its carrier response if readiness
    // evidence storage is temporarily unavailable.
    console.warn(
      `[twilio-webhook] Could not persist ${keyword.toUpperCase()} verification evidence:`,
      err instanceof Error ? err.message : err,
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const payload: Record<string, string> = {};
    formData.forEach((value, key) => {
      payload[key] = String(value);
    });

    const twilioSignature = req.headers.get("x-twilio-signature");
    const proto = req.headers.get("x-forwarded-proto") ?? "https";
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
    const webhookUrl = `${proto}://${host}/api/webhooks/twilio/sms`;

    console.info(`[twilio-webhook] Inbound from ${payload.From} to ${payload.To}, signature URL: ${webhookUrl}`);

    const isValid = await validateTwilioSignature(webhookUrl, payload, twilioSignature);
    if (!isValid) {
      const domains = process.env.REPLIT_DOMAINS || "";
      const primaryDomain = domains.split(",")[0]?.trim();
      if (primaryDomain && primaryDomain !== host) {
        const altUrl = `https://${primaryDomain}/api/webhooks/twilio/sms`;
        const altValid = await validateTwilioSignature(altUrl, payload, twilioSignature);
        if (altValid) {
          console.info(`[twilio-webhook] Signature valid with alt domain: ${primaryDomain}`);
        } else {
          console.warn(`[twilio-webhook] Invalid signature for both ${webhookUrl} and ${altUrl}`);
          return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
        }
      } else {
        console.warn(`[twilio-webhook] Invalid signature for ${webhookUrl}`);
        return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
      }
    }

    // Apply IP rate limit only AFTER signature validation succeeds. Twilio retries
    // legitimate webhooks aggressively from a small set of IPs; rate-limiting before
    // signature check would let unauthenticated traffic exhaust the budget and
    // cause us to drop real Twilio deliveries.
    const rl = rateLimitByIp(req, 120, 60_000);
    if (!rl.allowed) {
      console.warn("[twilio-webhook] Rate limited (post-signature)");
      return twimlResponse(TWIML_EMPTY);
    }

    if (!payload.From || !payload.To || !payload.Body) {
      return NextResponse.json(
        { success: false, error: "Missing required SMS fields" },
        { status: 400 }
      );
    }

    const fromValidation = validatePhoneNumber(payload.From);
    if (!fromValidation.valid) {
      console.warn(`[twilio-webhook] Invalid From phone number: ${payload.From} — ${fromValidation.reason}`);
      return twimlResponse(TWIML_EMPTY);
    }

    const keyword = payload.Body.trim().toUpperCase();

    if (STOP_KEYWORDS.has(keyword)) {
      const brokerageId = await applyOptOutScoped({
        leadPhone: payload.From,
        sendingNumber: payload.To,
        optedOut: true,
        conversationState: "opted_out",
        messagingServiceSid: payload.MessagingServiceSid ?? null,
      });
      if (keyword === "STOP") {
        await recordKeywordEvidence(brokerageId, "stop", payload.MessageSid);
      }
      console.info(`[twilio-webhook] STOP received from=${payload.From} to=${payload.To}`);
      return twimlResponse(TWIML_OPTOUT_CONFIRM);
    }

    if (UNSTOP_KEYWORDS.has(keyword)) {
      const brokerageId = await applyOptOutScoped({
        leadPhone: payload.From,
        sendingNumber: payload.To,
        optedOut: false,
        conversationState: "ai_conversing",
        messagingServiceSid: payload.MessagingServiceSid ?? null,
      });
      if (keyword === "START") {
        await recordKeywordEvidence(brokerageId, "start", payload.MessageSid);
      }
      console.info(`[twilio-webhook] UNSTOP received from=${payload.From} to=${payload.To}`);
      return twimlResponse(TWIML_EMPTY);
    }

    if (HELP_KEYWORDS.has(keyword)) {
      if (keyword === "HELP") {
        await recordKeywordEvidence(await resolveKeywordBrokerage(payload), "help", payload.MessageSid);
      }
      console.info("[twilio-webhook] HELP received");
      return twimlResponse(TWIML_HELP);
    }

    // Natural-language opt-out: phrases that are not exact carrier keywords but
    // clearly request to stop ("please stop", "stop texting me", "unsubscribe
    // me", "don't text me", "take me off your list"). These persist a hard
    // opt-out deterministically BEFORE any LLM runs, so a confident opt-out is
    // never missed by the model. Idempotent via recordOptOut/clearOptOut.
    if (isNaturalLanguageOptOut(payload.Body)) {
      await applyOptOutScoped({
        leadPhone: payload.From,
        sendingNumber: payload.To,
        optedOut: true,
        conversationState: "opted_out",
        messagingServiceSid: payload.MessagingServiceSid ?? null,
      });
      console.info(`[twilio-webhook] Natural-language opt-out from=${payload.From} to=${payload.To}`);
      return twimlResponse(TWIML_OPTOUT_CONFIRM);
    }

    const bodyUpper = (payload.Body ?? "").trim().toUpperCase();
    const claimParts = bodyUpper.split(/\s+/);
    if (claimParts[0] === "CLAIM" && claimParts.length <= 2) {
      const claimCode = claimParts.length === 2 ? claimParts[1] : undefined;
      console.info("[twilio-webhook] CLAIM received from", payload.From, "code:", claimCode ?? "none");
      processClaimReply({
        agentPhone: payload.From,
        brokerageFromNumber: payload.To,
        claimCode,
      })
        .then((result) => {
          if (result.claimed) {
            console.info(`[twilio-webhook] Lead ${result.leadId} claimed by ${payload.From}`);
          } else {
            console.info(`[twilio-webhook] CLAIM failed for ${payload.From}: ${result.error}`);
          }
        })
        .catch((err) => {
          console.error("[twilio-webhook] CLAIM processing failed:", err);
        });
      return twimlResponse(
        `<?xml version="1.0" encoding="UTF-8"?><Response><Message>Processing your claim... You'll receive a confirmation shortly.</Message></Response>`
      );
    }

    // Company-owned numbers (demo/company SMS line, voice/demo line) must NEVER
    // create or attach a lead under a real brokerage — that would contaminate a
    // customer's pipeline with people contacting LeadHandler itself. Compliance
    // keywords (STOP/START/HELP) above are still honored; anything else gets a
    // branded info reply and stops here, before lead creation.
    if (isCompanyNumber(payload.To)) {
      console.info(`[twilio-webhook] Inbound to company number ${payload.To} — not creating a lead`);
      return twimlResponse(TWIML_COMPANY_INFO);
    }

    // Zero-miss contract: persist the inbound as a durable job BEFORE acking
    // Twilio. The unique MessageSid on inbound_jobs is the dedupe claim. If
    // the DB is down and we cannot persist, return 500 so TWILIO retries —
    // that is the backstop that makes silent message loss structurally
    // impossible.
    let jobId: string | null = null;
    try {
      const enqueue = await enqueueInboundJob({
        channel: "sms",
        messageSid: payload.MessageSid ?? `no-sid:${payload.From}:${Date.now()}`,
        payload: payload as Record<string, unknown>,
      });
      if (enqueue.outcome === "duplicate") {
        console.info(`[twilio-webhook] Duplicate MessageSid ${payload.MessageSid} — already captured`);
        return twimlResponse(TWIML_EMPTY);
      }
      jobId = enqueue.jobId;
    } catch (err) {
      console.error(
        "[twilio-webhook] FAILED to persist inbound job — returning 500 so Twilio retries:",
        err instanceof Error ? err.message : err,
      );
      return new NextResponse("inbound capture failed", { status: 500 });
    }

    // The job is durable now, so background dispatch is safe: if this process
    // dies mid-run, the inbound-jobs cron requeues and retries it.
    runInboundJob(jobId).catch((err) => {
      console.error("[twilio-webhook] Inbound job dispatch failed (cron will retry):", err instanceof Error ? err.message : err);
    });

    return twimlResponse(TWIML_EMPTY);
  } catch (err) {
    console.error("[twilio-webhook]", err instanceof Error ? err.message : err);
    return twimlResponse(TWIML_EMPTY);
  }
}
