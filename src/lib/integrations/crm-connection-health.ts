import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";

/** Atomic shallow merge prevents independent intake/write-back health writers from clobbering config. */
export async function mergeCrmConnectionConfig(
  connectionId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await db
    .update(crmConnections)
    .set({
      config: sql`coalesce(${crmConnections.config}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
      updatedAt: new Date(),
    })
    .where(eq(crmConnections.id, connectionId));
}
