import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildFubConnectionHealth } from "@/lib/integrations/fub-health";

const emptyBacklog = { pending: 0, processing: 0, failed: 0, dead: 0 };

describe("Follow Up Boss broker health evidence", () => {
  it("does not claim live intake or write-back success from setup and an empty queue", () => {
    const health = buildFubConnectionHealth({
      config: {
        fubAccountId: "account-123",
        fubWebhookIds: { peopleCreated: "1", peopleUpdated: "2" },
        lastCredentialCheckAt: "2026-07-14T16:00:00.000Z",
      },
      lastError: null,
      webhookContractReady: true,
      verifiedWebhookEvents: ["peopleCreated", "peopleUpdated"],
      backlog: emptyBacklog,
    });

    expect(health.accountIdentifier).toBe("account-123");
    expect(health.intake).toMatchObject({ setupStatus: "ready", liveStatus: "untested", lastReceivedAt: null });
    expect(health.writeback).toMatchObject({ status: "untested", lastSucceededAt: null });
  });

  it("reports verified evidence only after successful timestamps exist", () => {
    const health = buildFubConnectionHealth({
      config: {
        fubWebhookIds: { peopleCreated: "1", peopleUpdated: "2" },
        lastInboundAt: "2026-07-14T16:01:00.000Z",
        lastWritebackAt: "2026-07-14T16:02:00.000Z",
      },
      lastError: null,
      webhookContractReady: true,
      verifiedWebhookEvents: ["peopleCreated", "peopleUpdated"],
      backlog: emptyBacklog,
    });
    expect(health.intake.liveStatus).toBe("verified");
    expect(health.writeback.status).toBe("verified");
  });

  it("keeps stored-but-unverified webhook ids out of ready status", () => {
    const health = buildFubConnectionHealth({
      config: { fubWebhookIds: { peopleCreated: "1", peopleUpdated: "2" } },
      lastError: null,
      webhookContractReady: true,
      verifiedWebhookEvents: [],
      backlog: emptyBacklog,
    });
    expect(health.intake).toMatchObject({
      setupStatus: "partial",
      registeredEvents: ["peopleCreated", "peopleUpdated"],
      verifiedEvents: [],
    });
  });

  it("does not call a failed credential check verified just because it has a timestamp", () => {
    const health = buildFubConnectionHealth({
      config: {
        lastCredentialCheckAt: "2026-07-14T16:00:00.000Z",
        lastCredentialCheckStatus: "failed",
      },
      lastError: "Connection test failed",
      webhookContractReady: false,
      verifiedWebhookEvents: [],
      backlog: emptyBacklog,
    });
    expect(health.credential.status).toBe("attention");
  });

  it("uses neutral not-tested copy instead of a misleading queue-clear claim", () => {
    const source = readFileSync("src/components/shared/CrmSetupPanel.tsx", "utf8");
    expect(source).toContain("Ready · not tested yet");
    expect(source).toContain("Not tested yet");
    expect(source).not.toContain("Queue clear");
  });
});
