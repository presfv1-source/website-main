import { getCronJobsForTarget } from "../src/lib/cron-manifest";

const target = process.argv[2];
if (!target) {
  throw new Error("Usage: npm run cron:run -- <runner-group-or-job-name>");
}

const jobs = getCronJobsForTarget(target);
if (jobs.length === 0) {
  throw new Error(`Unknown scheduled-job target: ${target}`);
}

const baseUrl = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.APP_URL ?? "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET;
if (!baseUrl || !/^https:\/\//i.test(baseUrl)) {
  throw new Error("NEXT_PUBLIC_APP_URL (or APP_URL) must be the published HTTPS application URL");
}
if (!secret || secret.length < 32) {
  throw new Error("CRON_SECRET must be configured and at least 32 characters");
}

const outcomes: Array<{ name: string; ok: boolean; status: number; ms: number; detail?: string }> = [];
for (const job of jobs) {
    const started = Date.now();
    try {
      const response = await fetch(`${baseUrl}${job.path}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(75_000),
      });
      const body = await response.text();
      if (!response.ok) {
        outcomes.push({ name: job.name, ok: false, status: response.status, ms: Date.now() - started, detail: body.slice(0, 300) });
        continue;
      }
      outcomes.push({ name: job.name, ok: true, status: response.status, ms: Date.now() - started });
    } catch (error) {
      outcomes.push({ name: job.name, ok: false, status: 0, ms: Date.now() - started, detail: error instanceof Error ? error.message : String(error) });
    }
}

for (const outcome of outcomes) {
  const detail = outcome.ok ? "" : ` detail=${JSON.stringify(outcome.detail)}`;
  console.log(`[scheduled-job] name=${outcome.name} ok=${outcome.ok} status=${outcome.status} ms=${outcome.ms}${detail}`);
}

if (outcomes.some((outcome) => !outcome.ok)) process.exitCode = 1;
