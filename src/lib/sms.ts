import twilio from "twilio";
import { isSimulatedDestination } from "./twilio";
import { hasTwilio } from "./config";
import { db } from "./db";
import { leads } from "./db/schema";
import { eq } from "drizzle-orm";
import {
  applyFirstMessageDisclosure,
  rollbackFirstMessageClaim,
} from "./sms/first-message-disclosure";
import { resolveSender } from "./sms/sender";

function getTwilioClient() {
  if (!hasTwilio) return null;
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  return accountSid && authToken ? twilio(accountSid, authToken) : null;
}

function makeSimulatedSid(): string {
  const rand = Math.random().toString(36).slice(2, 14).padEnd(12, "0");
  return `SMSIM${rand}`.toUpperCase().slice(0, 34);
}

function defaultStatusCallbackUrl(): string | undefined {
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.REPLIT_DOMAINS
      ? `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`
      : undefined);
  return base ? `${base}/api/webhooks/twilio/status` : undefined;
}

export async function sendSms(data: {
  to: string;
  from?: string;
  messagingServiceSid?: string | null;
  body: string;
  statusCallbackUrl?: string;
  /**
   * Pass true when the originating lead has isTest=true (Task #115).
   * Refuses delivery to any number outside the +1500555… sandbox range
   * unless `allowRealNumberForTestLead` is also true.
   */
  isTestLead?: boolean;
  /**
   * Set to brokerage.sendTestTrafficToRealNumbers to allow real-number
   * sends for test leads when the brokerage has explicitly opted in.
   */
  allowRealNumberForTestLead?: boolean;
  /**
   * Optional: defense-in-depth opt-out backstop. When provided, the lead's
   * `optedOut` flag is checked immediately before hitting Twilio. The primary
   * compliance gate remains `canSendOutbound` at the caller layer; this is a
   * last-line safety net so a future caller that forgets to gate first cannot
   * bypass an explicit STOP. Calls without `leadId` (system messages, test
   * pings, internal agent notifications) are unaffected.
   */
  leadId?: string;
}): Promise<{ sid: string; status: string; body?: string } | null> {
  if (data.leadId) {
    try {
      const [row] = await db
        .select({ optedOut: leads.optedOut })
        .from(leads)
        .where(eq(leads.id, data.leadId))
        .limit(1);
      if (row?.optedOut) {
        console.warn(`[sms] skipped — lead ${data.leadId} opted out (sendSms backstop)`);
        return null;
      }
    } catch (err) {
      console.warn(`[sms] opt-out backstop lookup failed for lead ${data.leadId}:`, err instanceof Error ? err.message : err);
    }
  }

  // Simulated destinations still run through first-message disclosure so QA
  // output exactly reflects the compliance text a real lead would receive.
  if (isSimulatedDestination(data.to)) {
    let simulatedBody = data.body;
    if (data.leadId) {
      simulatedBody = (await applyFirstMessageDisclosure({
        leadId: data.leadId,
        body: data.body,
      })).body;
    }
    const sid = makeSimulatedSid();
    console.info(`[sms] simulated send to=${data.to} sid=${sid} (test-lead sentinel; Twilio bypassed)`);
    return { sid, status: "queued", body: simulatedBody };
  }

  if (data.isTestLead && !data.allowRealNumberForTestLead) {
    console.error(
      `[sms] BLOCKED: isTest lead attempted real-number send to=${data.to}. ` +
      `Test leads may only send to the +1500555… sandbox range. ` +
      `Set brokerage.sendTestTrafficToRealNumbers=true to allow real-number sends.`,
    );
    return null;
  }

  const client = getTwilioClient();
  if (!client) {
    console.warn("[sms] Twilio not configured, skipping send");
    return null;
  }

  // Sender selection (see resolveSender): when both a brokerage from-number and
  // a Messaging Service SID are supplied we pass BOTH so the brokerage's own
  // number is the visible sender (pinned) while the A2P-registered Messaging
  // Service is still applied — never letting the shared pool pick another number.
  const sender = resolveSender({
    from: data.from,
    messagingServiceSid: data.messagingServiceSid,
  });
  if (!sender) {
    console.error("[sms] Cannot send: no messagingServiceSid and no from number");
    return null;
  }

  const statusCallback = data.statusCallbackUrl ?? defaultStatusCallbackUrl();

  // Centralized first-message compliance disclosure (see twilio.ts for the
  // rationale). Applied here so this send layer is equally compliant. Atomic
  // claim is rolled back if the provider call throws.
  let finalBody = data.body;
  let claimedFirst = false;
  if (data.leadId) {
    const disclosure = await applyFirstMessageDisclosure({ leadId: data.leadId, body: data.body });
    finalBody = disclosure.body;
    claimedFirst = disclosure.claimedFirst;
  }

  const opts: Parameters<typeof client.messages.create>[0] = {
    to: data.to,
    body: finalBody,
    ...sender,
    ...(statusCallback ? { statusCallback } : {}),
  };

  try {
    const msg = await client.messages.create(opts);
    return { sid: msg.sid, status: msg.status, body: finalBody };
  } catch (err) {
    if (claimedFirst && data.leadId) await rollbackFirstMessageClaim(data.leadId);
    throw err;
  }
}
