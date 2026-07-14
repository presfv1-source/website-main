import { describe, expect, it } from "vitest";
import {
  extractFubAssignedAgentExternalId,
  isStaleFubUpdate,
  mapFubStageToLeadStatus,
  shouldApplyFubStatus,
  validFubModifiedAt,
} from "@/lib/integrations/fub-mapping";

describe("Follow Up Boss lead mapping", () => {
  it("maps stages without regressing a committed or converted lead", () => {
    expect(mapFubStageToLeadStatus("Qualified")).toBe("qualified");
    expect(mapFubStageToLeadStatus("Lead")).toBe("new");
    expect(shouldApplyFubStatus("contacted", "qualified")).toBe(true);
    expect(shouldApplyFubStatus("committed", "contacted")).toBe(false);
    expect(shouldApplyFubStatus("committed", "dead")).toBe(false);
    expect(shouldApplyFubStatus("converted", "dead")).toBe(false);
    expect(shouldApplyFubStatus("do_not_contact", "qualified")).toBe(false);
  });

  it("normalizes assigned-agent IDs from supported FUB shapes", () => {
    expect(extractFubAssignedAgentExternalId({ assignedTo: { id: 42 } })).toBe("42");
    expect(extractFubAssignedAgentExternalId({ assignedUserId: "agent-7" })).toBe("agent-7");
    expect(extractFubAssignedAgentExternalId({ assignedTo: "  " })).toBeUndefined();
  });

  it("uses the CRM source cursor for stale-event detection", () => {
    const newer = validFubModifiedAt("2026-07-14T12:00:00-04:00");
    expect(newer).toBe("2026-07-14T16:00:00.000Z");
    expect(isStaleFubUpdate("2026-07-14T17:00:00.000Z", newer)).toBe(true);
    expect(isStaleFubUpdate("2026-07-14T15:00:00.000Z", newer)).toBe(false);
    expect(validFubModifiedAt("not-a-date")).toBeUndefined();
  });
});
