/**
 * Invariant report — REPORT ONLY, NEVER WRITES.
 *
 * Enforces: one phone number per brokerage, one brokerage per messaging service.
 *
 * FAILS (exit 1) if any of these hold in the DB:
 *   - a phone number is assigned to more than one brokerage
 *   - a messaging service is assigned to more than one brokerage
 *   - a single brokerage has more than one phone number
 * Otherwise PASSES (exit 0).
 *
 * Prints the brokerage -> number -> service mapping for every brokerage.
 *
 *   npx tsx scripts/check-one-number-per-brokerage.ts
 */
import { db } from "@/lib/db";
import { brokerages } from "@/lib/db/schema";

async function main() {
  const rows = await db
    .select({
      id: brokerages.id,
      name: brokerages.name,
      number: brokerages.twilioFromNumber,
      service: brokerages.twilioMessagingServiceSid,
    })
    .from(brokerages);

  console.log(`\n=== One-number-per-brokerage invariant report ===\n`);
  console.log(`Found ${rows.length} brokerage(s).\n`);

  console.log(
    ["brokerage".padEnd(38), "name".padEnd(24), "number".padEnd(16), "service"].join(" | ")
  );
  console.log("-".repeat(120));
  for (const r of rows) {
    console.log(
      [
        r.id.padEnd(38),
        (r.name && r.name.length > 24 ? r.name.slice(0, 21) + "..." : r.name ?? "").padEnd(24),
        (r.number ?? "(none)").padEnd(16),
        r.service ?? "(none)",
      ].join(" | ")
    );
  }

  const failures: string[] = [];

  // 1. A phone number on more than one brokerage.
  const numberToBrokerages = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.number) continue;
    const list = numberToBrokerages.get(r.number) ?? [];
    list.push(r.id);
    numberToBrokerages.set(r.number, list);
  }
  for (const [number, ids] of numberToBrokerages) {
    if (ids.length > 1) {
      failures.push(
        `Number ${number} is assigned to ${ids.length} brokerages: ${ids.join(", ")}`
      );
    }
  }

  // 2. A messaging service on more than one brokerage.
  const serviceToBrokerages = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.service) continue;
    const list = serviceToBrokerages.get(r.service) ?? [];
    list.push(r.id);
    serviceToBrokerages.set(r.service, list);
  }
  for (const [service, ids] of serviceToBrokerages) {
    if (ids.length > 1) {
      failures.push(
        `Messaging service ${service} is assigned to ${ids.length} brokerages: ${ids.join(", ")}`
      );
    }
  }

  // 3. A brokerage with more than one number. The schema stores a single
  //    twilio_from_number per brokerage row, so this is structurally enforced;
  //    we still scan defensively in case a brokerage appears more than once.
  const brokerageNumberCounts = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.number) continue;
    const set = brokerageNumberCounts.get(r.id) ?? new Set<string>();
    set.add(r.number);
    brokerageNumberCounts.set(r.id, set);
  }
  for (const [id, numbers] of brokerageNumberCounts) {
    if (numbers.size > 1) {
      failures.push(
        `Brokerage ${id} has ${numbers.size} numbers: ${[...numbers].join(", ")}`
      );
    }
  }

  console.log("");
  if (failures.length > 0) {
    console.log("RESULT: FAIL");
    for (const f of failures) console.log(`  - ${f}`);
    console.log("");
    process.exit(1);
  }

  console.log("RESULT: PASS — one number per brokerage, one brokerage per service.\n");
  process.exit(0);
}

main().catch((err) => {
  console.error(
    "[check-one-number-per-brokerage] error:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
