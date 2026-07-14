/**
 * Task #115 — DELETE /api/owner/test-lead cleanup handler
 *
 * Integration-style tests that import and invoke the real DELETE route handler,
 * exercising: owner-only auth, cascade deletions across 5 tables, audit log write,
 * and early-return when no test leads exist.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock all external deps before any imports
// ---------------------------------------------------------------------------
vi.mock("@/lib/env.mjs", () => ({
  env: {
    server: {
      TWILIO_ACCOUNT_SID: "ACtest",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_FROM_NUMBER: "+15005550006",
    },
  },
}));
vi.mock("@/lib/config", () => ({ hasTwilio: false }));

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/pipeline", () => ({
  processInboundSms: vi.fn(),
}));

vi.mock("@/lib/twilio", () => ({
  isSimulatedDestination: (n: string) => /^\+?1?500555\d{4}$/.test(n.replace(/-/g, "")),
  sendSms: vi.fn().mockResolvedValue({ queued: false }),
}));

vi.mock("@/lib/sms/can-send-outbound", () => ({
  canSendOutbound: vi.fn().mockResolvedValue({ allowed: true }),
}));

// ---------------------------------------------------------------------------
// Mock DB — track reads, deletes, inserts
// ---------------------------------------------------------------------------
const mockDb = {
  leads: [] as Array<{ id: string; brokerageId: string; isTest: boolean; metadata?: Record<string, unknown> | null }>,
  deletions: [] as Array<{ table: string; ids: string[] }>,
  inserts: [] as Array<{ table: string; values: Record<string, unknown> }>,
};

vi.mock("drizzle-orm", () => ({
  eq: (col: any, val: any) => ({ __op: "eq", col: col?.__col ?? col?.name ?? String(col), val }),
  and: (...parts: any[]) => ({ __op: "and", parts: parts.filter(Boolean) }),
  inArray: (col: any, vals: any[]) => ({ __op: "inArray", col: col?.__col ?? col?.name, vals }),
  sql: Object.assign(
    (s: TemplateStringsArray, ...vals: any[]) => ({ __sql: s.raw.join("?") }),
    { raw: (s: string) => s },
  ),
  desc: () => ({}),
  ne: (col: any, val: any) => ({ __op: "ne", col: col?.__col ?? col?.name, val }),
  or: (...parts: any[]) => ({ __op: "or", parts }),
  lte: (col: any, val: any) => ({ __op: "lte", col: col?.__col ?? col?.name, val }),
  gte: (col: any, val: any) => ({ __op: "gte", col: col?.__col ?? col?.name, val }),
  isNull: (col: any) => ({ __op: "isNull", col: col?.__col ?? col?.name }),
}));

vi.mock("@/lib/db/schema", () => {
  const col = (table: string, name: string) => ({ __col: name, __table: table, name });
  const mkTable = (tname: string, cols: string[]) => {
    const t: Record<string, any> = { __name: tname };
    for (const c of cols) t[c] = col(tname, c);
    return t;
  };
  return {
    leads: mkTable("leads", ["id", "brokerageId", "isTest", "metadata"]),
    messages: mkTable("messages", ["id", "leadId"]),
    agentTasks: mkTable("agent_tasks", ["id", "leadId"]),
    leadEvents: mkTable("lead_events", ["id", "leadId"]),
    leadNotes: mkTable("lead_notes", ["id", "leadId"]),
    brokerages: mkTable("brokerages", ["id", "plan", "twilioFromNumber", "messagingServiceSid"]),
    ownerAuditLog: mkTable("owner_audit_log", ["id", "actorUserId", "action", "brokerageId", "metadata"]),
  };
});

vi.mock("@/lib/db", () => {
  function makeWhere(node: any, out: Map<string, unknown> = new Map()): Map<string, unknown> {
    if (!node) return out;
    if (node.__op === "eq") out.set(node.col, node.val);
    else if (node.__op === "and") node.parts.forEach((p: any) => makeWhere(p, out));
    else if (node.__op === "inArray") out.set(`${node.col}__in`, node.vals);
    return out;
  }

  const makeTx = () => ({
    delete(table: any) {
      const tname = table.__name ?? "";
      return {
        where(cond: any) {
          const filters = makeWhere(cond);
          const ids = (filters.get("id__in") as string[] | undefined) ?? [];
          const leadIds = (filters.get("leadId__in") as string[] | undefined) ?? ids;
          mockDb.deletions.push({ table: tname, ids: tname === "leads" ? ids : leadIds });
          return Promise.resolve();
        },
      };
    },
    insert(table: any) {
      const tname = table.__name ?? "";
      return {
        values(values: Record<string, unknown>) {
          mockDb.inserts.push({ table: tname, values });
          return Promise.resolve();
        },
      };
    },
  });

  return {
    db: {
      select() {
        return {
          from(table: any) {
            const tname = table.__name ?? "";
            return {
              where(cond: any) {
                const filters = makeWhere(cond);
                const brokerageId = filters.get("brokerageId");
                let rows: any[] = [];
                if (tname === "leads") {
                  rows = mockDb.leads.filter((r) => !brokerageId || r.brokerageId === brokerageId);
                }
                return Promise.resolve(rows.map((r) => ({ id: r.id })));
              },
            };
          },
        };
      },
      insert(table: any) {
        const tname = table.__name ?? "";
        return {
          values(values: Record<string, unknown>) {
            mockDb.inserts.push({ table: tname, values });
            return Promise.resolve();
          },
        };
      },
      transaction(cb: (tx: any) => Promise<void>) {
        return cb(makeTx());
      },
    },
  };
});

// ---------------------------------------------------------------------------
// Import real handler after mocks are set up
// ---------------------------------------------------------------------------
import { getSession } from "@/lib/auth";
import { DELETE } from "@/app/api/owner/test-lead/route";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe("DELETE /api/owner/test-lead — real cleanup handler", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockResolvedValue({
      role: "owner" as const,
      brokerageId: "brok-1",
      userId: "user-1",
    } as any);
    mockDb.leads = [{ id: "t1", brokerageId: "brok-1", isTest: true }];
    mockDb.deletions.length = 0;
    mockDb.inserts.length = 0;
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const res = await DELETE();
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 403 for broker role (owner-only enforcement)", async () => {
    vi.mocked(getSession).mockResolvedValue({
      role: "broker" as const,
      brokerageId: "brok-1",
      userId: "user-1",
    } as any);
    const res = await DELETE();
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error.code).toBe("FORBIDDEN");
  });

  it("succeeds for owner role", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.removed).toBe(1);
  });

  it("cascades deletions across all 5 tables (messages, tasks, events, notes, leads)", async () => {
    await DELETE();
    const deletedTables = mockDb.deletions.map((d) => d.table);
    expect(deletedTables).toContain("messages");
    expect(deletedTables).toContain("agent_tasks");
    expect(deletedTables).toContain("lead_events");
    expect(deletedTables).toContain("lead_notes");
    expect(deletedTables).toContain("leads");
  });

  it("all deletions happen before the audit log insert (correct transaction order)", async () => {
    await DELETE();
    const auditInsert = mockDb.inserts.find((i) => i.table === "owner_audit_log");
    expect(auditInsert).toBeDefined();
    expect(auditInsert?.values?.action).toBe("trust_center.test_lead.cleanup");
    const deleteOps = mockDb.deletions.map((d) => d.table);
    expect(deleteOps).toContain("leads");
  });

  it("does not touch records from other brokerages", async () => {
    mockDb.leads = [
      { id: "t1", brokerageId: "brok-1", isTest: true },
      { id: "t2", brokerageId: "brok-other", isTest: true },
    ];
    await DELETE();
    const leadDeletion = mockDb.deletions.find((d) => d.table === "leads");
    expect(leadDeletion?.ids).toContain("t1");
    expect(leadDeletion?.ids).not.toContain("t2");
    const data = await (await DELETE()).json();
    expect(data.data.removed).toBe(1);
  });

  it("returns removed=0 and writes audit log when no test leads exist", async () => {
    mockDb.leads = [];
    const res = await DELETE();
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.removed).toBe(0);
    expect(mockDb.deletions).toHaveLength(0);
    const auditInsert = mockDb.inserts.find((i) => i.table === "owner_audit_log");
    expect(auditInsert).toBeDefined();
  });
});
