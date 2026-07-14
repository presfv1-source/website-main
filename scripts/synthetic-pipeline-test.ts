/**
 * Synthetic pipeline smoke test — no external side effects.
 *
 * Exercises the internal LeadHandler pipeline against the live dev database
 * without sending any real SMS, calling Twilio, hitting Google Calendar, or
 * pushing to any CRM. Creates a synthetic lead, runs it through the gate
 * and the router, then deletes it.
 *
 * Safe to run repeatedly. Bails out early if no brokerage exists.
 */
import { db } from "@/lib/db";
import { brokerages, leads, users } from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { ingestLeadFromImport } from "@/lib/pipeline/ingest";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";
import { routeLead } from "@/lib/pipeline/routing";

const SYNTH_PHONE = "+15555550199";
const SYNTH_EXT_ID = `synth-${Date.now()}`;

type Check = { name: string; pass: boolean; detail?: string };
const results: Check[] = [];
function check(name: string, pass: boolean, detail?: string) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  console.log("\n=== Synthetic pipeline smoke test ===\n");

  // ── Pick an active brokerage to test against ───────────────────────────
  const [brokerage] = await db.select().from(brokerages).limit(1);
  if (!brokerage) {
    console.log("No brokerage in DB — nothing to test against. Bailing.");
    return;
  }
  console.log(`Using brokerage: ${brokerage.name} (${brokerage.id})\n`);

  const agentCount = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.brokerageId, brokerage.id), eq(users.role, "agent"), eq(users.isActive, true)));
  console.log(`Active agents in brokerage: ${agentCount[0]?.c ?? 0}\n`);

  // ── 1. Lead ingest (no AI outreach, no SMS) ────────────────────────────
  let createdLeadId: string | null = null;
  try {
    const ingest = await ingestLeadFromImport({
      brokerageId: brokerage.id,
      name: "Synthetic Test Lead",
      phone: SYNTH_PHONE,
      email: "synth+test@leadhandler.ai",
      source: "smoke_test",
      externalLeadId: SYNTH_EXT_ID,
      consentStatus: "express",
      consentSource: "smoke_test",
      triggerAi: false,
    });
    createdLeadId = ingest.leadId;
    check("ingest creates lead", !!createdLeadId && ingest.created === true, `id=${createdLeadId}`);
  } catch (e) {
    check("ingest creates lead", false, e instanceof Error ? e.message : String(e));
    return;
  }

  // Verify row is actually in DB
  const [persisted] = await db.select().from(leads).where(eq(leads.id, createdLeadId!)).limit(1);
  // Note: ingest canonicalizes arbitrary source labels to known channels
  // (e.g. "smoke_test" → "crm_import"), so we just assert the row exists
  // and the phone round-tripped correctly.
  check(
    "lead row persisted with correct phone",
    !!persisted && persisted.phone === SYNTH_PHONE,
    persisted ? `phone=${persisted.phone} source=${persisted.source}` : "row not found",
  );

  // ── 2. Dedup re-ingest with same externalLeadId ────────────────────────
  const ingest2 = await ingestLeadFromImport({
    brokerageId: brokerage.id,
    name: "Synthetic Test Lead (dup)",
    phone: SYNTH_PHONE,
    source: "smoke_test",
    externalLeadId: SYNTH_EXT_ID,
    triggerAi: false,
  });
  check("dedup by externalLeadId returns same lead", ingest2.leadId === createdLeadId && ingest2.duplicate === true);

  // ── 3. Compliance gate scenarios ───────────────────────────────────────
  const ok = await canSendOutbound({ leadId: createdLeadId!, brokerageId: brokerage.id, sendingNumber: brokerage.twilioFromNumber ?? null });
  check("gate allows express-consent lead", ok.allowed === true, ok.allowed ? undefined : `reason=${ok.reason}`);

  await db.update(leads).set({ optedOut: true }).where(eq(leads.id, createdLeadId!));
  const opted = await canSendOutbound({ leadId: createdLeadId!, brokerageId: brokerage.id, sendingNumber: brokerage.twilioFromNumber ?? null });
  check("gate blocks opted-out lead", opted.allowed === false && opted.reason === "lead_opted_out", `got reason=${opted.reason}`);

  await db.update(leads).set({ optedOut: false, consentStatus: "unknown" }).where(eq(leads.id, createdLeadId!));
  const unknown = await canSendOutbound({ leadId: createdLeadId!, brokerageId: brokerage.id, sendingNumber: brokerage.twilioFromNumber ?? null });
  // unknown consent gates on importConsentOverride/assumeConsentForCrmImports — accept either decision but never crash
  check("gate handles unknown-consent without crashing", typeof unknown.allowed === "boolean", `allowed=${unknown.allowed} reason=${unknown.reason ?? "-"}`);

  // Restore express consent before routing test
  await db.update(leads).set({ consentStatus: "express" }).where(eq(leads.id, createdLeadId!));

  // ── 4. Agent routing (only runs if brokerage isn't paused) ─────────────
  if (brokerage.routingPaused) {
    check("routing skipped — brokerage routing is paused", true);
  } else {
    try {
      const routed = await routeLead(brokerage.id, createdLeadId!);
      check("routeLead returns a decision", typeof routed === "object" && "agentId" in routed, `mode=${routed.mode} agent=${routed.agentId ?? "none"}`);
    } catch (e) {
      check("routeLead returns a decision", false, e instanceof Error ? e.message : String(e));
    }
  }

  // ── 5. Stale-lead identification (rescue-eligible count) ───────────────
  // Counts leads that match the rescue cron's basic criteria, without
  // actually invoking the cron (which would send SMS).
  const [staleCount] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(leads)
    .where(
      and(
        eq(leads.brokerageId, brokerage.id),
        eq(leads.optedOut, false),
        sql`${leads.lastContactAt} < now() - interval '3 hours'`,
        sql`${leads.status} not in ('qualified', 'converted', 'dead', 'closed', 'lost', 'do_not_contact', 'handed_off')`,
      ),
    );
  check("stale-lead query runs", typeof staleCount?.c === "number", `eligible=${staleCount?.c ?? 0}`);

  // ── Cleanup ────────────────────────────────────────────────────────────
  await db.delete(leads).where(eq(leads.id, createdLeadId!));
  const [gone] = await db.select({ c: sql<number>`count(*)::int` }).from(leads).where(eq(leads.id, createdLeadId!));
  check("synthetic lead cleaned up", gone?.c === 0);

  // ── Summary ────────────────────────────────────────────────────────────
  console.log("\n=== Summary ===");
  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass).length;
  console.log(`${passed} passed, ${failed} failed, ${results.length} total`);
  if (failed > 0) {
    console.log("\nFailures:");
    for (const r of results.filter((x) => !x.pass)) console.log(`  ✗ ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("\n[FATAL]", e);
  process.exit(1);
});
