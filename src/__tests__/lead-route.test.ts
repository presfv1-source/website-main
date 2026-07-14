import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveOpenLeadTarget } from "@/lib/ui/lead-route";
import {
  appReturnTo,
  leadDrawerHref,
  leadFullPageHref,
  leadQueueReturnToHref,
  leadRedirectHref,
  leadWorkspaceCloseDestination,
  normalizeLeadReturnTo,
} from "@/lib/ui/lead-route-paths";
import {
  leadWorkspaceErrorForStatus,
  resolveCrmLinkState,
} from "@/lib/ui/lead-workspace";
import { resolveAgentLeadReadScope } from "@/lib/leads/read-scope";

describe("canonical lead navigation", () => {
  it("uses one route on every viewport and preserves workspace intent", () => {
    expect(resolveOpenLeadTarget()).toBe("canonical-route");
    expect(leadFullPageHref("lead-123")).toBe("/app/leads/lead-123");
    expect(leadFullPageHref("lead-123", { focusAssign: true })).toBe(
      "/app/leads/lead-123?action=assign",
    );
    expect(leadFullPageHref("lead-123", { tab: "messages" })).toBe(
      "/app/leads/lead-123?tab=messages",
    );
    expect(
      leadFullPageHref("lead-123", { returnTo: "/app/leads?status=new" }),
    ).toBe("/app/leads/lead-123?returnTo=%2Fapp%2Fleads%3Fstatus%3Dnew");
    expect(leadDrawerHref("lead-123")).toBe("/app/leads/lead-123");
    expect(leadRedirectHref("lead 123")).toBe("/app/lead-link?id=lead%20123");
  });

  it("encodes path segments instead of allowing route injection", () => {
    expect(leadFullPageHref("other/path")).toBe("/app/leads/other%2Fpath");
  });

  it("serializes client-only queue filters for close/back restoration", () => {
    expect(
      leadQueueReturnToHref({
        baseSearch: "view=isa_inbox",
        search: "Maria Santos",
        queue: "committed",
        status: "qualified",
        source: "followupboss",
        financing: "preapproved",
        unreadOnly: true,
      }),
    ).toBe(
      "/app/leads?view=isa_inbox&q=Maria+Santos&tab=committed&status=qualified&source=followupboss&financing=preapproved&filter=unread",
    );
  });

  it("restores the explicit in-app origin and rejects unsafe close targets", () => {
    expect(appReturnTo("/app/leads", "status=new&source=portal")).toBe(
      "/app/leads?status=new&source=portal",
    );
    expect(normalizeLeadReturnTo("https://attacker.example/app/leads")).toBeUndefined();
    expect(normalizeLeadReturnTo("//attacker.example/app/leads")).toBeUndefined();
    expect(normalizeLeadReturnTo("/pricing")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/claim?id=lead-123")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/lead-link?id=lead-123")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/demo-reset")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/embedded")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/onboarding")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/owner/factory-reset")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/settings/webhook")).toBeUndefined();
    expect(normalizeLeadReturnTo("/app/leads/lead-123/inspector")).toBe(
      "/app/leads/lead-123/inspector",
    );
    expect(leadWorkspaceCloseDestination("/app/dashboard?view=ops")).toBe(
      "/app/dashboard?view=ops",
    );
    expect(leadWorkspaceCloseDestination("https://attacker.example")).toBe(
      "/app/leads",
    );
    expect(leadWorkspaceCloseDestination()).toBe("/app/leads");
  });

  it("gives loading failures useful, non-technical recovery copy", () => {
    expect(leadWorkspaceErrorForStatus(403)).toMatchObject({ canRetry: false });
    expect(leadWorkspaceErrorForStatus(404).title).toBe("Lead not found");
    expect(leadWorkspaceErrorForStatus("network")).toMatchObject({ canRetry: true });
  });

  it("does not claim CRM write-back health from a linked record alone", () => {
    const relative = () => "2 minutes ago";
    expect(resolveCrmLinkState([], true, relative)).toEqual({
      label: "Lead record linked",
      tone: "neutral",
    });
    expect(
      resolveCrmLinkState(
        [{ type: "crm.synced", createdAt: "2026-07-14T12:00:00Z" }],
        true,
        relative,
      ),
    ).toEqual({ label: "Last update sent 2 minutes ago", tone: "success" });
    expect(
      resolveCrmLinkState(
        [
          { type: "crm.synced", createdAt: "2026-07-14T12:00:00Z" },
          { type: "crm.writeback.failed", createdAt: "2026-07-14T12:01:00Z" },
        ],
        true,
        relative,
      ),
    ).toEqual({ label: "Latest update needs attention", tone: "attention" });
  });
});

describe("lead read scope", () => {
  const nil = "00000000-0000-0000-0000-000000000000";

  it("pins agents to their resolved identity and fails closed without one", () => {
    expect(resolveAgentLeadReadScope({ role: "agent", dbUserId: "agent-db" }, nil)).toBe("agent-db");
    expect(resolveAgentLeadReadScope({ role: "agent", agentId: "agent-profile" }, nil)).toBe("agent-profile");
    expect(resolveAgentLeadReadScope({ role: "agent" }, nil)).toBe(nil);
  });

  it("honors effective-role view-as and leaves broker reads brokerage-wide", () => {
    expect(resolveAgentLeadReadScope({ role: "owner", effectiveRole: "agent" }, nil)).toBe(nil);
    expect(resolveAgentLeadReadScope({ role: "owner" }, nil)).toBeUndefined();
  });
});

describe("entry-point source contract", () => {
  const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

  it("mounts the feature-complete workspace from the canonical route", () => {
    const route = source("src/app/app/leads/[id]/page.tsx");
    const drawer = source("src/components/app/LeadDrawer.tsx");
    expect(route).toContain("RoutedLeadWorkspace");
    expect(route).toContain("requireAgentLeadAccess");
    expect(route).not.toContain("LeadDetailScreen");
    expect(drawer).toContain("<OwnershipControls");
    expect(drawer).toContain("<NoteComposer");
    expect(drawer).toContain("<ExportButton");
  });

  it("does not mount competing lead drawers from dashboards or the queue", () => {
    for (const path of [
      "src/app/app/dashboard/DashboardClientContent.tsx",
      "src/components/app/AgentDashboard.tsx",
      "src/app/app/leads/LeadsPageClient.tsx",
    ]) {
      expect(source(path)).not.toContain('from "@/components/app/LeadDrawer"');
    }
  });

  it("routes notifications and legacy message URLs to the same workspace", () => {
    expect(source("src/components/app/Topbar.tsx")).not.toContain("leadDrawerHref");
    expect(source("src/app/app/lead-link/page.tsx")).toContain("leadFullPageHref");
    expect(source("src/app/app/transcript/[leadId]/page.tsx")).toContain(
      'tab: "messages"',
    );
  });
});
