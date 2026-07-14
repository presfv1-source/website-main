import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db/index";
import { brokerages, webhookEvents } from "@/lib/db/schema";
import { asc, desc } from "drizzle-orm";
import twilio from "twilio";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session || session.platformRole !== "super_admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";

  const brokerageRows = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      twilioFromNumber: brokerages.twilioFromNumber,
      twilioMessagingServiceSid: brokerages.twilioMessagingServiceSid,
      subscriptionStatus: brokerages.subscriptionStatus,
      messagingPaused: brokerages.messagingPaused,
      updatedAt: brokerages.updatedAt,
    })
    .from(brokerages)
    .orderBy(asc(brokerages.name));

  // Routing diagnostics: surface the exact misconfigurations that make the
  // shared inbound resolver fail closed, so an owner/admin can see *why* a
  // number or service would not route before any live traffic hits it.
  const normalize = (v: string | null | undefined) => (v ? v.trim() : "");

  const groupBy = <T>(rows: T[], key: (r: T) => string) => {
    const map = new Map<string, T[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      const list = map.get(k) ?? [];
      list.push(r);
      map.set(k, list);
    }
    return map;
  };

  const numberGroups = groupBy(brokerageRows, (b) => normalize(b.twilioFromNumber));
  const serviceGroups = groupBy(brokerageRows, (b) => normalize(b.twilioMessagingServiceSid));

  const duplicateNumbers = Array.from(numberGroups.entries())
    .filter(([, rows]) => rows.length > 1)
    .map(([number, rows]) => ({ number, brokerages: rows.map((r) => ({ id: r.id, name: r.name })) }));

  const duplicateMessagingServices = Array.from(serviceGroups.entries())
    .filter(([, rows]) => rows.length > 1)
    .map(([serviceSid, rows]) => ({ serviceSid, brokerages: rows.map((r) => ({ id: r.id, name: r.name })) }));

  const missingSender = brokerageRows
    .filter((b) => !normalize(b.twilioFromNumber) && !normalize(b.twilioMessagingServiceSid))
    .map((b) => ({ id: b.id, name: b.name }));

  const pausedOrInactive = brokerageRows
    .filter(
      (b) =>
        b.messagingPaused === true ||
        b.subscriptionStatus === "canceled" ||
        b.subscriptionStatus === "inactive" ||
        b.subscriptionStatus === "past_due",
    )
    .map((b) => ({
      id: b.id,
      name: b.name,
      subscriptionStatus: b.subscriptionStatus,
      messagingPaused: b.messagingPaused,
    }));

  let recentWebhookEvents: Array<Record<string, unknown>> = [];
  try {
    const rows = await db
      .select({
        eventType: webhookEvents.eventType,
        source: webhookEvents.source,
        error: webhookEvents.error,
        processedAt: webhookEvents.processedAt,
        createdAt: webhookEvents.createdAt,
      })
      .from(webhookEvents)
      .orderBy(desc(webhookEvents.createdAt))
      .limit(25);
    recentWebhookEvents = rows.map((r) => ({
      eventType: r.eventType,
      source: r.source,
      error: r.error,
      processedAt: r.processedAt,
      createdAt: r.createdAt,
    }));
  } catch (evtErr) {
    recentWebhookEvents = [{ error: evtErr instanceof Error ? evtErr.message : String(evtErr) }];
  }

  const routingDiagnostics = {
    env: {
      accountSidPresent: sid.length > 0,
      authTokenPresent: token.length > 0,
      fromNumberPresent: normalize(process.env.TWILIO_FROM_NUMBER).length > 0,
      messagingServiceSidPresent: normalize(process.env.TWILIO_MESSAGING_SERVICE_SID).length > 0,
      appUrlPresent: normalize(process.env.NEXT_PUBLIC_APP_URL).length > 0,
    },
    duplicateNumbers,
    duplicateMessagingServices,
    missingSender,
    pausedOrInactive,
    recentWebhookEvents,
  };

  const sidInfo = {
    present: sid.length > 0,
    length: sid.length,
    startsWithAC: sid.startsWith("AC"),
    prefix: sid.slice(0, 6),
    suffix: sid.slice(-4),
    hasWhitespace: sid !== sid.trim(),
  };

  const tokenInfo = {
    present: token.length > 0,
    length: token.length,
    hasWhitespace: token !== token.trim(),
  };

  let liveCheck: Record<string, unknown> = { attempted: false };
  if (sid && token) {
    liveCheck = { attempted: true };
    try {
      const client = twilio(sid.trim(), token.trim());
      const account = await client.api.v2010.accounts(sid.trim()).fetch();
      liveCheck = {
        attempted: true,
        ok: true,
        accountSid: account.sid.slice(0, 6) + "..." + account.sid.slice(-4),
        accountFriendlyName: account.friendlyName,
        accountStatus: account.status,
        accountType: account.type,
      };
      try {
        const numbers = await client.incomingPhoneNumbers.list({ limit: 50 });
        (liveCheck as Record<string, unknown>).numbersInAccount = numbers.map((n) => ({
          phoneNumber: n.phoneNumber,
          sid: n.sid,
          friendlyName: n.friendlyName,
          smsUrl: n.smsUrl,
          voiceUrl: n.voiceUrl,
          statusCallback: n.statusCallback,
        }));
      } catch (numErr) {
        (liveCheck as Record<string, unknown>).numbersError =
          numErr instanceof Error ? numErr.message : String(numErr);
      }
      try {
        const services = await client.messaging.v1.services.list({ limit: 25 });
        const servicesDetail = await Promise.all(
          services.map(async (s) => {
            let phoneCount: number | null = null;
            try {
              const pns = await client.messaging.v1.services(s.sid).phoneNumbers.list({ limit: 50 });
              phoneCount = pns.length;
            } catch {
              phoneCount = null;
            }
            return {
              sid: s.sid,
              friendlyName: s.friendlyName,
              inboundRequestUrl: s.inboundRequestUrl,
              statusCallback: s.statusCallback,
              useCase: s.usecase,
              usAppToPersonRegistered: s.usAppToPersonRegistered,
              phoneNumberCount: phoneCount,
            };
          })
        );
        (liveCheck as Record<string, unknown>).messagingServices = servicesDetail;
        (liveCheck as Record<string, unknown>).envMessagingServiceSid =
          process.env.TWILIO_MESSAGING_SERVICE_SID ?? null;
      } catch (svcErr) {
        (liveCheck as Record<string, unknown>).messagingServicesError =
          svcErr instanceof Error ? svcErr.message : String(svcErr);
      }
    } catch (err) {
      const e = err as { code?: number; message?: string; status?: number };
      liveCheck = {
        attempted: true,
        ok: false,
        code: e.code,
        status: e.status,
        message: e.message,
      };
    }
  }

  return NextResponse.json(
    { sidInfo, tokenInfo, liveCheck, routingDiagnostics, brokerages: brokerageRows },
    { status: 200 }
  );
}
