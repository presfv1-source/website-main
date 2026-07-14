import { env } from "./env.mjs";
import { hasTwilio } from "./config";
import { db } from "./db";
import { leads } from "./db/schema";
import { eq } from "drizzle-orm";
import {
  applyFirstMessageDisclosure,
  rollbackFirstMessageClaim,
} from "./sms/first-message-disclosure";
import { resolveSender } from "./sms/sender";

interface SendSmsInput {
  to: string;
  body: string;
  from?: string;
  messagingServiceSid?: string | null;
  statusCallbackUrl?: string;
  /**
   * Pass true when the originating lead has `isTest = true` (Task #115).
   * The sender will refuse to deliver to any number outside the +1500555…
   * sandbox range unless `allowRealNumberForTestLead` is also true.
   */
  isTestLead?: boolean;
  /**
   * When the brokerage has explicitly set `sendTestTrafficToRealNumbers=true`,
   * pass that value here to allow the test-lead to reach a real destination.
   * Defaults to false (block) when omitted.
   */
  allowRealNumberForTestLead?: boolean;
  /**
   * Optional: defense-in-depth opt-out backstop. When provided, the lead's
   * `optedOut` flag is checked immediately before hitting Twilio. The primary
   * compliance gate remains `canSendOutbound` at the caller layer; this is a
   * last-line safety net so a future caller that forgets to gate first cannot
   * bypass an explicit STOP.
   */
  leadId?: string;
}

/**
 * Trust-Center test-lead sentinel. Any outbound SMS to a number in the
 * `+1500555…` range is treated as a simulated send: we never call Twilio, just
 * return a fake SID so the rest of the pipeline can persist a `messages` row
 * with `metadata.simulated=true`.
 *
 * `+1500555…` is reserved by NANPA and never assigned to a real subscriber, so
 * routing real customer leads to it cannot happen by accident.
 */
export function isSimulatedDestination(to: string): boolean {
  return /^\+?1?500555\d{4}$/.test(to.replace(/\s|-/g, ""));
}

function makeSimulatedSid(): string {
  const rand = Math.random().toString(36).slice(2, 14).padEnd(12, "0");
  return `SMSIM${rand}`.toUpperCase().slice(0, 34);
}

interface SendSmsResult {
  queued: boolean;
  sid?: string;
  /**
   * The actual body sent to the carrier. May differ from the input `body`
   * because the first-message compliance disclosure is appended at this layer.
   * Callers logging the outbound `messages` row should persist this value so
   * the timeline matches what the lead received.
   */
  body?: string;
}

function defaultStatusCallbackUrl(): string | undefined {
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.REPLIT_DOMAINS
      ? `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`
      : undefined);
  return base ? `${base}/api/webhooks/twilio/status` : undefined;
}

export async function sendSms({
  to,
  body,
  from,
  messagingServiceSid,
  statusCallbackUrl,
  isTestLead,
  allowRealNumberForTestLead,
  leadId,
}: SendSmsInput): Promise<SendSmsResult> {
  if (leadId) {
    try {
      const [row] = await db
        .select({ optedOut: leads.optedOut })
        .from(leads)
        .where(eq(leads.id, leadId))
        .limit(1);
      if (row?.optedOut) {
        console.warn(`[twilio] skipped — lead ${leadId} opted out (sendSms backstop)`);
        // NOTE: this module's failure-shape contract is `{ queued: false, sid: undefined }`
        // (matches "Twilio not configured" and "test-lead blocked" returns). Callers
        // already handle this as a non-success. The sibling helper in src/lib/sms.ts
        // returns null for the same condition because that module's success type is
        // `{sid,status}|null`. Both shapes mean "did not send."
        return { queued: false, sid: undefined };
      }
    } catch (err) {
      console.warn(`[twilio] opt-out backstop lookup failed for lead ${leadId}:`, err instanceof Error ? err.message : err);
    }
  }

  // Simulated destinations still run through the same first-message disclosure
  // logic as production. This keeps QA Lab output faithful to what a real lead
  // receives while continuing to bypass the carrier entirely.
  if (isSimulatedDestination(to)) {
    let simulatedBody = body;
    if (leadId) {
      simulatedBody = (await applyFirstMessageDisclosure({ leadId, body })).body;
    }
    const sid = makeSimulatedSid();
    console.info(`[twilio] simulated send to=${to} sid=${sid} (test-lead sentinel; Twilio bypassed)`);
    return { queued: true, sid, body: simulatedBody };
  }

  if (isTestLead && !allowRealNumberForTestLead) {
    console.error(
      `[twilio] BLOCKED: isTest lead attempted real-number send to=${to}. ` +
      `Test leads may only send to the +1500555… sandbox range. ` +
      `Set brokerage.sendTestTrafficToRealNumbers=true to allow real-number sends.`,
    );
    return { queued: false, sid: undefined };
  }

  if (!hasTwilio) {
    console.warn("[twilio] Not configured — SMS will not be sent. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and either TWILIO_FROM_NUMBER or TWILIO_MESSAGING_SERVICE_SID.");
    return { queued: false, sid: undefined };
  }

  const accountSid = env.server.TWILIO_ACCOUNT_SID;
  const authToken = env.server.TWILIO_AUTH_TOKEN;

  // Sender selection (see resolveSender): when both an explicit `from` (e.g. the
  // brokerage number a lead texted, passed by the pipeline as payload.To) and a
  // Messaging Service SID are supplied we pass BOTH. This pins the brokerage's
  // own number as the visible sender — so a reply always comes from the number
  // the lead sees — while still applying the A2P-registered Messaging Service.
  // The Messaging Service alone would let Twilio's shared pool pick any number.
  const sender = resolveSender({ from, messagingServiceSid });
  if (!sender) {
    console.error("[twilio] Cannot send: no From number and no MessagingServiceSid available");
    throw new Error("Twilio send requires messagingServiceSid or from number");
  }

  // Centralized first-message compliance disclosure: applied here at the final
  // send layer so EVERY caller gets it on the lead's first outbound message,
  // regardless of which path produced the text. The claim is atomic; on send
  // failure we roll it back so the next attempt re-discloses.
  let finalBody = body;
  let claimedFirst = false;
  if (leadId) {
    const disclosure = await applyFirstMessageDisclosure({ leadId, body });
    finalBody = disclosure.body;
    claimedFirst = disclosure.claimedFirst;
  }

  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const paramEntries: Record<string, string> = {
    To: to,
    Body: finalBody,
  };
  if (sender.from) {
    paramEntries.From = sender.from;
  }
  if (sender.messagingServiceSid) {
    paramEntries.MessagingServiceSid = sender.messagingServiceSid;
  }
  const cb = statusCallbackUrl ?? defaultStatusCallbackUrl();
  if (cb) {
    paramEntries.StatusCallback = cb;
  }
  const params = new URLSearchParams(paramEntries);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
  } catch (err) {
    if (claimedFirst && leadId) await rollbackFirstMessageClaim(leadId);
    throw err;
  }

  if (!res.ok) {
    const errText = await res.text();
    console.error("[twilio] Send failed:", res.status, errText);
    if (claimedFirst && leadId) await rollbackFirstMessageClaim(leadId);
    throw new Error(`Twilio send failed: ${res.status}`);
  }

  const data = (await res.json()) as { sid: string; status: string };
  return { queued: true, sid: data.sid, body: finalBody };
}

export async function sendMessage(
  to: string,
  body: string,
  leadId?: string,
): Promise<{ queued: boolean; sid?: string }> {
  if (!hasTwilio) {
    console.warn("[twilio] Not configured — message to", to, "will not be sent");
    return { queued: false, sid: undefined };
  }
  try {
    return await sendSms({ to, body, leadId });
  } catch (err) {
    console.error("[twilio] sendMessage failed", {
      fn: "sendMessage",
      leadId,
      error: err instanceof Error ? err.message : err,
    });
    return { queued: false };
  }
}
