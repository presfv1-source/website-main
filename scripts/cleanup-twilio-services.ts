/**
 * Cleanup orphaned LeadHandler Twilio Messaging Services — DRY-RUN FIRST.
 *
 * Lists every Messaging Service in the account, inspects each one, and marks
 * DELETE_CANDIDATE only when ALL of these are true:
 *   - it has zero attached phone numbers
 *   - it is NOT US A2P registered
 *   - it is not in the protected keep-set
 *   - its inbound request URL is empty OR its host is not exactly leadhandler.ai
 *
 * Default behaviour is a DRY RUN: it prints a table + the candidate list and
 * stops. Nothing is deleted.
 *
 * Pass --apply to actually delete the candidates (one at a time, try/catch,
 * final summary). DO NOT run with --apply unless you have reviewed the dry-run
 * output and intend to delete.
 *
 *   npx tsx scripts/cleanup-twilio-services.ts            # dry run (safe)
 *   npx tsx scripts/cleanup-twilio-services.ts --apply    # destructive
 *
 * This script NEVER touches phone numbers, Trust Hub, A2P brands, or campaigns.
 */
import twilio from "twilio";

const APPLY = process.argv.includes("--apply");

// Messaging Services that must NEVER be deleted, regardless of state.
const KEEP_SIDS = new Set<string>([
  "MG5f7bb13264833ee4098a95e91755594f", // Customer Care A2P Messaging Service (production)
  "MG5ae1a36144bce8011b4f3082823ab42c", // leadhandler-messaging (live webhook keep)
]);

const PROTECTED_INBOUND_HOST = "leadhandler.ai";

function inboundHostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "(unparseable)";
  }
}

async function main() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    throw new Error(
      "TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are not set in this environment."
    );
  }
  const client = twilio(accountSid, authToken);

  console.log(
    `\n=== Twilio Messaging Service cleanup — ${APPLY ? "APPLY (DESTRUCTIVE)" : "DRY RUN (no changes)"} ===\n`
  );

  // List ALL messaging services (auto-paginated, large page size).
  const services = await client.messaging.v1.services.list({ pageSize: 1000 });
  console.log(`Found ${services.length} messaging service(s) total.\n`);

  type Row = {
    sid: string;
    friendlyName: string;
    numbers: number;
    registered: boolean;
    inboundHost: string;
    decision: string;
  };

  const rows: Row[] = [];
  const candidates: Row[] = [];

  for (const svc of services) {
    const sid = svc.sid;
    const friendlyName = svc.friendlyName ?? "";
    const registered = svc.usAppToPersonRegistered === true;
    const inboundUrl = svc.inboundRequestUrl ?? null;
    const host = inboundHostOf(inboundUrl);

    // Attached phone numbers for this service.
    const phoneNumbers = await client.messaging.v1
      .services(sid)
      .phoneNumbers.list({ pageSize: 1000 });
    const phoneNumberCount = phoneNumbers.length;

    const isKeep = KEEP_SIDS.has(sid);
    const inboundHostIsLeadhandler = host === PROTECTED_INBOUND_HOST;

    const isCandidate =
      phoneNumberCount === 0 &&
      !registered &&
      !isKeep &&
      (!inboundUrl || !inboundHostIsLeadhandler);

    let decision: string;
    if (isKeep) {
      decision = "KEEP (protected SID)";
    } else if (isCandidate) {
      decision = "DELETE_CANDIDATE";
    } else {
      const reasons: string[] = [];
      if (phoneNumberCount !== 0) reasons.push(`${phoneNumberCount} number(s)`);
      if (registered) reasons.push("A2P registered");
      if (inboundUrl && inboundHostIsLeadhandler) reasons.push("inbound=leadhandler.ai");
      decision = `KEEP (${reasons.join(", ") || "in use"})`;
    }

    const row: Row = {
      sid,
      friendlyName,
      numbers: phoneNumberCount,
      registered,
      inboundHost: host ?? "(none)",
      decision,
    };
    rows.push(row);
    if (isCandidate) candidates.push(row);
  }

  // Print table.
  console.log(
    [
      "SID".padEnd(36),
      "friendlyName".padEnd(34),
      "#".padStart(3),
      "reg".padStart(5),
      "inboundHost".padEnd(24),
      "DECISION",
    ].join(" | ")
  );
  console.log("-".repeat(130));
  for (const r of rows) {
    console.log(
      [
        r.sid.padEnd(36),
        (r.friendlyName.length > 34
          ? r.friendlyName.slice(0, 31) + "..."
          : r.friendlyName
        ).padEnd(34),
        String(r.numbers).padStart(3),
        String(r.registered).padStart(5),
        r.inboundHost.padEnd(24),
        r.decision,
      ].join(" | ")
    );
  }

  console.log(
    `\nTotal services: ${rows.length} | DELETE_CANDIDATES: ${candidates.length}`
  );
  if (candidates.length > 0) {
    console.log("\nCandidate SIDs:");
    for (const c of candidates) {
      console.log(`  - ${c.sid}  (${c.friendlyName || "no name"})`);
    }
  }

  if (!APPLY) {
    console.log(
      "\nDRY RUN complete. Nothing was deleted. Re-run with --apply to delete candidates.\n"
    );
    return;
  }

  // --apply path: delete candidates one at a time with try/catch.
  console.log(`\n=== APPLY: deleting ${candidates.length} candidate(s) ===\n`);
  let deleted = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      await client.messaging.v1.services(c.sid).remove();
      deleted++;
      console.log(`  deleted ${c.sid} (${c.friendlyName || "no name"})`);
    } catch (err) {
      failed++;
      console.error(
        `  FAILED ${c.sid}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  console.log(`\nApply summary: deleted=${deleted} failed=${failed}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[cleanup-twilio-services] error:", err);
    process.exit(1);
  });
