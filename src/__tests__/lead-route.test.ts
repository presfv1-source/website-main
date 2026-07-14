import { describe, expect, it } from "vitest";
import {
  leadDrawerHref,
  leadFullPageHref,
  resolveOpenLeadTarget,
} from "@/lib/ui/lead-route";

describe("lead navigation policy", () => {
  it("uses the canonical in-page drawer on mobile and desktop", () => {
    expect(
      resolveOpenLeadTarget({ fullPage: true, hasInPageDrawer: true }),
    ).toBe("drawer");
    expect(
      resolveOpenLeadTarget({ fullPage: false, hasInPageDrawer: true }),
    ).toBe("drawer");
  });

  it("keeps responsive fallbacks for surfaces without a mounted drawer", () => {
    expect(
      resolveOpenLeadTarget({ fullPage: true, hasInPageDrawer: false }),
    ).toBe("full-page");
    expect(
      resolveOpenLeadTarget({ fullPage: false, hasInPageDrawer: false }),
    ).toBe("drawer-route");
  });

  it("preserves the standalone shareable route", () => {
    expect(leadFullPageHref("lead-123")).toBe("/app/leads/lead-123");
    expect(leadFullPageHref("lead-123", { focusAssign: true })).toBe(
      "/app/leads/lead-123?action=assign",
    );
    expect(leadDrawerHref("lead-123")).toBe("/app/leads?id=lead-123");
  });
});
