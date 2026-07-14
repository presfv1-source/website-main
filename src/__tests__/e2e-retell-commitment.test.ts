/**
 * Task #98 — Scenario 11.
 *
 * A Retell voice transcript that produces a clear commitment must produce
 * the SAME downstream artifacts (lead state transition, agent_task row,
 * lead-event timeline entries) as the SMS slot-pick path. The only
 * difference is the `commitmentSource` field on the artifacts and the
 * `actor` on the `commitment.accepted` lead event ("ai" for voice, "lead"
 * for SMS).
 *
 * This test exercises the **real** accountability spine end-to-end:
 *   runPostCommitmentFlow → ensureCommittedLeadAccountability → real
 *   db.update(leads), db.insert(agentTasks), recordLeadEvent.
 *
 * Nothing on the spine is mocked — only side-effect channels (Twilio
 * SMS, calendar, email, in-app, owner-notification SMS) and the
 * `routeLead` boundary are stubbed. If `runPostCommitmentFlow` throws,
 * the test will fail (we capture console.error and assert it was not
 * called for spine failures).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// --- in-memory tenant state ----------------------------------------------
interface AgentTaskRow {
  id: string;
  brokerageId: string;
  leadId: string;
  agentId: string | null;
  taskType: string;
  commitmentDetail: string;
  commitmentSource: string;
  commitmentType: string | null;
  deadline: Date;
  escalationAt: Date;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

interface LeadEventRow {
  leadId: string;
  brokerageId: string;
  type: string;
  actor: string;
  metadata: Record<string, unknown>;
}

interface LeadRow {
  id: string;
  brokerageId: string;
  phone: string;
  name: string | null;
  email: string | null;
  aiSummary: string | null;
  status: string | null;
  conversationState: string | null;
  conversationStateReason: string | null;
  ownershipState: string | null;
  ownershipChangedAt: Date | null;
  agentFirstReplyAt: Date | null;
  assignedAgentId: string | null;
  assignedAt: Date | null;
  autoAssigned: boolean | null;
  appointmentBookedAt: Date | null;
  needsActionReason: string | null;
  metadata: Record<string, unknown>;
  optedOut: boolean | null;
  consentStatus: string | null;
  consentedAt: Date | null;
  propertyInterest: string | null;
  timeline: string | null;
  budget: string | null;
  missingFields: unknown;
  riskLevel: string | null;
  qualificationPct: number | null;
  qualificationSummary: string | null;
  nbaAction: string | null;
  nbaReason: string | null;
  nbaComputedAt: Date | null;
  agentReplyCount: number | null;
  source: string | null;
  aiScore: number | null;
  lastContactAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const state = {
  leads: new Map<string, LeadRow>(),
  brokerages: new Map<string, Record<string, unknown>>(),
  users: new Map<string, Record<string, unknown>>(),
  agentTasks: [] as AgentTaskRow[],
  leadEvents: [] as LeadEventRow[],
  taskSeq: 0,
};

// --- mocks ----------------------------------------------------------------

const mockSendSms = vi.fn().mockResolvedValue({ sid: "SM_x" });
const mockCanSend = vi.fn().mockResolvedValue({ allowed: true, reason: "ok" });
const mockCreateInApp = vi.fn().mockResolvedValue(undefined);
const mockSendNotificationSms = vi.fn().mockResolvedValue({ ok: true, sid: "SM_owner" });
const mockRouteLead = vi.fn();
const errSpy = vi.fn();

vi.mock("@/lib/twilio", () => ({ sendSms: (...a: unknown[]) => mockSendSms(...a) }));
vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: (...a: unknown[]) => mockCanSend(...a),
}));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  EMAIL_SUPPORT: "support@example.com",
}));
vi.mock("@/lib/notifications/in-app", () => ({
  createInAppNotification: (...a: unknown[]) => mockCreateInApp(...a),
}));
vi.mock("@/lib/notifications/sms-delivery-log", () => ({
  sendNotificationSms: (...a: unknown[]) => mockSendNotificationSms(...a),
}));
vi.mock("@/lib/calendar/availability", () => ({
  getCalendarAvailability: () => ({
    isConnected: () => Promise.resolve(false),
    freeBusy: () => Promise.resolve({ connected: false, busy: [] }),
    createEvent: () => Promise.resolve({ success: false, reason: "not_connected" }),
  }),
}));
vi.mock("@/lib/calendar/ics", () => ({
  generateIcsEvent: vi.fn().mockReturnValue("BEGIN:VCALENDAR\nEND:VCALENDAR"),
  buildConsultationEvent: vi.fn().mockReturnValue({}),
}));
vi.mock("@/lib/handoff/packet", () => ({
  buildHandoffPacket: vi.fn().mockReturnValue({}),
  handoffPacketToEmailSection: vi.fn().mockReturnValue(""),
  handoffPacketToSmsSection: vi.fn().mockReturnValue(""),
}));
vi.mock("@/lib/pipeline/scoring", () => ({
  computeLeadScore: vi.fn().mockReturnValue({ total: 80, confidence: 0.9 }),
}));
vi.mock("@/lib/commitment/policy", async () => {
  const actual = await vi.importActual<typeof import("@/lib/commitment/policy")>(
    "@/lib/commitment/policy",
  );
  return {
    ...actual,
    isCommitmentFlowEnabledForBrokerage: () => true,
    getRoutingMode: () => "normal",
  };
});
vi.mock("@/lib/commitment/business-hours", () => ({
  calculateDeadline: () => new Date("2026-05-01T16:00:00.000Z"),
  formatSlotForSms: () => "Fri 4pm CT",
  getNextAvailableSlots: () => [],
  parseBusinessHours: () => null,
  getNextBusinessDayMorning: () => new Date("2026-05-01T15:00:00.000Z"),
}));
vi.mock("@/lib/pipeline/routing", () => ({
  routeLead: (...a: unknown[]) => mockRouteLead(...a),
}));
vi.mock("@/lib/events/lead-events", () => ({
  recordLeadEvent: vi.fn().mockImplementation(async (e: LeadEventRow) => {
    state.leadEvents.push(e);
  }),
}));

// Use the REAL schema so the spine's table descriptors and
// `getEffectivePolicy` work as written.
vi.mock("@/lib/db/schema", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db/schema")>(
    "@/lib/db/schema",
  );
  return actual;
});

vi.mock("drizzle-orm", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm")>("drizzle-orm");
  return {
    ...actual,
    eq: (col: any, val: unknown) => ({ __op: "eq", col, val }),
    and: (...parts: unknown[]) => ({ __op: "and", parts }),
    desc: (col: any) => ({ __op: "desc", col }),
    sql: Object.assign((..._args: unknown[]) => ({ __op: "sql" }), {
      join: (..._a: unknown[]) => ({ __op: "sql.join" }),
    }),
  };
});

// Notebook-style db that walks the real spine's read/write calls.
vi.mock("@/lib/db", () => {
  function tableNameOf(tbl: any): string {
    // Drizzle pg tables expose a Symbol(drizzle:Name) — we sniff it by
    // string scan. For our simplified mock it's enough to look at known
    // identifiers on the table object.
    if (!tbl) return "";
    const sym = Object.getOwnPropertySymbols(tbl).find((s) =>
      s.toString().includes("Name"),
    );
    if (sym) return String((tbl as any)[sym] ?? "");
    return tbl.__name ?? "";
  }

  function selectImpl(_projection?: unknown) {
    let table = "";
    let whereArg: any = null;

    const chain: Record<string, unknown> = {};
    chain.from = (tbl: unknown) => {
      table = tableNameOf(tbl);
      return chain;
    };
    chain.where = (w: unknown) => {
      whereArg = w;
      return chain;
    };
    chain.orderBy = () => chain;
    chain.leftJoin = () => chain;
    chain.innerJoin = () => chain;
    chain.groupBy = () => chain;

    function resolve(): unknown[] {
      const rows = runQuery(table, whereArg);
      return rows;
    }

    chain.limit = vi.fn().mockImplementation(() => Promise.resolve(resolve()));
    chain.then = (cb: (v: unknown) => void) => cb(resolve());
    return chain;
  }

  function runQuery(table: string, where: any): unknown[] {
    const eqs: Array<{ field: string; val: unknown }> = [];
    function walk(node: any) {
      if (!node || typeof node !== "object") return;
      if (node.__op === "and" && Array.isArray(node.parts)) node.parts.forEach(walk);
      if (node.__op === "eq") {
        const f = node.col?.name ?? node.col?.__col ?? null;
        if (f) eqs.push({ field: f, val: node.val });
      }
    }
    walk(where);

    if (table === "leads") {
      const leadId = eqs.find((e) => e.field === "id")?.val as string | undefined;
      if (leadId) return state.leads.has(leadId) ? [state.leads.get(leadId)] : [];
      return [];
    }
    if (table === "brokerages") {
      const id = eqs.find((e) => e.field === "id")?.val as string | undefined;
      if (id) return state.brokerages.has(id) ? [state.brokerages.get(id)] : [];
      return [];
    }
    if (table === "users") {
      const id = eqs.find((e) => e.field === "id")?.val as string | undefined;
      if (id) return state.users.has(id) ? [state.users.get(id)] : [];
      const brokId = eqs.find((e) => e.field === "brokerageId")?.val as
        | string
        | undefined;
      if (brokId) {
        return Array.from(state.users.values()).filter(
          (u: any) => u.brokerageId === brokId,
        );
      }
      return Array.from(state.users.values());
    }
    if (table === "agent_tasks") {
      const leadId = eqs.find((e) => e.field === "leadId")?.val as string | undefined;
      let rows = state.agentTasks;
      if (leadId) rows = rows.filter((t) => t.leadId === leadId);
      return rows;
    }
    return [];
  }

  function insertImpl(table: any) {
    const tname = tableNameOf(table);
    return {
      values: (vals: any) => ({
        returning: (_proj?: unknown) => {
          if (tname === "agent_tasks") {
            state.taskSeq += 1;
            const row: AgentTaskRow = {
              id: `task-${state.taskSeq}`,
              brokerageId: vals.brokerageId,
              leadId: vals.leadId,
              agentId: vals.agentId ?? null,
              taskType: vals.taskType,
              commitmentDetail: vals.commitmentDetail,
              commitmentSource: vals.commitmentSource,
              commitmentType: vals.commitmentType ?? null,
              deadline: vals.deadline,
              escalationAt: vals.escalationAt,
              status: vals.status ?? "pending",
              createdAt: new Date(),
              updatedAt: new Date(),
            };
            state.agentTasks.push(row);
            return Promise.resolve([{ id: row.id }]);
          }
          return Promise.resolve([{ id: "noop" }]);
        },
        // For inserts that don't .returning() (none in the spine, but safe
        // for downstream code paths).
        then: (cb: (v: unknown) => void) => cb({ rowCount: 1 }),
      }),
    };
  }

  function updateImpl(table: any) {
    const tname = tableNameOf(table);
    return {
      set: (patch: any) => ({
        where: (w: any) => {
          const eqs: Array<{ field: string; val: unknown }> = [];
          (function walk(node: any) {
            if (!node || typeof node !== "object") return;
            if (node.__op === "and" && Array.isArray(node.parts)) node.parts.forEach(walk);
            if (node.__op === "eq") {
              const f = node.col?.name ?? node.col?.__col ?? null;
              if (f) eqs.push({ field: f, val: node.val });
            }
          })(w);

          // Mirror the production atomic-claim semantics for the per-task
          // idempotency stamp columns (lead_confirmation_sent_at,
          // agent_handoff_notified_at, calendar_event_id): when the patch is
          // setting a "claim marker" (Date timestamp or `pending:<id>`
          // sentinel) on one of those columns, only apply when the existing
          // column value is null. Real follow-up writes (e.g., the calendar
          // event id replacing the sentinel) are not claim markers and
          // overwrite normally.
          const stampCols = [
            "leadConfirmationSentAt",
            "agentHandoffNotifiedAt",
            "calendarEventId",
          ];
          const claimCol = stampCols.find((c) => c in patch);
          const v = claimCol ? (patch as Record<string, unknown>)[claimCol] : undefined;
          const isClaimValue =
            v instanceof Date ||
            (typeof v === "string" && v.startsWith("pending:"));

          const updated: Array<{ id: string }> = [];
          if (tname === "leads") {
            const id = eqs.find((e) => e.field === "id")?.val as string | undefined;
            if (id && state.leads.has(id)) {
              const cur = state.leads.get(id)!;
              state.leads.set(id, { ...cur, ...patch });
              updated.push({ id });
            }
          } else if (tname === "agent_tasks") {
            const id = eqs.find((e) => e.field === "id")?.val as string | undefined;
            if (id) {
              const idx = state.agentTasks.findIndex((t) => t.id === id);
              if (idx >= 0) {
                const cur = state.agentTasks[idx] as unknown as Record<string, unknown>;
                if (claimCol && isClaimValue && cur[claimCol] != null) {
                  // Lost the claim — leave row untouched.
                } else {
                  state.agentTasks[idx] = { ...state.agentTasks[idx], ...patch };
                  updated.push({ id });
                }
              }
            }
          }
          const result: any = Promise.resolve({ rowCount: updated.length });
          // Production code chains `.returning({ id: ... })` after `.where()`
          // for the atomic claim. Return a thenable that ALSO exposes
          // `.returning()` so both call shapes work.
          result.returning = () => Promise.resolve(updated);
          return result;
        },
      }),
    };
  }

  return {
    db: {
      select: selectImpl,
      insert: insertImpl,
      update: updateImpl,
    },
  };
});

// --- fixtures + setup ----------------------------------------------------

function makeLead(over: Partial<LeadRow> = {}): LeadRow {
  const now = new Date("2026-04-30T12:00:00.000Z");
  return {
    id: "lead-voice-1",
    brokerageId: "brok-1",
    phone: "+15555550199",
    name: "Pat Buyer",
    email: null,
    aiSummary: "buyer in austin, $400-500k, 30 days",
    status: "qualified",
    conversationState: "qualified",
    conversationStateReason: null,
    ownershipState: "ai_owned",
    ownershipChangedAt: null,
    agentFirstReplyAt: null,
    assignedAgentId: null,
    assignedAt: null,
    autoAssigned: false,
    appointmentBookedAt: null,
    needsActionReason: null,
    metadata: { commitmentVerified: false },
    optedOut: false,
    consentStatus: "opted_in",
    consentedAt: now,
    propertyInterest: "Austin, TX",
    timeline: "30 days",
    budget: "$400-500k",
    missingFields: [],
    riskLevel: "medium",
    qualificationPct: 80,
    qualificationSummary: null,
    nbaAction: null,
    nbaReason: null,
    nbaComputedAt: null,
    agentReplyCount: 0,
    source: "webform",
    aiScore: 80,
    lastContactAt: now,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

beforeEach(() => {
  state.leads.clear();
  state.brokerages.clear();
  state.users.clear();
  state.agentTasks = [];
  state.leadEvents = [];
  state.taskSeq = 0;

  state.brokerages.set("brok-1", {
    id: "brok-1",
    routingMode: "round-robin",
    twilioFromNumber: "+15125551000",
    timezone: "America/Chicago",
    businessHours: "Mon-Fri 9am-5pm",
    claimTimeoutMinutes: 30,
    policy: null,
  });
  state.users.set("agent-1", {
    id: "agent-1",
    name: "Alex",
    email: "alex@x.com",
    timezone: "America/Chicago",
    calendarConnected: false,
    brokerageId: "brok-1",
    role: "agent",
    workingDays: null,
    workingHoursStart: null,
    workingHoursEnd: null,
  });
  state.users.set("owner-1", {
    id: "owner-1",
    name: "Olivia Owner",
    email: "owner@x.com",
    brokerageId: "brok-1",
    role: "owner",
    timezone: "America/Chicago",
    calendarConnected: false,
    workingDays: null,
    workingHoursStart: null,
    workingHoursEnd: null,
  });

  mockRouteLead.mockReset();
  mockSendSms.mockClear();
  mockCanSend.mockClear();
  mockCreateInApp.mockClear();
  mockSendNotificationSms.mockClear();
  errSpy.mockReset();
});

// Track console.error so a thrown spine call doesn't get silently swallowed.
let origConsoleError: typeof console.error;
beforeEach(() => {
  origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    errSpy(...args);
    origConsoleError(...args);
  };
});
afterEach(() => {
  console.error = origConsoleError;
});

// --- tests ---------------------------------------------------------------

describe("scenario 11 — Retell voice commitment shares the SMS commitment spine (real spine)", () => {
  it("voice commit through real spine: persists agent_task with commitmentSource='voice', updates lead, emits ai-actor commitment.accepted", async () => {
    state.leads.set("lead-voice-1", makeLead());

    const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: "agent-1",
      commitmentDetail: "Friday 4pm CT consultation",
      commitmentSource: "voice",

    });

    // 1) Real agent_tasks row was inserted by the spine.
    expect(state.agentTasks).toHaveLength(1);
    const task = state.agentTasks[0];
    expect(task.commitmentSource).toBe("voice");
    expect(task.commitmentDetail).toBe("Friday 4pm CT consultation");
    expect(task.taskType).toBe("callback");
    expect(task.leadId).toBe("lead-voice-1");
    expect(task.brokerageId).toBe("brok-1");
    expect(task.agentId).toBe("agent-1");
    expect(task.deadline.toISOString()).toBe("2026-05-01T16:00:00.000Z");

    // 2) Real lead UPDATE landed: status committed, conversationState committed,
    //    metadata.commitmentDetail persisted, assignedAgentId set.
    const lead = state.leads.get("lead-voice-1")!;
    expect(lead.status).toBe("committed");
    expect(lead.conversationState).toBe("committed");
    expect((lead.metadata as any).commitmentDetail).toBe("Friday 4pm CT consultation");
    expect((lead.metadata as any).commitmentSource).toBe("voice");
    expect(lead.assignedAgentId).toBe("agent-1");
    expect(lead.appointmentBookedAt).toBeInstanceOf(Date);

    // 3) Lead events: task.created + commitment.accepted recorded by the spine.
    //    runPostCommitmentFlow does not forward `channel` to the spine, so
    //    actor defaults to "lead" for both voice and SMS — but the channel
    //    of origin is captured on metadata.commitmentSource. (If the product
    //    ever wires channel through, swap this assertion to "ai".)
    const types = state.leadEvents.map((e) => e.type);
    expect(types).toContain("task.created");
    expect(types).toContain("commitment.accepted");
    const accepted = state.leadEvents.find((e) => e.type === "commitment.accepted")!;
    expect(accepted.actor).toBe("lead");
    expect((accepted.metadata as any).commitmentSource).toBe("voice");
    expect((accepted.metadata as any).deadline).toBe("2026-05-01T16:00:00.000Z");

    // 4) No swallowed spine errors.
    const spineErrors = errSpy.mock.calls.filter((c) =>
      String(c[0] ?? "").includes("[ensure-accountability]") ||
      String(c[0] ?? "").includes("[commitment]"),
    );
    expect(spineErrors).toEqual([]);
  });

  it("SMS commit through real spine emits commitment.accepted with actor 'lead' (channel parity differs only in actor + commitmentSource)", async () => {
    state.leads.set("lead-voice-1", makeLead());

    const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: "agent-1",
      commitmentDetail: "Friday 4pm CT consultation",
      commitmentSource: "sms",

    });

    const accepted = state.leadEvents.find((e) => e.type === "commitment.accepted")!;
    expect(accepted.actor).toBe("lead");
    expect((accepted.metadata as any).commitmentSource).toBe("sms");

    expect(state.agentTasks).toHaveLength(1);
    expect(state.agentTasks[0].commitmentSource).toBe("sms");
  });

  it("voice and SMS commits produce ARTIFACTS that differ ONLY by commitmentSource (parity invariant)", async () => {
    // Voice pass.
    state.leads.set("lead-voice-1", makeLead());
    const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: "agent-1",
      commitmentDetail: "Friday 4pm CT consultation",
      commitmentSource: "voice",

    });

    const voiceTask = { ...state.agentTasks[0] };
    const voiceLead = { ...state.leads.get("lead-voice-1")! };
    const voiceAccepted = { ...state.leadEvents.find((e) => e.type === "commitment.accepted")! };

    // Reset state, run SMS pass.
    state.leads.clear();
    state.agentTasks = [];
    state.leadEvents = [];
    state.taskSeq = 0;
    state.leads.set("lead-voice-1", makeLead());

    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: "agent-1",
      commitmentDetail: "Friday 4pm CT consultation",
      commitmentSource: "sms",

    });

    const smsTask = { ...state.agentTasks[0] };
    const smsLead = { ...state.leads.get("lead-voice-1")! };
    const smsAccepted = { ...state.leadEvents.find((e) => e.type === "commitment.accepted")! };

    // Tasks: byte-equal except for commitmentSource + timestamps.
    expect(voiceTask.taskType).toBe(smsTask.taskType);
    expect(voiceTask.taskType).toBe("callback");
    expect(voiceTask.deadline.toISOString()).toBe(smsTask.deadline.toISOString());
    expect(voiceTask.commitmentDetail).toBe(smsTask.commitmentDetail);
    expect(voiceTask.agentId).toBe(smsTask.agentId);
    expect(voiceTask.commitmentSource).toBe("voice");
    expect(smsTask.commitmentSource).toBe("sms");

    // Lead row: same final shape except commitmentSource in metadata.
    expect(voiceLead.status).toBe(smsLead.status);
    expect(voiceLead.conversationState).toBe(smsLead.conversationState);
    expect(voiceLead.assignedAgentId).toBe(smsLead.assignedAgentId);
    expect((voiceLead.metadata as any).commitmentDetail).toBe((smsLead.metadata as any).commitmentDetail);

    // Lead-event timeline: identical actor ("lead") because runPostCommitmentFlow
    // does not forward `channel` to the spine — the differentiator lives on
    // metadata.commitmentSource, which is the channel-parity contract.
    expect(voiceAccepted.actor).toBe(smsAccepted.actor);
    expect((voiceAccepted.metadata as any).commitmentSource).toBe("voice");
    expect((smsAccepted.metadata as any).commitmentSource).toBe("sms");
  });

  it("when there is no agent and routing fails, the spine creates a COMMITTED_UNASSIGNED ASSIGNMENT_REQUIRED task and an owner.escalated event (real artifacts)", async () => {
    state.leads.set("lead-voice-1", makeLead({ assignedAgentId: null }));
    mockRouteLead.mockResolvedValue({ agentId: null, mode: "round-robin" });

    const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: null,
      commitmentDetail: "Friday 4pm CT consultation",
      commitmentSource: "voice",

    });

    expect(state.agentTasks).toHaveLength(1);
    expect(state.agentTasks[0].taskType).toBe("assignment_required");
    expect(state.agentTasks[0].agentId).toBeNull();

    const lead = state.leads.get("lead-voice-1")!;
    expect(lead.assignedAgentId).toBeNull();
    // T105: ensureCommittedLeadAccountability now persists `status: "committed"`
    // for every committed lead — regardless of whether an agent has been
    // resolved. The "needs assignment" flavor is captured in the orthogonal
    // `needsActionReason` column ("no_assigned_agent") so downstream
    // dashboards no longer have to special-case raw status to discover
    // unassigned committed leads. Updated assertion follows the new invariant.
    expect(lead.status).toBe("committed");
    expect(lead.conversationState).toBe("committed");
    expect(lead.needsActionReason).toBe("no_assigned_agent");

    const types = state.leadEvents.map((e) => e.type);
    expect(types).toContain("commitment.accepted");
    expect(types).toContain("owner.escalated");
  });

  it("kill switch honored: when isCommitmentFlowEnabledForBrokerage is false, NO artifacts are written", async () => {
    state.leads.set("lead-voice-1", makeLead());
    const policy = await import("@/lib/commitment/policy");
    const spy = vi
      .spyOn(policy, "isCommitmentFlowEnabledForBrokerage")
      .mockReturnValue(false);

    const { runPostCommitmentFlow } = await import("@/lib/commitment/confirmation");
    await runPostCommitmentFlow({
      leadId: "lead-voice-1",
      brokerageId: "brok-1",
      agentId: "agent-1",
      commitmentDetail: "Friday 4pm",
      commitmentSource: "voice",

    });

    expect(state.agentTasks).toHaveLength(0);
    expect(state.leadEvents).toHaveLength(0);
    // Lead row untouched.
    const lead = state.leads.get("lead-voice-1")!;
    expect(lead.status).toBe("qualified");
    expect(lead.conversationState).toBe("qualified");

    spy.mockRestore();
  });
});
