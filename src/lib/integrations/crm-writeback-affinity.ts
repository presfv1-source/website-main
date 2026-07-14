export type CrmWritebackAffinity = {
  connectionId: string;
  provider: string;
  accountId: string | null;
};

export type CurrentCrmConnectionAffinity = CrmWritebackAffinity & {
  brokerageId: string;
  status: string;
};

/** A retry may use rotated credentials, but never a different connection/account. */
export function crmWritebackAffinityMismatch(
  expectedBrokerageId: string,
  expected: CrmWritebackAffinity,
  current: CurrentCrmConnectionAffinity,
): string | null {
  if (current.brokerageId !== expectedBrokerageId) return "brokerage_mismatch";
  if (current.status !== "connected") return "connection_not_connected";
  if (current.connectionId !== expected.connectionId) return "connection_mismatch";
  if (current.provider !== expected.provider) return "provider_mismatch";
  if (current.accountId !== expected.accountId) return "account_mismatch";
  if (current.provider === "followupboss" && !current.accountId) return "account_identity_missing";
  return null;
}
