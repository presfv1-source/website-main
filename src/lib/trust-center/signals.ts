/**
 * Trust Center signal aggregator.
 *
 * Builds a 7-section launch-readiness report for a brokerage using the
 * 5-status surface (ready / needs_setup / needs_attention / paused / test_mode).
 *
 * Broker-facing labels and vendor notes are sourced exclusively from the
 * shared ITEM_COPY map in copy-map.ts — no item label or vendor string is
 * hardcoded in this file.
 *
 * Score weights unchanged from Task #96. Sections are derived from items.
 */

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { BROKER_PROVIDER_ERROR_COPY } from "@/lib/humanize-status";
import {
  brokerages,
  crmConnections,
  leads,
  messages,
} from "@/lib/db/schema";
import { fetchA2pLiveStatus } from "./a2p-live";
import { ITEM_COPY } from "./copy-map";
import type { BrokerStatus } from "./copy-map";

export type ChecklistStatus = BrokerStatus;

export interface ChecklistItem {
  id: string;
  label: string;
  status: ChecklistStatus;
  detail: string;
  vendorNote?: string;
  weight: number;
  halfCreditOnWarn?: boolean;
  remediation?: string;
  href?: string;
}

export interface TrustCenterSection {
  id: string;
  title: string;
  description: string;
  items: ChecklistItem[];
  sectionStatus: ChecklistStatus;
}

export interface TrustCenterReport {
  brokerageId: string;
  generatedAt: string;
  score: number;
  maxScore: number;
  status: "ready" | "almost_ready" | "needs_setup";
  summary: string;
  itemsFailing: number;
  itemsWarning: number;
  items: ChecklistItem[];
  sections: TrustCenterSection[];
  a2pLiveStatus?: "live" | "inferred" | "degraded";
  testLead: {
    present: boolean;
    leadId: string | null;
    createdAt: string | null;
  };
}

interface BrokerageInput {
  id: string;
  name?: string | null;
  twilioFromNumber?: string | null;
  twilioMessagingServiceSid?: string | null;
  numberProvisionedAt?: Date | null;
  escalationMinutes?: number | null;
  escalationTarget?: string | null;
  importConsentSource?: string | null;
  smsConsentAgreedAt?: Date | null;
  launchedAt?: Date | null;
  routingMode?: string | null;
  aiProvider?: string | null;
  aiModel?: string | null;
  messagingPaused?: boolean | null;
  routingPaused?: boolean | null;
  reEngagementEnabled?: boolean | null;
}

interface ActivitySnapshot {
  lastLeadAt: Date | null;
  lastOutboundAt: Date | null;
  failedSendsLast24h: number;
  testLeadId: string | null;
  testLeadCreatedAt: Date | null;
  crmConnected: boolean;
  crmProvider: string | null;
  crmLastSyncAt: Date | null;
}

export interface A2pSnapshot {
  liveStatus: "live" | "inferred" | "degraded";
  approved: boolean;
  degradedReason?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function c(id: string) {
  return ITEM_COPY[id] ?? { label: id };
}

function resolveAi(brokerage: BrokerageInput): { configured: boolean; provider: string } {
  const provider = (brokerage.aiProvider ?? "openai").toLowerCase();
  const openai = !!process.env.OPENAI_API_KEY;
  const anthropic = !!process.env.ANTHROPIC_API_KEY;
  if (provider === "anthropic") return { configured: anthropic || openai, provider };
  return { configured: openai || anthropic, provider };
}

function resolveRetell(): { configured: boolean } {
  return {
    configured: !!process.env.RETELL_API_KEY && !!process.env.RETELL_AGENT_ID,
  };
}

function resolveConsentStatus(b: BrokerageInput): ChecklistStatus {
  if (b.smsConsentAgreedAt && b.importConsentSource) return "ready";
  if (b.smsConsentAgreedAt || b.importConsentSource) return "needs_attention";
  return "needs_setup";
}

function resolveEscalation(b: BrokerageInput): ChecklistStatus {
  const minutes = b.escalationMinutes ?? 0;
  if (minutes <= 0) return "needs_setup";
  if (!b.escalationTarget) return "needs_attention";
  return "ready";
}

function describeAge(d: Date | null): string {
  if (!d) return "never";
  const ms = Date.now() - d.getTime();
  if (ms < 60_000) return "just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function sectionStatus(items: ChecklistItem[]): ChecklistStatus {
  if (items.some((i) => i.status === "needs_setup")) return "needs_setup";
  if (items.some((i) => i.status === "needs_attention")) return "needs_attention";
  if (items.some((i) => i.status === "paused")) return "paused";
  if (items.some((i) => i.status === "test_mode")) return "test_mode";
  return "ready";
}

export function buildTrustCenterReport(
  brokerage: BrokerageInput,
  activity: ActivitySnapshot,
  a2p: A2pSnapshot,
  now: Date = new Date(),
): TrustCenterReport {
  const ai = resolveAi(brokerage);
  const retell = resolveRetell();
  const consentStatus = resolveConsentStatus(brokerage);
  const escalationStatus = resolveEscalation(brokerage);
  const messagingPaused = !!brokerage.messagingPaused;
  const routingPaused = !!brokerage.routingPaused;

  const a2pStatus: ChecklistStatus = (() => {
    if (!brokerage.twilioFromNumber) return "needs_setup";
    if (a2p.liveStatus === "live") return a2p.approved ? "ready" : "needs_attention";
    if (
      brokerage.twilioMessagingServiceSid &&
      brokerage.numberProvisionedAt
    ) {
      return "ready";
    }
    return "needs_attention";
  })();

  const a2pDetail = (() => {
    if (!brokerage.twilioFromNumber)
      return "No registered number on file.";
    if (a2p.liveStatus === "live") {
      return a2p.approved
        ? "Texting approval confirmed with carrier."
        : "Carrier approval still pending — outbound texts will queue until approved.";
    }
    if (a2p.liveStatus === "degraded") {
      // Log the raw provider reason server-side only; never surface it to a
      // human. Broker-facing copy stays generic.
      if (a2p.degradedReason) {
        console.warn(
          `[trust-center] A2P live check degraded: ${a2p.degradedReason}`,
        );
      }
      return BROKER_PROVIDER_ERROR_COPY;
    }
    if (brokerage.twilioMessagingServiceSid && brokerage.numberProvisionedAt)
      return `Provisioned ${describeAge(brokerage.numberProvisionedAt)}.`;
    return "Number present but approval not confirmed — texting system or provisioning date missing.";
  })();

  const a2pVendorNote = (() => {
    const base = ITEM_COPY.a2p_registration.vendorNote ?? "A2P 10DLC";
    if (a2p.liveStatus === "live") return `${base}=usAppToPersonRegistered:${a2p.approved}`;
    if (a2p.liveStatus === "degraded") return `${base} — live check failed, using estimated status`;
    return `${base} — inferred from local fields`;
  })();

  const allItems: ChecklistItem[] = [
    {
      id: "crm",
      label: c("crm").label,
      status: activity.crmConnected ? "ready" : "needs_attention",
      detail: activity.crmConnected
        ? `${activity.crmProvider ?? "CRM"} connected — last sync ${describeAge(activity.crmLastSyncAt)}.`
        : "No CRM connected — leads can still be imported manually.",
      vendorNote: activity.crmProvider
        ? `${c("crm").vendorNote} (${activity.crmProvider})`
        : c("crm").vendorNote,
      remediation: c("crm").remediationHint,
      href: "/app/settings",
      weight: 6,
      halfCreditOnWarn: true,
    },
    {
      id: "last_lead",
      label: c("last_lead").label,
      status:
        activity.lastLeadAt && now.getTime() - activity.lastLeadAt.getTime() < 30 * DAY_MS
          ? "ready"
          : "needs_attention",
      detail: activity.lastLeadAt
        ? `Last lead received ${describeAge(activity.lastLeadAt)}.`
        : "No real leads received yet.",
      weight: 4,
      halfCreditOnWarn: true,
    },
    {
      id: "twilio_number",
      label: c("twilio_number").label,
      status: messagingPaused
        ? "paused"
        : brokerage.twilioFromNumber
        ? "ready"
        : "needs_setup",
      detail: messagingPaused
        ? `Messaging paused — outbound texts are on hold. Number: ${brokerage.twilioFromNumber ?? "not assigned"}.`
        : brokerage.twilioFromNumber
        ? `Sending from ${brokerage.twilioFromNumber}.`
        : "No outbound number assigned — required for SMS launch-readiness.",
      vendorNote: c("twilio_number").vendorNote,
      remediation: c("twilio_number").remediationHint,
      href: "/app/settings",
      weight: 14,
    },
    {
      id: "messaging_service",
      label: c("messaging_service").label,
      status: brokerage.twilioMessagingServiceSid ? "ready" : "needs_attention",
      detail: brokerage.twilioMessagingServiceSid
        ? "Texting system configured — messages use a carrier-registered sender pool."
        : "Texting system not configured — deliverability may be reduced.",
      vendorNote: brokerage.twilioMessagingServiceSid
        ? `${c("messaging_service").vendorNote}: ${brokerage.twilioMessagingServiceSid.slice(0, 10)}…`
        : c("messaging_service").vendorNote,
      remediation: c("messaging_service").remediationHint,
      weight: 8,
      halfCreditOnWarn: true,
    },
    {
      id: "last_sms",
      label: c("last_sms").label,
      status:
        activity.lastOutboundAt && now.getTime() - activity.lastOutboundAt.getTime() < 30 * DAY_MS
          ? "ready"
          : "needs_attention",
      detail: activity.lastOutboundAt
        ? `Last outbound text ${describeAge(activity.lastOutboundAt)}.`
        : "No outbound texts sent yet.",
      weight: 4,
      halfCreditOnWarn: true,
    },
    {
      id: "failed_sms",
      label: c("failed_sms").label,
      status:
        activity.failedSendsLast24h === 0
          ? "ready"
          : activity.failedSendsLast24h <= 2
          ? "needs_attention"
          : "needs_setup",
      detail:
        activity.failedSendsLast24h === 0
          ? "No failed texts in the last 24 h."
          : `${activity.failedSendsLast24h} failed text${activity.failedSendsLast24h === 1 ? "" : "s"} in the last 24 h.`,
      remediation: "Inspect delivery errors in the message log.",
      weight: 8,
      halfCreditOnWarn: true,
    },
    {
      id: "retell",
      label: c("retell").label,
      status: retell.configured ? "ready" : "needs_attention",
      detail: retell.configured
        ? "Voice assistant configured — voice escalation available."
        : "Voice assistant not configured — calls will not be escalated automatically.",
      vendorNote: c("retell").vendorNote,
      remediation: c("retell").remediationHint,
      weight: 4,
      halfCreditOnWarn: true,
    },
    {
      id: "escalation",
      label: c("escalation").label,
      status: routingPaused ? "paused" : escalationStatus,
      detail: routingPaused
        ? "Routing is paused — no new tasks are being assigned."
        : escalationStatus === "ready"
        ? `Escalates after ${brokerage.escalationMinutes}m to ${brokerage.escalationTarget}.`
        : escalationStatus === "needs_attention"
        ? `Escalation timer set (${brokerage.escalationMinutes}m) but no recipient configured.`
        : "No escalation timer configured — leads may go uncontacted.",
      remediation: c("escalation").remediationHint,
      weight: 10,
      halfCreditOnWarn: true,
    },
    {
      id: "re_engagement",
      label: c("re_engagement").label,
      status: brokerage.reEngagementEnabled ? "ready" : "needs_attention",
      detail: brokerage.reEngagementEnabled
        ? "Automatic re-engagement is on — idle leads are messaged again after a set delay."
        : "Re-engagement is off — idle leads will not receive automated follow-ups.",
      remediation: c("re_engagement").remediationHint,
      href: "/app/settings",
      weight: 4,
      halfCreditOnWarn: true,
    },
    {
      id: "a2p_registration",
      label: c("a2p_registration").label,
      status: a2pStatus,
      detail: a2pDetail,
      vendorNote: a2pVendorNote,
      remediation: c("a2p_registration").remediationHint,
      weight: 12,
      halfCreditOnWarn: true,
    },
    {
      id: "consent",
      label: c("consent").label,
      status: consentStatus,
      detail:
        consentStatus === "ready"
          ? `Permission captured (${brokerage.importConsentSource}, ${describeAge(brokerage.smsConsentAgreedAt ?? null)}).`
          : consentStatus === "needs_attention"
          ? "Partial permission record — capture both the source and the acknowledgement."
          : "No texting permission on file — required before sending automated texts.",
      remediation: c("consent").remediationHint,
      href: "/app/settings",
      weight: 14,
      halfCreditOnWarn: true,
    },
    {
      id: "ai_provider",
      label: c("ai_provider").label,
      status: ai.configured ? "ready" : "needs_setup",
      detail: ai.configured
        ? "AI engine active — conversations handled automatically."
        : "No AI provider key detected — automated responses disabled.",
      vendorNote: c("ai_provider").vendorNote,
      remediation: c("ai_provider").remediationHint,
      weight: 8,
    },
    {
      id: "test_lead",
      label: c("test_lead").label,
      status: activity.testLeadId ? "test_mode" : "needs_attention",
      detail: activity.testLeadId
        ? `Last test completed ${describeAge(activity.testLeadCreatedAt)} — full inbound-to-routed path verified.`
        : "No test run yet — run a test lead to verify the full path end-to-end.",
      weight: 8,
    },
  ];

  const sections: TrustCenterSection[] = [
    {
      id: "lead_sources",
      title: "Lead Sources",
      description: "Where leads come in and how recently you've received them.",
      items: allItems.filter((i) => ["crm", "last_lead"].includes(i.id)),
      sectionStatus: "ready",
    },
    {
      id: "text_messaging",
      title: "Text Messaging",
      description: "Your outbound texting setup — phone number, sender system, and delivery health.",
      items: allItems.filter((i) =>
        ["twilio_number", "messaging_service", "last_sms", "failed_sms"].includes(i.id),
      ),
      sectionStatus: "ready",
    },
    {
      id: "voice_assistant",
      title: "Voice Assistant",
      description: "Automated voice escalation when a lead prefers a call.",
      items: allItems.filter((i) => ["retell"].includes(i.id)),
      sectionStatus: "ready",
    },
    {
      id: "team_assignment",
      title: "Team Assignment",
      description: "How leads are routed to agents and escalated if unclaimed.",
      items: allItems.filter((i) => ["escalation"].includes(i.id)),
      sectionStatus: "ready",
    },
    {
      id: "follow_up_protection",
      title: "Follow-Up Protection",
      description: "Automatic follow-ups that keep idle leads engaged.",
      items: allItems.filter((i) => ["re_engagement"].includes(i.id)),
      sectionStatus: "ready",
    },
    {
      id: "texting_permission",
      title: "Texting Permission",
      description: "Carrier approval and consent records that allow you to legally text leads.",
      items: allItems.filter((i) => ["a2p_registration", "consent"].includes(i.id)),
      sectionStatus: "ready",
    },
    {
      id: "reports",
      title: "Reports",
      description: "AI engine status and end-to-end simulator verification.",
      items: allItems.filter((i) => ["ai_provider", "test_lead"].includes(i.id)),
      sectionStatus: "ready",
    },
  ];

  for (const section of sections) {
    section.sectionStatus = sectionStatus(section.items);
  }

  let earned = 0;
  let max = 0;
  let failing = 0;
  let warning = 0;
  let pausedCount = 0;
  for (const item of allItems) {
    max += item.weight;
    if (item.status === "ready" || item.status === "test_mode") {
      earned += item.weight;
    } else if (item.status === "paused") {
      pausedCount += 1;
    } else if (item.status === "needs_attention") {
      if (item.halfCreditOnWarn) earned += item.weight / 2;
      warning += 1;
    } else if (item.status === "needs_setup") {
      failing += 1;
    }
  }

  const score = Math.round((earned / Math.max(max, 1)) * 100);
  const status: TrustCenterReport["status"] =
    score >= 90 && failing === 0 && pausedCount === 0
      ? "ready"
      : score >= 70
        ? "almost_ready"
        : "needs_setup";

  const fixesNeeded = failing + warning + pausedCount;
  const summary =
    status === "ready"
      ? `Launch readiness ${score} — ready to go live.`
      : fixesNeeded > 0
      ? `Launch readiness ${score} — fix ${fixesNeeded} item${fixesNeeded === 1 ? "" : "s"}.`
      : `Launch readiness ${score}.`;

  return {
    brokerageId: brokerage.id,
    generatedAt: now.toISOString(),
    score,
    maxScore: 100,
    status,
    summary,
    itemsFailing: failing,
    itemsWarning: warning + pausedCount,
    items: allItems,
    sections,
    a2pLiveStatus: a2p.liveStatus,
    testLead: {
      present: !!activity.testLeadId,
      leadId: activity.testLeadId,
      createdAt: activity.testLeadCreatedAt ? activity.testLeadCreatedAt.toISOString() : null,
    },
  };
}

export async function loadTrustCenterReport(brokerageId: string): Promise<TrustCenterReport> {
  const brokerageRow = await db.query.brokerages.findFirst({
    where: eq(brokerages.id, brokerageId),
  });
  if (!brokerageRow) {
    throw new Error(`No brokerage ${brokerageId}`);
  }

  const yesterday = new Date(Date.now() - DAY_MS);

  const [lastLeadRow] = await db
    .select({ createdAt: leads.createdAt })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        sql`coalesce(${leads.metadata}->>'testLead', 'false') <> 'true'`,
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(1);

  const [lastOutboundRow] = await db
    .select({ createdAt: messages.createdAt })
    .from(messages)
    .where(
      and(
        eq(messages.brokerageId, brokerageId),
        eq(messages.direction, "outbound"),
        sql`coalesce(${messages.metadata}->>'simulated', 'false') <> 'true'`,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(1);

  const [failedRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(
      and(
        eq(messages.brokerageId, brokerageId),
        eq(messages.direction, "outbound"),
        gte(messages.createdAt, yesterday),
        inArray(messages.deliveryStatus, ["failed", "undelivered"]),
      ),
    );

  const [testLeadRow] = await db
    .select({ id: leads.id, createdAt: leads.createdAt })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerageId),
        sql`${leads.metadata}->>'testLead' = 'true'`,
      ),
    )
    .orderBy(desc(leads.createdAt))
    .limit(1);

  const [crmRow] = await db
    .select({
      provider: crmConnections.provider,
      status: crmConnections.status,
      lastSyncAt: crmConnections.lastSyncAt,
    })
    .from(crmConnections)
    .where(eq(crmConnections.brokerageId, brokerageId))
    .orderBy(desc(crmConnections.lastSyncAt))
    .limit(1);

  let a2pSnapshot: A2pSnapshot;
  if (brokerageRow.twilioMessagingServiceSid) {
    try {
      const live = await fetchA2pLiveStatus(
        brokerageRow.twilioMessagingServiceSid,
        brokerageId,
      );
      if (live.status === "degraded") {
        a2pSnapshot = {
          liveStatus: "degraded",
          approved: false,
          degradedReason: live.degradedReason,
        };
      } else {
        a2pSnapshot = {
          liveStatus: "live",
          approved: live.status === "approved",
        };
      }
    } catch {
      a2pSnapshot = {
        liveStatus: "degraded",
        approved: false,
        degradedReason: "Couldn't reach text-messaging provider",
      };
    }
  } else {
    a2pSnapshot = {
      liveStatus: "inferred",
      approved: false,
    };
  }

  return buildTrustCenterReport(
    {
      id: brokerageRow.id,
      name: brokerageRow.name,
      twilioFromNumber: brokerageRow.twilioFromNumber,
      twilioMessagingServiceSid: brokerageRow.twilioMessagingServiceSid,
      numberProvisionedAt: brokerageRow.numberProvisionedAt
        ? new Date(brokerageRow.numberProvisionedAt)
        : null,
      escalationMinutes: brokerageRow.escalationMinutes,
      escalationTarget: brokerageRow.escalationTarget,
      importConsentSource: brokerageRow.importConsentSource,
      smsConsentAgreedAt: brokerageRow.smsConsentAgreedAt
        ? new Date(brokerageRow.smsConsentAgreedAt)
        : null,
      launchedAt: brokerageRow.launchedAt ? new Date(brokerageRow.launchedAt) : null,
      routingMode: brokerageRow.routingMode,
      aiProvider: brokerageRow.aiProvider,
      aiModel: brokerageRow.aiModel,
      messagingPaused: brokerageRow.messagingPaused,
      routingPaused: brokerageRow.routingPaused,
      reEngagementEnabled: brokerageRow.reEngagementEnabled,
    },
    {
      lastLeadAt: lastLeadRow?.createdAt ? new Date(lastLeadRow.createdAt) : null,
      lastOutboundAt: lastOutboundRow?.createdAt ? new Date(lastOutboundRow.createdAt) : null,
      failedSendsLast24h: failedRow?.count ?? 0,
      testLeadId: testLeadRow?.id ?? null,
      testLeadCreatedAt: testLeadRow?.createdAt ? new Date(testLeadRow.createdAt) : null,
      crmConnected: !!crmRow && crmRow.status === "connected",
      crmProvider: crmRow?.provider ?? null,
      crmLastSyncAt: crmRow?.lastSyncAt ? new Date(crmRow.lastSyncAt) : null,
    },
    a2pSnapshot,
  );
}
