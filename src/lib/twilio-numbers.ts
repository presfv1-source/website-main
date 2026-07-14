import { env } from "./env.mjs";
import { db } from "./db";
import { brokerages, twilioNumberLog, smsQueue } from "./db/schema";
import { eq, and, desc, sql, gte } from "drizzle-orm";
import { importTwilioNumberToRetell, releaseRetellNumber } from "./retell-numbers";

const TWILIO_API = "https://api.twilio.com/2010-04-01";

function getAuth() {
  const sid = env.server.TWILIO_ACCOUNT_SID;
  const token = env.server.TWILIO_AUTH_TOKEN;
  if (!sid || !token) return null;
  return {
    sid,
    token,
    header: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
  };
}

function isSkipPurchase(): boolean {
  return env.server.TWILIO_SKIP_PURCHASE === "true";
}

function getWebhookBaseUrl(override?: string): string {
  if (override) return override;
  return process.env.NEXT_PUBLIC_APP_URL || `https://${process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || "localhost:5000"}`;
}

export async function getNumber(brokerageId: string): Promise<string | null> {
  const [brokerage] = await db
    .select({ twilioFromNumber: brokerages.twilioFromNumber })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);
  return brokerage?.twilioFromNumber ?? null;
}

export async function purchaseNumber(
  brokerageId: string,
  areaCode?: string,
  webhookBaseUrl?: string,
): Promise<{ phoneNumber: string; sid: string } | null> {
  const [existingBrokerage] = await db
    .select({
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioNumberSid: brokerages.twilioNumberSid,
    })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (existingBrokerage?.twilioFromNumber) {
    console.info(`[twilio-numbers] Brokerage ${brokerageId} already has number ${existingBrokerage.twilioFromNumber}`);
    return { phoneNumber: existingBrokerage.twilioFromNumber, sid: existingBrokerage.twilioNumberSid ?? "" };
  }

  if (isSkipPurchase()) {
    const placeholder = `+1555${String(Math.floor(Math.random() * 9000000) + 1000000)}`;
    const placeholderSid = `SKIP_${Date.now()}`;
    console.info(`[twilio-numbers] TWILIO_SKIP_PURCHASE=true — assigning placeholder ${placeholder}`);
    await db
      .update(brokerages)
      .set({
        twilioFromNumber: placeholder,
        twilioNumberSid: placeholderSid,
        numberProvisionedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(brokerages.id, brokerageId));

    await db.insert(twilioNumberLog).values({
      brokerageId,
      phoneNumber: placeholder,
      numberSid: placeholderSid,
      action: "purchased_dev",
    });

    return { phoneNumber: placeholder, sid: placeholderSid };
  }

  const auth = getAuth();
  if (!auth) {
    console.warn("[twilio-numbers] Twilio credentials not configured");
    return null;
  }

  const baseUrl = getWebhookBaseUrl(webhookBaseUrl);
  const smsUrl = `${baseUrl}/api/webhooks/twilio/sms`;
  const statusUrl = `${baseUrl}/api/webhooks/twilio/status`;

  let availableNumbers: { phone_number: string; friendly_name: string }[] = [];

  if (areaCode) {
    const searchParams = new URLSearchParams({
      SmsEnabled: "true",
      VoiceEnabled: "true",
      AreaCode: areaCode,
    });
    const searchUrl = `${TWILIO_API}/Accounts/${auth.sid}/AvailablePhoneNumbers/US/Local.json?${searchParams}`;
    try {
      const searchRes = await fetch(searchUrl, {
        headers: { Authorization: auth.header },
      });
      if (searchRes.ok) {
        const data = await searchRes.json();
        availableNumbers = data.available_phone_numbers ?? [];
      }
    } catch (e) {
      console.warn(`[twilio-numbers] Area code ${areaCode} search failed, falling back:`, e);
    }
  }

  if (availableNumbers.length === 0) {
    const fallbackParams = new URLSearchParams({
      SmsEnabled: "true",
      VoiceEnabled: "true",
    });
    const fallbackUrl = `${TWILIO_API}/Accounts/${auth.sid}/AvailablePhoneNumbers/US/Local.json?${fallbackParams}`;
    const fallbackRes = await fetch(fallbackUrl, {
      headers: { Authorization: auth.header },
    });

    if (!fallbackRes.ok) {
      const err = await fallbackRes.text();
      console.error("[twilio-numbers] Fallback search failed:", fallbackRes.status, err);
      throw new Error(`Failed to search numbers: ${fallbackRes.status}`);
    }

    const fallbackData = await fallbackRes.json();
    availableNumbers = fallbackData.available_phone_numbers ?? [];
  }

  if (availableNumbers.length === 0) {
    console.warn("[twilio-numbers] No available numbers found");
    return null;
  }

  const chosen = availableNumbers[0];

  const buyParams = new URLSearchParams({
    PhoneNumber: chosen.phone_number,
    SmsUrl: smsUrl,
    SmsMethod: "POST",
    StatusCallback: statusUrl,
    StatusCallbackMethod: "POST",
  });

  const buyUrl = `${TWILIO_API}/Accounts/${auth.sid}/IncomingPhoneNumbers.json`;
  const buyRes = await fetch(buyUrl, {
    method: "POST",
    headers: {
      Authorization: auth.header,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: buyParams.toString(),
  });

  if (!buyRes.ok) {
    const err = await buyRes.text();
    console.error("[twilio-numbers] Purchase failed:", buyRes.status, err);
    if (err.includes("insufficient") || err.includes("balance")) {
      console.error("[twilio-numbers] ALERT: Insufficient Twilio balance! Check account funding.");
    }
    throw new Error(`Failed to purchase number: ${buyRes.status}`);
  }

  const buyData = await buyRes.json() as { sid: string; phone_number: string };

  await db
    .update(brokerages)
    .set({
      twilioFromNumber: buyData.phone_number,
      twilioNumberSid: buyData.sid,
      numberProvisionedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(brokerages.id, brokerageId));

  await db.insert(twilioNumberLog).values({
    brokerageId,
    phoneNumber: buyData.phone_number,
    numberSid: buyData.sid,
    action: "purchased",
  });

  console.info(`[twilio-numbers] Purchased ${buyData.phone_number} (SID: ${buyData.sid}) for brokerage ${brokerageId}`);

  // Auto-import into Retell so voice calls route to our Custom LLM agent.
  // Failures are logged but do not block SMS provisioning.
  try {
    const importResult = await importTwilioNumberToRetell(buyData.phone_number, `brokerage:${brokerageId}`);
    if (!importResult.ok) {
      console.warn(`[twilio-numbers] Retell auto-import failed for ${buyData.phone_number}: ${importResult.error}`);
    }
  } catch (e) {
    console.error("[twilio-numbers] Retell auto-import threw:", e);
  }

  return { phoneNumber: buyData.phone_number, sid: buyData.sid };
}

export async function releaseNumber(brokerageId: string): Promise<boolean> {
  const [brokerage] = await db
    .select({
      twilioNumberSid: brokerages.twilioNumberSid,
      twilioFromNumber: brokerages.twilioFromNumber,
    })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage?.twilioFromNumber) {
    console.warn(`[twilio-numbers] No number assigned for brokerage ${brokerageId}`);
    return false;
  }

  // Release from Retell first so the Twilio number is no longer routed to the agent.
  if (brokerage.twilioFromNumber) {
    try {
      await releaseRetellNumber(brokerage.twilioFromNumber);
    } catch (e) {
      console.warn("[twilio-numbers] Retell release threw:", e);
    }
  }

  if (brokerage.twilioNumberSid && !brokerage.twilioNumberSid.startsWith("SKIP_")) {
    const auth = getAuth();
    if (!auth) {
      console.warn("[twilio-numbers] No Twilio credentials — clearing DB assignment only");
    } else {
      const res = await fetch(
        `${TWILIO_API}/Accounts/${auth.sid}/IncomingPhoneNumbers/${brokerage.twilioNumberSid}.json`,
        {
          method: "DELETE",
          headers: { Authorization: auth.header },
        },
      );

      if (!res.ok) {
        const err = await res.text();
        console.error("[twilio-numbers] Release failed:", res.status, err);
        return false;
      }
    }
  } else if (!brokerage.twilioNumberSid) {
    console.warn(`[twilio-numbers] Number ${brokerage.twilioFromNumber} has no SID — clearing DB assignment`);
  }

  await db.insert(twilioNumberLog).values({
    brokerageId,
    phoneNumber: brokerage.twilioFromNumber,
    numberSid: brokerage.twilioNumberSid,
    action: "released",
  });

  await db
    .update(brokerages)
    .set({
      twilioFromNumber: null,
      twilioNumberSid: null,
      numberProvisionedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(brokerages.id, brokerageId));

  console.info(`[twilio-numbers] Released number for brokerage ${brokerageId}`);
  return true;
}

export async function updateWebhooks(
  numberSid: string,
  webhookBaseUrl?: string,
): Promise<boolean> {
  if (numberSid.startsWith("SKIP_")) {
    console.info("[twilio-numbers] Skipping webhook update for dev number");
    return true;
  }

  const auth = getAuth();
  if (!auth) return false;

  const baseUrl = getWebhookBaseUrl(webhookBaseUrl);
  const smsUrl = `${baseUrl}/api/webhooks/twilio/sms`;
  const statusUrl = `${baseUrl}/api/webhooks/twilio/status`;

  const res = await fetch(
    `${TWILIO_API}/Accounts/${auth.sid}/IncomingPhoneNumbers/${numberSid}.json`,
    {
      method: "POST",
      headers: {
        Authorization: auth.header,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        SmsUrl: smsUrl,
        SmsMethod: "POST",
        StatusCallback: statusUrl,
        StatusCallbackMethod: "POST",
      }).toString(),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    console.error("[twilio-numbers] Configure webhook failed:", res.status, err);
    return false;
  }

  return true;
}

export const configureWebhook = updateWebhooks;

export async function assignExternalNumber(
  brokerageId: string,
  phoneNumber: string,
  webhookBaseUrl?: string,
): Promise<{ phoneNumber: string; sid: string | null; webhookConfigured: boolean }> {
  const cleaned = phoneNumber.trim();
  if (!/^\+1\d{10}$/.test(cleaned)) {
    throw new Error("Invalid phone number format. Must be E.164 US format: +1XXXXXXXXXX");
  }

  const [existing] = await db
    .select({
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioNumberSid: brokerages.twilioNumberSid,
    })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!existing) {
    throw new Error("Brokerage not found");
  }

  if (existing.twilioFromNumber && existing.twilioFromNumber === cleaned) {
    return { phoneNumber: cleaned, sid: existing.twilioNumberSid, webhookConfigured: true };
  }

  if (existing.twilioFromNumber && existing.twilioFromNumber !== cleaned) {
    throw new Error(
      `Brokerage already has number ${existing.twilioFromNumber} assigned. Release it first before assigning a new one.`
    );
  }

  let numberSid: string | null = null;
  let webhookConfigured = false;

  if (!isSkipPurchase()) {
    const auth = getAuth();
    if (auth) {
      const lookupRes = await fetch(
        `${TWILIO_API}/Accounts/${auth.sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(cleaned)}`,
        { headers: { Authorization: auth.header } },
      );

      if (lookupRes.ok) {
        const data = await lookupRes.json();
        const numbers = data.incoming_phone_numbers ?? [];
        if (numbers.length > 0) {
          numberSid = numbers[0].sid;
          webhookConfigured = await updateWebhooks(numberSid!, webhookBaseUrl);
        }
      }
    }
  } else {
    numberSid = `SKIP_${Date.now()}`;
    webhookConfigured = true;
  }

  await db
    .update(brokerages)
    .set({
      twilioFromNumber: cleaned,
      twilioNumberSid: numberSid,
      numberProvisionedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(brokerages.id, brokerageId));

  await db.insert(twilioNumberLog).values({
    brokerageId,
    phoneNumber: cleaned,
    numberSid,
    action: "assigned",
  });

  console.info(
    `[twilio-numbers] Assigned external number ${cleaned} (SID: ${numberSid ?? "unknown"}) to brokerage ${brokerageId}` +
    (webhookConfigured ? " — webhooks configured" : " — WARNING: webhooks NOT configured")
  );

  // Auto-import into Retell so this number can answer voice calls.
  if (!isSkipPurchase()) {
    try {
      const importResult = await importTwilioNumberToRetell(cleaned, `brokerage:${brokerageId}`);
      if (!importResult.ok) {
        console.warn(`[twilio-numbers] Retell auto-import failed for ${cleaned}: ${importResult.error}`);
      }
    } catch (e) {
      console.error("[twilio-numbers] Retell auto-import threw:", e);
    }
  }

  return { phoneNumber: cleaned, sid: numberSid, webhookConfigured };
}

export interface NumberHealth {
  phoneNumber: string | null;
  numberSid: string | null;
  provisionedAt: Date | null;
  webhookStatus: "ok" | "misconfigured" | "unknown" | "no_number";
  webhookDetails?: { smsUrl?: string; statusUrl?: string };
  lastSmsActivity: Date | null;
  deliveryStats: {
    total: number;
    sent: number;
    failed: number;
    pending: number;
    failureRate: number;
  };
  recentFailures: Array<{
    id: string;
    toNumber: string;
    errorMessage: string | null;
    createdAt: Date;
  }>;
}

export async function getNumberHealth(brokerageId: string): Promise<NumberHealth> {
  const [brokerage] = await db
    .select({
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioNumberSid: brokerages.twilioNumberSid,
      numberProvisionedAt: brokerages.numberProvisionedAt,
    })
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);

  if (!brokerage) {
    throw new Error("Brokerage not found");
  }

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const statsResult = await db
    .select({
      total: sql<number>`count(*)::int`,
      sent: sql<number>`count(*) filter (where ${smsQueue.status} = 'sent')::int`,
      failed: sql<number>`count(*) filter (where ${smsQueue.status} = 'failed')::int`,
      pending: sql<number>`count(*) filter (where ${smsQueue.status} = 'pending')::int`,
      lastActivity: sql<Date | null>`max(${smsQueue.createdAt})`,
    })
    .from(smsQueue)
    .where(
      and(
        eq(smsQueue.brokerageId, brokerageId),
        gte(smsQueue.createdAt, thirtyDaysAgo),
      )
    );

  const stats = statsResult[0] ?? { total: 0, sent: 0, failed: 0, pending: 0, lastActivity: null };

  const recentFailures = await db
    .select({
      id: smsQueue.id,
      toNumber: smsQueue.toNumber,
      errorMessage: smsQueue.errorMessage,
      createdAt: smsQueue.createdAt,
    })
    .from(smsQueue)
    .where(
      and(
        eq(smsQueue.brokerageId, brokerageId),
        eq(smsQueue.status, "failed"),
      )
    )
    .orderBy(desc(smsQueue.createdAt))
    .limit(5);

  let webhookStatus: NumberHealth["webhookStatus"] = "no_number";
  let webhookDetails: NumberHealth["webhookDetails"] | undefined;

  if (brokerage.twilioFromNumber && brokerage.twilioNumberSid) {
    if (brokerage.twilioNumberSid.startsWith("SKIP_")) {
      webhookStatus = "ok";
    } else {
      const auth = getAuth();
      if (auth) {
        try {
          const res = await fetch(
            `${TWILIO_API}/Accounts/${auth.sid}/IncomingPhoneNumbers/${brokerage.twilioNumberSid}.json`,
            { headers: { Authorization: auth.header } },
          );
          if (res.ok) {
            const data = await res.json();
            const expectedBase = getWebhookBaseUrl();
            const expectedSms = `${expectedBase}/api/webhooks/twilio/sms`;
            const expectedStatus = `${expectedBase}/api/webhooks/twilio/status`;

            webhookDetails = {
              smsUrl: data.sms_url,
              statusUrl: data.status_callback,
            };

            if (data.sms_url === expectedSms && data.status_callback === expectedStatus) {
              webhookStatus = "ok";
            } else {
              webhookStatus = "misconfigured";
            }
          } else {
            webhookStatus = "unknown";
          }
        } catch {
          webhookStatus = "unknown";
        }
      } else {
        webhookStatus = "unknown";
      }
    }
  }

  return {
    phoneNumber: brokerage.twilioFromNumber,
    numberSid: brokerage.twilioNumberSid,
    provisionedAt: brokerage.numberProvisionedAt,
    webhookStatus,
    webhookDetails,
    lastSmsActivity: stats.lastActivity,
    deliveryStats: {
      total: stats.total,
      sent: stats.sent,
      failed: stats.failed,
      pending: stats.pending,
      failureRate: stats.total > 0 ? Math.round((stats.failed / stats.total) * 100) : 0,
    },
    recentFailures,
  };
}
