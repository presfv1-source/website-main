import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildPilotReadinessReport,
  EXPECTED_PILOT_RELEASE_ID,
  type PilotReadinessInput,
} from "@/lib/pilot-readiness";

const NOW = new Date("2026-07-14T22:00:00.000Z");

function readyInput(): PilotReadinessInput {
  return {
    brokerageId: "brokerage-a",
    brokerageName: "Pilot Realty",
    activeRoutingRecipients: 2,
    messagingPaused: false,
    routingPaused: false,
    escalationConfigured: true,
    messagingConfigured: true,
    carrierApprovalVerified: true,
    consentConfigured: true,
    realDisclosureDeliveredAt: "2026-07-14T21:30:00.000Z",
    keywordEvidence: {
      stop: "2026-07-14T21:31:00.000Z",
      start: "2026-07-14T21:32:00.000Z",
      help: "2026-07-14T21:33:00.000Z",
    },
    cron: [
      {
        name: "inbound-jobs",
        expectedIntervalMinutes: 5,
        lastOkAt: "2026-07-14T21:58:00.000Z",
        lastRunAt: "2026-07-14T21:58:00.000Z",
        lastOk: true,
        stale: false,
      },
    ],
    runtime: {
      inboundFailed: 0,
      inboundDead: 0,
      smsFailed: 0,
      recoveredInboundAt: "2026-07-14T21:59:00.000Z",
    },
    fub: {
      connected: true,
      credentialVerified: true,
      intakeSetupReady: true,
      intakeVerifiedAt: "2026-07-14T21:40:00.000Z",
      writebackVerifiedAt: "2026-07-14T21:45:00.000Z",
      queued: 0,
      dead: 0,
    },
    controlledTest: {
      leadId: "test-lead-a",
      leadName: "Controlled Test Lead",
      createdAt: "2026-07-14T21:20:00.000Z",
      transcriptVerified: true,
      disclosureVerified: true,
      taskType: "callback",
      taskOwner: "Agent One",
      taskDueAt: "2026-07-15T14:00:00.000Z",
      taskStatus: "pending",
    },
    claimVerifiedAt: "2026-07-14T21:50:00.000Z",
    authConfigured: true,
    runningReleaseId: EXPECTED_PILOT_RELEASE_ID,
  };
}

describe("evidence-backed brokerage pilot gate", () => {
  it("allows one monitored pilot only when every required gate passes", () => {
    const report = buildPilotReadinessReport(readyInput(), NOW);
    expect(report.decision).toBe("monitored_pilot");
    expect(report.passed).toBe(report.total);
    expect(report.resumeAllowed).toBe(true);
  });

  it("never treats a deliberate pause as ready", () => {
    const input = readyInput();
    input.messagingPaused = true;
    input.routingPaused = true;
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.decision).toBe("paused");
    expect(report.gates.find((gate) => gate.id === "messaging_compliance")?.status).toBe("paused");
    expect(report.gates.find((gate) => gate.id === "routing")?.status).toBe("paused");
    expect(report.resumeAllowed).toBe(true);
  });

  it("blocks a connected but untested Follow Up Boss account", () => {
    const input = readyInput();
    input.fub.intakeVerifiedAt = null;
    input.fub.writebackVerifiedAt = null;
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.decision).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "follow_up_boss")?.status).toBe("blocked");
  });

  it("blocks a never-run or stale required worker", () => {
    const input = readyInput();
    input.cron[0] = { ...input.cron[0], lastOk: null, lastOkAt: null, stale: true };
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.decision).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "workers")?.detail).toContain("inbound-jobs");
  });

  it("blocks dead work and missing failure-recovery proof", () => {
    const withDeadWork = readyInput();
    withDeadWork.runtime.inboundDead = 1;
    expect(buildPilotReadinessReport(withDeadWork, NOW).gates.find((gate) => gate.id === "workers")?.status).toBe("blocked");

    const withoutRecovery = readyInput();
    withoutRecovery.runtime.recoveredInboundAt = null;
    expect(buildPilotReadinessReport(withoutRecovery, NOW).gates.find((gate) => gate.id === "workers")?.detail).toContain("forced-failure");
  });

  it("blocks missing physical keyword proof and missing deployed-release proof", () => {
    const input = readyInput();
    input.keywordEvidence.help = null;
    input.runningReleaseId = null;
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.decision).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "keyword_controls")?.detail).toContain("HELP");
    expect(report.gates.find((gate) => gate.id === "release_access")?.status).toBe("blocked");
  });

  it("expires old controlled and claim evidence", () => {
    const input = readyInput();
    input.controlledTest.createdAt = "2026-06-01T00:00:00.000Z";
    input.claimVerifiedAt = "2026-06-01T00:00:00.000Z";
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.gates.find((gate) => gate.id === "controlled_conversion")?.status).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "claim_assignment")?.status).toBe("blocked");
  });

  it("expires old carrier, keyword, and Follow Up Boss evidence", () => {
    const input = readyInput();
    input.realDisclosureDeliveredAt = "2026-06-01T00:00:00.000Z";
    input.keywordEvidence.stop = "2026-06-01T00:00:00.000Z";
    input.fub.intakeVerifiedAt = "2026-06-01T00:00:00.000Z";
    const report = buildPilotReadinessReport(input, NOW);
    expect(report.gates.find((gate) => gate.id === "first_message")?.status).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "keyword_controls")?.status).toBe("blocked");
    expect(report.gates.find((gate) => gate.id === "follow_up_boss")?.status).toBe("blocked");
  });
});

describe("pilot release contracts", () => {
  it("finishing onboarding pauses traffic and does not mark the brokerage launched", () => {
    const source = readFileSync(path.join(process.cwd(), "src/app/api/onboarding/route.ts"), "utf8");
    const completion = source.slice(source.indexOf("if (step === 4 || body.complete)"));
    expect(completion).toContain("messagingPaused: true");
    expect(completion).toContain("routingPaused: true");
    expect(completion).not.toContain("launchedAt: new Date()");
    expect(completion).toContain("/app/settings/trust-center");
  });

  it("holds queued messages during a pilot pause without consuming retries", () => {
    const source = readFileSync(path.join(process.cwd(), "src/lib/sms-queue.ts"), "utf8");
    const pausedBranch = source.slice(source.indexOf('gate.reason === "messaging_paused"'));
    expect(pausedBranch).toContain('status: "retry"');
    expect(pausedBranch).toContain('errorMessage: "held:messaging_paused"');
    expect(pausedBranch.slice(0, pausedBranch.indexOf("continue;")).toLowerCase()).not.toContain("retrycount:");
  });

  it("derives brokerage scope from the authenticated session", () => {
    const source = readFileSync(path.join(process.cwd(), "src/app/api/pilot-readiness/route.ts"), "utf8");
    expect(source).toContain("requireBrokerOwner(session)");
    expect(source).toContain("session.brokerageId");
    expect(source).not.toMatch(/body\.brokerageId/);
  });

  it("requires the actual first outbound text and physical claim channels", () => {
    const readinessSource = readFileSync(path.join(process.cwd(), "src/lib/pilot-readiness.ts"), "utf8");
    const claimSource = readFileSync(path.join(process.cwd(), "src/lib/notifications/claim.ts"), "utf8");
    expect(readinessSource).toContain("not exists (");
    expect(readinessSource).toContain("earlier.direction = 'outbound'");
    expect(readinessSource).toContain('channel !== "claim_link" && channel !== "sms_reply"');
    expect(claimSource).toContain('channel: "claim_link"');
    expect(claimSource).toContain('evidenceChannel: "sms_reply"');
  });

  it("records readiness proof only for the exact STOP, START, and HELP commands", () => {
    const webhookSource = readFileSync(
      path.join(process.cwd(), "src/app/api/webhooks/twilio/sms/route.ts"),
      "utf8",
    );
    expect(webhookSource).toContain('if (keyword === "STOP")');
    expect(webhookSource).toContain('if (keyword === "START")');
    expect(webhookSource).toContain('if (keyword === "HELP")');
  });
});
