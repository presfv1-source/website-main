/**
 * One-off: register the missing FUB webhook for Preston's existing connection
 * and backfill his historical leads.
 *
 * Run with: npx tsx scripts/unblock-preston-fub.ts
 *
 * Targets connection id `91c68735-122d-4055-9023-837344525ffb`
 * (brokerage `02569b41-13b8-43c8-9588-cd26515e3a0f`, "preston realty").
 */
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { decrypt } from "@/lib/encryption";
import { registerFollowUpBossWebhook } from "@/lib/integrations/providers/followupboss";
import { detectLeadsFromCrm, importLeadsFromCrm } from "@/lib/integrations/crm-sync";

const CONNECTION_ID = "91c68735-122d-4055-9023-837344525ffb";

async function main() {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is not set");

  const [conn] = await db
    .select()
    .from(crmConnections)
    .where(eq(crmConnections.id, CONNECTION_ID))
    .limit(1);

  if (!conn) throw new Error(`Connection ${CONNECTION_ID} not found`);
  if (conn.provider !== "followupboss") throw new Error(`Wrong provider: ${conn.provider}`);
  if (!conn.accessTokenEnc) throw new Error("No access token stored on connection");

  console.log(
    `[unblock] Connection ${conn.id} brokerage=${conn.brokerageId} status=${conn.status} existing webhookId=${conn.webhookId ?? "<none>"}`
  );

  const apiKey = decrypt(conn.accessTokenEnc);
  console.log(`[unblock] API key decrypted (len=${apiKey.length})`);

  // 1) Register webhook (only if missing)
  if (!conn.webhookId) {
    const wh = await registerFollowUpBossWebhook(apiKey, conn.brokerageId, appUrl);
    if (wh.error) {
      console.error(`[unblock] Webhook registration failed: ${wh.error}`);
    } else {
      console.log(`[unblock] Webhook registered: id=${wh.webhookId}`);
      await db
        .update(crmConnections)
        .set({ webhookId: wh.webhookId, updatedAt: new Date() })
        .where(eq(crmConnections.id, conn.id));
      console.log(`[unblock] Stored webhookId on connection`);
    }
  } else {
    console.log(`[unblock] Webhook already registered (id=${conn.webhookId}), skipping`);
  }

  // 2) Detect FUB leads with pagination, then import each page.
  const PAGE = 200;
  let offset = 0;
  let totalImported = 0;
  let totalSkipped = 0;
  let totalFetched = 0;
  let reportedTotal: number | undefined;

  while (true) {
    const detect = await detectLeadsFromCrm(conn.brokerageId, "followupboss", { limit: PAGE, offset });
    if (detect.error) {
      console.error(`[unblock] detectLeadsFromCrm error at offset=${offset}: ${detect.error}`);
      break;
    }
    const page = detect.leads ?? [];
    reportedTotal = detect.total ?? reportedTotal;
    totalFetched += page.length;
    console.log(`[unblock] page offset=${offset} size=${page.length} total=${reportedTotal ?? "?"}`);

    if (page.length === 0) break;

    const ids = page.map((l) => l.externalId);
    const importRes = await importLeadsFromCrm(conn.brokerageId, "followupboss", ids);
    if (importRes.error) {
      console.error(`[unblock] importLeadsFromCrm error at offset=${offset}: ${importRes.error}`);
    }
    totalImported += importRes.imported;
    totalSkipped += importRes.skipped;
    console.log(`[unblock]   imported=${importRes.imported} skipped=${importRes.skipped}`);

    if (page.length < PAGE) break;
    offset += PAGE;
  }

  console.log(
    `[unblock] Import complete: fetched=${totalFetched} imported=${totalImported} skipped=${totalSkipped} total_reported=${reportedTotal ?? "?"}`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[unblock] FATAL:", err);
    process.exit(1);
  });
