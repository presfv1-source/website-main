import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { crmWritebackAffinityMismatch } from "@/lib/integrations/crm-writeback-affinity";

const expected = { connectionId: "connection-1", provider: "followupboss", accountId: "account-1" };
const current = {
  ...expected,
  brokerageId: "brokerage-1",
  status: "connected",
};

describe("durable CRM destination affinity", () => {
  it("allows credential rotation on the exact persisted destination", () => {
    expect(crmWritebackAffinityMismatch("brokerage-1", expected, current)).toBeNull();
  });

  it("refuses connection, provider, account, and brokerage changes", () => {
    expect(crmWritebackAffinityMismatch("brokerage-1", expected, { ...current, connectionId: "connection-2" }))
      .toBe("connection_mismatch");
    expect(crmWritebackAffinityMismatch("brokerage-1", expected, { ...current, provider: "liondesk" }))
      .toBe("provider_mismatch");
    expect(crmWritebackAffinityMismatch("brokerage-1", expected, { ...current, accountId: "account-2" }))
      .toBe("account_mismatch");
    expect(crmWritebackAffinityMismatch("brokerage-1", expected, { ...current, brokerageId: "brokerage-2" }))
      .toBe("brokerage_mismatch");
  });

  it("ships database guards and a non-destructive legacy-job upgrade", () => {
    const migration = readFileSync("drizzle/0051_fub_connection_affinity.sql", "utf8");
    const journal = readFileSync("drizzle/meta/_journal.json", "utf8");
    expect(migration).toContain("crm_connections_connected_brokerage_provider_uniq");
    expect(migration).toContain("crm_connections_connected_fub_account_uniq");
    expect(migration).toContain("RAISE EXCEPTION");
    expect(migration).toContain("'connectionId'");
    expect(migration).toContain("'accountId'");
    expect(journal).toContain('"tag": "0051_fub_connection_affinity"');
  });
});
