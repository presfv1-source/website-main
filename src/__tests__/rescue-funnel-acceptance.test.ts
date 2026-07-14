import { describe, it, expect } from "vitest";
import { computeRescueFunnel, type FunnelLead } from "@/lib/rescue/funnel";
import { projectedLeadValue } from "@/lib/rescue/value";

/**
 * Acceptance scenario from Task #79:
 * - Start with 5 stale leads
 * - Launch the 30-day playbook (mark all 5 as rescue_sent)
 * - Simulate 2 of them replying (inbound message after rescueSentAt)
 * - Verify the rescue funnel reflects: 5 stale, 5 reEngaged, 2 replied,
 *   0 reactivated, 0 committed, 0 closed.
 * - Then: 1 of the repliers becomes "reactivated" -> reactivated=1
 * - Then: that reactivated lead becomes status="committed" -> committed=1
 * - Then: that lead becomes status="converted" -> closed=1 (and the
 *   committed bucket no longer counts it)
 */
describe("Rescue funnel acceptance scenario", () => {
  function buildLeads(): FunnelLead[] {
    const now = new Date();
    const sentAt = new Date(now.getTime() - 60 * 60 * 1000);
    return [
      { id: "lead-1", rescueStatus: "rescue_sent", rescueSentAt: sentAt, status: "contacted", budget: "$500k" },
      { id: "lead-2", rescueStatus: "rescue_sent", rescueSentAt: sentAt, status: "contacted", budget: "$650k" },
      { id: "lead-3", rescueStatus: "rescue_sent", rescueSentAt: sentAt, status: "contacted", budget: "$300k" },
      { id: "lead-4", rescueStatus: "rescue_sent", rescueSentAt: sentAt, status: "contacted", budget: "$425k" },
      { id: "lead-5", rescueStatus: "rescue_sent", rescueSentAt: sentAt, status: "contacted", budget: null },
    ];
  }

  it("Step 1: 5 leads sent, none replied yet", () => {
    const leads = buildLeads();
    const funnel = computeRescueFunnel(leads, [], new Set());
    expect(funnel.reEngaged.count).toBe(5);
    expect(funnel.replied.count).toBe(0);
    expect(funnel.reactivated.count).toBe(0);
    expect(funnel.committed.count).toBe(0);
    expect(funnel.closed.count).toBe(0);

    const expectedReEngagedValue =
      projectedLeadValue("$500k") +
      projectedLeadValue("$650k") +
      projectedLeadValue("$300k") +
      projectedLeadValue("$425k") +
      projectedLeadValue(null);
    expect(funnel.reEngaged.value).toBe(expectedReEngagedValue);
  });

  it("Step 2: 2 leads reply -> replied count = 2", () => {
    const leads = buildLeads();
    const replied = new Set(["lead-1", "lead-2"]);
    const funnel = computeRescueFunnel(leads, [], replied);
    expect(funnel.replied.count).toBe(2);
    expect(funnel.replied.value).toBe(projectedLeadValue("$500k") + projectedLeadValue("$650k"));
    expect(funnel.reactivated.count).toBe(0);
  });

  it("Step 3: 1 replier reactivated -> reactivated = 1, replied stays 2", () => {
    const leads = buildLeads();
    leads[0].rescueStatus = "reactivated";
    const replied = new Set(["lead-1", "lead-2"]);
    const funnel = computeRescueFunnel(leads, [], replied);
    expect(funnel.replied.count).toBe(2);
    expect(funnel.reactivated.count).toBe(1);
    expect(funnel.reactivated.value).toBe(projectedLeadValue("$500k"));
  });

  it("Step 4: reactivated lead becomes committed -> committed = 1", () => {
    const leads = buildLeads();
    leads[0].rescueStatus = "reactivated";
    leads[0].status = "committed";
    const replied = new Set(["lead-1", "lead-2"]);
    const funnel = computeRescueFunnel(leads, [], replied);
    expect(funnel.committed.count).toBe(1);
    expect(funnel.committed.value).toBe(projectedLeadValue("$500k"));
    expect(funnel.closed.count).toBe(0);
  });

  it("Step 5: committed lead converts -> closed = 1", () => {
    const leads = buildLeads();
    leads[0].rescueStatus = "reactivated";
    leads[0].status = "converted";
    const replied = new Set(["lead-1", "lead-2"]);
    const funnel = computeRescueFunnel(leads, [], replied);
    expect(funnel.closed.count).toBe(1);
    expect(funnel.closed.value).toBe(projectedLeadValue("$500k"));
    expect(funnel.committed.count).toBe(0);
  });

  it("decouples replied from reactivated: a reply with no rescueStatus change still counts", () => {
    const leads = buildLeads();
    const replied = new Set(["lead-3"]);
    const funnel = computeRescueFunnel(leads, [], replied);
    expect(funnel.replied.count).toBe(1);
    expect(funnel.reactivated.count).toBe(0);
  });

  it("excludes leads from reEngaged when rescueSentAt is null", () => {
    const leads = buildLeads();
    leads[4].rescueSentAt = null;
    leads[4].rescueStatus = "not_rescued";
    const funnel = computeRescueFunnel(leads, [], new Set());
    expect(funnel.reEngaged.count).toBe(4);
  });

  it("stale step uses provided stale list, not the full lead set", () => {
    const leads = buildLeads();
    const staleSubset = leads.slice(0, 3);
    const funnel = computeRescueFunnel(leads, staleSubset, new Set());
    expect(funnel.stale.count).toBe(3);
    expect(funnel.stale.value).toBe(
      projectedLeadValue("$500k") + projectedLeadValue("$650k") + projectedLeadValue("$300k"),
    );
  });
});
