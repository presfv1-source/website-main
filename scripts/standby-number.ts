/**
 * Put +1 409 312-2980 on STANDBY — DRY-RUN FIRST.
 *
 * Standby = remove the number from the live registered messaging service's
 * sender pool so it no longer routes to any brokerage, but KEEP it owned in the
 * Twilio account (ready to assign to a new brokerage later).
 *
 * Default behaviour is a DRY RUN: prints the current pool, the planned removal,
 * and the resulting pool. Nothing is changed.
 *
 *   npx tsx scripts/standby-number.ts            # dry run (safe)
 *   npx tsx scripts/standby-number.ts --apply    # remove 409 from the pool
 *
 * HARD SAFETY RULES enforced here:
 *   - NEVER releases/deletes a number (no incomingPhoneNumbers().remove()).
 *   - NEVER removes the keep number (+18327803970).
 *   - Aborts unless the keep number is present in the pool both before and after.
 *   - Only ever removes the single 409 entry from the service's pool.
 */
import twilio from "twilio";

const APPLY = process.argv.includes("--apply");

const SERVICE_SID = "MG5f7bb13264833ee4098a95e91755594f"; // Customer Care A2P (registered)
const KEEP_NUMBER = "+18327803970"; // Test Realty live — must stay in pool
const STANDBY_NUMBER = "+14093122980"; // the 409 — remove from pool, keep owned
const EXPECTED_409_SID = "PN7edc8841d1d80a39f9a31d1f15443194"; // re-verified, not trusted blindly

function fmtPool(pool: { phoneNumber: string; sid: string }[]): string {
  return pool.map((p) => `  ${p.phoneNumber}  (${p.sid})`).join("\n");
}

async function listPool(client: twilio.Twilio) {
  const entries = await client.messaging.v1
    .services(SERVICE_SID)
    .phoneNumbers.list({ pageSize: 1000 });
  return entries.map((e) => ({ phoneNumber: e.phoneNumber, sid: e.sid }));
}

async function main() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    throw new Error("TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are not set.");
  }
  const client = twilio(accountSid, authToken);

  console.log(
    `\n=== Standby ${STANDBY_NUMBER} — ${APPLY ? "APPLY (MUTATING)" : "DRY RUN (no changes)"} ===`
  );
  console.log(`Service: ${SERVICE_SID}\n`);

  // 1. List current sender pool.
  const pool = await listPool(client);
  console.log(`Current sender pool (${pool.length}):`);
  console.log(fmtPool(pool) || "  (empty)");

  // 2. Assert the keep number is present (abort if not).
  const keepEntry = pool.find((p) => p.phoneNumber === KEEP_NUMBER);
  if (!keepEntry) {
    throw new Error(
      `ABORT: keep number ${KEEP_NUMBER} is NOT in the pool. Refusing to proceed.`
    );
  }

  // Find the 409 entry.
  const standbyEntry = pool.find((p) => p.phoneNumber === STANDBY_NUMBER);

  if (!standbyEntry) {
    console.log(
      `\n${STANDBY_NUMBER} is NOT in the pool — already on standby. Nothing to remove.`
    );
  } else {
    if (standbyEntry.sid !== EXPECTED_409_SID) {
      console.warn(
        `\nWARNING: pool entry for ${STANDBY_NUMBER} has sid ${standbyEntry.sid}, expected ${EXPECTED_409_SID}. Using the live sid from the pool.`
      );
    }
    const resultingPool = pool.filter((p) => p.phoneNumber !== STANDBY_NUMBER);
    console.log(
      `\nPlanned removal: ${STANDBY_NUMBER} (${standbyEntry.sid}) from service ${SERVICE_SID}`
    );
    console.log(`Resulting pool (${resultingPool.length}):`);
    console.log(fmtPool(resultingPool) || "  (empty)");
  }

  if (!APPLY) {
    console.log(
      "\nDRY RUN complete. Nothing was changed. Re-run with --apply to remove the 409 from the pool.\n"
    );
    return;
  }

  // ── APPLY ──
  if (!standbyEntry) {
    console.log("\nAPPLY: nothing to do (409 not in pool).");
  } else {
    console.log(`\nAPPLY: removing ${STANDBY_NUMBER} (${standbyEntry.sid}) from pool...`);
    await client.messaging.v1
      .services(SERVICE_SID)
      .phoneNumbers(standbyEntry.sid)
      .remove();
    console.log("  removed.");
  }

  // Re-list and assert pool == [KEEP_NUMBER].
  const after = await listPool(client);
  console.log(`\nPool after change (${after.length}):`);
  console.log(fmtPool(after) || "  (empty)");

  if (!after.some((p) => p.phoneNumber === KEEP_NUMBER)) {
    throw new Error(
      `POST-CHECK FAILED: keep number ${KEEP_NUMBER} missing from pool after change!`
    );
  }
  if (after.some((p) => p.phoneNumber === STANDBY_NUMBER)) {
    throw new Error(
      `POST-CHECK FAILED: ${STANDBY_NUMBER} is still in the pool after removal!`
    );
  }
  if (after.length !== 1) {
    console.warn(
      `NOTE: pool now has ${after.length} entries (expected exactly 1: ${KEEP_NUMBER}).`
    );
  }

  // Confirm the 409 is still OWNED in the account (parked, not released).
  const owned = await client.incomingPhoneNumbers.list({ pageSize: 1000 });
  const stillOwned = owned.find((n) => n.phoneNumber === STANDBY_NUMBER);
  if (!stillOwned) {
    throw new Error(
      `POST-CHECK FAILED: ${STANDBY_NUMBER} is NO LONGER OWNED in the account!`
    );
  }
  console.log(
    `\nPROOF parked: ${STANDBY_NUMBER} still owned in account (sid ${stillOwned.sid}).`
  );
  console.log("\nAPPLY complete: 409 on standby, keep number intact, 409 still owned.\n");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[standby-number] error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
