import { describe, expect, it } from "vitest";
import { EXPECTED_CRON_JOBS, isCronJobStale } from "@/lib/cron-heartbeat";

describe("scheduled-job launch readiness", () => {
  it("fails readiness when a required job has never completed", () => {
    expect(isCronJobStale(null, 5, Date.parse("2026-07-14T18:00:00Z"))).toBe(true);
  });

  it("uses twice the interval as the staleness window for frequent jobs", () => {
    const now = Date.parse("2026-07-14T18:00:00Z");
    expect(isCronJobStale("2026-07-14T17:52:00Z", 5, now)).toBe(false);
    expect(isCronJobStale("2026-07-14T17:49:00Z", 5, now)).toBe(true);
  });

  it("keeps retry and accountability intervals aligned with production", () => {
    const intervals = Object.fromEntries(
      EXPECTED_CRON_JOBS.map((job) => [job.name, job.expectedIntervalMinutes]),
    );
    expect(intervals).toMatchObject({
      "inbound-jobs": 5,
      "sms-queue": 5,
      "claim-timeout": 5,
      "task-escalation": 15,
      "commitment-timeout": 15,
      "commitment-pursuit": 15,
      continuity: 30,
      "crm-writeback": 5,
      "crm-sync": 60,
    });
  });
});
