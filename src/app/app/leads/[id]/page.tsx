import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getSession, getDemoEnabled } from "@/lib/auth";
import {
  getDemoLeads,
  getDemoMessages,
} from "@/lib/demo/data";
import { getLeadWithMessages, getLeadNotes } from "@/lib/db/queries";
import { db } from "@/lib/db";
import { leadEvents } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadDetailScreen, type LeadForScreen } from "./LeadDetailScreen";
import type { ThreadMessage } from "./MessagesThread";
import { OwnershipControls } from "./OwnershipControls";
import { NoteComposer } from "./NoteComposer";
import { LeadStatusSelect } from "./LeadStatusSelect";
import { AgentFeedback } from "./AgentFeedback";
import { ResetLeadButton } from "./ResetLeadButton";
import { ExportButton } from "./ExportButton";

function pickString(meta: Record<string, unknown> | null | undefined, ...keys: string[]): string | null {
  if (!meta) return null;
  for (const k of keys) {
    const v = meta[k];
    if (typeof v === "string" && v.trim()) return v;
    if (typeof v === "number") return String(v);
  }
  return null;
}

async function LeadDetailContent({ id }: { id: string }) {
  const session = await getSession();
  const demoEnabled = await getDemoEnabled(session);
  const isOwner =
    session?.role === "owner" || session?.platformRole === "super_admin";

  if (demoEnabled) {
    const leads = getDemoLeads();
    const demo = leads.find((l) => l.id === id);
    if (!demo) notFound();

    const demoMsgs = getDemoMessages(id);
    const lead: LeadForScreen = {
      id: demo.id,
      name: demo.name,
      phone: demo.phone,
      email: demo.email ?? null,
      source: demo.source ?? null,
      status: demo.status,
      assignedAgentId: demo.assignedTo ?? null,
      assignedAgentName: demo.assignedToName ?? (demo.assignedTo ? "Demo Agent" : null),
      // Demo leads carry real sample qualification fields — surface them
      // so the demo detail page looks like a worked lead, not a husk
      // (UI pass 2026-06-12).
      intent: demo.intent ?? null,
      timeline: demo.timeline ?? null,
      budget: demo.budget ?? null,
      area: demo.area ?? null,
      financing: null,
      nextStep: null,
      aiScore: demo.qualificationScore ?? null,
      isTest: false,
      ownershipState: demo.status === "assigned" ? "human_owned" : "ai_owned",
      conversationState: demo.status === "appointment" ? "committed" : "ai_conversing",
      optedOut: false,
      metadata: {},
    };
    const messages: ThreadMessage[] = demoMsgs.map((m) => ({
      id: m.id,
      direction: m.direction === "inbound" ? "in" : "out",
      body: m.body,
      createdAt: new Date(m.createdAt).toISOString(),
      isAi: m.direction === "outbound",
      agentName: null,
    }));
    return (
      <LeadDetailScreen
        lead={lead}
        messages={messages}
        isOwner={isOwner}
        demoEnabled
      />
    );
  }

  const result = await getLeadWithMessages(id);
  if (!result) notFound();

  const meta = (result.metadata ?? {}) as Record<string, unknown>;

  // Latest inbound preview powers the hero "Latest from lead" card —
  // mirror of what the mobile drawer shows.
  const inboundMessages = (result.messages ?? []).filter(
    (m) => m.direction === "inbound",
  );
  const latestInbound = inboundMessages[inboundMessages.length - 1] ?? null;

  // Missing qualification fields → broker-friendly chips in command summary.
  const missingFields: string[] = [];
  if (!pickString(meta, "intent", "leadType")) missingFields.push("intent");
  if (!result.timeline && !pickString(meta, "timeline")) missingFields.push("timeline");
  if (!result.budget && !pickString(meta, "budget", "buyerBudget")) missingFields.push("budget");
  if (!pickString(meta, "area", "location", "city", "neighborhood")) missingFields.push("location");
  if (!pickString(meta, "financing", "financingStatus", "preApproval", "preapproval", "lender")) missingFields.push("financing");
  if (!pickString(meta, "agentStatus", "agent_status", "hasAgent", "workingWithAgent", "represented")) missingFields.push("agent_status");

  const lead: LeadForScreen = {
    id: result.id,
    name: result.name ?? "Unknown",
    phone: result.phone,
    email: result.email ?? null,
    source: result.source ?? null,
    status: result.status ?? null,
    conversationState:
      (result as Record<string, unknown>).conversationState as string | null,
    ownershipState: result.ownershipState ?? null,
    assignedAgentId: result.assignedAgentId ?? null,
    assignedAgentName: result.agent?.name ?? null,
    optedOut: result.optedOut ?? false,
    consentStatus:
      (result as Record<string, unknown>).consentStatus as string | null,
    nbaAction:
      ((result as Record<string, unknown>).nbaAction as string | null) ?? null,
    metadata: meta,
    intent: pickString(meta, "intent", "leadType"),
    timeline: result.timeline ?? pickString(meta, "timeline"),
    budget: result.budget ?? pickString(meta, "budget", "buyerBudget"),
    area: pickString(meta, "area", "location", "city", "neighborhood"),
    financing: pickString(meta, "financing", "financingStatus", "preApproval"),
    nextStep: pickString(meta, "next_step", "nextStep", "appointment_openness"),
    aiScore: result.aiScore ?? null,
    isTest: result.isTest ?? false,
    latestInboundBody: latestInbound?.body ?? null,
    latestInboundAt: latestInbound?.createdAt?.toISOString() ?? null,
    missingFields,
  };

  const messages: ThreadMessage[] = (result.messages ?? []).map((m) => ({
    id: m.id,
    direction: m.direction === "inbound" ? "in" : "out",
    body: m.body,
    createdAt: m.createdAt.toISOString(),
    isAi: !!m.isAiGenerated,
    agentName: m.sentByUserId ? result.agent?.name ?? null : null,
  }));

  // Activity feed — lead events surfaced in the new Activity tab.
  let activity: {
    id: string;
    type: string;
    actor: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }[] = [];
  try {
    const rows = await db
      .select()
      .from(leadEvents)
      .where(eq(leadEvents.leadId, id))
      .orderBy(desc(leadEvents.createdAt))
      .limit(100);
    activity = rows.map((r) => ({
      id: r.id,
      type: r.type,
      actor: r.actor,
      metadata: (r.metadata ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch {
    activity = [];
  }

  let notes: { id: string; content: string; createdAt: Date; userName: string | null }[] = [];
  try {
    const fetched = await getLeadNotes(id);
    notes = fetched.map((n) => ({
      id: n.id,
      content: n.content,
      createdAt: n.createdAt,
      userName: n.userName,
    }));
  } catch {
    notes = [];
  }

  const technicalDetails = isOwner ? (
    <TechnicalDetails
      leadId={result.id}
      rawStatus={result.status ?? "new"}
      conversationState={lead.conversationState ?? null}
      ownershipState={(result.ownershipState ?? "ai_owned") as
        | "ai_owned"
        | "human_owned"
        | "team_queue"
        | "closed"}
      assignedAgentId={result.assignedAgentId ?? null}
      assignedAgentName={result.agent?.name ?? null}
      lastMessageDirection={
        messages.length > 0
          ? messages[messages.length - 1].direction === "in"
            ? "inbound"
            : "outbound"
          : null
      }
      lastMessageAt={
        messages.length > 0 ? messages[messages.length - 1].createdAt : null
      }
      externalLeadId={
        (result as Record<string, unknown>).externalLeadId as string | null
      }
      twilioFromNumber={lead.phone}
      brokerageId={result.brokerageId}
      createdAt={result.createdAt?.toISOString()}
      lastInboundAt={
        messages
          .filter((m) => m.direction === "in")
          .map((m) => m.createdAt)
          .at(-1) ?? null
      }
      lastOutboundAt={
        messages
          .filter((m) => m.direction === "out")
          .map((m) => m.createdAt)
          .at(-1) ?? null
      }
      consentStatus={
        (result as Record<string, unknown>).consentStatus as string | null
      }
      metadata={meta}
      notes={notes}
      agentFeedback={result.agentFeedback ?? null}
    />
  ) : null;

  return (
    <LeadDetailScreen
      lead={lead}
      messages={messages}
      activity={activity}
      isOwner={isOwner}
      technicalDetails={technicalDetails}
      demoEnabled={false}
    />
  );
}

function KeyValue({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
        {label}
      </p>
      <p className="mt-0.5 text-xs font-mono text-gray-800 break-all">
        {value === null || value === undefined || value === ""
          ? "—"
          : String(value)}
      </p>
    </div>
  );
}

function TechnicalDetails({
  leadId,
  rawStatus,
  conversationState,
  ownershipState,
  assignedAgentId,
  assignedAgentName,
  lastMessageDirection,
  lastMessageAt,
  externalLeadId,
  twilioFromNumber,
  brokerageId,
  createdAt,
  lastInboundAt,
  lastOutboundAt,
  consentStatus,
  metadata,
  notes,
  agentFeedback,
}: {
  leadId: string;
  rawStatus: string;
  conversationState: string | null;
  ownershipState: "ai_owned" | "human_owned" | "team_queue" | "closed";
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  lastMessageDirection: "inbound" | "outbound" | null;
  lastMessageAt: string | null;
  externalLeadId: string | null;
  twilioFromNumber: string | null;
  brokerageId: string | null;
  createdAt?: string;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  consentStatus: string | null;
  metadata: Record<string, unknown>;
  notes: { id: string; content: string; createdAt: Date; userName: string | null }[];
  agentFeedback: string | null;
}) {
  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Raw Status
        </p>
        <div className="flex items-center gap-2">
          <LeadStatusSelect
            leadId={leadId}
            status={rawStatus as Parameters<typeof LeadStatusSelect>[0]["status"]}
            demoEnabled={false}
          />
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Identifiers &amp; State
        </p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <KeyValue label="Lead ID" value={leadId} />
          <KeyValue label="Brokerage ID" value={brokerageId} />
          <KeyValue label="External Lead ID" value={externalLeadId} />
          <KeyValue label="Conversation State" value={conversationState} />
          <KeyValue label="Ownership State" value={ownershipState} />
          <KeyValue label="Assigned Agent ID" value={assignedAgentId} />
          <KeyValue label="Assigned Agent" value={assignedAgentName} />
          <KeyValue label="Consent Status" value={consentStatus} />
          <KeyValue label="Last Message Direction" value={lastMessageDirection} />
          <KeyValue label="Last Message At" value={lastMessageAt} />
          <KeyValue label="Last Inbound At" value={lastInboundAt} />
          <KeyValue label="Last Outbound At" value={lastOutboundAt} />
          <KeyValue label="Created At" value={createdAt} />
          <KeyValue label="Twilio From / Phone" value={twilioFromNumber} />
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Ownership Controls
        </p>
        <OwnershipControls
          leadId={leadId}
          initialOwnershipState={ownershipState}
          assignedAgentName={assignedAgentName}
          lastMessageDirection={lastMessageDirection}
          lastMessageAt={lastMessageAt}
          demoEnabled={false}
        />
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Internal Notes
        </p>
        <div className="space-y-3">
          {notes.length === 0 ? (
            <p className="text-xs text-gray-500">No internal notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li
                  key={n.id}
                  className="rounded-lg border border-gray-200 bg-white p-3"
                >
                  <p className="text-xs text-gray-700 whitespace-pre-wrap">
                    {n.content}
                  </p>
                  <p className="mt-1.5 text-[10px] text-gray-500">
                    {n.userName ?? "Unknown"} · {n.createdAt.toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <NoteComposer leadId={leadId} demoEnabled={false} />
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Webhook / Provider Metadata
        </p>
        <pre className="text-[11px] leading-relaxed bg-white border border-gray-200 rounded-lg p-3 overflow-x-auto max-h-72 text-gray-800">
{JSON.stringify(metadata ?? {}, null, 2)}
        </pre>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
          Dev Tools
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <AgentFeedback leadId={leadId} initialFeedback={agentFeedback} />
          <ExportButton leadId={leadId} />
          <ResetLeadButton leadId={leadId} />
        </div>
      </div>
    </>
  );
}

export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      }
    >
      <LeadDetailContent id={id} />
    </Suspense>
  );
}
