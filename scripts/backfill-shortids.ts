import { isNull, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { generateLeadShortId, isShortIdCollisionError } from "@/lib/lead-short-id";

async function assignShortId(leadId: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const shortId = generateLeadShortId();
      const [updated] = await db
        .update(leads)
        .set({ shortId, updatedAt: new Date() })
        .where(eq(leads.id, leadId))
        .returning({ id: leads.id, shortId: leads.shortId });
      return updated;
    } catch (err) {
      if (!isShortIdCollisionError(err) || attempt === 5) throw err;
    }
  }
  throw new Error(`Could not assign short id for lead ${leadId}`);
}

async function main() {
  const rows = await db
    .select({ id: leads.id })
    .from(leads)
    .where(isNull(leads.shortId));

  let updated = 0;
  for (const row of rows) {
    const result = await assignShortId(row.id);
    if (result?.shortId) updated++;
  }

  console.log(`[backfill-shortids] updated ${updated}/${rows.length} leads`);
}

main().catch((err) => {
  console.error("[backfill-shortids] failed:", err);
  process.exit(1);
});
