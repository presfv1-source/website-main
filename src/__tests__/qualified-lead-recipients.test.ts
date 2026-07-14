import { describe, it, expect } from "vitest";
import { computeQualifiedLeadRecipients } from "@/lib/pipeline/notification-service";

const agent = { id: "a1", name: "Agent A", email: "a@example.com", phone: "+15555550101" };
const owner = {
  id: "o1",
  name: "Owner O",
  email: "o@example.com",
  phone: "+15555550102",
  role: "owner",
};

describe("computeQualifiedLeadRecipients", () => {
  it("includes both agent and owner on starter plan when distinct", () => {
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "starter", agent, owner });
    expect(r.map((x) => x.userId).sort()).toEqual(["a1", "o1"]);
  });

  it("includes both agent and owner on pro plan when distinct", () => {
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "pro", agent, owner });
    expect(r.map((x) => x.userId).sort()).toEqual(["a1", "o1"]);
  });

  it("does not duplicate the owner when owner is the assigned agent", () => {
    const o = { ...owner, id: "a1" };
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "starter", agent, owner: o });
    expect(r).toHaveLength(1);
    expect(r[0].userId).toBe("a1");
  });

  it("includes only the owner when no agent is assigned", () => {
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "starter", agent: null, owner });
    expect(r).toHaveLength(1);
    expect(r[0].userId).toBe("o1");
  });

  it("includes only the agent when no owner record exists", () => {
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "pro", agent, owner: null });
    expect(r).toHaveLength(1);
    expect(r[0].userId).toBe("a1");
  });

  it("returns empty list when neither agent nor owner is present", () => {
    const r = computeQualifiedLeadRecipients({ brokeragePlan: "starter", agent: null, owner: null });
    expect(r).toEqual([]);
  });
});
