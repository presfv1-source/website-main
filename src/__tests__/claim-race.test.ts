import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  lead: {} as Record<string, unknown>,
  agents: [] as Array<Record<string, unknown>>,
  transactionCount: 0,
  auditCount: 0,
  transactionTail: Promise.resolve() as Promise<unknown>,
}));

function selectionResult(
  selection: Record<string, unknown> | undefined,
  agent: Record<string, unknown>,
): unknown[] {
  if (!selection) return [{ ...harness.lead }];
  if ("isActive" in selection) return [{ ...agent }];
  if ("assignedAgentId" in selection) {
    return [{ assignedAgentId: harness.lead.assignedAgentId ?? null }];
  }
  if ("name" in selection && "email" in selection) {
    const claimer = harness.agents.find((item) => item.id === harness.lead.assignedAgentId);
    return claimer ? [{ id: claimer.id, name: claimer.name, email: claimer.email }] : [];
  }
  return [];
}

function makeSelectBuilder(result: unknown[]) {
  const promise = Promise.resolve(result);
  const builder: Record<string, unknown> = {};
  builder.from = () => builder;
  builder.where = () => builder;
  builder.limit = () => builder;
  builder.for = () => promise;
  builder.then = promise.then.bind(promise);
  return builder;
}

function makeTx(agent: Record<string, unknown>) {
  return {
    select: (selection?: Record<string, unknown>) =>
      makeSelectBuilder(selectionResult(selection, agent)),
    update: () => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            if (
              harness.lead.assignedAgentId == null &&
              harness.lead.ownershipState === "ai_owned"
            ) {
              harness.lead = { ...harness.lead, ...patch };
              return [{ ...harness.lead }];
            }
            return [];
          },
        }),
      }),
    }),
    insert: () => ({
      values: async () => {
        harness.auditCount += 1;
      },
    }),
  };
}

vi.mock("@/lib/db", () => ({
  db: {
    transaction: (callback: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
      const index = harness.transactionCount++;
      const agent = harness.agents[index];
      const run = harness.transactionTail.then(() => callback(makeTx(agent)));
      harness.transactionTail = run.then(() => undefined, () => undefined);
      return run;
    },
  },
}));

vi.mock("@/lib/calendar/reassign", () => ({
  ensureLeadCalendarForAgent: vi.fn().mockResolvedValue(undefined),
}));

import { claimLeadAtomic } from "@/lib/notifications/claim";

describe("atomic lead claim race", () => {
  beforeEach(() => {
    harness.lead = {
      id: "lead-1",
      brokerageId: "brokerage-1",
      assignedAgentId: null,
      ownershipState: "ai_owned",
      metadata: {},
      status: "qualified",
    };
    harness.agents = [
      { id: "agent-a", brokerageId: "brokerage-1", isActive: true, deletedAt: null, name: "Agent A", email: "a@example.com" },
      { id: "agent-b", brokerageId: "brokerage-1", isActive: true, deletedAt: null, name: "Agent B", email: "b@example.com" },
    ];
    harness.transactionCount = 0;
    harness.auditCount = 0;
    harness.transactionTail = Promise.resolve();
  });

  it("allows exactly one winner when two agents claim simultaneously", async () => {
    const [first, second] = await Promise.all([
      claimLeadAtomic({ leadId: "lead-1", agentId: "agent-a" }),
      claimLeadAtomic({ leadId: "lead-1", agentId: "agent-b" }),
    ]);

    expect(first).toMatchObject({ claimed: true });
    expect(second).toMatchObject({
      claimed: false,
      error: "already_claimed",
      claimerId: "agent-a",
      claimerName: "Agent A",
    });
    expect(harness.lead.assignedAgentId).toBe("agent-a");
    expect(harness.auditCount).toBe(1);
  });
});
