export type CronRunnerGroup =
  | "five-minute"
  | "quarter-hour"
  | "half-hour"
  | "hourly"
  | "daily"
  | "weekly";

export interface ProductionCronJob {
  name: string;
  path: `/api/cron/${string}`;
  schedule: string;
  expectedIntervalMinutes: number;
  runnerGroup: CronRunnerGroup;
  purpose: string;
  recovery: string;
}

/**
 * Canonical production scheduler manifest. Runtime freshness checks, scheduler
 * parity tests, and the Replit runner all consume this list so a job cannot be
 * documented yet silently omitted from readiness.
 */
export const PRODUCTION_CRON_JOBS: readonly ProductionCronJob[] = [
  { name: "claim-timeout", path: "/api/cron/claim-timeout", schedule: "*/5 * * * *", expectedIntervalMinutes: 5, runnerGroup: "five-minute", purpose: "Recover unclaimed lead offers", recovery: "Review the lead action queue, then rerun after the claim worker is healthy." },
  { name: "inbound-jobs", path: "/api/cron/inbound-jobs", schedule: "*/5 * * * *", expectedIntervalMinutes: 5, runnerGroup: "five-minute", purpose: "Retry durable inbound message processing", recovery: "Inspect dead inbound jobs, repair the cause, then use the protected retry action." },
  { name: "sms-queue", path: "/api/cron/sms-queue", schedule: "*/5 * * * *", expectedIntervalMinutes: 5, runnerGroup: "five-minute", purpose: "Drain durable outbound text retries", recovery: "Check messaging configuration and carrier failures before retrying queued texts." },
  { name: "crm-writeback", path: "/api/cron/crm-writeback", schedule: "*/5 * * * *", expectedIntervalMinutes: 5, runnerGroup: "five-minute", purpose: "Retry durable CRM write-back", recovery: "Repair the CRM connection or mapping, then retry visible failed write-backs." },
  { name: "escalation", path: "/api/cron/escalation", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Escalate leads requiring broker attention", recovery: "Review the affected leads and escalation destination, then rerun." },
  { name: "lead-state", path: "/api/cron/lead-state", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Refresh canonical next actions and lead state", recovery: "Rerun after database health returns; review leads with stale next actions." },
  { name: "commitment-timeout", path: "/api/cron/commitment-timeout", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Escalate expired callback negotiations", recovery: "Review awaiting-commitment leads and rerun after messaging is healthy." },
  { name: "commitment-pursuit", path: "/api/cron/commitment-pursuit", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Continue bounded callback-slot pursuit", recovery: "Inspect the pursuit step and outbound gate before rerunning." },
  { name: "task-escalation", path: "/api/cron/task-escalation", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Escalate overdue committed agent tasks", recovery: "Review overdue tasks, agent availability, and reassignment evidence." },
  { name: "watchdog", path: "/api/cron/watchdog", schedule: "*/15 * * * *", expectedIntervalMinutes: 15, runnerGroup: "quarter-hour", purpose: "Alert on stale workers and queue failures", recovery: "Open the owner health report and repair each named worker or queue." },
  { name: "re-engage", path: "/api/cron/re-engage", schedule: "*/30 * * * *", expectedIntervalMinutes: 30, runnerGroup: "half-hour", purpose: "Run bounded nurture follow-up", recovery: "Review the lead's last message and compliance gate before rerunning." },
  { name: "continuity", path: "/api/cron/continuity", schedule: "*/30 * * * *", expectedIntervalMinutes: 30, runnerGroup: "half-hour", purpose: "Recover silent human handoffs", recovery: "Review assigned leads with no agent response and rerun." },
  { name: "sequences", path: "/api/cron/sequences", schedule: "0 * * * *", expectedIntervalMinutes: 60, runnerGroup: "hourly", purpose: "Advance due follow-up sequences", recovery: "Inspect failed sequence steps and outbound eligibility, then rerun." },
  { name: "crm-sync", path: "/api/cron/crm-sync", schedule: "0 * * * *", expectedIntervalMinutes: 60, runnerGroup: "hourly", purpose: "Reconcile CRM roster and tags", recovery: "Repair the CRM connection, then run the protected sync again." },
  { name: "daily-summary", path: "/api/cron/daily-summary", schedule: "0 * * * *", expectedIntervalMinutes: 60, runnerGroup: "hourly", purpose: "Send each brokerage's once-daily summary at its local hour", recovery: "Verify recipients and delivery health; dedupe prevents a second daily summary." },
  { name: "trial-emails", path: "/api/cron/trial-emails", schedule: "0 14 * * *", expectedIntervalMinutes: 24 * 60, runnerGroup: "daily", purpose: "Send deduplicated trial lifecycle email", recovery: "Repair email delivery; the persisted sent marker allows a safe rerun." },
  { name: "weekly-report", path: "/api/cron/weekly-report", schedule: "0 14 * * 1", expectedIntervalMinutes: 7 * 24 * 60, runnerGroup: "weekly", purpose: "Send the deduplicated weekly broker report", recovery: "Repair report or email delivery and rerun before the next reporting window." },
] as const;

export function getCronJobsForTarget(target: string): readonly ProductionCronJob[] {
  return PRODUCTION_CRON_JOBS.filter(
    (job) => job.runnerGroup === target || job.name === target,
  );
}
