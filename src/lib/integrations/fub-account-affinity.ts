import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { crmConnections } from "@/lib/db/schema";

export class FubAccountAffinityError extends Error {
  constructor(message = "This Follow Up Boss account is already connected to another brokerage") {
    super(message);
    this.name = "FubAccountAffinityError";
  }
}

/** Friendly preflight; database unique indexes remain the race-proof authority. */
export async function assertFubAccountAvailable(
  brokerageId: string,
  accountId: string,
): Promise<void> {
  const [conflict] = await db
    .select({ id: crmConnections.id })
    .from(crmConnections)
    .where(
      and(
        eq(crmConnections.provider, "followupboss"),
        eq(crmConnections.status, "connected"),
        eq(crmConnections.externalAccountId, accountId),
        ne(crmConnections.brokerageId, brokerageId),
      ),
    )
    .limit(1);
  if (conflict) throw new FubAccountAffinityError();
}

export function isFubAccountAffinityError(error: unknown): boolean {
  if (error instanceof FubAccountAffinityError) return true;
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; constraint?: unknown };
  return record.code === "23505" && (
    record.constraint === "crm_connections_connected_fub_account_uniq"
    || record.constraint === "crm_connections_connected_brokerage_provider_uniq"
  );
}
