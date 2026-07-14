import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  agentTasks,
  brokerages,
  crmConnections,
  inboundJobs,
  leads,
  messages,
  ownerAuditLog,
  smsQueue,
  users,
} from "@/lib/db/schema";
import { getCronStaleness, type CronStaleness } from "@/lib/cron-heartbeat";
import { getCrmWritebackBacklog } from "@/lib/integrations/crm-writeback-queue";
import { buildFubConnectionHealth } from "@/lib/integrations/fub-health";
import {
  buildFubWebhookUrl,
  fubWebhookSecretFingerprint,
} from "@/lib/integrations/fub-webhook-contract";
import { verifyRegisteredFubWebhooks } from "@/lib/integrations/fub-webhooks";
import type { TrustCenterReport } from "@/lib/trust-center/signals";

export const EXPECTED_PILOT_RELEASE_ID = "ceo-swarm-2026-07-14-v1";
const LIVE_EVIDENCE_FRESHNESS_DAYS = 30;

export type PilotGateStatus = "pass" | "blocked" | "paused";
export type PilotDecision = "monitored_pilot" | "blocked" | "paused";

export interface PilotReadinessGate {
  id: string;
  title: string;
  status: PilotGateStatus;
  detail: string;
  why: string;
  nextAction: string;
  href?: string;
  evidenceAt?: string | null;
  owner: string;
  due: string;
}

export interface PilotTaskEvidence {
  leadId: string;
  leadName: string;
  taskType: string | null;
  taskOwner: string;
  dueAt: string | null;
  status: string;
}

export interface PilotReadinessReport {
  brokerageId: string;
  generatedAt: string;
  decision: PilotDecision;
  summary: string;
  passed: number;
  total: number;
  gates: PilotReadinessGate[];
  paused: boolean;
  resumeAllowed: boolean;
  release: {
    expected: string;
    running: string | null;
    verified: boolean;
  };
  latestTask: PilotTaskEvidence | null;
}

export interface PilotReadinessInput {
  brokerageId: string;
  brokerageName: string;
  activeRoutingRecipients: number;
  messagingPaused: boolean;
  routingPaused: boolean;
  escalationConfigured: boolean;
  messagingConfigured: boolean;
  carrierApprovalVerified: boolean;
  consentConfigured: boolean;
  realDisclosureDeliveredAt: string | null;
  keywordEvidence: Record<"stop" | "start" | "help", string | null>;
  cron: CronStaleness[];
  runtime: {
    inboundFailed: number;
    inboundDead: number;
    smsFailed: number;
    recoveredInboundAt: string | null;
  };
  fub: {
    connected: boolean;
    credentialVerified: boolean;
    intakeSetupReady: boolean;
    intakeVerifiedAt: string | null;
    writebackVerifiedAt: string | null;
    queued: number;
    dead: number;
  };
  controlledTest: {
    leadId: string | null;
    leadName: string | null;
    createdAt: string | null;
    transcriptVerified: boolean;
    disclosureVerified: boolean;
    taskType: string | null;
    taskOwner: string | null;
    taskDueAt: string | null;
    taskStatus: string | null;
  };
  claimVerifiedAt: string | null;
  authConfigured: boolean;
  runningReleaseId: string | null;
}

function gate(input: Omit<PilotReadinessGate, "status"> & { pass: boolean; paused?: boolean }): PilotReadinessGate {
  return {
    id: input.id,
    title: input.title,
    status: input.paused ? "paused" : input.pass ? "pass" : "blocked",
    detail: input.detail,
    why: input.why,
    nextAction: input.nextAction,
    href: input.href,
    evidenceAt: input.evidenceAt,
    owner: input.owner,
    due: input.due,
  };
}

function ageIsFresh(iso: string | null, days: number, now: Date): boolean {
  if (!iso) return false;
  const value = new Date(iso).getTime();
  return Number.isFinite(value) && value >= now.getTime() - days * 24 * 60 * 60 * 1000;
}

export function buildPilotReadinessReport(
  input: PilotReadinessInput,
  now: Date = new Date(),
): PilotReadinessReport {
  const teamReady = input.brokerageName.trim().length > 0 && input.activeRoutingRecipients > 0;
  const routingBaseReady = input.escalationConfigured && input.activeRoutingRecipients > 0;
  const messagingBaseReady =
    input.messagingConfigured && input.carrierApprovalVerified && input.consentConfigured;
  const disclosureReady =
    ageIsFresh(input.realDisclosureDeliveredAt, LIVE_EVIDENCE_FRESHNESS_DAYS, now) &&
    input.controlledTest.disclosureVerified;
  const keywordsReady = Object.values(input.keywordEvidence).every((observedAt) =>
    ageIsFresh(observedAt, LIVE_EVIDENCE_FRESHNESS_DAYS, now),
  );
  const jobsReady = input.cron.length > 0 && input.cron.every((job) => !job.stale && job.lastOk === true);
  const staleJobs = input.cron.filter((job) => job.stale || job.lastOk !== true);
  const queuesReady =
    input.runtime.inboundFailed === 0 &&
    input.runtime.inboundDead === 0 &&
    input.runtime.smsFailed === 0;
  const recoveryVerified = ageIsFresh(input.runtime.recoveredInboundAt, 30, now);
  const runtimeReady = jobsReady && queuesReady && recoveryVerified;
  const fubReady =
    input.fub.connected &&
    input.fub.credentialVerified &&
    input.fub.intakeSetupReady &&
    ageIsFresh(input.fub.intakeVerifiedAt, LIVE_EVIDENCE_FRESHNESS_DAYS, now) &&
    ageIsFresh(input.fub.writebackVerifiedAt, LIVE_EVIDENCE_FRESHNESS_DAYS, now) &&
    input.fub.queued === 0 &&
    input.fub.dead === 0;
  const controlledTestFresh = ageIsFresh(input.controlledTest.createdAt, 7, now);
  const controlledReady =
    !!input.controlledTest.leadId &&
    controlledTestFresh &&
    input.controlledTest.transcriptVerified &&
    !!input.controlledTest.taskType &&
    !!input.controlledTest.taskDueAt;
  const claimReady = ageIsFresh(input.claimVerifiedAt, 30, now);
  const releaseVerified =
    input.authConfigured && input.runningReleaseId === EXPECTED_PILOT_RELEASE_ID;

  const gates: PilotReadinessGate[] = [
    gate({
      id: "brokerage_team",
      title: "Brokerage and team",
      pass: teamReady,
      detail: teamReady
        ? `${input.activeRoutingRecipients} active team member${input.activeRoutingRecipients === 1 ? "" : "s"} can receive work.`
        : "No active team member is available to own a new lead.",
      why: "A live lead must always have a person who can take the next action.",
      nextAction: "Add or activate at least one agent or broker who can receive leads.",
      href: "/app/team?tab=agents",
      owner: "Broker",
      due: "Before pilot",
    }),
    gate({
      id: "routing",
      title: "Lead routing and escalation",
      pass: routingBaseReady && !input.routingPaused,
      paused: input.routingPaused,
      detail: input.routingPaused
        ? "Lead routing is paused. Existing records and assignments are preserved."
        : routingBaseReady
          ? "Routing is active and an escalation owner is configured."
          : "Routing has no complete escalation path.",
      why: "Qualified leads need an accountable owner and a deadline if the first person does not act.",
      nextAction: input.routingPaused
        ? "Resolve every blocker, then resume the monitored pilot here."
        : "Choose the routing mode, escalation time, and escalation recipient.",
      href: "/app/team?tab=routing",
      owner: "Broker",
      due: "Before pilot",
    }),
    gate({
      id: "messaging_compliance",
      title: "Business texting and permission",
      pass: messagingBaseReady && !input.messagingPaused,
      paused: input.messagingPaused,
      detail: input.messagingPaused
        ? "Outbound texting is paused. Opt-outs and conversation records remain protected."
        : messagingBaseReady
          ? "Sending number, live carrier approval, and brokerage permission record are verified."
          : "The sending number, live carrier approval, or texting-permission record is incomplete.",
      why: "No automated text should leave without an approved sender and documented permission policy.",
      nextAction: input.messagingPaused
        ? "Resolve every blocker, then resume the monitored pilot here."
        : "Finish Business Texting Setup and document where lead permission is captured.",
      href: "/app/settings#business-texting",
      owner: "Broker + LeadHandler",
      due: "Before any real lead",
    }),
    gate({
      id: "first_message",
      title: "AI identity and opt-out disclosure",
      pass: disclosureReady,
      detail: disclosureReady
        ? "A delivered real first text and the controlled test both identify the AI assistant and include STOP language."
        : "Durable proof is missing for a delivered real first text or the controlled disclosure test.",
      why: "Every first message must be honest about the AI and make opting out easy.",
      nextAction: "Send one consented test lead through the live number and confirm the first delivered text includes AI-assistant identity and STOP language.",
      href: "/app/settings/trust-center#controlled-test",
      evidenceAt: input.realDisclosureDeliveredAt,
      owner: "LeadHandler operator",
      due: "Before any real lead",
    }),
    gate({
      id: "keyword_controls",
      title: "STOP, START, and HELP",
      pass: keywordsReady,
      detail: keywordsReady
        ? "Signed provider callbacks for STOP, START, and HELP are all recorded."
        : `Still needs live proof: ${(["stop", "start", "help"] as const)
            .filter((key) => !input.keywordEvidence[key])
            .map((key) => key.toUpperCase())
            .join(", ")}.`,
      why: "Opt-out and help controls must work through the real carrier path, not only in unit tests.",
      nextAction: "From the consented test phone, send each missing keyword and refresh this page after its response arrives.",
      href: "/app/settings/trust-center#controlled-test",
      evidenceAt: input.keywordEvidence.help ?? input.keywordEvidence.start ?? input.keywordEvidence.stop,
      owner: "LeadHandler operator",
      due: "Before any real lead",
    }),
    gate({
      id: "workers",
      title: "Background work and recovery",
      pass: runtimeReady,
      detail: runtimeReady
        ? `${input.cron.length} required jobs are fresh, queues have no failed work, and a retry recovery is recorded.`
        : staleJobs.length > 0
          ? `Missing or stale: ${staleJobs.map((job) => job.name).join(", ")}.`
          : !queuesReady
            ? `Queue attention: ${input.runtime.inboundFailed} inbound retrying, ${input.runtime.inboundDead} inbound dead, ${input.runtime.smsFailed} text failures.`
            : "No recent forced-failure recovery is recorded for this brokerage.",
      why: "Retries, commitments, claims, and CRM updates depend on workers continuing after the web request ends.",
      nextAction: staleJobs.length > 0
        ? "Schedule the production runner, repair the named job, and wait for a fresh successful heartbeat."
        : !queuesReady
          ? "Repair and retry every failed queue item until no pilot-affecting work is dead or failed."
          : "Force one controlled inbound processing failure, restore the dependency, and verify the same job completes on retry.",
      evidenceAt: input.runtime.recoveredInboundAt,
      owner: "LeadHandler operator",
      due: "Before pilot",
    }),
    gate({
      id: "follow_up_boss",
      title: "Follow Up Boss live loop",
      pass: fubReady,
      detail: fubReady
        ? "Credential, real intake, write-back, and retry queue are verified with no dead work."
        : !input.fub.connected
          ? "Follow Up Boss is not connected for this brokerage."
          : `Live proof is incomplete: credential ${input.fub.credentialVerified ? "verified" : "unchecked"}, intake ${input.fub.intakeVerifiedAt ? "verified" : "untested"}, write-back ${input.fub.writebackVerifiedAt ? "verified" : "untested"}, ${input.fub.queued} queued, ${input.fub.dead} dead.`,
      why: "A connected link is not enough; one real lead must enter once and useful work must write back.",
      nextAction: "Run the controlled Follow Up Boss smoke test with the account owner and repair any visible queue failure.",
      href: "/app/settings#connections",
      evidenceAt: input.fub.writebackVerifiedAt ?? input.fub.intakeVerifiedAt,
      owner: "Broker + LeadHandler",
      due: "Before pilot",
    }),
    gate({
      id: "controlled_conversion",
      title: "Controlled conversion test",
      pass: controlledReady,
      detail: controlledReady
        ? `The latest test has a transcript and ${input.controlledTest.taskType} task due ${new Date(input.controlledTest.taskDueAt!).toLocaleString("en-US")}.`
        : "A fresh end-to-end test with transcript, qualification context, and a committed agent task is missing.",
      why: "The product must finish with a concrete human next step, not merely a chatbot conversation.",
      nextAction: "Run a test lead below, open its transcript, and confirm the resulting callback or agent task.",
      href: input.controlledTest.leadId ? `/app/leads/${input.controlledTest.leadId}` : "/app/settings/trust-center",
      evidenceAt: input.controlledTest.createdAt,
      owner: input.controlledTest.taskOwner ?? "Broker",
      due: input.controlledTest.taskDueAt ?? "Before pilot",
    }),
    gate({
      id: "claim_assignment",
      title: "Claim and assignment",
      pass: claimReady,
      detail: claimReady
        ? "A recent controlled race records one winning agent and a different already-claimed attempt."
        : "No recent two-agent claim race is recorded in this brokerage.",
      why: "Agents need one clear owner; simultaneous claims must never reassign the same lead twice.",
      nextAction: "Have two eligible phones claim the same controlled lead and confirm one winner, one already-claimed result, and one final owner.",
      href: "/app/leads",
      evidenceAt: input.claimVerifiedAt,
      owner: "Two test agents",
      due: "Before pilot",
    }),
    gate({
      id: "release_access",
      title: "Published release and access controls",
      pass: releaseVerified,
      detail: releaseVerified
        ? `The running release marker is ${EXPECTED_PILOT_RELEASE_ID}; authentication and role/tenant contract tests belong to this build.`
        : !input.authConfigured
          ? "Authentication configuration is incomplete."
          : `This runtime has not proven it is the verified pilot build (running marker: ${input.runningReleaseId ?? "missing"}).`,
      why: "Local passing code cannot protect a brokerage until that exact build is running with authentication enabled.",
      nextAction: `Resolve hosting billing, republish the verified commit, set LEADHANDLER_RELEASE_ID=${EXPECTED_PILOT_RELEASE_ID}, and rerun the access smoke.`,
      owner: "LeadHandler operator",
      due: "Before pilot",
    }),
  ];

  const paused = input.messagingPaused || input.routingPaused;
  const resumeAllowed =
    teamReady &&
    routingBaseReady &&
    messagingBaseReady &&
    disclosureReady &&
    keywordsReady &&
    runtimeReady &&
    fubReady &&
    controlledReady &&
    claimReady &&
    releaseVerified;
  const passed = gates.filter((item) => item.status === "pass").length;
  const decision: PilotDecision = paused
    ? "paused"
    : passed === gates.length
      ? "monitored_pilot"
      : "blocked";

  return {
    brokerageId: input.brokerageId,
    generatedAt: now.toISOString(),
    decision,
    summary:
      decision === "monitored_pilot"
        ? "All required evidence is present. Start with one brokerage and monitor every lead."
        : decision === "paused"
          ? "The pilot is paused. Records, transcripts, tasks, and opt-outs are preserved."
          : `${gates.length - passed} required gate${gates.length - passed === 1 ? "" : "s"} still block real brokerage traffic.`,
    passed,
    total: gates.length,
    gates,
    paused,
    resumeAllowed,
    release: {
      expected: EXPECTED_PILOT_RELEASE_ID,
      running: input.runningReleaseId,
      verified: releaseVerified,
    },
    latestTask: input.controlledTest.leadId
      ? {
          leadId: input.controlledTest.leadId,
          leadName: input.controlledTest.leadName ?? "Controlled test lead",
          taskType: input.controlledTest.taskType,
          taskOwner: input.controlledTest.taskOwner ?? "Unassigned",
          dueAt: input.controlledTest.taskDueAt,
          status: input.controlledTest.taskStatus ?? "missing",
        }
      : null,
  };
}

function hasDisclosure(body: string): boolean {
  return /\bAI assistant\b/i.test(body) && /\bSTOP\b/i.test(body);
}

function latestKeywordEvidence(
  rows: Array<{ metadata: Record<string, unknown> | null; createdAt: Date }>,
): Record<"stop" | "start" | "help", string | null> {
  const result: Record<"stop" | "start" | "help", string | null> = {
    stop: null,
    start: null,
    help: null,
  };
  for (const row of rows) {
    const keyword = typeof row.metadata?.keyword === "string"
      ? row.metadata.keyword.toLowerCase()
      : "";
    if ((keyword === "stop" || keyword === "start" || keyword === "help") && !result[keyword]) {
      result[keyword] = row.createdAt.toISOString();
    }
  }
  return result;
}

function latestClaimRaceEvidence(
  rows: Array<{ metadata: Record<string, unknown> | null; createdAt: Date }>,
): string | null {
  const byLead = new Map<string, { winner: string | null; loserAt: Date | null }>();
  for (const row of rows) {
    const leadId = typeof row.metadata?.leadId === "string" ? row.metadata.leadId : null;
    const agentId = typeof row.metadata?.agentId === "string" ? row.metadata.agentId : null;
    const outcome = typeof row.metadata?.outcome === "string" ? row.metadata.outcome : null;
    const channel = typeof row.metadata?.channel === "string" ? row.metadata.channel : null;
    if (!leadId || !agentId || !outcome || (channel !== "claim_link" && channel !== "sms_reply")) continue;
    const evidence = byLead.get(leadId) ?? { winner: null, loserAt: null };
    if (outcome === "won") evidence.winner = agentId;
    if (outcome === "already_claimed" && evidence.winner !== agentId && !evidence.loserAt) {
      evidence.loserAt = row.createdAt;
    }
    byLead.set(leadId, evidence);
  }
  for (const evidence of byLead.values()) {
    if (evidence.winner && evidence.loserAt) return evidence.loserAt.toISOString();
  }
  return null;
}

export async function loadPilotReadinessReport(
  brokerageId: string,
  trustReport: TrustCenterReport,
): Promise<PilotReadinessReport> {
  const [brokerage] = await db
    .select()
    .from(brokerages)
    .where(eq(brokerages.id, brokerageId))
    .limit(1);
  if (!brokerage) throw new Error("Brokerage not found");

  const [
    activeRows,
    cron,
    fubConnection,
    keywordRows,
    recentOutbound,
    latestTestLead,
    claimRows,
    inboundBacklog,
    recoveredInbound,
    failedSms,
  ] =
    await Promise.all([
      db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.brokerageId, brokerageId),
            eq(users.isActive, true),
            isNull(users.deletedAt),
            inArray(users.role, ["agent", "broker", "owner"]),
          ),
        ),
      getCronStaleness(),
      db
        .select()
        .from(crmConnections)
        .where(and(eq(crmConnections.brokerageId, brokerageId), eq(crmConnections.provider, "followupboss")))
        .limit(1),
      db
        .select({ metadata: ownerAuditLog.metadata, createdAt: ownerAuditLog.createdAt })
        .from(ownerAuditLog)
        .where(
          and(
            eq(ownerAuditLog.brokerageId, brokerageId),
            eq(ownerAuditLog.action, "pilot.sms_keyword_verified"),
          ),
        )
        .orderBy(desc(ownerAuditLog.createdAt))
        .limit(100),
      db
        .select({ body: messages.body, deliveryStatus: messages.deliveryStatus, createdAt: messages.createdAt })
        .from(messages)
        .innerJoin(leads, eq(messages.leadId, leads.id))
        .where(
          and(
            eq(messages.brokerageId, brokerageId),
            eq(messages.direction, "outbound"),
            eq(leads.isTest, false),
            sql`coalesce(${messages.metadata}->>'simulated', 'false') <> 'true'`,
            sql`not exists (
              select 1
              from messages as earlier
              where earlier.lead_id = ${messages.leadId}
                and earlier.direction = 'outbound'
                and (
                  earlier.created_at < ${messages.createdAt}
                  or (earlier.created_at = ${messages.createdAt} and earlier.id < ${messages.id})
                )
            )`,
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(100),
      db
        .select({
          id: leads.id,
          name: leads.name,
          createdAt: leads.createdAt,
        })
        .from(leads)
        .where(
          and(
            eq(leads.brokerageId, brokerageId),
            or(eq(leads.isTest, true), sql`${leads.metadata}->>'testLead' = 'true'`),
          ),
        )
        .orderBy(desc(leads.createdAt))
        .limit(1),
      db
        .select({ metadata: ownerAuditLog.metadata, createdAt: ownerAuditLog.createdAt })
        .from(ownerAuditLog)
        .where(
          and(
            eq(ownerAuditLog.brokerageId, brokerageId),
            eq(ownerAuditLog.action, "pilot.claim_attempt"),
          ),
        )
        .orderBy(desc(ownerAuditLog.createdAt))
        .limit(100),
      db
        .select({
          failed: sql<number>`count(*) filter (where ${inboundJobs.status} = 'failed')::int`,
          dead: sql<number>`count(*) filter (where ${inboundJobs.status} = 'dead')::int`,
        })
        .from(inboundJobs)
        .where(eq(inboundJobs.brokerageId, brokerageId)),
      db
        .select({ completedAt: inboundJobs.completedAt })
        .from(inboundJobs)
        .where(
          and(
            eq(inboundJobs.brokerageId, brokerageId),
            eq(inboundJobs.status, "completed"),
            sql`${inboundJobs.attempts} > 1`,
          ),
        )
        .orderBy(desc(inboundJobs.completedAt))
        .limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(smsQueue)
        .where(and(eq(smsQueue.brokerageId, brokerageId), eq(smsQueue.status, "failed"))),
    ]);

  const latestTest = latestTestLead[0] ?? null;
  const [testMessages, testTasks] = latestTest
    ? await Promise.all([
        db
          .select({ direction: messages.direction, body: messages.body })
          .from(messages)
          .where(and(eq(messages.brokerageId, brokerageId), eq(messages.leadId, latestTest.id)))
          .orderBy(messages.createdAt),
        db
          .select({
            taskType: agentTasks.taskType,
            agentId: agentTasks.agentId,
            deadline: agentTasks.deadline,
            status: agentTasks.status,
          })
          .from(agentTasks)
          .where(and(eq(agentTasks.brokerageId, brokerageId), eq(agentTasks.leadId, latestTest.id)))
          .orderBy(desc(agentTasks.createdAt))
          .limit(1),
      ])
    : [[], []];
  const task = testTasks[0] ?? null;
  const [taskOwner] = task?.agentId
    ? await db
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(and(eq(users.id, task.agentId), eq(users.brokerageId, brokerageId)))
        .limit(1)
    : [];

  const connected = fubConnection[0]?.status === "connected";
  let fub = {
    connected,
    credentialVerified: false,
    intakeSetupReady: false,
    intakeVerifiedAt: null as string | null,
    writebackVerifiedAt: null as string | null,
    queued: 0,
    dead: 0,
  };
  if (connected && fubConnection[0]) {
    const config = (fubConnection[0].config ?? {}) as Record<string, unknown>;
    const backlog = await getCrmWritebackBacklog(brokerageId);
    const webhookContractReady = config.fubWebhookContractVersion === 2
      && typeof brokerage.webhookSecret === "string"
      && config.fubWebhookSecretHash === fubWebhookSecretFingerprint(brokerage.webhookSecret);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? null;
    const verifiedWebhookEvents = webhookContractReady && appUrl && brokerage.webhookSecret
      ? (await verifyRegisteredFubWebhooks(
          fubConnection[0],
          buildFubWebhookUrl(appUrl, brokerageId, brokerage.webhookSecret),
        ).catch(() => ({ verifiedEvents: [] as string[] }))).verifiedEvents
      : [];
    const health = buildFubConnectionHealth({
      config,
      lastError: fubConnection[0].lastError,
      webhookContractReady,
      verifiedWebhookEvents,
      accountIdentifier: fubConnection[0].externalAccountId,
      backlog,
    });
    fub = {
      connected: true,
      credentialVerified: health.credential.status === "verified",
      intakeSetupReady: health.intake.setupStatus === "ready",
      intakeVerifiedAt: health.intake.lastReceivedAt,
      writebackVerifiedAt: health.writeback.lastSucceededAt,
      queued: health.writeback.queued,
      dead: health.writeback.dead,
    };
  }

  const items = new Map(trustReport.items.map((item) => [item.id, item]));
  const keywordEvidence = latestKeywordEvidence(keywordRows);
  const realDisclosure = recentOutbound.find(
    (message) => message.deliveryStatus === "delivered" && hasDisclosure(message.body),
  );
  const hasInbound = testMessages.some((message) => message.direction === "inbound");
  const hasOutbound = testMessages.some((message) => message.direction === "outbound");
  const controlledDisclosure = testMessages.some(
    (message) => message.direction === "outbound" && hasDisclosure(message.body),
  );
  const publicKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const authConfigured = !!process.env.CLERK_SECRET_KEY && !!publicKey;

  return buildPilotReadinessReport({
    brokerageId,
    brokerageName: brokerage.name,
    activeRoutingRecipients: activeRows.length,
    messagingPaused: brokerage.messagingPaused,
    routingPaused: brokerage.routingPaused,
    escalationConfigured: !!brokerage.escalationTarget && (brokerage.escalationMinutes ?? 0) > 0,
    messagingConfigured:
      items.get("twilio_number")?.status === "ready" &&
      items.get("messaging_service")?.status === "ready",
    carrierApprovalVerified:
      trustReport.a2pLiveStatus === "live" && items.get("a2p_registration")?.status === "ready",
    consentConfigured: items.get("consent")?.status === "ready",
    realDisclosureDeliveredAt: realDisclosure?.createdAt.toISOString() ?? null,
    keywordEvidence,
    cron,
    runtime: {
      inboundFailed: inboundBacklog[0]?.failed ?? 0,
      inboundDead: inboundBacklog[0]?.dead ?? 0,
      smsFailed: failedSms[0]?.count ?? 0,
      recoveredInboundAt: recoveredInbound[0]?.completedAt?.toISOString() ?? null,
    },
    fub,
    controlledTest: {
      leadId: latestTest?.id ?? null,
      leadName: latestTest?.name ?? null,
      createdAt: latestTest?.createdAt.toISOString() ?? null,
      transcriptVerified: hasInbound && hasOutbound,
      disclosureVerified: controlledDisclosure,
      taskType: task?.taskType ?? null,
      taskOwner: taskOwner?.name ?? taskOwner?.email ?? null,
      taskDueAt: task?.deadline.toISOString() ?? null,
      taskStatus: task?.status ?? null,
    },
    claimVerifiedAt: latestClaimRaceEvidence(claimRows),
    authConfigured,
    runningReleaseId: process.env.LEADHANDLER_RELEASE_ID ?? null,
  });
}
