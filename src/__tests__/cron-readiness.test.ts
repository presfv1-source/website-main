import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { EXPECTED_CRON_JOBS, isCronJobStale } from "@/lib/cron-heartbeat";
import { PRODUCTION_CRON_JOBS } from "@/lib/cron-manifest";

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

  it("keeps the canonical manifest, deployed cron config, and route inventory in exact parity", () => {
    const vercel = JSON.parse(readFileSync(path.join(process.cwd(), "vercel.json"), "utf8")) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    const configured = new Map(vercel.crons.map((job) => [job.path, job.schedule]));
    const manifested = new Map(PRODUCTION_CRON_JOBS.map((job) => [job.path, job.schedule]));
    expect(configured).toEqual(manifested);

    const routeNames = readdirSync(path.join(process.cwd(), "src/app/api/cron"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(routeNames).toEqual(PRODUCTION_CRON_JOBS.map((job) => job.name).sort());
  });

  it("requires authentication and a heartbeat on every production job route", () => {
    for (const job of PRODUCTION_CRON_JOBS) {
      const source = readFileSync(
        path.join(process.cwd(), "src/app/api/cron", job.name, "route.ts"),
        "utf8",
      );
      expect(source, `${job.name} must validate CRON_SECRET`).toContain("validateCronSecret");
      expect(source, `${job.name} must emit a runtime heartbeat`).toContain(`withCronHeartbeat(\"${job.name}\"`);
      expect(job.recovery.length, `${job.name} needs an operator recovery action`).toBeGreaterThan(20);
    }
  });
});
